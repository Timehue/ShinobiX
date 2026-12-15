# ShinobiX

![CI](https://github.com/Timehue/ShinobiX/actions/workflows/ci.yml/badge.svg)

Shinobi Journey is a browser ninja MMORPG, currently in **live public beta**.
Play it at [shinobijourney.com](https://shinobijourney.com/).

You build one shinobi over months: training stats and jutsu, taking missions and
hunts, joining a clan, raising companions, and fighting turn-based tactical
battles where positioning, chakra and cooldowns matter. Combat, rewards and saves
are resolved on the server.

![Shinobi Journey landing page](docs/media/landing.jpg)

| Character creation | Village selection |
| --- | --- |
| ![Character creation](docs/media/character-creator.jpg) | ![Village selection](docs/media/village-select.jpg) |
| ![Bloodline selection](docs/media/shot-bloodlines.png) | ![A story scene](docs/media/shot-village.png) |

## Stack

- **Server:** Node 24, Express 5, TypeScript, Socket.IO, Supabase Postgres
- **Client:** React 19, Vite 8, TypeScript, Three.js
- **Hosting:** Railway, built from source with Docker

## Running it locally

Requires the Node version in `.nvmrc`.

```bash
npm ci
npm test
```

UI work only (small mock API, no game backend), on `https://127.0.0.1:50891/`:

```bash
cd shinobij.client
npm ci
npm run dev
```

Full game against an in-memory store, no database needed (PowerShell):

```powershell
npm run build
$env:NODE_ENV = "test"
$env:SHINOBIX_QA_MEMORY_KV = "1"
$env:SESSION_SECRET = "local-qa-session-secret-at-least-32-characters"
$env:ADMIN_PASSWORD = "local-qa-admin-password"
$env:DISABLE_SCHEDULED_JOBS = "1"
$env:DISABLE_SNAPSHOT_CRON = "1"
node dist/server.js
```

Then open `http://127.0.0.1:3000/`. The in-memory store only starts when
`NODE_ENV=test`. Production needs the database variables in `.env.example`.

Screen and component changes also need the Playwright suites in
`shinobij.client/`; `npm test` never opens a browser.

## Layout

| Path | Contents |
| --- | --- |
| `server.ts` | Express entry point; serves the API and the client build |
| `api/` | Game endpoints. Files starting with `_` are shared helpers |
| `shared/` | Code used by both server and client |
| `shinobij.client/` | The game client |
| `mobile/`, `android/` | Mobile wrappers |
| `workers/` | Background workers |
| `supabase-migrations/` | SQL migrations |
| `scripts/`, `tools/` | Build, test and asset tooling |
| `docs/` | Design notes, runbooks and audits |

## Documentation

- [Live Product Status](docs/LIVE_PRODUCT_STATUS.md): what is live today
- [Roadmap](docs/ROADMAP.md)
- [Auth and anti-cheat patterns](docs/auth-and-anti-cheat-patterns.md)
- [Railway setup](docs/RAILWAY_SETUP.md) and [release checklist](docs/RELEASE_CHECKLIST.md)
- [Media kit](docs/MEDIA_KIT.md)

## Community and contributing

Join the [Discord](https://discord.gg/usr3vzykBh). Bug reports are welcome as
issues. This is a solo-maintained game, so outside pull requests may not be
merged.

Report security problems privately through
[vulnerability reporting](https://github.com/Timehue/ShinobiX/security/advisories/new),
and read [the policy](.github/SECURITY.md) before testing: the game has real
player accounts.

## License

Source-available, not open source. See [LICENSE](LICENSE). Copying,
redistributing, hosting an instance, or reusing the art, audio, story or names
requires written permission.
