// The agents' tools on the player. There is one player in Pi, so no tool takes its id. Each tool opens it for its call
// as the session's agents, with the tick it needs (`listen` to read, `agents` to change what plays); the server calls
// Spotify, so no token reaches a worker.

import {
	arr,
	bool,
	defineFacet,
	idOf,
	int,
	invalid,
	type JsonValue,
	nul,
	obj,
	opt,
	str,
	ThingsList,
	union,
	until,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type SessionObjects,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Account,
	CollectionsPage,
	Device,
	Found,
	ItemsPage,
	Playback,
	PlayerKind,
	Repeat,
	UpNext,
	Uri,
} from "./contract.ts";

/** A tool call's scope, as `chord` gives it. */
type Scope = Parameters<Parameters<typeof chord>[0]>[0];

/** The Pi's one player, opened with `tick` as this session's agents. */
async function opened<const T extends "read" | "listen" | "agents">(here: SessionObjects["here"], tick: T, ctx: Scope) {
	const { workspace } = await until(here.info, () => true, ctx);
	const things = await ctx.get(ThingsList, { workspace, kind: PlayerKind.name, from: "" });
	const { rows } = await until(things.list, () => true, ctx);
	const id = rows[0] && idOf(PlayerKind, rows[0]);
	if (id === undefined) throw invalid("args", "Spotify isn't available in this session");
	return getThingWith(PlayerKind, id, tick, ctx);
}

const DONE = obj({});
const URI_NOTE = "a Spotify uri (`spotify:track:…`, from `now`, `search` or a list) or an open.spotify.com link";

export default defineFacet((_host, self) => {
	thingTools(self, PlayerKind, {
		description:
			"The person's Spotify: what plays now, playback (play, pause, skip, seek, volume, shuffle, repeat), search, the " +
			"queue, devices, their playlists and liked songs. Change what plays only when the person asks for it.",
		tools: ({ here }) => {
			const listen = <A, R>(
				name: string,
				description: string,
				parameters: Parameters<typeof defineTool>[0]["parameters"],
				output: Parameters<typeof defineTool>[0]["structuredOutputSchema"],
				run: (player: Awaited<ReturnType<typeof opened<"listen">>>, args: A, ctx: Scope) => Promise<R>,
			) =>
				defineTool({
					name,
					description,
					parameters,
					structuredOutputSchema: output,
					replay: "safe",
					execute: async (args, _api, context) =>
						answered(
							(await chord(
								async (ctx) => run(await opened(here, "listen", ctx), args as A, ctx),
								context,
							)) as JsonValue,
						),
				});
			const act = <A>(
				name: string,
				description: string,
				parameters: Parameters<typeof defineTool>[0]["parameters"],
				run: (player: Awaited<ReturnType<typeof opened<"agents">>>, args: A, ctx: Scope) => Promise<unknown>,
			) =>
				defineTool({
					name,
					description,
					parameters,
					structuredOutputSchema: DONE,
					execute: async (args, _api, context) => {
						await chord(async (ctx) => run(await opened(here, "agents", ctx), args as A, ctx), context);
						return answered({});
					},
				});
			return [
				defineTool({
					name: "account",
					description:
						"Whether Pi is signed in to Spotify (`status`: noClient, signedOut, signedIn), as whom, and their `product` " +
						"(changing what plays needs premium). Signing in is the person's, on SpotiPi in Pi's sidebar.",
					parameters: obj({}),
					structuredOutputSchema: Account,
					replay: "safe",
					execute: async (_args, _api, context) =>
						answered(
							await chord(
								async (ctx) => until((await opened(here, "read", ctx)).account, () => true, ctx),
								context,
							),
						),
				}),
				listen(
					"now",
					"What plays now: the item (track or episode, its `uri`), whether it plays, progress, shuffle, repeat, the " +
						"device and whether the track is liked. `null` when nothing plays on any device.",
					obj({}),
					union([Playback, nul()]),
					(player, _args, ctx) => player.now({}, ctx),
				),
				listen(
					"devices",
					"The person's Spotify Connect devices (`id` for play and transfer).",
					obj({}),
					arr(Device),
					(player, _args, ctx) => player.devices({}, ctx),
				),
				listen("up-next", "What plays now and next in the queue.", obj({}), UpNext, (player, _args, ctx) =>
					player.upNext({}, ctx),
				),
				listen<{ text: string }, unknown>(
					"search",
					"Searches Spotify: up to ten tracks, albums, artists and playlists for `text` (Spotify's search syntax works: " +
						"`artist:… track:…`).",
					obj({ text: str({ min: 1, max: 200 }) }),
					Found,
					(player, { text }, ctx) => player.search({ text }, ctx),
				),
				listen<{ offset?: number }, unknown>(
					"playlists",
					"The person's playlists, fifty at a time from `offset` (the answer's `next`).",
					obj({ offset: opt(int({ min: 0 })) }),
					CollectionsPage,
					(player, args, ctx) => player.playlists(args, ctx),
				),
				listen<{ offset?: number }, unknown>(
					"liked",
					"The person's liked songs, the newest first, fifty at a time from `offset` (the answer's `next`).",
					obj({ offset: opt(int({ min: 0 })) }),
					ItemsPage,
					(player, args, ctx) => player.liked(args, ctx),
				),
				listen<{ uri: string; offset?: number }, unknown>(
					"tracks-of",
					`An album's or a playlist's tracks, fifty at a time: \`uri\` ${URI_NOTE}.`,
					obj({ uri: Uri, offset: opt(int({ min: 0 })) }),
					ItemsPage,
					(player, args, ctx) => player.tracksOf(args, ctx),
				),
				act<{ uri?: string; context?: string; list?: string[]; device?: string }>(
					"play",
					"Plays. With nothing, resumes. `uri` a track or an episode plays it alone; `context` an album, a playlist or " +
						"an artist plays it, from its track `uri` when given; `list` up to 100 tracks play in order, from `uri` " +
						`when given. Each is ${URI_NOTE}. \`device\` an id from \`devices\`; left out, the active device, else the ` +
						"first there is.",
					obj({
						uri: opt(Uri),
						context: opt(Uri),
						list: opt(arr(Uri, { max: 100 })),
						device: opt(str({ max: 200 })),
					}),
					(player, args, ctx) => player.play(args, ctx),
				),
				act("pause", "Pauses.", obj({}), (player, _args, ctx) => player.pause(ctx)),
				act("next", "Skips to the next track.", obj({}), (player, _args, ctx) => player.next(ctx)),
				act("previous", "Goes back to the previous track.", obj({}), (player, _args, ctx) => player.previous(ctx)),
				act<{ ms: number }>(
					"seek",
					"Seeks to `ms` milliseconds into the item.",
					obj({ ms: int({ min: 0 }) }),
					(player, args, ctx) => player.seek(args, ctx),
				),
				act<{ percent: number }>(
					"volume",
					"Sets the active device's volume, 0 to 100.",
					obj({ percent: int({ min: 0, max: 100 }) }),
					(player, args, ctx) => player.volume(args, ctx),
				),
				act<{ on: boolean }>("shuffle", "Turns shuffle on or off.", obj({ on: bool() }), (player, args, ctx) =>
					player.shuffle(args, ctx),
				),
				act<{ mode: "off" | "context" | "track" }>(
					"repeat",
					"Sets repeat: `off`, `context` (the album or playlist) or `track`.",
					obj({ mode: Repeat }),
					(player, args, ctx) => player.repeat(args, ctx),
				),
				act<{ uri: string }>(
					"queue",
					`Adds a track or an episode to the queue: \`uri\` ${URI_NOTE}.`,
					obj({ uri: Uri }),
					(player, args, ctx) => player.addToQueue(args, ctx),
				),
				act<{ device: string; play?: boolean }>(
					"transfer",
					"Moves playback to `device` (an id from `devices`); `play` true starts it there.",
					obj({ device: str({ min: 1, max: 200 }), play: opt(bool()) }),
					(player, args, ctx) => player.transfer(args, ctx),
				),
				act<{ uri: string; liked: boolean }>(
					"like",
					`Saves a track to the liked songs (\`liked\` true) or takes it out: \`uri\` ${URI_NOTE}.`,
					obj({ uri: Uri, liked: bool() }),
					(player, args, ctx) => player.like(args, ctx),
				),
			];
		},
	});
});
