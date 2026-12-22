// SpotiPi's mark: Spotify's, in the text's colour (the palette has no brand green), with Pi's own mark over its corner.
// Spotify's path is Simple Icons' (CC0); the mark is Spotify's trademark, used here to name Spotify. Pi's mark is
// Pi Roam's `PiMark`, in its own colours.
import { PiMark } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import styles from "./spotify-icon.module.css";

const PATH =
	"M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z";

const BOX: CSSProperties = { position: "relative", display: "inline-flex", flexShrink: 0, width: "1em", height: "1em" };
/** Pi's mark on a chip of the page's background, so it reads over the circle. */
const BADGE: CSSProperties = {
	position: "absolute",
	right: "-0.1em",
	bottom: "-0.1em",
	display: "flex",
	width: "0.46em",
	height: "0.46em",
	padding: "0.04em",
	borderRadius: "0.08em",
	background: "var(--semantic-color-background-surface)",
};

/** SpotiPi's mark, 1em square (a `className` with a size sets it: `size-4`). */
export function SpotifyIcon({ className }: { readonly className?: string }) {
	return (
		<span aria-hidden="true" className={className} data-spotipi-mark="" style={BOX}>
			<svg aria-hidden="true" fill="currentColor" height="100%" viewBox="0 0 24 24" width="100%">
				<path d={PATH} />
			</svg>
			<span className={styles.pi} style={BADGE}>
				<PiMark size={16} />
			</span>
		</span>
	);
}
