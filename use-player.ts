// What the player's page and the sidebar's mini player share: the hold's types, what plays (read now and every few
// seconds while the page shows), its progress moving on between reads, and times as people read them.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type Held, useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Playback, PlayerKind } from "./contract.ts";

export const READ = ["account"] as const;
export type PlayerHeld = Held<typeof PlayerKind.contract, typeof READ>;
export type Listen = NonNullable<PlayerHeld["can"]["listen"]>;
export type Control = NonNullable<PlayerHeld["can"]["control"]>;
export type Manage = NonNullable<PlayerHeld["can"]["manage"]>;

/** How often what plays is read again while the page shows. */
const EVERY = 4000;

/**
 * What plays: `undefined` until first read, `null` when nothing does. `read` reads it again now; `set` changes it here
 * until the next read (a press shown at once). Reads only while `on` and the page is visible.
 */
export function usePlayback(listen: Listen | undefined, on: boolean) {
	const { overlap } = useAction();
	const [playback, setPlayback] = useState<Playback | null>();
	const [error, setError] = useState<string>();
	// The newest read wins: an older answer arriving late is dropped.
	const asked = useRef(0);
	const read = useCallback(() => {
		if (listen === undefined) return;
		const n = ++asked.current;
		void overlap((ctx: Context) => listen.now({}, ctx)).then((result) => {
			if (n !== asked.current) return;
			if (result.kind === "failed") return setError(result.error);
			setError(undefined);
			// Progress counts from when the answer came, on this page's clock.
			setPlayback(result.value === null ? null : { ...result.value, at: Date.now() });
		});
	}, [listen, overlap]);
	useEffect(() => {
		if (!on || listen === undefined) return;
		read();
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") read();
		}, EVERY);
		const visible = () => document.visibilityState === "visible" && read();
		document.addEventListener("visibilitychange", visible);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", visible);
		};
	}, [on, listen, read]);
	/** Reads again soon: Spotify takes a moment to apply a command. */
	const settle = useCallback(() => {
		setTimeout(read, 350);
		setTimeout(read, 1500);
	}, [read]);
	const set = useCallback((change: (now: Playback) => Playback) => {
		asked.current++;
		setPlayback((now) => (now === null || now === undefined ? now : change(now)));
	}, []);
	return { playback, error, read, settle, set };
}

/** The item's progress now, moving on while it plays. */
export function useProgress(playback: Playback | null | undefined): number {
	const [now, setNow] = useState(() => Date.now());
	const playing = playback?.playing === true;
	useEffect(() => {
		if (!playing) return;
		const timer = setInterval(() => setNow(Date.now()), 500);
		return () => clearInterval(timer);
	}, [playing]);
	if (playback === null || playback === undefined) return 0;
	const duration = playback.item?.durationMs ?? 0;
	const moved = playing ? Math.max(0, now - playback.at) : 0;
	const at = playback.progressMs + moved;
	return duration > 0 ? Math.min(at, duration) : at;
}

/** `ms` as m:ss, or h:mm:ss past an hour. */
export function clock(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = String(seconds % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The address to register at Spotify for this page: Auth's callback here, `localhost` written as Spotify takes it. */
export function redirectUri(path: string): string {
	const url = new URL(path, window.location.origin);
	if (url.hostname === "localhost") url.hostname = "127.0.0.1";
	return url.href;
}
