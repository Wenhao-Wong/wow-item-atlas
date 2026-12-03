# Third-party notices

The root MIT license covers original application code and documentation contributed to this repository. Existing third-party material retains its own license and copyright notices.

- The vendored Sites Vite plugin is copyright OpenAI, MIT licensed. See `scripts/vite/sites-vite-plugin.LICENSE`.
- The vendored shadcn Tailwind stylesheet is copyright shadcn, MIT licensed. See `vendor/shadcn-tailwind-4.13.0.LICENSE.md`.
- Runtime and development dependencies are governed by their respective package licenses; see `package.json` and `package-lock.json`.

## Game data and external services

This repository does not redistribute the local `data/seed.json`, personal database files, user backups, or deployment credentials. The MIT license does not grant rights to third-party game data, articles, names, trademarks, or images.

The application queries [无限图鉴 wuxianwow.com](https://wuxianwow.com/about) using its public read-only interface. Retain direct source attribution, version/verification context and uncertainty. Consult the [source's terms](https://wuxianwow.com/legal) before collecting, republishing or using its data. Do not mirror the site. Source availability and terms may change independently of this project.

Depending on the queried record, upstream references can include Spyglass, QuestieDB (Questie team), EG Link and Polestar player recordings. These are attributed as references for game data; their datasets are not included or relicensed by this repository.

World of Warcraft and associated game content and marks belong to Blizzard Entertainment and their respective owners. This is an unofficial project and is not affiliated with Blizzard Entertainment or NetEase.
