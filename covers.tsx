// Covers on the page: Spotify's images come through the player (`cover`, a `data:` URL each), as the page's CSP takes
// images from Pi alone. Each address is asked once per page and kept while it lives.
import type { Context } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { cn, DiscIcon } from "./kit/kit.js";
import type { Listen } from "./use-player.ts";

/** What each address became: its `data:` URL, or a promise of it. */
const known = new Map<string, string | Promise<string | null>>();

const Loader = createContext<((url: string, ctx: Context) => Promise<string>) | undefined>(undefined);

/** Lets the covers below load through `listen`. */
export function Covers({ listen, children }: { readonly listen: Listen | undefined; readonly children: ReactNode }) {
	const load = useMemo(
		() => (listen === undefined ? undefined : (url: string, ctx: Context) => listen.cover({ url }, ctx)),
		[listen],
	);
	return <Loader.Provider value={load}>{children}</Loader.Provider>;
}

/** The `data:` URL for `src`, once loaded; undefined until then or without one. */
function useCover(src: string): string | undefined {
	const load = useContext(Loader);
	const { overlap } = useAction();
	const now = known.get(src);
	const [data, setData] = useState(typeof now === "string" ? now : undefined);
	useEffect(() => {
		if (src === "" || load === undefined) return setData(undefined);
		const had = known.get(src);
		if (typeof had === "string") return setData(had);
		let live = true;
		const pending =
			had ??
			overlap((ctx) => load(src, ctx)).then((result) => {
				const value = result.kind === "done" ? result.value : null;
				if (value === null) known.delete(src);
				else known.set(src, value);
				return value;
			});
		known.set(src, pending);
		void pending.then((value) => live && setData(value ?? undefined));
		return () => {
			live = false;
		};
	}, [src, load, overlap]);
	return src === "" ? undefined : data;
}

/** A cover, or a mark where there is none (yet). */
export function Cover({
	src,
	className,
	round,
}: {
	readonly src: string;
	readonly className?: string;
	readonly round?: boolean;
}) {
	const data = useCover(src);
	return data === undefined ? (
		<span
			className={cn(
				"flex shrink-0 items-center justify-center bg-muted text-muted-foreground",
				round ? "rounded-full" : "rounded-md",
				className,
			)}
		>
			<DiscIcon className="size-1/2 max-h-8 max-w-8" />
		</span>
	) : (
		<img
			alt=""
			className={cn("shrink-0 bg-muted object-cover", round ? "rounded-full" : "rounded-md", className)}
			src={data}
		/>
	);
}
