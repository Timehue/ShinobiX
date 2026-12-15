# Economy reference

Status: **current reference**, checked against `main` on 2026-12-13.
The code is the authority. When this file and the code disagree, the code wins
and this file is the one to fix. Dated plans such as
`docs/economy-rebalance-2026-10.md` explain why the numbers are what they are;
they are history, not the live values.

## Where the numbers live

- **Generated exports (CI-checked):** `docs/generated/economy-faucets.csv`,
  `docs/generated/economy-sinks.csv` and `docs/generated/economy-model.json`,
  written by `scripts/export-tooling-handoffs.mjs` and checked by
  `npm run check:tooling-handoffs`. Use them for per-item and per-mission
  amounts (shop prices, crafting costs, mission payouts, hunt rolls).
- **Shared formulas:** the modules under `shared/` named below, used by both
  server and client so previews match payouts.
- **Server dials:** env overrides read through `economyDial`. Each dial's code
  default is the live value; an out-of-range value falls back to the default.

What the exports do **not** cover yet: the PvP purse, war purses, Hollow Gate,
Endless Spire, the weekly and world bosses, bank interest, Tebex purchases,
Chronicle Points and Tide Coins. Those are listed below with their source files.

## Core formulas

| Rule | Value | Source |
|---|---|---|
| Economy anchor A(L), ryo per active minute | `min(300, 20 + 4L)` | `shared/economy-anchor.ts` |
| Daily login ryo | `min(8000, 500 + 100 × level)` | `api/player/_daily-login.ts` |
| Login streak shards | 5 every 7th claim day (streak never resets); 2 on claim days 2 and 3 | `api/player/_daily-login.ts` |
| PvP win purse | `13.5 × PVP_PURSE_SCALE × A(lower fighter's level)`; flat 75 when the scale is 0 | `api/pvp/_valid-fight.ts` |
| PvP same-pair weights | 1, 1, 0.5, 0.25, then 0 from the 5th fight a day | `api/pvp/_valid-fight.ts` |
| Bank interest | 0.1% per Bank level to 5% at level 50; principal cap 20M; payout cap 1M per day | `shared/bank-interest.ts` |
| Player trade | 10% of every transfer is burned | `api/player/_trade-core.ts` |
| Sunscar Exchange | 5% fee on each sale | `shared/sunscar-exchange.ts` |
| Black market | 75,000 ryo per pull (half with a certificate), 10 pulls a day | `api/festival/_black-market.ts` |
| Fate Shard packs (Tebex) | 35 / 155 / 420 / 900 shards for $5 / $20 / $50 / $100 | `shared/shard-packages.ts` |

## Daily stat-point budgets

Level comes from stat points earned (`earnedForLevel` in `api/_xp-engine.ts`);
character XP is retired.

| Budget | Value | Source |
|---|---|---|
| Hunt claims, field claims and PvE wins (shared) | 120 a day, dial `DAILY_STAT_POINT_CAP` (0-300) | `shared/combat-growth-rules.ts`, `api/_stat-growth.ts` |
| PvP wins (separate) | 50 a day | `shared/combat-growth-rules.ts` |
| PvE win roll | 0-3 points | `shared/combat-growth-rules.ts` |
| PvP win roll | 1-6 points | `shared/combat-growth-rules.ts` |
| Before 2026-11-02 UTC | one shared 60-point budget | `docs/operations/stat-budget-cutover-20261102.md` |

Idle training and one-time grants (story, Academy, Story Tower, Apex, weekly
bosses) sit outside both budgets.

## Currencies

Main faucets and sinks only. Per-item amounts are in the generated exports.

| Currency | Main faucets | Main sinks | Where to look |
|---|---|---|---|
| Ryo | missions, hunts, field work, AI fights, PvP and war purses, daily login, bank interest, Hollow Gate, Endless, bosses, pet expeditions, black-market payouts | shop, crafting, black-market stakes, hospital, cafeteria, trade burn, Exchange fee, war mercenaries and preparations, Kage stake | `api/missions/_mission-catalog.ts`, files above |
| Fate Shards | Tebex packs, login streak, hunts (chance roll), Endless milestones, Academy checklist, world chests | card packs, shard-priced shop items, profession change, stat respec, awakening rerolls, Hollow keys, named forge | `shared/shard-packages.ts`, `api/tebex/webhook.ts` |
| Chronicle Points | card duels (PvP win and loss), card PvE (dungeon, gate, garrison) | Basic card packs | `api/card-clash/_card-cp.ts` |
| Honor Seals | PvP and Vanguard, war crates, held territory | war declaration, mercenaries, clan seal pool, jutsu speed-ups | `api/clan/`, `api/village/` |
| Bone Charms, Aura Stones, Aura Dust, Hollow Shards | hunts, Hollow Gate, PvP (Aura Dust), clan exchange | bloodline forge, war preparations, Gate consumables and keys | `api/hollow-gate/`, `api/bloodlines/` |
| Tide Coins | Coast of Exiles activities | Coast of Exiles shop | `api/coast/` |
| Mythic Seals | none, by standing ruling; balances from before the ruling can still be spent | bloodline forge | `api/bloodlines/_forge.ts` |

Not tradeable between players: Honor Seals and Mythic Seals.

## Telemetry

Implemented in `api/_economy.ts` (`recordEconomyTxn`, and
`recordEconomySaveDeltas` for a write that logs whatever its save diff moved), read by `api/admin/economy.ts` and the admin Diagnostics panel.
Everything is in the `kv_store` table.

| Key | Holds | Kept |
|---|---|---|
| `econ:agg:<currency>` | running `{created, destroyed}` | until a server reset |
| `econ:day:<YYYY-MM-DD>:<currency>` | per-source `{c, d, n}` for the day | 400 days |
| `econ:pday:<date>:<player>` and `econ:pidx:<date>` | per-player day rows and the day's player index | 45 days |
| `econ:txns` | the last 1,000 low-frequency transactions | rolling |
| `ledger:currency:<player>` | mirror of the player's balances, written with the save | permanent |
| `save-snapshot:<player>:<ts>` | daily save snapshots, useful for wealth history | 90 days |

Rules the readout applies:

- **Transfers** (`sunscar.exchange`, `bank.transfer`, `clan.seal-pool.donate`,
  `clan.seal-pool.distribute`) are kept out of `econ:agg`; the Exchange fee and
  any spend from the clan seal pool are logged separately as the real sinks.
- **Real-money purchases** (`tebex.shards`) count in `econ:agg` and the day
  rows, but not in the per-player exploit alarm or "Fate Shards earned".
- **Admin balance corrections** (any source starting `admin.`: `admin.save-edit`,
  `admin.snapshot-restore`, `admin.reconcile.stake-refund`,
  `admin.title-revoke.refund`) count in `econ:agg` and the day rows under their
  own source, but are not player earnings or spending: the exploit alarm,
  "Fate Shards earned", the PvP purse and the sink-reach counts leave them out.
- **Exploit alarm** (report only): more than 250,000 play-earned ryo a day
  excluding bank interest, bank interest above its 1M cap, or more than 52
  play-earned Fate Shards a day.

**Coverage.** Every route the writer census
(`api/_economy-writer-census.test.ts`) finds changing a currency now logs it,
and `PENDING_CURRENCY_WRITERS` is empty, so a new writer fails the test until it
logs. Autosaves log what they moved as `save.autosave` (`save.first` for a new
character's starting purse). Admin save edits, snapshot restores and stake
refunds an admin reconciles log under their `admin.` sources.

Hollow Gate runs: loot is credited to the save as it drops, and every spend
made during a run (consumables, attunement, forging a key) logs its own sink.
When a run ends (extract, death, trap death, combat death or Sanctify), the
route logs only the loot the player keeps: the run's ledger credit less any
amount clawed back at settle. A spend made mid-run is therefore counted once.

Paths that are not logged by design: Hollow Gate runs that expire or are
replaced without settling, and requests that fail after the save commits but
before the log write.

## Open questions

- **Mythic Seals** have no faucet (standing ruling), but S-rank Awakening still
  shows a 100-seal progress bar and the "Hold 10 Mythic Seals" achievement
  cannot be earned (`docs/economy-rebalance-2026-10.md` section 10).
- Clan missions can be claimed again weekly without new play
  (`docs/economy-rebalance-2026-10.md` section 10, still open).
- Several flat faucets were never re-anchored to A(L), for example the world
  boss and map control payouts.
- The $100 shard tier equals one full legendary loadout. `shared/shard-packages.ts`
  records this as a deliberate choice; revisit it if the gear ladder is
  re-costed.
