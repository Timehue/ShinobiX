# Shinobi Journey game audit

Review started 19 December 2026. This covers the local client, game services, shipped art and media. The browser checks use fixture players and isolated test servers. No live account, payment, ranking, deployment or production save was changed.

## What players can do

Open **Tavern → Titles & banners** or **Profile → Avatar Banners**. Select a frame on a reward card to see it on the current portrait. The collection shows each requirement and progress toward it. A preview leaves the equipped frame alone until the player chooses **Equip banner** or **Remove banner**. The title manager below it has separate controls for earned titles and authored text. Existing custom titles, purchased styles and icons keep their prices and selections.

| Banner | Milestone |
| --- | --- |
| Lantern Row | Available immediately |
| First Light | First village chapter |
| Ninefold Dawn | All nine village chapters |
| Shrine Keeper | Pactbound in The First Pact |
| Sunken Court | Fourth age sealed in Echoes of War |
| Iron Fang | One credited Weekly Boss reward |
| Winter Hunt | Weekly Boss rewards in five different weeks |
| Twin Blades | One ranked 1v1 or 2v2 win |
| Wild Standard | One ranked companion win |
| Season Crown | First place in a ranked season |

Banners are optional, free and cosmetic. Previously credited progress counts. The client previews progress from the character and the server rechecks the stored record inside the versioned profile mutation. The save gains one optional banner ID. No migration or backfill is needed. General save writes cannot choose the frame. The public roster and Tavern expose the equipped art without exposing the underlying reward history. An explicit removal supersedes older chat decoration.

Chat keeps title ribbons, charms, rank, Kage and Legacy marks separate. Long titles wrap. Replies, drafts and errors stay with the selected room. An unavailable transcript offers retry. A confirmed post wins over an older in-flight read. A malformed delivery receipt leaves the draft available and asks the writer to check the room before sending again. The two-player test checks the actual SVG geometry seen by the recipient. All eight saved icons have distinct drawings. The seven ribbon palettes yielded an estimated text contrast of at least 6.7 to 1 against their base surfaces, excluding shadow, outlines and antialiased edges.

## Screen coverage

The review index accounts for all 71 named screen destinations. The local gallery includes desktop and phone captures, interaction details, recovery states, comparisons where a baseline exists and 16 additional staff tabs. A screen capture covers the displayed state. It cannot establish every branch of a story or combination of save data.

| Area | What was checked |
| --- | --- |
| Entry, settings and recovery | Saved-route restoration, wordmark, missing or delayed responses, navigation back, focus and fallback controls |
| Identity and community | Tavern and Global, profile, public character, directory, messages, honors, banners, long names, fallback portraits and Home chat |
| Village and services | Village identities, maps, council, residences, treasury, shops, food, hospital, training, currency and inventory art |
| Story and exploration | Chapter hall and boss, confirmed rewards, The First Pact, Echoes of War, missions, festival, crisis, hunts, shrine, dungeons, catacombs, atlas, guides and logbook |
| Competition | Arena, battle towers, dojo, combat log, ranked lobbies, PvP results, weekly boss, party and clan battle views |
| Companions and collectibles | Showdown, pet arena and ladder, event views, progression, tile rooms, duels, marketplace, cards and equipment |
| Clans, territory and staff | Clan town, garrison, sector fights, war maps, staff sign-in, dashboard, editors, event controls, moderation and diagnostics |

### Interaction checks

In the Central Hub, keyboard and pointer checks covered the Crafter, materials drawer, Weapons, Armor, Awakening Stone, Bloodline grades, Ancient Archives, Relic Dungeons and Celestial Tower. All 45 materials fit in the expanded list. The equipment controls have individual names and the weapon and armor tabs expose their selected state. At both main widths, the PvP log opened from the victory summary with Enter, and the return button restored the result. Clan battles now leave the hidden village controls out of the keyboard order.

At 390 pixels the skip link and the Privacy request, Delete account and Notices links all became reachable. The Pet Ladder help disclosure now gives the player at least 44 pixels of height. The earlier Town Hall capture moved the main panel down 104 pixels during startup. After reserving room for the top controls, the next capture measured zero cumulative layout shift at both 390 and 1,366 pixels. These are individual runs, and loading order can vary.

The staff menu uses the existing small paintings for all 16 categories. At 320, 390, 768 and 1,366 pixels the Pet Editor checks found 16 loaded icons, a single selected category and no clipped labels at each width. The portrait list loaded 28, 45, 119 and 161 images respectively before scrolling in this sample. After scrolling, all 161 portraits decoded at every width. The desktop and phone sweep of all 16 sections also checked 512 buttons. The selected-section checks cover presentation only. No staff permissions changed.

The world map ran at widths of 320, 360, 390, 480, 568, 667, 768 and 844 pixels. Each view contained all 83 sector markers. None of the fully visible markers retained an edge mask after the camera settled. The measured cumulative layout shift ranged from 0.00035 to 0.03987 in this sample. A separate test focused Sector 39 on a resize before the next camera update. All five tested sizes delivered the tap to that sector, including 844 × 390 where it previously reached Sector 41.

During a delayed return to Sector 40, the game uses the World Map painting behind the unpainted canvas. The loading message stays hidden on a quick connection. On a phone, an injected 503 response brought up a reachable 48-pixel-high Retry button. Retrying restored the character to the same sector. The 390- and 1,366-pixel previews each requested the room painting once. The desktop Retry target grew from 39 to 44 pixels high. All six captures of the waiting, failure and recovered states passed the automated accessibility and overflow checks.

The startup guard now waits for the entry stylesheet. A failed stylesheet can still have a browser object with zero rules. The guard recognizes that error, retries the same local asset once and moves keyboard focus to Reload if the second request fails. Chromium checks at 390 and 1,366 pixels covered a successful download, a slow response, one failure and two consecutive failures. All eight reached a styled Profile with 1,674 rules, no horizontal overflow and no unstyled game frames. Only the last scenario required a user reload.

The offline page draws its gate illustration inline. The Android shell loads the game mark from its bundled assets. Both offer a retry action. The service worker recovered from an initial 503 response with one shared retry for two tabs. With the network disconnected, the page made no extra resource requests. All eight browser layouts retained a reachable retry target at least 44 pixels on each side. The six default-size views fit without scrolling. Double text size at widths of 320 and 568 allowed vertical scrolling. The keyboard action reconnected once the network returned. Android static analysis and all 73 shell tests passed, including six offline layouts. These are widget tests. They do not establish behavior on physical devices or eligibility for store release.

Three phone replays interrupted a Dungeon claim with a 503, reloaded and double-clicked Claim. Two used free entry and one used a key. Each saved one redemption receipt and one legendary relic. The relic moved from loose inventory into a material stack at autosave and remained there on the next load. The test now checks the original award, the receipt and the total available to the forge.

The static content scan checked names, descriptions, combat text, artwork paths and duplicate identifiers in the technique, item, bloodline, companion, card and wanderer catalogs. It reported no errors or gaps.

The main desktop and phone sweeps use 1366 × 820 and 390 × 844 CSS pixels with reduced motion. They record visible screens, missing assets, horizontal overflow, browser errors and resource entries. Dedicated fixtures reach encounters that need an active session. Isolated views cover staff screens and states that require uncommon progression. A recovery fixture deliberately throws to exercise its three exits. Accessibility automation and manual checks are complementary. Painted backgrounds, motion and occlusion need separate inspection.

## Artwork and motion

Menus share brush lettering, ink and brass accents, village paintings and recognizable currency marks. Full-size illustrations stay available for close views. The central combat manifest now uses an original 288 × 288 Hollow Gate sentry in the Genin slot. The new WebP is 11,148 bytes. The previous portrait was 11,748 bytes.

The 20 December artwork inventory decoded 11,594 files totaling 885,046,090 bytes. The 88 contact sheets cover all of them. The index uses hashes, contact sheets and selected full-size inspections. It groups 131 sets of duplicate files. Identical assets may carry different gameplay references. Transparent animation frames can hold timing. They were kept. The map skips 45 verified transparent shadow layers only for the matching district revision. A changed art revision takes the normal loading path.

The sector registry contained 79 entries. The local check matched all 72 resident portraits to the production files and all 74 fitting sources, including the two starters, to their recorded hashes. Of the 72 residents, 22 have a separate display portrait. Both starters kept all ten of their public files and the five Cinderhold entries matched their asset identifiers and versions. The staged movement packs and source inventory were unavailable in both project folders. The full roster test requires those files to check the delivered movements against the portraits.

The delivered model check parses mesh data, vertex attributes, indices, animation samples, timestamps, embedded textures and JSON. Browser media checks load all four fonts, decode 138 audio files and sample eleven videos at three points each. These checks cannot grade every frame or guarantee audio balance on every device.

All five AAC village scores decoded 1.51–1.86 seconds short in Chrome. Their sample tables and opening offsets have been corrected. The compressed audio payloads are byte-identical to the originals. Both channels now align with their source tracks at the first sample and match their decoded lengths. The five ambient loops also match the length of each source in both compressed formats. The encoder now uses a continuous sample clock for music. The delivery check verifies content hashes for 40 effect and ambience masters, 80 compressed effects, five music sources and five AAC scores. The other eight audio files are independent MP3 tracks.

All 385 local avatar worker tests passed using mock dispatch, storage and recognition services. They exercised portraits, packaging at two resolutions, animation checkpoints, motion delivery and error recovery. The private portrait and movement release is absent. Fallback and fixture tests cannot certify generation from a live account portrait or publication to the production asset service.

The Chronicle check verifies both halves of each published card pair against the packaging manifest. All 547 full images and all 547 thumbnails matched. A fresh local encode differed for 110 thumbnails. Keeping the published hashes avoids replacing reviewed art because of encoder or filesystem differences. New cards without a recorded pair are checked against a fresh encode. Missing, damaged and swapped thumbnails failed the isolated fixtures, including replacements with newer file dates.

## Performance

The image comparisons measure encoded resource bytes on the local build. They do not predict frame rate, network latency or player load time. The Tavern comparison uses 30 messages, six distinct speakers and a 20-character edit. The store comparisons use the same slots at both widths and request the whole shelf so scrolling and lazy-load timing cannot change the sample.

| Sample | Before | After |
| --- | ---: | ---: |
| Timestamp formatting lookups during the edit | 600 | 0 |
| New time formatters during the edit | 20 | 0 |
| Shop art, 49 slots | 748,966 B | 459,444 B |
| Grand Marketplace art, 68 slots | 2,374,201 B | 907,385 B |
| Six dimmed shell backgrounds | 1,066,840 B | 215,592 B |
| Eleven dimmed room backgrounds | 1,341,156 B | 555,190 B |
| Four small clan crests | 107,212 B | 19,020 B |
| Three event and arena images | 119,512 B | 22,142 B |
| Stormveil courtyard on a standard-density phone | 239,906 B | 81,444 B |
| Three Dojo Circuit cards on a standard-density phone | 271,454 B | 110,310 B |

The courtyard and Dojo rows compare successive local builds at 390 CSS pixels wide. The courtyard occupied 430 layout pixels and each card occupied 396 before mobile scaling. At three times pixel density the same view selected the full 601,224-byte courtyard painting and all three original card paintings. At standard density the small courtyard also reused the ink panel in place of a separate 98,152-byte room image. The large files remain available.

Grouping shared menu modules reduced script and stylesheet requests for the Tavern from 109 to 95 on the phone and from 106 to 92 on desktop. The landing page went from 37 to 33 and from 36 to 32 respectively. Both builds used reduced motion at standard density. On the phone the new build requested 256,614 fewer bytes of images in Village Home and 161,144 fewer bytes in Dojo Circuit. The phone Tavern requested the same 15,450-byte banner sprite twice in the uncached run. Desktop requested it once. Production permits caching the sprite. Browser caching, compression and network conditions also affect the time a request takes.

The transcript and composer render separately. Desktop omits the phone menu and status chunks. On the 1,366 px Tavern fixture, those two requests previously carried 8,579 B and 2,247 B. The phone omits the inactive rail controls and defers the full profile card until the player opens You. Shared notices and celebrations remain available. The layout switches at 980 CSS pixels. A room header and its backdrop share one appropriately sized painting. Inventory and shop shelves select smaller variants at display size. The original item art stays available. Companion lobbies defer the 3D battle renderer until selection, a battle or a reconnect needs it. Idle sessions avoid loading story material when the trigger has no eligible beat.

The stylesheet optimizer shares repeated paths inside their original layers and conditions. An independent comparison expanded 26,351 selectors across 256 files with no selector or order differences. In that sample the new version saved 115,894 raw bytes and 3,872 gzip bytes relative to the original optimizer. Both runs used the same source, browser targets and minifier. These savings overlap the delivered bundle and should not be added to a screen's transfer savings.

Twenty residence and inventory textures saved 2,682,296 bytes in the production package. The originals remain available to the art pipeline. A dedicated test compares dimensions, every pixel’s alpha channel and the error in visible colors.

### Walking maps

The path builder now indexes each row and column by position, reuses the existing land index when placing walls and allows a pause while indexing diagonal steps. This keeps the same graph version. The comparison checked the full node sequence, neighbor order, boundaries and walls, plus terrain samples around all chunks. The synchronous result and a build forced to pause at every opportunity both matched the original.

| Region | Nodes | Directed steps | Boundaries | Walls | Terrain samples |
| --- | ---: | ---: | ---: | ---: | ---: |
| Village world | 37,334 | 220,636 | 669 | 4 | 142,848 |
| Coast | 18,289 | 94,018 | 318 | 0 | 124,384 |

In eleven alternating runs per version and region on the local Windows machine, median Node process CPU time for a synchronous build fell from 609 to 484 ms for the village world. The coast measured 125 ms in both versions. The warm-up and equivalence checks were separate. This host was also running tests. Scheduling, garbage collection and timer precision limit the comparison. The browser builds the graph in slices and overlaps the position request, so these figures do not measure a player's travel time.

In a separate Chromium test, nine timed runs alternated the old and new code after warming both. Median main-thread CPU time for synchronous construction fell from 353 to 319 ms for the village world and from 191 to 155 ms on the coast. In three sliced runs of the village world, the median elapsed time changed from 393 to 380 ms. These checks excluded server requests, art and drawing. They do not measure the time until movement is available.

### Existing service behavior

A synthetic 56,051-byte save produced 117 bytes of gallery data and 2,264 bytes of roster data between the store and server. Seven simulated membership reads over 52 padded saves in four villages each used two batches, 52 projected rows, 1,692 bytes and zero full-save reads. The existing indexed roster merge read 2,030 names for 2,000 players, compared with 3,938,525 in the benchmark’s linear reference. Those measurements describe existing code under controlled inputs. They exclude the network and real database latency.

## Progression and equipment

The local progression audit counted 100 Legacies, 146 global techniques, 139 priced catalog entries, 31 supply recipes and three equipment crafting fees. Earth, Wind, Lightning, Fire and Water each have 16 damage and 13 utility techniques. Each element has 576 total damage EP. Flicker is neutral. None of the supply recipes produced a positive resale margin before adding material costs. These checks cover default catalog data. Purchases, temporary overrides and live player balances are outside this sample.

| Level | Ryo per active minute | 30 minutes | 90 minutes |
| --- | ---: | ---: | ---: |
| 10 | 60 | 1,800 | 5,400 |
| 30 | 140 | 4,200 | 12,600 |
| 50 | 220 | 6,600 | 19,800 |
| 70 and 90 | 300 | 9,000 | 27,000 |

The figures use the assumptions in `scripts/progression-economy-audit.mts`. They describe the cost of spending time on an activity and exclude other daily income. Free frames preserve the existing equipment and currency paths.

## Battle balance

**Review ranked fairness before release.** Both simulators completed successfully at the command line. Their reports flagged balance problems. These are deterministic play policies in a neutral biome. Scores count draws as half a win. Player behavior, equipment choices and live matchmaking can produce different outcomes.

The competitive run covered 5,120 fights. It rotated four templates through eight profiles at five levels and flagged 12 results. Control was below the 40–60% target and Prevention was above it at every level. The opening player also exceeded the initiative threshold at levels 25 and 50.

| Level | Control | Prevention | First move | Supporter in paired matches |
| --- | ---: | ---: | ---: | ---: |
| 10 | 25.4% | 67.0% | 52.2% | 50.0% |
| 25 | 32.1% | 64.3% | 62.1% | 65.6% |
| 50 | 30.8% | 75.7% | 55.2% | 53.1% |
| 80 | 24.3% | 75.9% | 46.5% | 59.4% |
| 100 | 27.7% | 73.9% | 47.8% | 81.3% |

The last column comes from the separate 3,200-fight level and equipment run, which flagged 136 results. Its paired sample used 16 matching builds per level, both seats and both openers, giving 64 fights at each level. The regular account equipped 14 techniques and the Supporter equipped 15.

### Does the extra technique change the result?

A follow-up used the same five levels, seats, openers and equipment. At each level it tested 16 identical 14-technique builds, repeated the 16 original 14 versus 15 builds, and tried 136 variants. In each variant the regular build kept the fifteenth technique and dropped one other common technique. It kept movement, Bloodline techniques, mastery and the order of the remaining techniques. This produced 3,360 fights, including the 320 repeated baseline fights.

| Level | Both carry 14 | Standard 14 versus 15 | Varied 14 versus 15 | Mean across 16 builds |
| --- | ---: | ---: | ---: | ---: |
| 10 | 50.0% | 50.0% | 56.0% | 55.8% |
| 25 | 50.0% | 65.6% | 54.2% | 54.1% |
| 50 | 50.0% | 53.1% | 55.1% | 55.2% |
| 80 | 50.0% | 59.4% | 56.6% | 56.4% |
| 100 | 50.0% | 81.3% | 64.9% | 65.1% |

Every percentage shows the Supporter score. The first two columns of scores contain 64 fights per level. The third pools all 544 alternate fights at that level. The final column weights builds equally because some builds have more eligible substitutions. At level 100 the Supporter side won 352, drew two and lost 190 alternate fights. In 11 of the 16 builds it scored above 60%. The size of the advantage depends on the techniques selected. Individual matchups use four deterministic fights, so these percentages do not estimate live player win rates. Test several play policies, the extra slot and Control's counters against Prevention before deciding on balance changes. No matchmaking, entitlement or combat rules changed.

Run `node --import tsx scripts/audit-ranked-loadouts.mjs` to reproduce the five JSON records with per-build totals.

The clan boss run covered four bosses, parties of one to four and 12 seeds per combination. None of the 192 assaults cleared 72,000 HP in one attempt. Geared four-player squads removed 39.5–50.6% on average. Ancient Stone Golem wiped all 12 full parties. Damage contributes to a shared objective, so a single-assault clear rate alone cannot establish whether a clan can complete its weekly objective. Check cumulative progress for small and large clans and the rewards for surviving each encounter.

Reproduce the reports with `npm run audit:pvp-competitive`, `npm run audit:pvp-balance` and `npm run audit:clan-boss-balance`. Read the reported flags even when the command exits successfully.

## Companion compatibility

The first replay audit found 37 mismatched affinity and technique identities among 145 Gauntlet companions. The client and server now identify the draw pool by version. Runs already in progress can replay with their previous pool. Ranked saves retain their earlier legal moves. The focused run passed 197 checks covering replay, recovery, the catalog, counterplay, roles, animation and startup. The role sample now includes all eligible rare peers across 24 seeds.

The companion renderer, motion data and atlas checks now use a matching set of review records. Three field sheets needed their reviewed versions restored. The model review compares production files and rebuilt motion data against the records. Archived video and screenshot review remains separate.

## Follow-up

The narrative check covered 483 scene variants and 220 catalog entries across 24 families, including 3,257 dialogue lines, 975 narration lines and 3,413 catalog text lines. It found zero structural errors. The 1,101 review flags break down into 1,003 short lines, 57 repetitions, 30 continuity checks, ten punctuation checks and one unclassified source. Of the short lines, 707 are world lore entries. All ten punctuation checks involve pauses in dialogue or narration. The companion stage uses a numeric greeting counter to trigger an animation. It contains no new story dialogue. The 57 repetitions comprise 25 introduction lines, 24 First Pact lines, four tower lines, three dungeon instructions and one Academy line. The continuity check matched 19 unique lines. Twelve variants share a reference to flickering Bloodline chakra. Other matches include lore about remembered deeds, the Mirror Soul equipment names and dialogue explicitly explaining the difference between a Legacy and a Bloodline. These matches alone give no reason to change the lore. The short replies and repeated tutorial text remain available for editorial review.

Chronicle delivery includes 547 cards and 858 figure views. Of 1,952 referenced outputs, the two figure views for tc-131 differ from the recorded hashes. Both views decode. The original masters are absent from this checkout, so the source-to-output audit remains open. Reconcile the rig and master artwork before changing those records.

## Release notes

The client and server should ship together with the generated menu images, small shop art, lettering, SVG ornaments, corrected AAC tracks and sentry portrait. Existing saves without a banner keep their portrait. No reward amounts, odds, combat formulas or currency costs changed. Local review materials live under `.ci-evidence/game-audit/` and stay outside the distribution and tracked documentation.
