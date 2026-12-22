// The coding app's sidebar: SpotiPi's row, which opens the player, and under it the mini player while it is turned on
// (the player's settings menu): what plays, with previous, play or pause, and next.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useAction, useHeld, useLinks, useThings } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, CodingRailSection, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type PlayerId, PlayerKind, type Sidebar } from "./contract.ts";
import { Cover, Covers } from "./covers.tsx";
import {
	Button,
	cn,
	PauseIcon,
	PlayIcon,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SkipBackIcon,
	SkipForwardIcon,
} from "./kit/kit.js";
import { spotifyPlugin } from "./plugin.ts";
import styles from "./rail.module.css";
import { SpotifyIcon } from "./spotify-icon.tsx";
import { type PlayerHeld, READ, usePlayback, useProgress } from "./use-player.ts";

function SpotifyRows({
	root,
	model,
	place,
}: {
	readonly root: WorkspaceId;
	readonly model: RailModel;
	readonly place: "top" | "bottom";
}) {
	const links = useLinks();
	const players = useThings(root, { kind: PlayerKind });
	const thing = players.kind === "ready" ? (players.rows[0]?.thing as PlayerId | undefined) : undefined;
	const hold = useHeld(PlayerKind.contract, { workspace: root, thing: thing ?? ("" as PlayerId) }, READ);
	const shown = model.state.useSelected({ kind: "thing", workspace: root, thing: thing ?? "" } as RailRow);
	if (thing === undefined) return null;
	const held = hold.kind === "ready" ? hold.held : undefined;
	const account = held?.data.account;
	const href = links.href({ kind: "thing", workspace: root, thing }, { kind: "app", app: CodingApp });
	// Until the account is read, the row shows at the bottom, as SpotiPi's sidebar starts.
	if ((account?.sidebar.place ?? "bottom") !== place) return null;
	const mini = held !== undefined && account?.sidebar.mini && account.status === "signedIn" && account.problem === "";
	return (
		<div data-ui="spotify">
			{(account === undefined || account.sidebar.row || !mini) && (
				<SidebarMenu className="font-sans">
					<SidebarMenuItem>
						<SidebarMenuButton asChild isActive={shown}>
							<a aria-current={shown ? "page" : undefined} href={href}>
								<SpotifyIcon className="size-4" />
								<span className="flex-1">SpotiPi</span>
							</a>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			)}
			{mini && (
				<Covers listen={held.can.listen}>
					<Mini held={held} href={href} parts={account.sidebar} shown={shown} />
				</Covers>
			)}
		</div>
	);
}

/** What plays, in a line, with its three presses. */
function Mini({
	held,
	href,
	shown,
	parts,
}: {
	readonly held: PlayerHeld;
	readonly href: string;
	readonly shown: boolean;
	readonly parts: Sidebar;
}) {
	const control = held.can.control;
	const { playback, settle, read, set } = usePlayback(held.can.listen, true);
	const progress = useProgress(playback);
	const action = useAction(held);
	const item = playback?.item ?? null;
	const playing = playback?.playing === true;
	const duration = item?.durationMs ?? 0;
	const press = (call: Parameters<typeof action.overlap>[0], optimistic?: () => void) => {
		optimistic?.();
		void action.overlap(call).then((result) => (result.kind === "done" ? settle() : read()));
	};
	if (playback === undefined) return null;
	return (
		<section
			aria-label="SpotiPi, now playing"
			className="mx-2 mt-1 flex flex-col gap-2 rounded-lg bg-muted/50 p-2 text-xs"
		>
			{/* The title opens SpotiPi: with the row hidden, it is the way in. */}
			<a
				aria-current={shown ? "page" : undefined}
				className="flex min-w-0 items-center gap-2 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
				href={href}
			>
				{parts.cover && <Cover className="size-8" src={item?.image ?? ""} />}
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate font-medium text-foreground">{item?.name ?? "Nothing is playing"}</span>
					<span className="truncate text-muted-foreground">
						{item?.by ?? (playback === null ? "Open Spotify to play" : "")}
					</span>
				</span>
				{parts.mark && <SpotifyIcon className="size-3.5 shrink-0 text-muted-foreground" />}
			</a>
			{parts.progress && (
				<div className="relative h-0.5 overflow-hidden rounded-full bg-muted">
					<div
						className={cn("absolute inset-y-0 left-0 bg-foreground/70", styles.bar)}
						style={{ width: duration > 0 ? `${(progress / duration) * 100}%` : "0%" }}
					/>
				</div>
			)}
			{parts.controls && control !== undefined && (
				<div className="flex items-center justify-center gap-1">
					<Button
						aria-label="Previous"
						disabled={playback === null}
						size="icon-sm"
						variant="ghost"
						onClick={() => press((ctx) => control.previous(ctx))}
					>
						<SkipBackIcon />
					</Button>
					<Button
						aria-label={playing ? "Pause" : "Play"}
						size="icon-sm"
						variant="ghost"
						onClick={() =>
							press(
								(ctx) => (playing ? control.pause(ctx) : control.play({}, ctx)),
								() => set((now) => ({ ...now, playing: !playing, progressMs: progress, at: Date.now() })),
							)
						}
					>
						{playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
					</Button>
					<Button
						aria-label="Next"
						disabled={playback === null}
						size="icon-sm"
						variant="ghost"
						onClick={() => press((ctx) => control.next(ctx))}
					>
						<SkipForwardIcon />
					</Button>
				</div>
			)}
			{action.error && <p className="text-destructive">{action.error}</p>}
		</section>
	);
}

/** SpotiPi at the top of the sidebar, above the pins (10). */
export const TOP_SECTION: CodingRailSection = {
	slot: "body",
	part: spotifyPlugin.id("rail-top"),
	order: 5,
	component: (props) => <SpotifyRows {...props} place="top" />,
};
/** SpotiPi at the bottom, below the places (50). */
export const BOTTOM_SECTION: CodingRailSection = {
	slot: "body",
	part: spotifyPlugin.id("rail-bottom"),
	order: 90,
	component: (props) => <SpotifyRows {...props} place="bottom" />,
};

/** The player's own row, which the tree adds while the player shows: hidden (rail.module.css), the section's carries it. */
export const PLAYER_ROW: CodingRailRow = {
	kind: PlayerKind.name,
	icon: () => <span className={styles.treeRow} />,
};
