// The player on the server: the sign-in flow (Auth's), the Pi's sign-in kept in the vault, and every call to Spotify.
//
// The app's Client ID and the sign-in's refresh token are Secrets of the seeded player, read only to build one request
// to Spotify's token endpoint. The access token lives in this process's memory alone, an hour at most, and is never
// answered. A refresh token Spotify replaces at a refresh replaces the kept one.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	defineFacet,
	invalid,
	type JsonValue,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	type Static,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialFlow,
	CredentialFlows,
	CredentialSignIns,
	OAUTH_CALLBACK_PATH,
	type OAuthReturnHandler,
	OAuthReturnReceiver,
	saveSignInCredential,
} from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	type Account,
	FLOW,
	type Found,
	OAUTH,
	type Playback,
	type PlayerId,
	PlayerKind,
	SIDEBAR,
	SIGN_IN_TARGET,
	Sidebar,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { spotifyPlugin } from "./plugin.ts";
import {
	authorizeUrl,
	clientIdOf,
	collectionOf,
	devicesOf,
	exchange,
	foundOf,
	itemOf,
	pageOf,
	partsOf,
	pkce,
	playbackOf,
	redirectUrlOf,
	refresh,
	request,
	SpotifyError,
	type Tokens,
	upNextOf,
	uriOf,
} from "./spotify.ts";

/** What the player keeps: the vault's tokens for the Client ID and the sign-in ("": none), and what may be shown. */
const Kept = obj({
	client: str(),
	hint: str({ max: 8 }),
	credential: str(),
	user: str({ max: 200 }),
	product: str({ max: 40 }),
	problem: str({ max: 500 }),
	sidebar: Sidebar,
});
type Kept = Static<typeof Kept>;
const NONE: Kept = {
	client: "",
	hint: "",
	credential: "",
	user: "",
	product: "",
	problem: "",
	sidebar: SIDEBAR,
};

/**
 * Version 2 added `miniOnly`, version 3 made the sidebar's settings one `sidebar`: an older value keeps its choice of
 * the mini player and the row, the rest as a new player's.
 */
export const migrate = (old: JsonValue): Kept => {
	const { miniPlayer, miniOnly, ...rest } = old as Partial<Kept> & { miniPlayer?: boolean; miniOnly?: boolean };
	const sidebar = {
		...SIDEBAR,
		...(miniPlayer === undefined ? {} : { mini: miniPlayer, row: !(miniPlayer && miniOnly) }),
	};
	return { ...NONE, ...rest, sidebar: rest.sidebar ?? sidebar };
};

const Stored = spotifyPlugin.thingValue(PlayerKind, "account", { version: 3, schema: Kept, empty: NONE, migrate });

/** The sign-in as the vault keeps it. */
type Credential = { readonly refreshToken: string; readonly scope: string };
/** The sign-in as the flow answers it, held by Auth until the player adopts it. */
type Finished = Credential & { readonly accessToken: string; readonly expiresAt: number };

/** Each player's access token and the refresh under way, in memory only. */
type Live = { access?: { token: string; expiresAt: number }; refreshing?: Promise<string> | undefined };
const live = new Map<PlayerId, Live>();
const liveOf = (thing: PlayerId): Live => {
	let one = live.get(thing);
	if (one === undefined) {
		one = {};
		live.set(thing, one);
	}
	return one;
};

/** The last answer of `now` for a little while: a page and the sidebar's player poll it at once. */
const lastNow = new Map<PlayerId, { at: number; value: Promise<Playback | null> }>();
/** Whether each item is liked, as last asked. */
const likedOf = new Map<string, boolean>();

/** A refusal in the person's words, as the page shows it. */
function said(error: unknown): Error {
	if (error instanceof SpotifyError)
		return invalid("args", error.message, { message: messages.message("said", error.message) });
	return error instanceof Error ? error : new Error(String(error));
}

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

/** The person a call is for; agents and plugins sign nobody in. */
function personOf(caller: { readonly kind: string; readonly person?: PersonId }): PersonId {
	if (caller.kind !== "person" || caller.person === undefined) {
		throw invalid("args", "Only a person signs Pi in to Spotify.", {
			message: messages.message("said", "Only a person signs Pi in to Spotify."),
		});
	}
	return caller.person;
}

/** Spotify's image hosts: a cover is fetched from these alone. */
const IMAGE_HOSTS = /^(i\.scdn\.co|mosaic\.scdn\.co|[a-z0-9-]+\.spotifycdn\.com)$/;
/** The covers fetched last, a few hundred at most, so a list scrolled again asks Spotify for none. */
const covers = new Map<string, string>();

/** A cover as a `data:` URL: the image at `href`, a Spotify host's only. */
async function cover(href: string): Promise<string> {
	const url = URL.parse(href);
	if (url === null || url.protocol !== "https:" || !IMAGE_HOSTS.test(url.hostname)) {
		throw said(new SpotifyError("That isn't a Spotify image."));
	}
	const known = covers.get(url.href);
	if (known !== undefined) return known;
	const response = await fetch(url, { redirect: "error" }).catch(() => null);
	const mime = response?.headers.get("Content-Type") ?? "";
	if (response === null || !response.ok || !/^image\/(jpeg|png|webp|gif)$/.test(mime)) {
		throw said(new SpotifyError("Spotify's image didn't load."));
	}
	const bytes = Buffer.from(await response.arrayBuffer());
	if (bytes.length > 1_000_000) throw said(new SpotifyError("Spotify's image is too large."));
	const data = `data:${mime};base64,${bytes.toString("base64")}`;
	covers.set(url.href, data);
	if (covers.size > 300) covers.delete(covers.keys().next().value as string);
	return data;
}

export default defineFacet((host) => {
	contribute(host, spotifyPlugin.id("sign-in"), (self) => {
		const receiver = self.registry(OAuthReturnReceiver);
		self.contribute(CredentialFlows, [signInFlow(() => receiver.value)]);
	});
	thingServer(host, PlayerKind, {
		values: [Stored],
		implement: ({ thing, self, caller }) => {
			const stored = Stored.at(self, thing);
			// The vault is asked at each use: holding the player (to read who signed in) needs none.
			const vault = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(Secrets, {});
			const kept = () => stored.value.value;
			// Seeded as "Spotify" before it was SpotiPi: renamed once, unless a person named it otherwise.
			self.onLive(async (ctx) => {
				const things = await ctx.get(Things, {});
				if ((await things.nameOf({ thing }, ctx)) === "Spotify")
					await things.rename({ thing, name: "SpotiPi" }, ctx);
			});

			const clientIdIn = (ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const { client } = kept();
				if (client === "") throw said(new SpotifyError("Add your Spotify app's Client ID first."));
				return vault(ctx).then((secrets) =>
					withSecret(secrets, { thing, token: client }, (bytes) => String(decode(bytes)), ctx),
				);
			};

			/** Forgets the sign-in: its secret, its access token and who it was. */
			const dropSignIn = async (ctx: Ctx<PiRoamPrincipal>, problem = "") => {
				const { credential } = kept();
				live.delete(thing);
				lastNow.delete(thing);
				await stored.update((now) => ({ ...now, credential: "", user: "", product: "", problem }), ctx);
				if (credential !== "")
					await (await vault(ctx)).remove({ thing, token: credential }, ctx).catch(() => undefined);
			};

			/** A fresh access token: the one in memory, else a refresh (one at a time, whoever asks). */
			const accessToken = async (ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const one = liveOf(thing);
				if (one.access !== undefined && one.access.expiresAt > Date.now()) return one.access.token;
				one.refreshing ??= (async () => {
					const { client, credential } = kept();
					if (client === "") throw new SpotifyError("Connect your Spotify app in SpotiPi first.");
					if (credential === "") throw new SpotifyError("Sign in to Spotify first.");
					const clientId = await clientIdIn(ctx);
					const secrets = await vault(ctx);
					const before = (await withSecret(secrets, { thing, token: credential }, decode, ctx)) as Credential;
					let tokens: Tokens;
					try {
						tokens = await refresh(clientId, before.refreshToken);
					} catch (error) {
						if (error instanceof SpotifyError && error.signIn) {
							await stored.update((now) => ({ ...now, problem: error.message }), ctx);
						}
						throw error;
					}
					if (tokens.refreshToken !== undefined && tokens.refreshToken !== before.refreshToken) {
						const next: Credential = { refreshToken: tokens.refreshToken, scope: tokens.scope || before.scope };
						const bytes = encode(next);
						try {
							await secrets.replace({ thing, token: credential, value: bytes }, ctx);
						} finally {
							bytes.fill(0);
						}
					}
					if (kept().problem !== "") await stored.update((now) => ({ ...now, problem: "" }), ctx);
					one.access = { token: tokens.accessToken, expiresAt: tokens.expiresAt };
					return tokens.accessToken;
				})().finally(() => {
					one.refreshing = undefined;
				});
				return one.refreshing;
			};

			/** One request to Spotify as the Pi's sign-in; a token Spotify ended is refreshed once. */
			const api = async (
				method: "GET" | "PUT" | "POST" | "DELETE",
				path: string,
				options: Parameters<typeof request>[3] = {},
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<unknown> => {
				try {
					try {
						return await request(await accessToken(ctx), method, path, options);
					} catch (error) {
						if (!(error instanceof SpotifyError && error.status === 401)) throw error;
						liveOf(thing).access = undefined;
						return await request(await accessToken(ctx), method, path, options);
					}
				} catch (error) {
					throw said(error);
				}
			};

			/** A command that changes what plays: what plays is read again at the next `now`. */
			const command = async (
				method: "PUT" | "POST" | "DELETE",
				path: string,
				options: Parameters<typeof request>[3],
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				try {
					await api(method, path, options, ctx);
				} finally {
					lastNow.delete(thing);
				}
				return null;
			};

			const isLiked = async (uri: string, ctx: Ctx<PiRoamPrincipal>): Promise<boolean | null> => {
				const known = likedOf.get(uri);
				if (known !== undefined) return known;
				try {
					const answer = await api("GET", "/me/library/contains", { query: { uris: uri } }, ctx);
					const liked = Array.isArray(answer) && answer[0] === true;
					likedOf.set(uri, liked);
					return liked;
				} catch {
					return null;
				}
			};

			const readNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<Playback | null> => {
				const playback = playbackOf(
					await api("GET", "/me/player", { query: { additional_types: "episode" } }, ctx),
				);
				if (playback?.item?.kind === "track") return { ...playback, liked: await isLiked(playback.item.uri, ctx) };
				return playback;
			};

			/** The device to play on when none is active: the first that takes commands. */
			const anyDevice = async (ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> => {
				const devices = devicesOf(await api("GET", "/me/player/devices", {}, ctx));
				return (devices.find((device) => device.active) ?? devices.find((device) => !device.restricted))?.id;
			};

			const account = (): Account => {
				const { client, hint, credential, user, product, problem, sidebar } = kept();
				return {
					status: client === "" ? "noClient" : credential === "" ? "signedOut" : "signedIn",
					clientHint: hint,
					user,
					product,
					problem,
					// Hiding both would leave no way in: the row then shows.
					sidebar: sidebar.mini || sidebar.row ? sidebar : { ...sidebar, row: true },
					callbackPath: OAUTH_CALLBACK_PATH,
				};
			};

			return {
				account: () => self.derive([stored.value], () => account()),

				setClient: async ({ clientId }, ctx) => {
					let id: string;
					try {
						id = clientIdOf(clientId);
					} catch (error) {
						throw said(error);
					}
					const before = kept().client;
					await dropSignIn(ctx);
					const secrets = await vault(ctx);
					const bytes = encode(id);
					let token: string;
					try {
						token = await secrets.put({ thing, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					await stored.update((now) => ({ ...now, client: token, hint: id.slice(-4) }), ctx);
					if (before !== "") await secrets.remove({ thing, token: before }, ctx).catch(() => undefined);
					return null;
				},
				forgetClient: async (ctx) => {
					const before = kept().client;
					const secrets = await vault(ctx);
					await dropSignIn(ctx);
					await stored.update((now) => ({ ...now, client: "", hint: "" }), ctx);
					if (before !== "") await secrets.remove({ thing, token: before }, ctx).catch(() => undefined);
					return null;
				},
				startSignIn: async ({ method }, ctx) => {
					const clientId = await clientIdIn(ctx);
					const signIns = await ctx.get(CredentialSignIns, { person: personOf(caller) });
					// The page's origin is Chord's admission of its link, never the page's input.
					const { admittedOrigin } = ctx;
					return signIns.start(
						{
							flow: FLOW,
							method,
							thing,
							...(admittedOrigin === undefined ? {} : { browserOrigin: admittedOrigin }),
							target: { key: SIGN_IN_TARGET, value: { clientId } },
						},
						ctx,
					);
				},
				signIn: async ({ attempt }, ctx) => {
					const person = personOf(caller);
					const { token, metadata } = await saveSignInCredential(
						{ person, attempt, flow: FLOW, thing, binding: "thing" },
						(credential) => {
							const { refreshToken, scope, accessToken, expiresAt } = credential as Finished;
							const value: Credential = { refreshToken, scope };
							return { value, metadata: { accessToken, expiresAt } };
						},
						ctx,
					);
					const before = kept().credential;
					const secrets = await vault(ctx);
					live.set(thing, { access: { token: metadata.accessToken, expiresAt: metadata.expiresAt } });
					lastNow.delete(thing);
					await stored.update((now) => ({ ...now, credential: token, problem: "" }), ctx);
					if (before !== "" && before !== token)
						await secrets.remove({ thing, token: before }, ctx).catch(() => undefined);
					// Who signed in, and whether they may control playback.
					const me = (await api("GET", "/me", {}, ctx).catch(() => null)) as Record<string, unknown> | null;
					const user = typeof me?.display_name === "string" ? me.display_name.slice(0, 200) : "";
					const product = typeof me?.product === "string" ? me.product.slice(0, 40) : "";
					await stored.update((now) => ({ ...now, user, product }), ctx);
					return null;
				},
				signOut: async (ctx) => {
					await dropSignIn(ctx);
					return null;
				},
				setSidebar: async (change, ctx) => {
					await stored.update((now) => ({ ...now, sidebar: { ...now.sidebar, ...change } }), ctx);
					return null;
				},

				now: async (_args, ctx) => {
					const last = lastNow.get(thing);
					if (last !== undefined && Date.now() - last.at < 1500) return last.value;
					const value = readNow(ctx);
					lastNow.set(thing, { at: Date.now(), value });
					value.catch(() => lastNow.delete(thing));
					return value;
				},
				cover: ({ url }) => cover(url),
				devices: async (_args, ctx) => devicesOf(await api("GET", "/me/player/devices", {}, ctx)),
				upNext: async (_args, ctx) => upNextOf(await api("GET", "/me/player/queue", {}, ctx)),
				search: async ({ text }, ctx): Promise<Found> =>
					foundOf(
						await api(
							"GET",
							"/search",
							{ query: { q: text, type: "track,album,artist,playlist", limit: "10" } },
							ctx,
						),
					),
				playlists: async ({ offset = 0 }, ctx) =>
					pageOf(
						await api("GET", "/me/playlists", { query: { limit: "50", offset: String(offset) } }, ctx),
						collectionOf,
						offset,
					),
				liked: async ({ offset = 0 }, ctx) => {
					const page = pageOf(
						await api("GET", "/me/tracks", { query: { limit: "50", offset: String(offset) } }, ctx),
						itemOf,
						offset,
					);
					for (const item of page.items) likedOf.set(item.uri, true);
					return page;
				},
				tracksOf: async ({ uri, offset = 0 }, ctx) => {
					let parts: ReturnType<typeof partsOf>;
					try {
						parts = partsOf(uri);
					} catch (error) {
						throw said(error);
					}
					const { kind, id } = parts;
					if (kind === "playlist") {
						const query = { limit: "50", offset: String(offset), additional_types: "track,episode" };
						return pageOf(await api("GET", `/playlists/${id}/items`, { query }, ctx), itemOf, offset);
					}
					if (kind === "album") {
						// An album's tracks carry no album: its name and cover come from the album.
						const album = (await api("GET", `/albums/${id}`, {}, ctx)) as Record<string, unknown>;
						const tracks =
							offset === 0
								? album.tracks
								: await api(
										"GET",
										`/albums/${id}/tracks`,
										{ query: { limit: "50", offset: String(offset) } },
										ctx,
									);
						const { image = "", name = "" } = collectionOf(album) ?? {};
						return pageOf(
							tracks,
							(entry) => {
								const item = itemOf(entry);
								return item === null ? null : { ...item, album: name, albumUri: `spotify:album:${id}`, image };
							},
							offset,
						);
					}
					throw said(new SpotifyError("Only an album or a playlist has tracks to list."));
				},

				play: async ({ uri, context, list, device }, ctx) => {
					let body: Record<string, unknown> | undefined;
					try {
						if (list !== undefined && list.length > 0) {
							const uris = list.map(uriOf);
							const at = uri === undefined ? -1 : uris.indexOf(uriOf(uri));
							body = { uris, ...(at > 0 ? { offset: { position: at } } : {}) };
						} else if (context !== undefined) {
							const contextUri = uriOf(context);
							// An artist plays from its top tracks: no offset.
							const from =
								uri !== undefined && !contextUri.startsWith("spotify:artist:")
									? { offset: { uri: uriOf(uri) } }
									: {};
							body = { context_uri: contextUri, ...from };
						} else if (uri !== undefined) {
							const one = uriOf(uri);
							body = /^spotify:(track|episode):/.test(one) ? { uris: [one] } : { context_uri: one };
						}
					} catch (error) {
						throw said(error);
					}
					const on = (id: string | undefined) => ({
						query: { device_id: id },
						...(body === undefined ? {} : { body }),
					});
					try {
						return await command("PUT", "/me/player/play", on(device), ctx);
					} catch (error) {
						// No device active: the first that takes commands, unless one was named.
						if (device !== undefined || !String((error as Error).message).startsWith("No device is playing"))
							throw error;
						const any = await anyDevice(ctx);
						if (any === undefined) throw error;
						return command("PUT", "/me/player/play", on(any), ctx);
					}
				},
				pause: (ctx) => command("PUT", "/me/player/pause", {}, ctx),
				next: (ctx) => command("POST", "/me/player/next", {}, ctx),
				previous: (ctx) => command("POST", "/me/player/previous", {}, ctx),
				seek: ({ ms }, ctx) => command("PUT", "/me/player/seek", { query: { position_ms: String(ms) } }, ctx),
				volume: ({ percent }, ctx) =>
					command("PUT", "/me/player/volume", { query: { volume_percent: String(percent) } }, ctx),
				shuffle: ({ on }, ctx) => command("PUT", "/me/player/shuffle", { query: { state: String(on) } }, ctx),
				repeat: ({ mode }, ctx) => command("PUT", "/me/player/repeat", { query: { state: mode } }, ctx),
				addToQueue: async ({ uri }, ctx) => {
					let one: string;
					try {
						one = uriOf(uri);
					} catch (error) {
						throw said(error);
					}
					return command("POST", "/me/player/queue", { query: { uri: one } }, ctx);
				},
				transfer: ({ device, play }, ctx) =>
					command(
						"PUT",
						"/me/player",
						{ body: { device_ids: [device], ...(play === undefined ? {} : { play }) } },
						ctx,
					),
				like: async ({ uri, liked }, ctx) => {
					let one: string;
					try {
						one = uriOf(uri);
					} catch (error) {
						throw said(error);
					}
					await command(liked ? "PUT" : "DELETE", "/me/library", { query: { uris: one } }, ctx);
					likedOf.set(one, liked);
					return null;
				},
			};
		},
		deleted: async (thing) => {
			live.delete(thing);
			lastNow.delete(thing);
		},
	});
});

/** What the sign-in step says, the paste beside it. */
const INSTRUCTIONS = "Sign in on Spotify's page. If your browser then shows a page that can't load, copy its address.";
const PASTE = "Paste the address your browser ended on.";

/** A refusal of the flow's own, in words for the person. */
class Refusal extends Error {}

/**
 * The player's sign-in flow: Spotify's authorization code with PKCE, for the person's own app (its Client ID, the
 * player's `startSignIn` hands it over as the target). The browser comes back to Auth's callback on the page's origin;
 * a browser that can't (another device) pastes the address it ended on.
 */
function signInFlow(returns: () => OAuthReturnHandler | undefined): CredentialFlow {
	return {
		flow: FLOW,
		failures: "own",
		methods: [{ method: OAUTH, label: messages.message("signInBrowser"), browser: true }],
		run: async (interaction, { thing, browserOrigin, target }) => {
			const clientId = (target as { readonly clientId?: unknown } | undefined)?.clientId;
			if (thing === null || typeof clientId !== "string") throw new Refusal("Sign in from SpotiPi in Pi's sidebar.");
			if (browserOrigin === undefined) throw new Refusal("Sign in from Pi's page in a browser.");
			const handler = returns();
			if (handler === undefined) throw new Refusal("Pi's sign-in return isn't ready. Try again in a moment.");
			const redirectUrl = redirectUrlOf(browserOrigin, OAUTH_CALLBACK_PATH);
			const { verifier, challenge, state } = pkce();
			const browser = handler.expect({ state, redirectUrl }, interaction.signal);
			const answered = new AbortController();
			try {
				interaction.notify({
					type: "auth_url",
					url: authorizeUrl(clientId, redirectUrl, challenge, state),
					instructions: INSTRUCTIONS,
				});
				const pasted = interaction
					.prompt({
						type: "manual_code",
						message: PASTE,
						placeholder: redirectUrl,
						signal: AbortSignal.any([interaction.signal, answered.signal]),
					})
					.then((url) => {
						const at = URL.parse(url.trim());
						if (
							at === null ||
							at.searchParams.get("state") !== state ||
							handler.receive({ origin: at.origin, path: at.pathname, query: at.searchParams }) === "invalid"
						) {
							throw new Refusal("Paste the whole address your browser ended on this time.");
						}
						return browser.response;
					});
				const response = await awaitWithContext(
					Promise.race([browser.response, pasted]),
					withAbortSignal(interaction.signal, BACKGROUND_CONTEXT),
				);
				if (interaction.signal.aborted) throw new Refusal("The sign-in was cancelled.");
				if (response === null) throw new Refusal("Spotify didn't let Pi sign in. Try again.");
				interaction.notify({ type: "progress", message: "Finishing signing in…" });
				let tokens: Tokens;
				try {
					tokens = await exchange(
						{ clientId, code: response.code, verifier, redirectUrl },
						fetch,
						interaction.signal,
					);
				} catch (error) {
					throw error instanceof SpotifyError
						? new Refusal(error.message)
						: new Refusal("Pi couldn't finish signing in.");
				}
				if (tokens.refreshToken === undefined) throw new Refusal("Spotify answered no refresh token. Try again.");
				const finished: Finished = {
					refreshToken: tokens.refreshToken,
					scope: tokens.scope,
					accessToken: tokens.accessToken,
					expiresAt: tokens.expiresAt,
				};
				return finished as unknown as JsonValue;
			} finally {
				browser.close();
				answered.abort();
			}
		},
	};
}
