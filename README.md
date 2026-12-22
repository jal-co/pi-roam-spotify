<p align="center">
  <img src="https://shieldcn.dev/header.svg?image=https%3A%2F%2Fraw.githubusercontent.com%2Fjal-co%2Fpi-roam-spotify%2Fmain%2Fdocs%2Fheader-wide.png&title=SpotiPi&subtitle=Spotify+in+Pi+Roam&logo=https%3A%2F%2Fraw.githubusercontent.com%2Fjal-co%2Fpi-roam-spotify%2Fmain%2Fdocs%2Fpi.png&font=geist&overlay=0&align=left&size=wide" alt="SpotiPi: Spotify in Pi Roam" />
</p>

<p align="center">
  <a href="https://pi.dev/roam"><img src="https://shieldcn.dev/badge/Pi%20Roam-1.10%2B.svg?logo=lu:Puzzle" alt="Pi Roam 1.10+" /></a>
  <a href="https://www.spotify.com/premium/"><img src="https://shieldcn.dev/badge/Spotify-Premium.svg?logo=spotify&logoColor=brand" alt="Spotify Premium for the controls" /></a>
  <a href="LICENSE"><img src="https://shieldcn.dev/github/license/jal-co/pi-roam-spotify.svg" alt="License" /></a>
  <a href="https://github.com/jal-co/pi-roam-spotify/commits/main"><img src="https://shieldcn.dev/github/last-commit/jal-co/pi-roam-spotify.svg" alt="Last commit" /></a>
  <a href="https://github.com/jal-co/pi-roam-spotify/stargazers"><img src="https://shieldcn.dev/github/stars/jal-co/pi-roam-spotify.svg" alt="Stars" /></a>
</p>

---

Spotify inside [Pi Roam](https://pi.dev/roam): what's playing, the controls, search and the queue, your devices, your
playlists and liked songs, and tools for your agents to do the same when you ask them ("put on something calm", "skip
this", "what's playing?").

It uses Spotify's Web API through an app of your own, so the sign-in and its limits are yours alone.

![SpotiPi: the player with a playlist open, and the mini player in the sidebar](docs/spotipi.png)

## What it adds

- **A mini player** in the coding app's sidebar: what plays, with previous, play or pause, and next. Its title opens
  the player: the cover, title and progress, shuffle, previous, play or pause, next, repeat, a heart for your liked
  songs, the volume and the device it plays on. Below that are **Search**, **Up next**, **Playlists** and **Liked**.
  Press a row to play it and **+** to queue it. An album or a playlist opens to its tracks.
- **Your sidebar, your way**, from the player's settings menu (the gear): the mini player, a SpotiPi row, the mini
  player's cover, progress, controls and mark, and whether it sits at the top or the bottom.

  <img alt="The settings menu: the sidebar's parts and place, Spotify's dashboard, another app, sign out" src="docs/settings.png" width="320">

- **Agent tools** under `jalco__spotify__player`: `account`, `now`, `devices`, `up-next`, `search`, `playlists`,
  `liked`, `tracks-of`, `play`, `pause`, `next`, `previous`, `seek`, `volume`, `shuffle`, `repeat`, `queue`,
  `transfer` and `like`. Agents read with Viewer and change what plays as the session's agents; they never get a token.

## Setup

You need Pi Roam 1.10 or later, and Spotify Premium for the controls. A Free account still shows what plays, search
and the library.

SpotiPi is a Pi Roam plugin (`jalco.spotify`), not a Pi CLI extension: it doesn't load in the `pi` command line.

### Install

From a terminal on the machine Pi Roam runs on, from git:

```sh
pi-roam plugin install git:github.com/jal-co/pi-roam-spotify
```

Or from a folder, which loads in place: edit it, then press **Apply** on the Plugins page to reload it.

```sh
git clone https://github.com/jal-co/pi-roam-spotify
pi-roam plugin install "$PWD/pi-roam-spotify"
```

Or in Pi Roam itself: **Plugins → Add plugin**, paste the source (the git address or the folder's path), press
**Look up**, check that it finds `jalco.spotify`, then press **Install**. A git install from a terminal may ask for
`--yes`. To remove it, open its source under **Plugins** and remove it.

A plugin runs on the machine that hosts your Pi, so read its code before you install it.

### Connect Spotify

Then open **SpotiPi** at the bottom of the sidebar. The page walks you through it:

1. Make an app on [Spotify's developer dashboard](https://developer.spotify.com/dashboard): **Create app**, any name,
   tick **Web API**.
2. Add the **Redirect URI** the page shows, such as `http://127.0.0.1:<port>/x/pi.auth/callback`. Spotify accepts a
   loopback address only as `127.0.0.1`, never `localhost`. If you open Pi at another address too (a phone, Radius),
   add that one as well.
3. Paste the app's **Client ID** and press **Save**, then **Sign in**.

A new app is in Spotify's Personal tier: it serves you and up to five people you add under **User Management**, and
its owner needs Premium.

## Where your sign-in lives

The Client ID and the sign-in's refresh token are kept in Pi's vault (`pi.secrets`), encrypted, bound to the player
and gone with it. The file vault works on any system; on macOS you can move its key to the Keychain under
**Settings → Things → Vault**. The access token stays in the server's memory, an hour at most. Nothing is written to a
file, a log, the page or a tool's answer. **Sign out** or **Use another app** removes them from the vault.

The sign-in is Spotify's authorization code flow with PKCE, so no client secret is needed. The browser comes back to Pi
Roam's own sign-in callback. Where it can't (Pi opened from another device), paste the address the browser ended on.

## Changing it

```sh
ln -s "<Pi Roam's node_modules>" node_modules   # the running Pi's packages; ignored by git
node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.ts"
npx -p typescript@5.9 tsc -p .
npx @biomejs/biome@2.3.5 check .
```

The UI is drawn with a [shadcn/ui](https://ui.shadcn.com) kit, built into `kit/` from `ui/`. After changing a
component or a Tailwind class: `cd ui && npm install && npm run build`. Then Apply on Pi's Plugins page, or run
`pi-roam apply`.

## License

[MIT](LICENSE). [`CREDITS.md`](CREDITS.md) lists the work of others included here.
