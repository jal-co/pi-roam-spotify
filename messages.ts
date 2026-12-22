// The texts people read: the kind's title, its view's, its ticks' labels.

import { spotifyPlugin } from "./plugin.ts";

export const messages = spotifyPlugin.messages({
	en: {
		kindTitle: "SpotiPi",
		view: "Player",
		tickRead: "See the sign-in",
		tickListen: "See what plays, search and the library",
		tickControl: "Change what plays",
		tickAgents: "Agents change what plays",
		tickManage: "Sign in and settings",
		signIn: "Sign in to Spotify",
		signInAgain: "Sign in again",
		signInBrowser: "In the browser",
		/** A refusal of the server's, already in words for the person. */
		said: (text: string) => text,
	},
});
