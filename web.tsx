// The player on the page: its view, Spotify's row and the mini player in the coding app's sidebar, the texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { PlayerKind, PlayerView } from "./contract.ts";
import "./kit/kit.css";
import { messages } from "./messages.ts";
import { Player } from "./player.tsx";
import { BOTTOM_SECTION, PLAYER_ROW, TOP_SECTION } from "./rail.tsx";
import { SpotifyIcon } from "./spotify-icon.tsx";
import { READ } from "./use-player.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailSections, [TOP_SECTION, BOTTOM_SECTION]);
	self.contribute(CodingRailRows, [PLAYER_ROW]);
	thingPage(self, PlayerKind, {
		title: messages.message("kindTitle"),
		icon: SpotifyIcon,
		views: [{ id: PlayerView, title: messages.message("view"), area: "main", component: Player, read: READ }],
	});
});
