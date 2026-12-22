// The player's page: connecting Spotify until it is, then what plays (cover, title, progress, the controls, volume and
// the device), and below it Search, Up next, Playlists and Liked songs. Every row plays on a press; its own button adds
// it to the queue, shown on every row (no hover needed). A Free account sees all of it; changing what plays needs
// Premium, which Spotify refuses and the page says.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type ThingViewProps, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { Collection, Device, Found, Item, Playback, PlayerId, PlayerKind, Repeat, UpNext } from "./contract.ts";
import { Cover, Covers } from "./covers.tsx";
import {
	Alert,
	AlertDescription,
	ArrowLeftIcon,
	Button,
	cn,
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
	ErrorLine,
	ExternalLinkIcon,
	HeartIcon,
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
	LaptopIcon,
	ListPlusIcon,
	LogOutIcon,
	MonitorSpeakerIcon,
	PauseIcon,
	PlayIcon,
	RefreshCwIcon,
	Repeat1Icon,
	RepeatIcon,
	SearchIcon,
	SettingsIcon,
	ShuffleIcon,
	Skeleton,
	SkipBackIcon,
	SkipForwardIcon,
	Slider,
	SmartphoneIcon,
	SpeakerIcon,
	Spinner,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	TvIcon,
	Volume1Icon,
	Volume2Icon,
	VolumeXIcon,
	XIcon,
} from "./kit/kit.js";
import { Setup, SignIn } from "./setup.tsx";
import { SpotifyIcon } from "./spotify-icon.tsx";
import {
	type Control,
	clock,
	type Listen,
	type PlayerHeld,
	type READ,
	usePlayback,
	useProgress,
} from "./use-player.ts";

/** The player's view. */
export function Player({ thing, held }: ThingViewProps<typeof PlayerKind, typeof READ>) {
	const { account } = held.data;
	return (
		<div data-ui="spotify" style={{ display: "contents" }}>
			<div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-5 font-sans text-sm text-foreground sm:px-6">
				<h1 className="sr-only">SpotiPi</h1>
				{account.status === "noClient" ? (
					<Setup account={account} held={held} />
				) : account.status === "signedOut" ? (
					<SignIn account={account} held={held} thing={thing} />
				) : (
					<SignedIn held={held} thing={thing} />
				)}
			</div>
		</div>
	);
}

/** Signed in: what plays, and the library below it. */
function SignedIn({ held, thing }: { readonly held: PlayerHeld; readonly thing: PlayerId }) {
	const { account } = held.data;
	const listen = held.can.listen;
	const control = held.can.control;
	const { playback, error, read, settle, set } = usePlayback(listen, true);
	const action = useAction(held);
	/** Runs a command: shown at once by `optimistic`, read again after; a refusal is read again at once. */
	const run = useCallback(
		(call: (control: Control, ctx: Context) => Promise<unknown>, optimistic?: (now: Playback) => Playback) => {
			if (control === undefined) return;
			if (optimistic) set(optimistic);
			void action
				.overlap((ctx) => call(control, ctx))
				.then((result) => (result.kind === "done" ? settle() : read()));
		},
		[action, control, read, settle, set],
	);
	if (account.problem !== "") return <SignIn again account={account} held={held} thing={thing} />;
	return (
		<Covers listen={listen}>
			<Header held={held} />
			{account.product === "free" && (
				<Alert>
					<AlertDescription>
						This is a Spotify Free account: Pi shows what plays, search and your library, and changing what plays
						needs Premium.
					</AlertDescription>
				</Alert>
			)}
			<NowPlaying playback={playback} run={control === undefined ? undefined : run} listen={listen} />
			<ErrorLine text={action.error ?? error} />
			{listen !== undefined && (
				<Library listen={listen} playback={playback} run={control === undefined ? undefined : run} />
			)}
		</Covers>
	);
}

/** The account's name and the menu of its settings. */
function Header({ held }: { readonly held: PlayerHeld }) {
	const { account } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const { sidebar } = account;
	return (
		<header className="flex items-center gap-2">
			<div className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
				<SpotifyIcon className="size-4 shrink-0" />
				<span className="truncate">
					{account.user === "" ? "Spotify" : account.user}
					{account.product === "premium" && <span className="ml-2 text-xs">Premium</span>}
				</span>
			</div>
			{manage !== undefined && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button aria-label="SpotiPi settings" size="icon-sm" variant="ghost">
							<SettingsIcon />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-60 font-sans">
						<DropdownMenuLabel>Sidebar</DropdownMenuLabel>
						{SIDEBAR_SWITCHES.map(([key, label, needsMini]) => (
							<DropdownMenuCheckboxItem
								checked={sidebar[key]}
								disabled={needsMini && !sidebar.mini}
								key={key}
								// The menu stays open: several switches are set at once.
								onSelect={(event: Event) => event.preventDefault()}
								onCheckedChange={(on: boolean | "indeterminate") =>
									void action.run((ctx) => manage.setSidebar({ [key]: on === true }, ctx))
								}
							>
								{label}
							</DropdownMenuCheckboxItem>
						))}
						<DropdownMenuRadioGroup
							value={sidebar.place}
							onValueChange={(place: string) =>
								void action.run((ctx) => manage.setSidebar({ place: place === "top" ? "top" : "bottom" }, ctx))
							}
						>
							<DropdownMenuRadioItem value="top" onSelect={(event: Event) => event.preventDefault()}>
								At the top
							</DropdownMenuRadioItem>
							<DropdownMenuRadioItem value="bottom" onSelect={(event: Event) => event.preventDefault()}>
								At the bottom
							</DropdownMenuRadioItem>
						</DropdownMenuRadioGroup>
						<DropdownMenuSeparator />
						<DropdownMenuItem asChild>
							<a href="https://developer.spotify.com/dashboard" rel="noreferrer" target="_blank">
								<ExternalLinkIcon />
								Spotify's dashboard
							</a>
						</DropdownMenuItem>
						<DropdownMenuItem onSelect={() => void action.run((ctx) => manage.forgetClient(ctx))}>
							<XIcon />
							Use another app
						</DropdownMenuItem>
						<DropdownMenuItem
							variant="destructive"
							onSelect={() => void action.run((ctx) => manage.signOut(ctx))}
						>
							<LogOutIcon />
							Sign out
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
			<ErrorLine text={action.error} />
		</header>
	);
}

type Run = (
	call: (control: Control, ctx: Context) => Promise<unknown>,
	optimistic?: (now: Playback) => Playback,
) => void;

/** The sidebar's switches: the part, its words, and whether it is the mini player's (off without it). */
const SIDEBAR_SWITCHES = [
	["mini", "Mini player", false],
	["row", "SpotiPi row", false],
	["cover", "Cover", true],
	["progress", "Progress", true],
	["controls", "Controls", true],
	["mark", "SpotiPi mark", true],
] as const;

const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "context", context: "track", track: "off" };

/** What plays: the cover, the title, progress and the controls. */
function NowPlaying({
	playback,
	run,
	listen,
}: {
	readonly playback: Playback | null | undefined;
	readonly run: Run | undefined;
	readonly listen: Listen | undefined;
}) {
	const progress = useProgress(playback);
	const [seeking, setSeeking] = useState<number>();
	if (playback === undefined) {
		return (
			<section className="flex gap-4" aria-busy>
				<Skeleton className="size-24 rounded-lg sm:size-36" />
				<div className="flex flex-1 flex-col justify-end gap-2">
					<Skeleton className="h-5 w-2/3" />
					<Skeleton className="h-4 w-1/3" />
				</div>
			</section>
		);
	}
	const item = playback?.item ?? null;
	const duration = item?.durationMs ?? 0;
	const playing = playback?.playing === true;
	const off = run === undefined;
	return (
		<section aria-label="Now playing" className="flex flex-col gap-4">
			<div className="flex items-end gap-4">
				<Cover className="size-24 sm:size-36" src={item?.image ?? ""} />
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<p className="text-xs text-muted-foreground">
						{playback === null ? "Nothing is playing" : playing ? "Playing" : "Paused"}
						{playback?.device && ` on ${playback.device.name}`}
					</p>
					<h2 className="truncate text-lg font-semibold sm:text-2xl">{item?.name ?? "Pick something below"}</h2>
					<p className="truncate text-muted-foreground">
						{item ? [item.by, item.album].filter(Boolean).join(" · ") : "or play on any device"}
					</p>
				</div>
				{item?.kind === "track" && playback?.liked !== null && playback !== null && (
					<Button
						aria-label={playback.liked ? "Remove from liked songs" : "Save to liked songs"}
						aria-pressed={playback.liked === true}
						disabled={off}
						size="icon"
						variant="ghost"
						onClick={() =>
							run?.(
								(control, ctx) => control.like({ uri: item.uri, liked: !playback.liked }, ctx),
								(now) => ({ ...now, liked: !now.liked }),
							)
						}
					>
						<HeartIcon className={cn(playback.liked && "fill-current text-success")} />
					</Button>
				)}
			</div>
			<div className="flex flex-col gap-1.5">
				<Slider
					aria-label="Position"
					disabled={off || item === null || duration === 0}
					max={Math.max(1, duration)}
					step={1000}
					value={[seeking ?? progress]}
					onValueChange={([value]: number[]) => setSeeking(value)}
					onValueCommit={([value]: number[]) => {
						setSeeking(undefined);
						if (value === undefined) return;
						run?.(
							(control, ctx) => control.seek({ ms: Math.round(value) }, ctx),
							(now) => ({ ...now, progressMs: Math.round(value), at: Date.now() }),
						);
					}}
				/>
				<div className="flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
					<span>{clock(seeking ?? progress)}</span>
					<span>{clock(duration)}</span>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-3">
				<div className="flex items-center gap-1">
					<Button
						aria-label="Shuffle"
						aria-pressed={playback?.shuffle === true}
						className={cn(playback?.shuffle && "text-success")}
						disabled={off || playback === null}
						size="icon"
						variant="ghost"
						onClick={() =>
							playback &&
							run?.(
								(control, ctx) => control.shuffle({ on: !playback.shuffle }, ctx),
								(now) => ({ ...now, shuffle: !now.shuffle }),
							)
						}
					>
						<ShuffleIcon />
					</Button>
					<Button
						aria-label="Previous"
						disabled={off || playback === null}
						size="icon"
						variant="ghost"
						onClick={() => run?.((control, ctx) => control.previous(ctx))}
					>
						<SkipBackIcon />
					</Button>
					<Button
						aria-label={playing ? "Pause" : "Play"}
						className="size-10 rounded-full"
						disabled={off}
						size="icon-lg"
						onClick={() =>
							run?.(
								(control, ctx) => (playing ? control.pause(ctx) : control.play({}, ctx)),
								(now) => ({ ...now, playing: !playing, progressMs: progress, at: Date.now() }),
							)
						}
					>
						{playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
					</Button>
					<Button
						aria-label="Next"
						disabled={off || playback === null}
						size="icon"
						variant="ghost"
						onClick={() => run?.((control, ctx) => control.next(ctx))}
					>
						<SkipForwardIcon />
					</Button>
					<Button
						aria-label={`Repeat: ${playback?.repeat ?? "off"}`}
						aria-pressed={playback !== null && playback.repeat !== "off"}
						className={cn(playback && playback.repeat !== "off" && "text-success")}
						disabled={off || playback === null}
						size="icon"
						variant="ghost"
						onClick={() =>
							playback &&
							run?.(
								(control, ctx) => control.repeat({ mode: NEXT_REPEAT[playback.repeat] }, ctx),
								(now) => ({ ...now, repeat: NEXT_REPEAT[now.repeat] }),
							)
						}
					>
						{playback?.repeat === "track" ? <Repeat1Icon /> : <RepeatIcon />}
					</Button>
				</div>
				<div className="ml-auto flex min-w-0 items-center gap-2">
					{playback?.device?.supportsVolume && <Volume device={playback.device} disabled={off} run={run} />}
					<Devices listen={listen} current={playback?.device ?? null} disabled={off} playing={playing} run={run} />
				</div>
			</div>
		</section>
	);
}

/** The active device's volume. */
function Volume({
	device,
	disabled,
	run,
}: {
	readonly device: Device;
	readonly disabled: boolean;
	readonly run: Run | undefined;
}) {
	const [moving, setMoving] = useState<number>();
	const volume = moving ?? device.volume ?? 0;
	const Icon = volume === 0 ? VolumeXIcon : volume < 50 ? Volume1Icon : Volume2Icon;
	return (
		<div className="flex w-32 items-center gap-2 sm:w-40">
			<Icon className="size-4 shrink-0 text-muted-foreground" />
			<Slider
				aria-label="Volume"
				disabled={disabled}
				max={100}
				step={1}
				value={[volume]}
				onValueChange={([value]: number[]) => setMoving(value)}
				onValueCommit={([value]: number[]) => {
					setMoving(undefined);
					if (value === undefined) return;
					run?.(
						(control, ctx) => control.volume({ percent: Math.round(value) }, ctx),
						(now) => (now.device ? { ...now, device: { ...now.device, volume: Math.round(value) } } : now),
					);
				}}
			/>
		</div>
	);
}

/** A device's mark, by its type. */
function DeviceIcon({ type, className }: { readonly type: string; readonly className?: string }) {
	const Icon =
		type === "Computer"
			? LaptopIcon
			: type === "Smartphone" || type === "Tablet"
				? SmartphoneIcon
				: type === "TV"
					? TvIcon
					: type === "Speaker"
						? SpeakerIcon
						: MonitorSpeakerIcon;
	return <Icon className={className} />;
}

/** The devices to play on: the menu reads them as it opens. */
function Devices({
	listen,
	current,
	disabled,
	playing,
	run,
}: {
	readonly listen: Listen | undefined;
	readonly current: Device | null;
	readonly disabled: boolean;
	readonly playing: boolean;
	readonly run: Run | undefined;
}) {
	const { overlap } = useAction();
	const [devices, setDevices] = useState<readonly Device[]>();
	const [error, setError] = useState<string>();
	const load = () => {
		if (listen === undefined) return;
		void overlap((ctx) => listen.devices({}, ctx)).then((result) => {
			if (result.kind === "done") {
				setDevices(result.value);
				setError(undefined);
			} else setError(result.error);
		});
	};
	return (
		<DropdownMenu onOpenChange={(open: boolean) => open && load()}>
			<DropdownMenuTrigger asChild>
				<Button className="min-w-0 max-w-48" disabled={listen === undefined} size="sm" variant="outline">
					<DeviceIcon className="size-4" type={current?.type ?? ""} />
					<span className="truncate">{current?.name ?? "Devices"}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-64 font-sans">
				<DropdownMenuLabel>Play on</DropdownMenuLabel>
				{devices === undefined && error === undefined && (
					<div className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground">
						<Spinner /> Looking for devices…
					</div>
				)}
				{error !== undefined && <p className="px-2 py-1.5 text-destructive">{error}</p>}
				{devices?.length === 0 && (
					<p className="px-2 py-1.5 text-muted-foreground">
						No device is on. Open Spotify on your computer, phone or speaker.
					</p>
				)}
				{devices !== undefined && devices.length > 0 && (
					<DropdownMenuRadioGroup
						value={devices.find((device) => device.active)?.id ?? current?.id ?? ""}
						onValueChange={(id: string) =>
							run?.((control, ctx) => control.transfer({ device: id, play: playing }, ctx))
						}
					>
						{devices.map((device) => (
							<DropdownMenuRadioItem disabled={disabled || device.restricted} key={device.id} value={device.id}>
								<DeviceIcon className="size-4" type={device.type} />
								<span className="truncate">{device.name}</span>
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				)}
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onSelect={(event: Event) => {
						event.preventDefault();
						load();
					}}
				>
					<RefreshCwIcon />
					Look again
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

type Tab = "search" | "next" | "playlists" | "liked";
/** An album or a playlist opened from a list, over the tab it was opened from. */
type Opened = { readonly collection: Collection; readonly from: Tab };

/** Search, Up next, Playlists and Liked songs. */
function Library({
	listen,
	playback,
	run,
}: {
	readonly listen: Listen;
	readonly playback: Playback | null | undefined;
	readonly run: Run | undefined;
}) {
	const [tab, setTab] = useState<Tab>("search");
	const [opened, setOpened] = useState<Opened>();
	const playingUri = playback?.item?.uri;
	const open = (collection: Collection) => {
		if (collection.kind === "album" || collection.kind === "playlist") setOpened({ collection, from: tab });
		else run?.((control, ctx) => control.play({ context: collection.uri }, ctx));
	};
	const rows = { playingUri, run };
	return (
		<Tabs
			className="gap-3"
			value={tab}
			onValueChange={(value: string) => {
				setTab(value as Tab);
				setOpened(undefined);
			}}
		>
			<TabsList className="w-full sm:w-fit">
				<TabsTrigger value="search">Search</TabsTrigger>
				<TabsTrigger value="next">Up next</TabsTrigger>
				<TabsTrigger value="playlists">Playlists</TabsTrigger>
				<TabsTrigger value="liked">Liked</TabsTrigger>
			</TabsList>
			{opened !== undefined ? (
				<Tracks collection={opened.collection} listen={listen} onBack={() => setOpened(undefined)} {...rows} />
			) : (
				<>
					<TabsContent value="search">
						<Search listen={listen} onOpen={open} {...rows} />
					</TabsContent>
					<TabsContent value="next">
						<Queue listen={listen} {...rows} />
					</TabsContent>
					<TabsContent value="playlists">
						<Playlists listen={listen} onOpen={open} />
					</TabsContent>
					<TabsContent value="liked">
						<Liked listen={listen} {...rows} />
					</TabsContent>
				</>
			)}
		</Tabs>
	);
}

/** A list read once as its tab opens, and on for more. */
function usePaged<T>(
	read: (offset: number, ctx: Context) => Promise<{ items: readonly T[]; total: number; next: number | null }>,
) {
	const { overlap, pending } = useAction();
	const [items, setItems] = useState<readonly T[]>();
	const [next, setNext] = useState<number | null>(null);
	const [error, setError] = useState<string>();
	const readRef = useRef(read);
	readRef.current = read;
	const load = useCallback(
		(offset: number) =>
			void overlap((ctx) => readRef.current(offset, ctx)).then((result) => {
				if (result.kind === "failed") return setError(result.error);
				setError(undefined);
				setItems((before) => (offset === 0 ? result.value.items : [...(before ?? []), ...result.value.items]));
				setNext(result.value.next);
			}),
		[overlap],
	);
	useEffect(() => load(0), [load]);
	return { items, next, error, pending, more: () => next !== null && load(next), reload: () => load(0) };
}

/** Rows of tracks: a press plays one (within `context`, or the list), its button queues it. */
function ItemRows({
	items,
	playingUri,
	run,
	context,
	numbered,
}: {
	readonly items: readonly Item[];
	readonly playingUri: string | undefined;
	readonly run: Run | undefined;
	readonly context?: string;
	readonly numbered?: boolean;
}) {
	const list = items
		.filter((item) => item.kind === "track")
		.map((item) => item.uri)
		.slice(0, 100);
	return (
		<ul className="flex flex-col">
			{items.map((item, index) => {
				const current = item.uri === playingUri;
				return (
					<li className="group flex items-center gap-1 rounded-lg hover:bg-muted/60" key={`${item.uri}-${index}`}>
						<button
							aria-current={current ? "true" : undefined}
							className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default"
							disabled={run === undefined}
							type="button"
							onClick={() =>
								run?.((control, ctx) =>
									control.play(
										context !== undefined
											? { context, uri: item.uri }
											: item.kind === "episode"
												? { uri: item.uri }
												: { list, uri: item.uri },
										ctx,
									),
								)
							}
						>
							{numbered ? (
								<span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
									{index + 1}
								</span>
							) : (
								<Cover className="size-10" src={item.image} />
							)}
							<span className="flex min-w-0 flex-1 flex-col">
								<span className={cn("truncate", current && "text-success")}>{item.name}</span>
								<span className="truncate text-xs text-muted-foreground">
									{item.explicit && (
										<span className="mr-1 rounded-sm bg-muted px-1 text-[10px] font-medium">E</span>
									)}
									{numbered ? item.by : [item.by, item.album].filter(Boolean).join(" · ")}
								</span>
							</span>
							<span className="hidden shrink-0 font-mono text-xs tabular-nums text-muted-foreground sm:block">
								{clock(item.durationMs)}
							</span>
						</button>
						{run !== undefined && (
							<Button
								aria-label={`Add ${item.name} to the queue`}
								className="mr-1 text-muted-foreground"
								size="icon-sm"
								title="Add to queue"
								variant="ghost"
								onClick={() => run((control, ctx) => control.addToQueue({ uri: item.uri }, ctx))}
							>
								<ListPlusIcon />
							</Button>
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** Albums, artists and playlists as a grid of covers. */
function CollectionGrid({
	items,
	onOpen,
}: {
	readonly items: readonly Collection[];
	readonly onOpen: (collection: Collection) => void;
}) {
	return (
		<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
			{items.map((collection) => (
				<li key={collection.uri}>
					<button
						className="flex w-full flex-col gap-2 rounded-lg p-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
						type="button"
						onClick={() => onOpen(collection)}
					>
						<Cover className="aspect-square w-full" round={collection.kind === "artist"} src={collection.image} />
						<span className="flex min-w-0 flex-col">
							<span className="truncate font-medium">{collection.name}</span>
							<span className="truncate text-xs text-muted-foreground">
								{collection.kind === "artist"
									? "Artist"
									: [collection.by, collection.count > 0 ? `${collection.count} tracks` : ""]
											.filter(Boolean)
											.join(" · ")}
							</span>
						</span>
					</button>
				</li>
			))}
		</ul>
	);
}

/** A section's heading. */
function Heading({ children }: { readonly children: ReactNode }) {
	return <h3 className="px-2 text-xs font-medium text-muted-foreground">{children}</h3>;
}

/** Nothing here, said plainly. */
function Nothing({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
	return (
		<Empty className="py-10">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				{children && <EmptyDescription>{children}</EmptyDescription>}
			</EmptyHeader>
		</Empty>
	);
}

function Loading() {
	return (
		<div className="flex flex-col gap-2 py-2" aria-busy>
			{[0, 1, 2, 3].map((n) => (
				<div className="flex items-center gap-3 px-2" key={n}>
					<Skeleton className="size-10 rounded-md" />
					<div className="flex flex-1 flex-col gap-1.5">
						<Skeleton className="h-3.5 w-1/2" />
						<Skeleton className="h-3 w-1/3" />
					</div>
				</div>
			))}
		</div>
	);
}

/** Search as the person types (a pause), or at once on Enter. */
function Search({
	listen,
	onOpen,
	playingUri,
	run,
}: {
	readonly listen: Listen;
	readonly onOpen: (collection: Collection) => void;
	readonly playingUri: string | undefined;
	readonly run: Run | undefined;
}) {
	const { overlap } = useAction();
	const [text, setText] = useState("");
	const [found, setFound] = useState<{ readonly text: string; readonly found?: Found; readonly error?: string }>();
	const asked = useRef("");
	const search = useCallback(
		(words: string) => {
			const query = words.trim();
			asked.current = query;
			if (query === "") return setFound(undefined);
			void overlap((ctx) => listen.search({ text: query }, ctx)).then((result) => {
				if (asked.current !== query) return;
				setFound(
					result.kind === "done" ? { text: query, found: result.value } : { text: query, error: result.error },
				);
			});
		},
		[listen, overlap],
	);
	useEffect(() => {
		const timer = setTimeout(() => search(text), 350);
		return () => clearTimeout(timer);
	}, [text, search]);
	const results = found?.found;
	const none =
		results &&
		results.tracks.length + results.albums.length + results.artists.length + results.playlists.length === 0;
	return (
		<div className="flex flex-col gap-4">
			<form
				onSubmit={(event) => {
					event.preventDefault();
					search(text);
				}}
			>
				<InputGroup>
					<InputGroupAddon>
						<SearchIcon />
					</InputGroupAddon>
					<InputGroupInput
						aria-label="Search Spotify"
						className="text-base sm:text-sm"
						enterKeyHint="search"
						placeholder="Songs, albums, artists, playlists"
						type="search"
						value={text}
						onChange={(event) => setText(event.currentTarget.value)}
					/>
					{text !== "" && (
						<InputGroupAddon align="inline-end">
							<InputGroupButton aria-label="Clear" size="icon-xs" onClick={() => setText("")}>
								<XIcon />
							</InputGroupButton>
						</InputGroupAddon>
					)}
				</InputGroup>
			</form>
			{found?.error && <ErrorLine text={found.error} />}
			{text.trim() !== "" && found?.text !== text.trim() && found === undefined && <Loading />}
			{none && <Nothing title={`Nothing found for “${found?.text}”`} />}
			{results && results.tracks.length > 0 && (
				<section className="flex flex-col gap-1">
					<Heading>Songs</Heading>
					<ItemRows items={results.tracks} playingUri={playingUri} run={run} />
				</section>
			)}
			{results &&
				(
					[
						["Artists", results.artists],
						["Albums", results.albums],
						["Playlists", results.playlists],
					] as const
				).map(
					([title, items]) =>
						items.length > 0 && (
							<section className="flex flex-col gap-1" key={title}>
								<Heading>{title}</Heading>
								<CollectionGrid items={items} onOpen={onOpen} />
							</section>
						),
				)}
		</div>
	);
}

/** What plays next; read again when the item changes. */
function Queue({
	listen,
	playingUri,
	run,
}: {
	readonly listen: Listen;
	readonly playingUri: string | undefined;
	readonly run: Run | undefined;
}) {
	const { overlap } = useAction();
	const [queue, setQueue] = useState<UpNext>();
	const [error, setError] = useState<string>();
	const load = useCallback(
		() =>
			void overlap((ctx) => listen.upNext({}, ctx)).then((result) => {
				if (result.kind === "done") {
					setQueue(result.value);
					setError(undefined);
				} else setError(result.error);
			}),
		[listen, overlap],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new item is when the queue moves on.
	useEffect(() => load(), [load, playingUri]);
	if (error) return <ErrorLine text={error} />;
	if (queue === undefined) return <Loading />;
	if (queue.current === null && queue.next.length === 0)
		return <Nothing title="Nothing is queued">Play something, or add songs with the + on any row.</Nothing>;
	return (
		<div className="flex flex-col gap-4">
			{queue.current && (
				<section className="flex flex-col gap-1">
					<Heading>Now</Heading>
					<ItemRows items={[queue.current]} playingUri={playingUri} run={run} />
				</section>
			)}
			{queue.next.length > 0 && (
				<section className="flex flex-col gap-1">
					<Heading>Next</Heading>
					<ItemRows items={queue.next} playingUri={playingUri} run={run} />
				</section>
			)}
		</div>
	);
}

/** More of a list. */
function More({
	shown,
	onMore,
	pending,
}: {
	readonly shown: boolean;
	readonly onMore: () => void;
	readonly pending: boolean;
}) {
	if (!shown) return null;
	return (
		<div className="flex justify-center">
			<Button disabled={pending} variant="ghost" onClick={onMore}>
				{pending && <Spinner />}
				Show more
			</Button>
		</div>
	);
}

function Playlists({ listen, onOpen }: { readonly listen: Listen; readonly onOpen: (collection: Collection) => void }) {
	const list = usePaged((offset, ctx) => listen.playlists({ offset }, ctx));
	if (list.error && list.items === undefined) return <ErrorLine text={list.error} />;
	if (list.items === undefined) return <Loading />;
	if (list.items.length === 0) return <Nothing title="No playlists yet" />;
	return (
		<div className="flex flex-col gap-3">
			<CollectionGrid items={list.items} onOpen={onOpen} />
			<ErrorLine text={list.error} />
			<More pending={list.pending} shown={list.next !== null} onMore={list.more} />
		</div>
	);
}

function Liked({
	listen,
	playingUri,
	run,
}: {
	readonly listen: Listen;
	readonly playingUri: string | undefined;
	readonly run: Run | undefined;
}) {
	const list = usePaged((offset, ctx) => listen.liked({ offset }, ctx));
	if (list.error && list.items === undefined) return <ErrorLine text={list.error} />;
	if (list.items === undefined) return <Loading />;
	if (list.items.length === 0)
		return <Nothing title="No liked songs yet">Press the heart beside what plays to save it here.</Nothing>;
	return (
		<div className="flex flex-col gap-3">
			<ItemRows items={list.items} playingUri={playingUri} run={run} />
			<ErrorLine text={list.error} />
			<More pending={list.pending} shown={list.next !== null} onMore={list.more} />
		</div>
	);
}

/** An album's or a playlist's tracks, with Play for the whole of it. */
function Tracks({
	collection,
	listen,
	onBack,
	playingUri,
	run,
}: {
	readonly collection: Collection;
	readonly listen: Listen;
	readonly onBack: () => void;
	readonly playingUri: string | undefined;
	readonly run: Run | undefined;
}) {
	const list = usePaged((offset, ctx) => listen.tracksOf({ uri: collection.uri, offset }, ctx));
	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-end gap-4">
				<Cover className="size-20 sm:size-28" src={collection.image} />
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<p className="text-xs capitalize text-muted-foreground">{collection.kind}</p>
					<h2 className="truncate text-lg font-semibold">{collection.name}</h2>
					<p className="truncate text-muted-foreground">{collection.by}</p>
				</div>
			</div>
			<div className="flex items-center gap-2">
				<Button variant="ghost" size="sm" onClick={onBack}>
					<ArrowLeftIcon data-icon="inline-start" />
					Back
				</Button>
				{run !== undefined && (
					<Button size="sm" onClick={() => run((control, ctx) => control.play({ context: collection.uri }, ctx))}>
						<PlayIcon className="fill-current" data-icon="inline-start" />
						Play
					</Button>
				)}
			</div>
			{list.error && <ErrorLine text={list.error} />}
			{list.items === undefined ? (
				!list.error && <Loading />
			) : list.items.length === 0 ? (
				<Nothing title="No tracks to show">Spotify shows the tracks of playlists you own or follow.</Nothing>
			) : (
				<ItemRows
					context={collection.uri}
					items={list.items}
					numbered={collection.kind === "album"}
					playingUri={playingUri}
					run={run}
				/>
			)}
			<More pending={list.pending} shown={list.next !== null} onMore={list.more} />
		</div>
	);
}
