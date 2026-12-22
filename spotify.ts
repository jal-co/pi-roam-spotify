// Spotify's Web API, as the player's server code calls it: the sign-in (PKCE, no client secret), each request with a
// fresh access token, and Spotify's answers made into the contract's shapes. Server only: nothing here reaches a page or
// an agent but what the shapes keep. Spotify's own words stay out of errors: a refusal says what to do, by its status
// and Spotify's reason code only.

import { createHash, randomBytes } from "node:crypto";
import type { Collection, Device, Found, Item, Playback, Repeat, UpNext } from "./contract.ts";

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";

/** What the player asks of the person's account: playback, the queue, playlists and liked songs. */
export const SCOPES = [
	"user-read-playback-state",
	"user-modify-playback-state",
	"user-read-currently-playing",
	"user-read-private",
	"playlist-read-private",
	"playlist-read-collaborative",
	"user-library-read",
	"user-library-modify",
].join(" ");

/** A refusal in words for the person; `signIn`: the sign-in no longer works, so ask for a new one. */
export class SpotifyError extends Error {
	readonly status: number;
	readonly signIn: boolean;
	constructor(message: string, status = 0, signIn = false) {
		super(message);
		this.status = status;
		this.signIn = signIn;
	}
}

/** A Client ID as Spotify's dashboard shows it: 32 hexadecimal characters. */
export function clientIdOf(text: string): string {
	const id = text.trim();
	if (!/^[0-9a-f]{32}$/i.test(id)) {
		throw new SpotifyError("A Client ID is the 32 letters and digits under your app's name on Spotify's dashboard.");
	}
	return id;
}

/**
 * The address Spotify sends the browser back to: Auth's callback on the page's own origin, `localhost` written as
 * `127.0.0.1` (Spotify takes a loopback address only as an IP).
 */
export function redirectUrlOf(origin: string, path: string): string {
	const url = new URL(path, origin);
	if (url.hostname === "localhost") url.hostname = "127.0.0.1";
	return url.href;
}

/** A sign-in's secret and its challenge, and its state. */
export function pkce(): { readonly verifier: string; readonly challenge: string; readonly state: string } {
	const verifier = randomBytes(48).toString("base64url");
	const challenge = createHash("sha256").update(verifier).digest("base64url");
	return { verifier, challenge, state: randomBytes(16).toString("base64url") };
}

/** Spotify's sign-in page for `clientId`, coming back to `redirectUrl`. */
export function authorizeUrl(clientId: string, redirectUrl: string, challenge: string, state: string): string {
	const url = new URL("/authorize", ACCOUNTS);
	url.search = new URLSearchParams({
		client_id: clientId,
		response_type: "code",
		redirect_uri: redirectUrl,
		code_challenge_method: "S256",
		code_challenge: challenge,
		scope: SCOPES,
		state,
	}).toString();
	return url.href;
}

/** What Spotify's token endpoint answers. */
export type Tokens = {
	readonly accessToken: string;
	readonly expiresAt: number;
	/** The refresh token: Spotify may answer a new one at a refresh, else the old one stands. */
	readonly refreshToken: string | undefined;
	readonly scope: string;
};

type Fetch = typeof fetch;

/** Asks the token endpoint; a refused grant reads as a sign-in that no longer works. */
async function token(body: Record<string, string>, fetcher: Fetch, signal?: AbortSignal): Promise<Tokens> {
	const response = await fetcher(new URL("/api/token", ACCOUNTS), {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(body).toString(),
		...(signal === undefined ? {} : { signal }),
	}).catch(() => {
		throw new SpotifyError("Pi couldn't reach Spotify. Check the connection and try again.");
	});
	const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
	if (!response.ok) {
		const code = typeof json.error === "string" ? json.error : "";
		if (code === "invalid_grant") {
			throw new SpotifyError("Spotify ended this sign-in. Sign in again.", response.status, true);
		}
		if (code === "invalid_client") {
			throw new SpotifyError(
				"Spotify doesn't know this Client ID. Check it on the dashboard.",
				response.status,
				true,
			);
		}
		throw new SpotifyError(`Spotify refused to sign in${code ? ` (${code.slice(0, 40)})` : ""}.`, response.status);
	}
	const accessToken = typeof json.access_token === "string" ? json.access_token : "";
	if (accessToken === "") throw new SpotifyError("Spotify answered no access token.");
	const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 3600;
	return {
		accessToken,
		// A minute early: a request never goes out with a token about to end.
		expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
		refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : undefined,
		scope: typeof json.scope === "string" ? json.scope : "",
	};
}

/** Trades the sign-in's code for tokens. */
export function exchange(
	args: { readonly clientId: string; readonly code: string; readonly verifier: string; readonly redirectUrl: string },
	fetcher: Fetch = fetch,
	signal?: AbortSignal,
): Promise<Tokens> {
	return token(
		{
			grant_type: "authorization_code",
			code: args.code,
			redirect_uri: args.redirectUrl,
			client_id: args.clientId,
			code_verifier: args.verifier,
		},
		fetcher,
		signal,
	);
}

/** A new access token for the refresh token. */
export function refresh(clientId: string, refreshToken: string, fetcher: Fetch = fetch): Promise<Tokens> {
	return token({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId }, fetcher);
}

/** One request to the Web API with `accessToken`: its JSON, or null for an empty answer. */
export async function request(
	accessToken: string,
	method: "GET" | "PUT" | "POST" | "DELETE",
	path: string,
	options: { readonly query?: Record<string, string | undefined>; readonly body?: unknown } = {},
	fetcher: Fetch = fetch,
): Promise<unknown> {
	const url = new URL(`${API}${path}`);
	for (const [key, value] of Object.entries(options.query ?? {}))
		if (value !== undefined) url.searchParams.set(key, value);
	const response = await fetcher(url, {
		method,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
		},
		...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
	}).catch(() => {
		throw new SpotifyError("Pi couldn't reach Spotify. Check the connection and try again.");
	});
	const text = await response.text().catch(() => "");
	let json: unknown = null;
	try {
		json = text === "" ? null : JSON.parse(text);
	} catch {
		// Some commands answer plain text (a snapshot id): nothing the player reads.
		json = null;
	}
	if (!response.ok) throw refusal(response.status, json, response.headers.get("Retry-After"));
	return json;
}

/** A failed request in words for the person, by its status and Spotify's reason code. */
export function refusal(status: number, json: unknown, retryAfter: string | null = null): SpotifyError {
	const error = (json as { error?: { reason?: unknown } } | null)?.error;
	const reason = typeof error?.reason === "string" ? error.reason : "";
	if (status === 401) return new SpotifyError("Spotify ended this sign-in. Sign in again.", status, true);
	if (status === 403 && reason === "PREMIUM_REQUIRED") {
		return new SpotifyError("Changing what plays needs Spotify Premium.", status);
	}
	if (status === 403 && reason === "") {
		return new SpotifyError(
			"Spotify refused. If you aren't the app's owner, ask them to add your account under User Management on the dashboard.",
			status,
		);
	}
	if (status === 403)
		return new SpotifyError(`Spotify can't do that now (${reason.toLowerCase().slice(0, 40)}).`, status);
	if (status === 404 && reason === "NO_ACTIVE_DEVICE") {
		return new SpotifyError("No device is playing. Open Spotify on one, or pick one under Devices.", status);
	}
	if (status === 404) return new SpotifyError("Spotify couldn't find that.", status);
	if (status === 429) {
		const seconds = Number(retryAfter);
		return new SpotifyError(
			Number.isFinite(seconds) && seconds > 0
				? `Spotify asked Pi to slow down. Try again in ${Math.ceil(seconds)} s.`
				: "Spotify asked Pi to slow down. Try again in a moment.",
			status,
		);
	}
	return new SpotifyError(`Spotify couldn't do that (${status}). Try again.`, status);
}

/** A uri from a uri or an open.spotify.com link: `spotify:<type>:<id>`. */
export function uriOf(text: string): string {
	const trimmed = text.trim();
	if (/^spotify:(track|episode|album|artist|playlist|show):[A-Za-z0-9]+$/.test(trimmed)) return trimmed;
	const link = URL.parse(trimmed);
	if (link !== null && link.hostname === "open.spotify.com") {
		const parts = link.pathname.split("/").filter((part) => part !== "" && !part.startsWith("intl-"));
		const [type, id] = parts;
		if (type !== undefined && id !== undefined && /^(track|episode|album|artist|playlist|show)$/.test(type)) {
			if (/^[A-Za-z0-9]+$/.test(id)) return `spotify:${type}:${id}`;
		}
	}
	throw new SpotifyError("That isn't a Spotify uri or an open.spotify.com link.");
}

/** The kind and id of uri `uri`. */
export function partsOf(uri: string): { readonly kind: string; readonly id: string } {
	const [, kind = "", id = ""] = uriOf(uri).split(":");
	return { kind, id };
}

// Spotify's objects, loosely: only what is read, each part checked as it is read.
type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 500): string => (typeof value === "string" ? value.slice(0, max) : "");
const count = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const names = (value: unknown): string =>
	list(value)
		.map((each) => (isJson(each) ? text(each.name, 200) : ""))
		.filter((name) => name !== "")
		.join(", ")
		.slice(0, 500);

/** The smallest image at least 64 pixels wide, else the first. */
function imageOf(value: unknown): string {
	const images = list(value).filter(isJson);
	const sized = images.filter((image) => count(image.width) >= 64).sort((a, b) => count(a.width) - count(b.width));
	const fit = sized.find((image) => count(image.width) >= 300) ?? sized.at(-1) ?? images[0];
	const url = text(fit?.url);
	return url.startsWith("https://") ? url : "";
}

/** A track or an episode; null for anything else (a local file without a uri, a removed item). */
export function itemOf(value: unknown): Item | null {
	if (!isJson(value)) return null;
	const uri = text(value.uri, 200);
	if (value.type === "track" && uri.startsWith("spotify:track:")) {
		const album = isJson(value.album) ? value.album : {};
		return {
			uri,
			kind: "track",
			name: text(value.name),
			by: names(value.artists),
			album: text(album.name),
			albumUri: text(album.uri, 200),
			image: imageOf(album.images),
			durationMs: count(value.duration_ms),
			explicit: value.explicit === true,
		};
	}
	if (value.type === "episode" && uri.startsWith("spotify:episode:")) {
		const show = isJson(value.show) ? value.show : {};
		return {
			uri,
			kind: "episode",
			name: text(value.name),
			by: text(show.name),
			album: text(show.name),
			albumUri: text(show.uri, 200),
			image: imageOf(value.images) || imageOf(show.images),
			durationMs: count(value.duration_ms),
			explicit: value.explicit === true,
		};
	}
	return null;
}

/** An album, an artist, a playlist or a show; null for anything else. */
export function collectionOf(value: unknown): Collection | null {
	if (!isJson(value)) return null;
	const uri = text(value.uri, 200);
	const kind = value.type;
	if (kind !== "album" && kind !== "artist" && kind !== "playlist" && kind !== "show") return null;
	if (!uri.startsWith(`spotify:${kind}:`)) return null;
	const owner = isJson(value.owner) ? text(value.owner.display_name, 200) : "";
	const by =
		kind === "album"
			? names(value.artists)
			: kind === "playlist"
				? owner
				: kind === "show"
					? text(value.publisher)
					: "";
	// A playlist's items (Feb 2026, `items`), or its older `tracks`; an album's tracks.
	const tracks = isJson(value.items) ? value.items : isJson(value.tracks) ? value.tracks : {};
	return {
		uri,
		kind,
		name: text(value.name),
		by,
		image: imageOf(value.images),
		count: count(kind === "album" ? value.total_tracks : tracks.total),
	};
}

export function deviceOf(value: unknown): Device | null {
	if (!isJson(value)) return null;
	const id = text(value.id, 200);
	if (id === "") return null;
	const volume = value.volume_percent;
	return {
		id,
		name: text(value.name, 200) || "Device",
		type: text(value.type, 40),
		active: value.is_active === true,
		volume: typeof volume === "number" ? Math.max(0, Math.min(100, Math.round(volume))) : null,
		supportsVolume: value.supports_volume === true,
		restricted: value.is_restricted === true,
	};
}

export function devicesOf(value: unknown): Device[] {
	return list(isJson(value) ? value.devices : [])
		.map(deviceOf)
		.filter((device) => device !== null)
		.slice(0, 50);
}

const REPEATS: readonly Repeat[] = ["off", "context", "track"];

/** The playback state; null when Spotify answered nothing (no device has played for a while). */
export function playbackOf(value: unknown, now = Date.now()): Playback | null {
	if (!isJson(value)) return null;
	const context = isJson(value.context) ? value.context : null;
	const repeat = REPEATS.find((each) => each === value.repeat_state) ?? "off";
	return {
		playing: value.is_playing === true,
		item: itemOf(value.item),
		progressMs: count(value.progress_ms),
		at: now,
		shuffle: value.shuffle_state === true,
		repeat,
		device: deviceOf(value.device),
		context: context === null ? null : { uri: text(context.uri, 200), kind: text(context.type, 40) },
		liked: null,
	};
}

export function upNextOf(value: unknown): UpNext {
	const json = isJson(value) ? value : {};
	return {
		current: itemOf(json.currently_playing),
		next: list(json.queue)
			.map(itemOf)
			.filter((item) => item !== null)
			.slice(0, 50),
	};
}

export function foundOf(value: unknown): Found {
	const json = isJson(value) ? value : {};
	const of = (key: string) => list(isJson(json[key]) ? (json[key] as Json).items : []);
	return {
		tracks: of("tracks")
			.map(itemOf)
			.filter((item) => item !== null)
			.slice(0, 10),
		albums: of("albums")
			.map(collectionOf)
			.filter((each) => each !== null)
			.slice(0, 10),
		artists: of("artists")
			.map(collectionOf)
			.filter((each) => each !== null)
			.slice(0, 10),
		playlists: of("playlists")
			.map(collectionOf)
			.filter((each) => each !== null)
			.slice(0, 10),
	};
}

/** A page of Spotify's paging object, each entry read by `read` (a wrapper's `track` or `item` unwrapped). */
export function pageOf<T>(value: unknown, read: (entry: unknown) => T | null, offset: number) {
	const json = isJson(value) ? value : {};
	const entries = list(json.items);
	const items = entries
		.map((entry) => {
			// Saved tracks and playlist items wrap the track: `{ added_at, track }`, or `{ item }` since Feb 2026.
			if (isJson(entry) && (isJson(entry.track) || isJson(entry.item)) && entry.type === undefined) {
				return read(isJson(entry.item) ? entry.item : entry.track);
			}
			return read(entry);
		})
		.filter((item) => item !== null)
		.slice(0, 50);
	const total = count(json.total);
	const after = offset + entries.length;
	return { items, total, next: json.next !== null && json.next !== undefined && after < total ? after : null };
}
