# Space Engineers Wiki (self-hosted)

A complete, ad-free Space Engineers (1) reference generated straight from the
game's own definition files, in the style of our
[Mindustry wiki](https://github.com/BlaiseBaptist/mindustry-wiki).

- `dumper/dump.mjs` reads the Dedicated Server's `Content/Data` folder
  (`vendor/se1`) with `fast-xml-parser` and writes `build/data.json`. It reads
  every block in `CubeBlocks/*.sbc`, the components, physical items, ammo
  magazines, blueprints and blueprint classes, build-menu categories, variant
  groups, research groups, ammo and weapon definitions, hand tools, gases,
  voxel materials and planet generators. Names and descriptions come from
  `Localization/MyTexts.resx`. The dumper adds up block mass and integrity from
  the components, works out cargo volumes and hydrogen use, and tags DLC blocks
  with their pack names. Entries with `<Public>false</Public>` are kept but
  marked hidden, so they stay out of listings. The dump fails on references it
  can't resolve, such as an undefined component or recipe item, a duplicate id,
  an unknown blueprint class or a DLC with no English name. Stale
  cross-references the game itself ignores (variant groups or class entries
  naming blocks and blueprints that no longer exist, critical-component indexes
  past the list) go into `data.quirks` instead.
- `gen/gen.mjs` turns that JSON into a static site in `build/site`:
  - a page per block: grid size, dimensions, mass, integrity, PCU, build time,
    the build components in order with the critical stack marked, DLC, type
    stats (thrust and fuel, power, storage, refining or assembly speed, range…),
    its other-grid twin, its variant group and what unlocks it;
  - the block list by category, with a large/small grid filter and sortable
    tables;
  - a comparison page for thrusters, power, batteries, cargo, tanks and
    production;
  - components with their recipes and every block that uses them;
  - ores and ingots with refinery yields and throughput;
  - every blueprint and the blocks that run it;
  - ammo, tools and hand weapons, other items, and planets with gravity,
    atmosphere and ore depths;
  - instant search.
- The server files ship no textures, so blocks and items get tinted text tiles
  in place of icons.
- `build.sh` pulls fresh game data (`scripts/pull-data.sh`; skip with
  `NO_PULL=1`), re-dumps and regenerates, then swaps the new site in.

## Develop

```sh
NO_PULL=1 ./build.sh # dump vendor/se1 and generate build/site
./build.sh           # same, after pulling the latest server data
npm test             # dumper (fixture + vendor data), generated site, server
packages/wiki-serve/target/release/wiki-serve 8000   # serve build/site on http://127.0.0.1:8000 (dev theme)
```

## Data

A Mac can't run steamcmd natively, so `scripts/pull-data.sh` runs on Linux:
locally on war, or over ssh to war from a Mac. It fetches the free Space Engineers Dedicated
Server (Steam app 298740) anonymously with steamcmd and records the Steam build
id. The script then copies only the `.sbc` definitions and English text into
`vendor/se1` (git-ignored). The Dedicated Server ships no icons or other
textures. Set `DATA_HOST` to use another Linux box.

## Hosting

- The server, `packages/wiki-serve` (Rust, built by `build.sh`), serves `build/site` on 127.0.0.1:8755. It allows only GET and HEAD
  for static files, with no directory listings, no dotfiles and security
  headers. Any other port, or `--dev`, adds the dev theme in `hosting/dev-theme.css`;
  the default port is in `hosting/serve.conf`.
- The site is its own Tailscale node, `space-engineers`: a userspace tailscaled
  (`wiki-tailscaled@space-engineers.service` on war, from mindustry-wiki, state in
  `~/.local/state/ts-space-engineers`) whose Funnel points straight at
  the server on 127.0.0.1:8755 (`hosting/space-engineers-wiki.service`).
  There's no nginx in front.
- `hosting/space-engineers-wiki-build.timer` rebuilds the site nightly at 06:27.
  Only one build runs at a time.

Live site: <https://space-engineers.tail2b35ba.ts.net>. Every page links to
`/wikis/`, which lists the sister wikis.

Deploy: `./deploy.sh` fast-forwards to `origin/main`, runs `build.sh`, installs or restarts
the `space-engineers-wiki.service` systemd user unit on war and checks that it answers.

Space Engineers is © Keen Software House; this site is not affiliated with them.

## Shared styling

`gen/base.css` is the design system all our wikis share: header, nav, search,
tables, chips, cards, buttons, footer and 404. It uses only CSS variables for
color. Each site's `gen/style.css` defines its own palette in `:root` (here:
the game's own HUD colors from `Hud/Default.sbc`: pale cyan, slate and warning yellow) plus site-specific rules. `gen/wikis.mjs` holds
the shared list of wikis behind the `/wikis/` page.

The canonical copies of `base.css`, `wikis.mjs`, `tests/base-css.test.mjs` and
`tests/wikis.test.mjs` live in mindustry-wiki. Edit them there and run its
`scripts/sync-shared.sh` to copy them here byte for byte.
