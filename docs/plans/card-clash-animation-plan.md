# Card Clash animation and effects plan

Give players time to recognize a Monster, track a Jutsu to its target and see where a Snare interrupts it. Keep response controls available throughout.

The shared duel board now uses the schedules and effect families below. The baseline describes the original implementation. The timings remain candidates for player testing. Duel rules, server clocks, hidden information, saves and rewards stay independent of playback.

## Implementation and review

See [Card Clash sound effects](../card-clash-audio.md) for the recordings, licensing and mix instructions.

- [The director](../../shinobij.client/src/components/ChronicleResolutionDirector.tsx) owns the clock, response handling and visible destinations. [The scene](../../shinobij.client/src/lib/chronicle-scene.ts) uses those times for hand travel, Snare flips, portraits, audio and landings. A new event can release a pending response immediately.
- [Technique families](../../shinobij.client/src/lib/chronicle-techniques.ts) cover all 60 Jutsu and 58 Snares. [Signature paths](../../shinobij.client/src/lib/chronicle-signatures.ts) and the [elemental terrain](../../shinobij.client/src/lib/chronicle-field-fx.ts) use the zone coordinates on the current screen. Add new card IDs to the appropriate family and check the public result for both players.
- [The WebGL layer](../../shinobij.client/src/lib/chronicle-cinema.ts) draws one batch on a reusable canvas. During a quiet moment after the board opens, it sizes the hidden canvas and runs the particle and portrait shaders in a 2×2 area with a blank texture and no card data. A confirmed public arrival can upload its portrait during the card flight. The renderer can reduce particle density during a slow shot and apply a smaller canvas on the next play. During summons the canvas sits behind the standing art. On exit the light moves to the confirmed zone. CSS and SVG retain the card, result and destination if graphics are unavailable. Lite mode and reduced motion skip the canvas.
- The [portrait renderer](../../shinobij.client/src/lib/chronicle-portrait.ts) animates the 428 painted Monsters with weighted joints and [depth derived from the painted silhouette](../../shinobij.client/src/lib/chronicle-relief.ts). The camera moves through a shallow volume. A moving key catches the contours of the head, body and wing edges. A second light comes from the surface below. Deep Sea Leviathan uses its own neck, sail and trailing tail. The [surface pass](../../shinobij.client/src/lib/chronicle-tide.ts) ties the pose to a shadow, reflection or elemental wake. A pressure wave follows the leading joint by 66 ms. On touchdown a heavy body compresses against the mat, a swimmer drifts and a Lightning creature lands with a short rebound.
- A Snare that lets an attack continue shows its intervention as soon as the seal takes effect. Damage, destruction and HP numbers wait for contact. When a defeated Monster has no final ATK or DEF delta in the public result, the panel describes the penalty without guessing how many points it lost.
- The [board renderer](../../shinobij.client/src/lib/chronicle-motion.ts) keeps active figures and up to ten recent departures for queued defeats. Closing the duel releases the textures, mesh arrays, videos and animation frames. If either WebGL context resets, the artwork returns immediately and the next board update rebuilds the missing renderer.
- In the client dev server, open `/chroniclepreview.html?scenario=summon&card=legacy-first-flame`, select the first card and choose the attack position. Try `legacy-duel-sovereign`, `legacy-hundred-storms` and `legacy-gate-opener` at the same viewport. Check the eyes, name and landing after scrolling down to the hand and after rotating the device.
- For responses, open `/chroniclepreview.html?scenario=mirage` and try both choices on separate loads. Repeat with `effect-reflect`, `effect-sweep`, `effect-redirect` and `effect-block`. Verify that pending actions show no result, that health changes appear once and that the recap remains available after the effect clears.

## 1. Give summons a readable pause

The original [summon artwork and name](../../shinobij.client/src/styles/chronicle-duel.css) arrived separately. The name finished entering at 24% of the scene and started fading at 80%. That left only **56% of the scene at full opacity**, even with the art already loaded. The [cut-in player](../../shinobij.client/src/lib/chronicle-clash.ts) also removed the current scene when another summon started.

The camera eases back as the figure emerges. Breath and secondary motion continue while the name holds still. At the end, the light moves toward the destination zone, where the field figure takes over. These timings start when the portrait opens.

| Printed ATK | Original scene | Original full name | Entrance | New full name hold | Exit to zone | New total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Up to 1,900 | 800 ms | 448 ms | 200 ms | 1,000 ms | 250 ms | 1,450 ms |
| 1,901–2,999 | 1,250 ms | 700 ms | 250 ms | 1,400 ms | 300 ms | 1,950 ms |
| 3,000+ | 1,800 ms | 1,008 ms | 350 ms | 1,850 ms | 400 ms | 2,600 ms |

**Example with Deep Sea Leviathan.** The card reaches the board at 360 ms. The portrait and water surface open. At 710 ms the name settles and the wave sounds. The name remains fully visible until 2,560 ms. The figure lands in its zone at 2,760 ms and the banner clears at 2,960 ms. The last ripples fade during play. Only a mythic adds a second sound at landing.

### Keep the board and replay in time

- The [presentation module](../../shinobij.client/src/lib/chronicle-presentation.ts) shares timing with the board and AI replay. Compact playback uses a 100 ms entrance, an 850 ms hold and a 150 ms exit. A pending action waits for its confirmed outcome. An intercepting defender enters the zone in time to take the hit.
- Start each scene from the queued action. Keep the [board](../../shinobij.client/src/components/ChronicleDuelBoard.tsx) responsible for capturing zone positions and visible arrivals. Pair each arrival with its action and instance, including flips and Jutsu summons. For two simultaneous Shadow Doubles, use one split seal and two landings 80 ms apart. For separate actions, queue the second entrance. Never announce a face-down set.
- Preload public art as soon as it is known. Use a painted band or a named seal immediately if the figure is late. Keep the name on schedule even when both images fail. Cancel stale callbacks on a new duel, unmount or hidden tab. Rejoining should show the current board without replaying history.
- Keep **Activate Snare**, **Pass** and the clock above the scene. When a response opens, dock the name beside the triggering zone and clear the center. When the player responds, prioritize the new result. A player can always review the previous action in Last effect.
- Check both [Card Hall](../../shinobij.client/src/screens/CardHall.tsx) and [encounter duels](../../shinobij.client/src/screens/CardClashDuel.tsx). Both wait between AI steps and the response buttons depend on `busy`. Stop waiting for decorative motion when the authoritative state hands control back. Preserve the existing network and turn guards. Use the same shortening rule in playback and AI delays when the queue is deep.

## 2. Make cards feel held, played and turned

[Flight paths](../../shinobij.client/src/lib/chronicle-flight.ts) use a curved arc, perspective, banking and a separate shadow. The last part of the path absorbs the landing. Draws fan into separate lanes, discarded cards carry a wrist turn and a returned card takes a wider arc. The shadow softens with height and narrows as the card turns edge-on. The moving highlight stops before the card settles. A set uses the same back, path and timing at every rarity. Handling stays silent.

| Interaction | Timing | What the player should perceive |
| --- | --- | --- |
| Draw and select | Draw over 495 ms. The remaining cards settle in sequence. | The chosen card comes forward and stays readable. |
| Play | The card makes contact about 360 ms into a 470 ms flight. | The original card reaches the chosen slot and settles. |
| Face-down Defense | A single card back turns sideways on the way to the slot. Reserve 520 ms for any rank. | Both seats see a back. Keep the name, stats, elemental light, voice and summon panels out of automatic playback and the recap. The owner can inspect privately. A later Flip Summon reveals the Monster. |
| Reveal | Press down an edge, lift a corner, turn edge-on and settle in 565 ms. | A Snare flips at the slot where it was set. The sound follows its effect. |
| Clash and return | Use the rig’s release and travel time for attacks. A return lasts 590 ms. A discard lasts 390 ms. | Contact, recoil and recovery read separately. Returned cards stay intact. |

Capture the selected card's rectangle before submission. Begin travel after confirmation, using a temporary noninteractive visual layer. Keep the real button, focus and hit area stationary. Use a generic card back from the opponent's hand edge when its exact origin is private. On touch, use selection for lift and preserve scrolling. On keyboard, preserve a clear focus ring. A rejected play simply releases the lift.

The director keeps a card visible until [contact](../../shinobij.client/src/lib/chronicle-contact.ts). [Departures](../../shinobij.client/src/lib/chronicle-departure.ts) use its last visible face or the public back. A tribute can leave a slot as its replacement arrives. In reduced motion a stationary silhouette marks a destroyed Monster for the duration of the result.

## 3. Show what each Jutsu and Snare actually did

The effect director resolves three common sources of ambiguity.

1. A hand-cast `magic-activated` event has no source zone. Anchor it to the played card or the public caster-side callout. Use the original back-row slot for a revealed Snare, even if the card has already left it.
2. Health changes have no indexed zone. Register the two health meters, hand edges, graveyards and active field as destinations. Reuse the existing HP number layer and time its change to contact so damage appears once.
3. Leave the silhouette and stat plate clear. Place the recap away from the target and the source, even after scrolling or rotating the display. A new HP value and its floating delta appear with the blow. Only a strike that reaches the player can be a direct hit.

**Visual language.** Jutsu flow outward in a continuous brushstroke from an opening seal. Snares snap inward from the back row with a folded paper edge and two crossing threads. Preserve jade and violet accents. Shape, direction and a short result label should tell the story with sound muted and color removed.

### First playable sequence

Play **Mirage Displacement** on an opponent's face-up Monster. A ribbon of ink reaches toward its feet. If a response opens, hold a small pending mark and keep the Monster in place. On a pass, complete the stroke, fold the figure back into its card and sweep it toward the owner's hand. If **Guardian's Reversal** answers, flip that Snare in its slot, close a mirrored seal across the ribbon and break it into ink flakes. The Monster stays on the field. The two versions should be distinguishable without reading the log.

A resolved Jutsu connects at 360 ms. A Snare gets 510 ms for the flip, anticipation and release in full playback. Both usually finish within 2,200 ms. Compact play keeps the shorter contact time. A paid HP cost changes the meter without drawing a hostile attack path. With Thunder Cage the electrical effect reduces ATK first. If the attack continues, the second impact waits for the creature to reach the defender. A counter can prevent the original effect entirely.

| Effect family | Board action | First examples and checks |
| --- | --- | --- |
| Stop or reflect | Smoke cuts the attack path. For reflection, curl the path back to the correct health meter. | Smoke Bomb shows **Attack stopped** with no damage. Returning Cylinder Seal shows the confirmed damage once. |
| Redirect or defend | Bend the attack line from the originally declared slot toward the confirmed defender. A lantern or decoy carries the change of direction. | Long Watch redirects a direct attack. Keep the original duelist free of a false hit. |
| Stat, equip or stance | Trace under the affected stat, show a signed delta and leave a quiet equip mark while active. Turn or seal the card on a stance change. | Stormforged Senbon, weakening and face-down seals. Clear lingering marks on removal. |
| Return or destroy | Fold a returned card toward its owner's hand. Split destroyed cards at contact. For a sweep, send one wave across all affected slots. | Mirage Displacement and Executioner's Mandate. Cap the entire stagger at 240 ms and count each loss once. |
| Heal, draw or recover | Carry motes to the meter or move a card back from the correct pile to the hand. | Field Medicine and draw effects. Show actual HP gained and only public draw counts. |
| Revive, summon or field | Lift light from the graveyard to the destination seal. A field effect inks the mat edge and leaves a small active emblem. | Reanimation Jutsu and Shadow Doubles. Share the summon schedule and avoid duplicate banners. |

### Surfaces and nearby light

The [field effect](../../shinobij.client/src/lib/chronicle-field-fx.ts) uses the foot of each visible figure to time its reaction. Water reaches the near rank first. Wind moves across the ranks. A fault spreads outwards from the centre. Lightning reaches the central, left and right zones in succession. The creature’s pose and [reflected light](../../shinobij.client/src/lib/chronicle-light.ts) follow the same order. Light falls off over about three slot widths. The four strongest sources share one capped exposure. The figure's alpha clips the lighting to its artwork. A hidden card never receives creature lighting.

The [material pass](../../shinobij.client/src/lib/chronicle-particles.ts) renders folded paper, reflective glass, tapered ink, heat, chipped seams and water reflections in the existing batch. Draw and discard counts follow the resolved event. A binding cord tightens before the reaction. A counter consumes the attacking script. The five-script counter keeps all five seals in view. A redirected attack may only show its new path when the replacement is public.

### Monster deaths

The hit belongs to the incoming card. [The shatter](../../shinobij.client/src/lib/chronicle-shatter.ts) belongs to each Monster named by a public destruction event. Match by side, row and slot, even when both combatants fall, a token vanishes or a defeated Monster recycles into its Deck. Use the printed element even when the entrance has a different motif. A face-down card holds its back until the loss. Returns, offerings, spent Snares and protected survivors stay intact.

Long Watch can summon and lose its guard during one action. Neither board snapshot shows the guard in that case. Carry the public interception through the replay, animate the guard into the open slot and let the incoming attack hit it. Record actual battle losses by instance so moving a pair intact to the bottom of the Deck cannot trigger a fracture. The center message follows the reveal, intervention and result in that order. The full history is still available on demand.

| Element | Time from contact to split | Shard motion |
| --- | ---: | --- |
| Lightning | 136 ms | Accelerate outward. Reconnect the moving pieces with branching violet arcs. |
| Wind | 156 ms | Spin the pieces into rising green currents and scatter leaves. |
| Fire | 168 ms | Lift the burning pieces on an updraft. Erode the hot edges and leave sparks. |
| Earth | 196 ms | Throw heavier fragments down onto the board. Each bounces once and kicks up dust. |
| Water | 224 ms | Break the frozen silhouette into blue facets. Splash at the waterline and leave a ripple. |

All 428 collectible Monsters and the Shadow Double field token have front and rear rigs. Each view has a stable fracture pattern with 56 regions on its painted mesh. A small coverage map keeps fracture centres on the silhouette. The grounded body compresses before separating. Facets pick up a reflection as they turn. Water splashes at the actual landing points. A sweep uses a single result strip clear of the busiest slots. Shadow Doubles start in defense, so the card face breaks in Wind unless the token has changed to attack position. A single particle pass follows the pieces across the board. A flat card, late texture or browser without WebGL uses 24 clipped pieces on a temporary canvas above the slots. Reduced motion holds a still silhouette. A battle that breaks a card reserves at least 1,710 ms in normal playback and 1,680 ms under queue pressure so the attack and shatter both read. For slower attacks, the queue reserves the full windup and travel time, then up to 1,044 ms for cracking, flight and settling. A Snare that allows the attack through gets its own intervention first. A mixed sweep shares one crash.

## 4. Verification and player testing

1. **Summons.** Use the [development preview](../../shinobij.client/src/chroniclepreview.tsx) with `chroniclepreview.html?scenario=summon&tier=big`, `tier=small` and `card=tc-132`. Check cold art, both players, consecutive summons and an immediate response.
2. **Interruptions.** Play both outcomes of Mirage Displacement. Check `effect-block`, `effect-reflect` and `effect-redirect`. Verify that a return, a cancelled attack and a destruction have distinct outcomes.
3. **Heavy effects.** Exercise `effect-sweep` and `grave-jutsu`. Check a crowded clear, a revived Monster and a finishing blow. Verify that the HP display moves once at the right contact and no ghost remains afterward.
4. **Fallbacks.** Check a missing rear view, unavailable WebGL and reduced motion. Keep the source, target and result readable throughout.

### Further checks before a public release

- In a small blind test with five players, at least four can name the summoned Monster and explain the source, target and outcome of each sample exchange after one viewing with sound off. Compare a ten-turn replay with the baseline and record both total time and time waiting for controls. Require zero added delay to eligible responses.
- Run the duel tests, including `chronicle-contact.test.ts`, `chronicle-staging.test.ts` and `chronicle-shatter.test.ts`, for timing, card paths, coverage across the catalog, queue pressure, pass versus counter, both viewer projections and direct damage.
- Run `node shinobij.client/scripts/chronicle-motion-qa.mjs` with Playwright Chromium installed. This headless check rotates 36 Monsters through six slots, revisits the opening row, simulates both WebGL contexts resetting and closes a rematch in the middle of a defeat. It checks the painted pixels, resource counts and return to still artwork. Add `--roster` to render five frames of each Monster’s front and back shatter and three frames of each summon portrait, including field tokens. The check also covers hidden initialization, late art and interruptions during a reveal. Add `--dist` after a client build to test the packaged artwork and rigs.
- Run the full-motion group in `e2e/chronicle-duel-ux.spec.ts` as well as the reduced-motion cases. Verify desktop, phone portrait and short landscape, including WebKit. Check both prompt buttons immediately, during motion and after rotation.
- Record frame times for a crowded sweep and a big summon on a representative phone. Start in a fresh browser, then repeat each scene so the average cannot hide first-use delays. Aim for 60 fps on desktop and at least 30 fps on that phone. Trim blur and particle counts before shortening readable holds. Check that temporary elements and timers clear on navigation.
- For implementation, run the client lint, build, relevant unit tests, full client e2e and strict combat-layout suites. Store captures in `.ci-evidence/`.

## Research behind the recommendations

- A [lead designer interview on physical card interaction](https://www.theguardian.com/technology/2013/oct/17/world-of-warcraft-hearthstone-blizzard-ccg) discusses sway and tactile feedback. Test visible travel and responsive selection together.
- [Blizzard's VFX design notes](https://news.blizzard.com/en-gb/article/22552047/developer-insights-the-art-behind-the-science) explain how materials and shapes communicate identity and why a lasting effect can sit quietly on its recipient. Use distinct cast and interruption shapes, then leave a small status mark.
- A [GamesBeat interview on card effects](https://gamesbeat.com/ben-brode-bets-super-speed-will-make-marvel-snap-stand-out/) describes how a visible action can explain a multi-step rule under tight timing. Test counter and redirect sequences with the log closed.
- [Riot's beta retrospective](https://playruneterra.com/en-us/news/state-of-the-beta/) treats animation length and input blocking as separate pacing concerns. Measure name visibility and control availability independently.
