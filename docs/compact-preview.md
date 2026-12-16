# The Compact: first solo case

This is a default-off preview of the personal story, not a live Cinderhold clan
change. Set `COMPACT_STORY_PREVIEW=1` on a disposable server and
`VITE_COMPACT_STORY_PREVIEW=1` when building its client. Both switches are
required. Do not enable them on production for this first slice.

## Test flight

1. Open **Logbook → The Compact**. The optional Academy dispatch remembers
   either the wax seal or the wrong name. A level-15 or higher character can
   start without having seen the dispatch. The courier is Ritsu of the Caldera
   Oath. Preview uses an existing generic courier portrait until Ritsu has
   approved art.
2. Reach Northroad Saddle (59), reopen the Compact case, and duel Ritsu. Come
   back to the Logbook after reloading mid-fight or before picking a
   disposition. Try Question, Release and Turn on different disposable saves.
3. Confirm who, where and a way inside. The Logbook names each landmark;
   inspect it from its sector. Each category has alternate sources and any
   disposition can finish the case. At Cinder Foothills (58), choose the
   front gate, or the service stair if Ritsu vouched for you.
4. Use the arrow keys/WASD on the board or the four touch buttons. The map
   reuses Dungeon room prefabs, Hollow Gate's seeded random helper, and
   the painted underground renderer. Watch the patrol, use the watch and
   bell interactions, and verify Lockdown still leaves a route to Kuroto
   and the extraction stair. The patrol advances on movement, not while
   reading text. Withdraw and retry without losing the case clues.
5. Confront Kuroto and test breaking the white-coal charge. A win opens
   extraction rather than finishing the operation immediately. Reach the
   exit and extract. Reload before and after extracting; duplicate/stale
   requests must return the committed state without doing it twice.

Run focused contracts with:

```sh
node --import tsx --test shared/compact-case.test.ts api/story/compact-handler.test.ts server-routes.test.ts api/save/_state-ownership-parity.test.ts api/pve/_held-fights-routes.test.ts
```

The API test uses real authenticated game/combat handlers, in-memory storage,
and controlled finishing blows, not a test of encounter balance or wild-world
travel. Before enabling: play a full desktop and phone journey, including
reachability/return to the Logbook from each landmark, actual tactical wins
at entry level and on a veteran, and the supported desktop/mobile browser
lanes. Run the normal production image/size gates. No changes to loot,
XP grants, currency, clans, roaming actors, or the public rotation belong
in this preview. Later story chapters and physical-device verification
are outside this slice.
