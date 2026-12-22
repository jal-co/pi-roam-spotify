// Spotify's answers made into the contract's shapes, the sign-in's addresses, and refusals in the person's words.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
	authorizeUrl,
	clientIdOf,
	collectionOf,
	devicesOf,
	exchange,
	foundOf,
	itemOf,
	pageOf,
	pkce,
	playbackOf,
	redirectUrlOf,
	refusal,
	request,
	SpotifyError,
	upNextOf,
	uriOf,
} from "../spotify.ts";

const track = (id: string, extra: Record<string, unknown> = {}) => ({
	type: "track",
	uri: `spotify:track:${id}`,
	name: `Song ${id}`,
	duration_ms: 180_000,
	explicit: false,
	artists: [{ name: "Ann" }, { name: "Bo" }],
	album: {
		name: "Record",
		uri: "spotify:album:a1",
		images: [
			{ url: "https://i.scdn.co/big", width: 640 },
			{ url: "https://i.scdn.co/mid", width: 300 },
			{ url: "https://i.scdn.co/small", width: 64 },
		],
	},
	...extra,
});

describe("the sign-in", () => {
	it("takes a Client ID of 32 hex characters only", () => {
		assert.equal(clientIdOf("  0123456789abcdef0123456789ABCDEF \n"), "0123456789abcdef0123456789ABCDEF");
		assert.throws(() => clientIdOf("not-an-id"), SpotifyError);
	});

	it("comes back to 127.0.0.1, never localhost, on the page's port", () => {
		assert.equal(
			redirectUrlOf("http://localhost:8799", "/x/pi.auth/callback"),
			"http://127.0.0.1:8799/x/pi.auth/callback",
		);
		assert.equal(
			redirectUrlOf("https://pi.example.test", "/x/pi.auth/callback"),
			"https://pi.example.test/x/pi.auth/callback",
		);
	});

	it("sends a PKCE challenge the verifier answers, and the scopes it needs", () => {
		const { verifier, challenge, state } = pkce();
		assert.equal(createHash("sha256").update(verifier).digest("base64url"), challenge);
		const url = new URL(authorizeUrl("c".repeat(32), "http://127.0.0.1:1/cb", challenge, state));
		assert.equal(url.origin, "https://accounts.spotify.com");
		assert.equal(url.searchParams.get("code_challenge_method"), "S256");
		assert.equal(url.searchParams.get("state"), state);
		assert.match(url.searchParams.get("scope") ?? "", /user-modify-playback-state/);
		assert.equal(url.searchParams.has("client_secret"), false);
	});

	it("trades the code with the verifier and reads the tokens", async () => {
		let sent: URLSearchParams | undefined;
		const fake = (async (_url: unknown, init: RequestInit) => {
			sent = new URLSearchParams(String(init.body));
			return Response.json({ access_token: "at", refresh_token: "rt", expires_in: 3600, scope: "a b" });
		}) as typeof fetch;
		const tokens = await exchange(
			{ clientId: "id", code: "c", verifier: "v", redirectUrl: "http://127.0.0.1:1/cb" },
			fake,
		);
		assert.equal(sent?.get("code_verifier"), "v");
		assert.equal(sent?.get("grant_type"), "authorization_code");
		assert.equal(tokens.refreshToken, "rt");
		assert.ok(tokens.expiresAt > Date.now() + 3_000_000);
	});

	it("reads a refused grant as a sign-in to make again, without Spotify's words", async () => {
		const fake = (async () =>
			Response.json(
				{ error: "invalid_grant", error_description: "secret detail" },
				{ status: 400 },
			)) as typeof fetch;
		await assert.rejects(
			exchange({ clientId: "id", code: "c", verifier: "v", redirectUrl: "http://127.0.0.1:1/cb" }, fake),
			(error: SpotifyError) => error.signIn && !error.message.includes("secret detail"),
		);
	});
});

describe("Spotify's answers", () => {
	it("makes a track an item, its artists joined and its cover the 300 px one", () => {
		assert.deepEqual(itemOf(track("t1")), {
			uri: "spotify:track:t1",
			kind: "track",
			name: "Song t1",
			by: "Ann, Bo",
			album: "Record",
			albumUri: "spotify:album:a1",
			image: "https://i.scdn.co/mid",
			durationMs: 180_000,
			explicit: false,
		});
		assert.equal(itemOf({ type: "track", uri: "spotify:local:x" }), null);
		assert.equal(itemOf(null), null);
	});

	it("reads the playback state, and nothing for an empty answer", () => {
		const playback = playbackOf(
			{
				is_playing: true,
				progress_ms: 1000,
				shuffle_state: true,
				repeat_state: "track",
				item: track("t1"),
				device: {
					id: "d1",
					name: "Mac",
					type: "Computer",
					is_active: true,
					volume_percent: 55.4,
					supports_volume: true,
				},
				context: { uri: "spotify:album:a1", type: "album" },
			},
			42,
		);
		assert.equal(playback?.playing, true);
		assert.equal(playback?.repeat, "track");
		assert.equal(playback?.device?.volume, 55);
		assert.equal(playback?.at, 42);
		assert.equal(playbackOf(null), null);
	});

	it("drops devices without an id and lists the rest", () => {
		const devices = devicesOf({
			devices: [
				{ id: "", name: "x" },
				{ id: "d2", name: "Phone", type: "Smartphone" },
			],
		});
		assert.deepEqual(
			devices.map((device) => device.id),
			["d2"],
		);
		assert.equal(devices[0]?.volume, null);
	});

	it("reads search results by type, a playlist's owner as its maker", () => {
		const found = foundOf({
			tracks: { items: [track("t1"), null] },
			playlists: {
				items: [
					{
						type: "playlist",
						uri: "spotify:playlist:p1",
						name: "Mix",
						owner: { display_name: "Cy" },
						items: { total: 12 },
					},
				],
			},
		});
		assert.equal(found.tracks.length, 1);
		assert.equal(found.albums.length, 0);
		assert.equal(found.playlists[0]?.by, "Cy");
		assert.equal(found.playlists[0]?.count, 12);
	});

	it("unwraps saved tracks and playlist items, and says where the next page starts", () => {
		const page = pageOf(
			{ items: [{ track: track("t1") }, { item: track("t2") }], total: 5, next: "https://…" },
			itemOf,
			0,
		);
		assert.deepEqual(
			page.items.map((item) => item.uri),
			["spotify:track:t1", "spotify:track:t2"],
		);
		assert.equal(page.next, 2);
		assert.equal(pageOf({ items: [track("t3")], total: 3, next: null }, itemOf, 2).next, null);
	});

	it("reads the queue", () => {
		const queue = upNextOf({ currently_playing: track("t1"), queue: [track("t2"), { type: "ad" }] });
		assert.equal(queue.current?.uri, "spotify:track:t1");
		assert.equal(queue.next.length, 1);
	});

	it("reads an artist with a round face and no maker", () => {
		assert.equal(collectionOf({ type: "artist", uri: "spotify:artist:r1", name: "Ann", images: [] })?.by, "");
		assert.equal(collectionOf({ type: "user", uri: "spotify:user:u" }), null);
	});
});

describe("uris", () => {
	it("takes uris and open.spotify.com links", () => {
		assert.equal(uriOf("spotify:track:abc123"), "spotify:track:abc123");
		assert.equal(uriOf("https://open.spotify.com/intl-de/track/abc123?si=x"), "spotify:track:abc123");
		assert.equal(uriOf("https://open.spotify.com/playlist/p1"), "spotify:playlist:p1");
		assert.throws(() => uriOf("https://example.com/track/abc"), SpotifyError);
		assert.throws(() => uriOf("spotify:track:../../me"), SpotifyError);
	});
});

describe("refusals", () => {
	it("says what to do, by status and reason", () => {
		assert.match(refusal(403, { error: { reason: "PREMIUM_REQUIRED" } }).message, /Premium/);
		assert.match(refusal(404, { error: { reason: "NO_ACTIVE_DEVICE" } }).message, /^No device is playing/);
		assert.match(refusal(429, null, "7").message, /7 s/);
		assert.equal(refusal(401, null).signIn, true);
	});

	it("sends the bearer and reads an empty answer as null", async () => {
		let auth = "";
		const fake = (async (_url: unknown, init: RequestInit) => {
			auth = String((init.headers as Record<string, string>).Authorization);
			return new Response(null, { status: 204 });
		}) as typeof fetch;
		assert.equal(await request("tok", "PUT", "/me/player/pause", {}, fake), null);
		assert.equal(auth, "Bearer tok");
	});
});
