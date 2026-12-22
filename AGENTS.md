# For agents working here

SpotiPi, a Pi Roam plugin (`jalco.spotify`): the repository's root is the plugin, `ui/` the shadcn/ui kit it is drawn
with, built into `kit/`. This repository is public. `CLAUDE.md` is this file.

## Before you change anything

- Read Pi Roam's own docs instead of guessing: the `pi__docs__tools` tools (start with `pi:pi-roam`, `pi:plugins`).
- Import only what plugins may: `@earendil-works/pi-roam/v1…` and the host packages.
- Spotify's Web API changed in 2026 (the Personal tier, `/playlists/{id}/items`, `/me/library`, search limited to
  10): check its changelog before using an endpoint.

## Rules

- **Stored data.** A change to the stored `account` value (`server.ts`), even an optional field, bumps its version and
  `migrate` takes the old one.
- **`package.json`.** Leave out `peerDependencies` and `dependencies`: a changed one puts the plugin in "needs install".
- **Secrets.** The Client ID and the refresh token live in Pi's vault (`Secrets`), the access token in the server's
  memory. Never in state, a file, a log, an error, the page or a tool's answer. Spotify's own words stay out of errors.
- **The kit.** `ui/src/components/ui` is shadcn's code: add with `npx shadcn@latest add <name>`, export it from
  `ui/src/index.ts`, run `npm run build` in `ui/`, commit `kit/`. Everything drawn sits in `[data-ui="spotify"]`;
  what another plugin draws there (Auth's sign-in form) in `data-guest-of="spotify"`. No Elanor in what we draw.
- **Colours** are Pi Roam's `--semantic-*` tokens or the kit's names for them.
- **Screens.** Check at 1280, 962×676 and 390 wide. What hover shows needs another way in by touch.
- **People decide.** Nothing pushes, merges or removes work without a person's press. Agents change what plays only
  when the person asks.
- **Nothing private** in code, tests or screenshots (`screenshots/` is ignored).

## Checking

Link the running Pi's packages as `node_modules` (ignored), then:

```sh
node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.ts"
npx -p typescript@5.9 tsc -p .
npx @biomejs/biome@2.3.5 check .
```

After an apply, check that `jalco.spotify` says `loaded`, and look at the page.

## Commits

Conventional Commits, one change each, `CHANGELOG.md` updated. No mention of AI tools as authors.
