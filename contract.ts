// Spotify's contract. Data only: every facet imports it.
//
// `PlayerKind`: one per Pi, seeded at Global. It holds the Pi's sign-in to Spotify: the person's own app (its Client
// ID, which they make at Spotify's developer dashboard) and the sign-in's refresh token, both in Pi's vault (`pi.secrets`),
// never on the page, in a tool's answer or a log. Playback, search and the library are read from Spotify at each call.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { spotifyPlugin } from "./plugin.ts";

/** The player's one view: the coding app hosts it in its main area, its sidebar beside it. */
export const PlayerView = spotifyPlugin.view("player");

/** Where the sign-in stands: no app's Client ID yet, an app but no sign-in, or signed in. */
export const Status = oneOf("noClient", "signedOut", "signedIn");
export type Status = Static<typeof Status>;

/**
 * How the coding app's sidebar shows SpotiPi: the mini player (`mini`) and its parts, SpotiPi's row (`row`; with the
 * row hidden, the mini player's title opens the page), and where they sit (`place`: above the pins, or below the
 * places).
 */
export const Sidebar = obj({
	mini: bool(),
	row: bool(),
	place: oneOf("top", "bottom"),
	cover: bool(),
	progress: bool(),
	controls: bool(),
	mark: bool(),
});
export type Sidebar = Static<typeof Sidebar>;
/** A new player's sidebar: the mini player alone, with everything in it, below the places. */
export const SIDEBAR: Sidebar = {
	mini: true,
	row: false,
	place: "bottom",
	cover: true,
	progress: true,
	controls: true,
	mark: true,
};

/** The sign-in as anyone who may read the player sees it: no secret, no token, only a hint of the Client ID. */
export const Account = obj({
	status: Status,
	/** The Client ID's last four characters, to tell apps apart; "" without one. */
	clientHint: str({ max: 8 }),
	/** The Spotify account's display name; "" signed out. */
	user: str({ max: 200 }),
	/** `premium`, `free` or "" (unknown): playback control needs Premium. */
	product: str({ max: 40 }),
	/** What last went wrong with the sign-in, in plain words ("" none): a refused refresh asks to sign in again. */
	problem: str({ max: 500 }),
	/** How the coding app's sidebar shows SpotiPi. */
	sidebar: Sidebar,
	/** The path the browser comes back to after Spotify's sign-in, on Pi's own address (Auth's callback). */
	callbackPath: str({ max: 200 }),
});
export type Account = Static<typeof Account>;

/** A track or a podcast episode. */
export const Item = obj({
	uri: str({ max: 200 }),
	kind: oneOf("track", "episode"),
	name: str({ max: 500 }),
	/** The artists, or the show, joined with commas. */
	by: str({ max: 500 }),
	/** The album, or the show. */
	album: str({ max: 500 }),
	/** The album's uri, to open it. */
	albumUri: str({ max: 200 }),
	image: str({ max: 500 }),
	durationMs: int({ min: 0 }),
	explicit: bool(),
});
export type Item = Static<typeof Item>;

/** An album, an artist or a playlist: something that plays as a whole. */
export const Collection = obj({
	uri: str({ max: 200 }),
	kind: oneOf("album", "artist", "playlist", "show"),
	name: str({ max: 500 }),
	/** The artists, the owner, the publisher; "" for an artist. */
	by: str({ max: 500 }),
	image: str({ max: 500 }),
	/** How many tracks, where Spotify says; 0 otherwise. */
	count: int({ min: 0 }),
});
export type Collection = Static<typeof Collection>;

/** A Spotify Connect device. */
export const Device = obj({
	id: str({ max: 200 }),
	name: str({ max: 200 }),
	/** Spotify's type: Computer, Smartphone, Speaker, TV, … */
	type: str({ max: 40 }),
	active: bool(),
	/** 0 to 100; null where it has none. */
	volume: union([int({ min: 0, max: 100 }), nul()]),
	supportsVolume: bool(),
	/** A restricted device takes no commands from the Web API. */
	restricted: bool(),
});
export type Device = Static<typeof Device>;

export const Repeat = oneOf("off", "context", "track");
export type Repeat = Static<typeof Repeat>;

/** What plays now, as Spotify said at `at` (ms since the epoch): progress moves on from there while `playing`. */
export const Playback = obj({
	playing: bool(),
	item: union([Item, nul()]),
	progressMs: int({ min: 0 }),
	at: int({ min: 0 }),
	shuffle: bool(),
	repeat: Repeat,
	device: union([Device, nul()]),
	/** The album, playlist or artist it plays from; null for a single track or none. */
	context: union([obj({ uri: str({ max: 200 }), kind: str({ max: 40 }) }), nul()]),
	/** Whether the current item is in the person's liked songs; null unknown. */
	liked: union([bool(), nul()]),
});
export type Playback = Static<typeof Playback>;

/** What plays next. */
export const UpNext = obj({ current: union([Item, nul()]), next: arr(Item, { max: 50 }) });
export type UpNext = Static<typeof UpNext>;

/** What a search found, ten at most of each. */
export const Found = obj({
	tracks: arr(Item, { max: 10 }),
	albums: arr(Collection, { max: 10 }),
	artists: arr(Collection, { max: 10 }),
	playlists: arr(Collection, { max: 10 }),
});
export type Found = Static<typeof Found>;

/** One page of a list: its items, how many there are in all, and the offset the next page starts at (null: none). */
export const ItemsPage = obj({ items: arr(Item, { max: 50 }), total: int({ min: 0 }), next: union([int(), nul()]) });
export type ItemsPage = Static<typeof ItemsPage>;
export const CollectionsPage = obj({
	items: arr(Collection, { max: 50 }),
	total: int({ min: 0 }),
	next: union([int(), nul()]),
});
export type CollectionsPage = Static<typeof CollectionsPage>;

/** A Spotify uri (`spotify:track:…`, `spotify:album:…`) or its open.spotify.com link. */
export const Uri = str({ min: 1, max: 300 });
const Offset = opt(int({ min: 0, max: 100_000 }));

export const PlayerKind = spotifyPlugin.thing("player", {
	version: 1,
	state: { account: Account },
	methods: {
		/** Keeps the Client ID of the person's Spotify app in the vault; signs out of the one before. */
		setClient: method(obj({ clientId: str({ min: 1, max: 100 }) })),
		/** Forgets the app and the sign-in. */
		forgetClient: method(),
		/** Starts the caller's sign-in to Spotify with the kept app (`method`: Auth's, `oauth`). */
		startSignIn: method(obj({ method: str({ min: 1, max: 100 }) }), AttemptId),
		/** Keeps the caller's finished sign-in `attempt`. */
		signIn: method(obj({ attempt: AttemptId })),
		signOut: method(),
		/** Changes how the sidebar shows SpotiPi: the parts given, the rest as they are. */
		setSidebar: method(
			obj({
				mini: opt(bool()),
				row: opt(bool()),
				place: opt(oneOf("top", "bottom")),
				cover: opt(bool()),
				progress: opt(bool()),
				controls: opt(bool()),
				mark: opt(bool()),
			}),
		),

		/** What plays now; null when nothing does on any device. */
		now: method(obj({}), union([Playback, nul()])),
		devices: method(obj({}), arr(Device, { max: 50 })),
		upNext: method(obj({}), UpNext),
		search: method(obj({ text: str({ min: 1, max: 200 }) }), Found),
		playlists: method(obj({ offset: Offset }), CollectionsPage),
		liked: method(obj({ offset: Offset }), ItemsPage),
		/**
		 * A Spotify image (`url`, of Spotify's image hosts only) as a `data:` URL: the page takes images from Pi alone.
		 */
		cover: method(obj({ url: str({ min: 1, max: 500 }) }), str()),
		/** An album's or a playlist's tracks (`uri` of either). */
		tracksOf: method(obj({ uri: Uri, offset: Offset }), ItemsPage),

		/**
		 * Plays: nothing given, resumes; `uri` a track or an episode alone; `context` an album, playlist or artist, from
		 * its `uri` track onwards if given; `list` those tracks, from `uri` if given; on `device` if given, else the active
		 * one, else the first there is.
		 */
		play: method(
			obj({
				uri: opt(Uri),
				context: opt(Uri),
				list: opt(arr(Uri, { max: 100 })),
				device: opt(str({ max: 200 })),
			}),
		),
		pause: method(),
		next: method(),
		previous: method(),
		seek: method(obj({ ms: int({ min: 0, max: 24 * 3_600_000 }) })),
		volume: method(obj({ percent: int({ min: 0, max: 100 }) })),
		shuffle: method(obj({ on: bool() })),
		repeat: method(obj({ mode: Repeat })),
		addToQueue: method(obj({ uri: Uri })),
		transfer: method(obj({ device: str({ min: 1, max: 200 }), play: opt(bool()) })),
		/** Saves `uri` to the liked songs (`liked`), or takes it out. */
		like: method(obj({ uri: Uri, liked: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["account"], atLeast: viewer },
		/** What plays, the devices, search and the library. */
		listen: {
			label: messages.message("tickListen"),
			gives: ["read", "now", "devices", "upNext", "search", "playlists", "liked", "tracksOf", "cover"],
			atLeast: viewer,
		},
		/** People who may change what plays. */
		control: {
			label: messages.message("tickControl"),
			for: "people",
			gives: [
				"listen",
				"play",
				"pause",
				"next",
				"previous",
				"seek",
				"volume",
				"shuffle",
				"repeat",
				"addToQueue",
				"transfer",
				"like",
			],
			atLeast: editor,
		},
		/** Every session's agents, as the person asks them. */
		agents: {
			label: messages.message("tickAgents"),
			for: "agents",
			gives: [
				"listen",
				"play",
				"pause",
				"next",
				"previous",
				"seek",
				"volume",
				"shuffle",
				"repeat",
				"addToQueue",
				"transfer",
				"like",
			],
			atLeast: viewer,
		},
		/** The app, the sign-in and the sidebar's mini player: people only. */
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["read", "setClient", "forgetClient", "startSignIn", "signIn", "signOut", "setSidebar"],
			atLeast: editor,
		},
	},
	seed: { name: "SpotiPi", input: {} },
});
export type PlayerId = IdOf<typeof PlayerKind>;
export const PlayerId = str<PlayerId>();

/** The sign-in flow's name (Auth's `CredentialFlows`): the kind's. */
export const FLOW = flowOf(PlayerKind);
/** Auth's method: the browser goes to Spotify and comes back to Pi. */
export const OAUTH = "oauth";
/** What inside the player a sign-in is for: the sign-in form resumes only an attempt with this key. */
export const SIGN_IN_TARGET = "account";
