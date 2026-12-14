# Card Clash audio

Keep the table quiet. Drawing, dealing, turning, setting, moving and discarding cards are silent. A declaration, response window or pass by itself has no sound. Card handling, common and rare summons, routine pack reveals and minor stat adjustments rely on animation.

Setting a Monster in face-down Defense stays silent at every rarity, including tribute sets. Both seats see only the back. A later public Flip Summon can play the same reveal as a face-up summon of that Monster.

The [score](../shinobij.client/src/lib/chronicle-score.ts) reads the same public outcomes as the animation. A pass releases a pending effect once. A counter replaces it. Both sides hear the same result with a slight change in stereo position. A full board never produces a separate sound for every lost card. A Snare that lets the attack continue can sound twice. The first cue belongs to the intervention and the second belongs to the confirmed hit. If the attack stops, the second cue stays silent.

| Result | Sound |
| --- | --- |
| Restored HP | The existing healing chord, scaled to actual recovery. A successful cleanse plays the break 220 ms before the healing chord. |
| One defeated Monster | A heavy strike or elemental technique leads. Otherwise the printed element provides a subdued texture. Pitch the fracture for the lost Monster. Its strongest transient falls 67 ms into the original sample, so compensate for the rate to line it up with separation. |
| Sweep or back row | One elemental hit or low collapse across the row with debris 78 ms later. Back-row debris is lighter. A single elemental hit on the back row leads by 54 ms. |
| Major damage | One strike at 1,000 HP or above, or on a finishing blow. A break, block or reflection takes precedence. |
| Counter, block or bind | The counter’s own element and a subdued ward close together. A neutral counter uses just the ward, lower for an HP cost. Smoke and displacement pull inward. Reflected damage has an electrical return. |
| Return or recovery | A short inward pull. |
| Field | One accent from the boosted element. |
| Epic or legendary summon | One elemental reveal. Rarity and the higher of printed ATK and DEF shape the level, pitch and length. |
| Mythic summon | An elemental reveal with one final strike on arrival. A natural end can catch a late contact. A hidden page or interrupted scene cancels it. |
| Pack and result | Legendary and mythic reveals get a single accent. Victory uses the flourish and defeat recedes. |

The director uses one contact time for visuals, sound and the health display. The full Jutsu contact is 360 ms from the start. A confirmed Snare gets 510 ms for the card to turn and its mechanism to close. Compact playback keeps 360 ms. A private Defense set never schedules audio. The game schedules the gap between layers against the audio clock. A prior Snare intervention uses its own sound, leaving the fracture for the battle. If a card also heals, leave space for the renewal at 220 ms. HP changes at contact. Damage through a defending Monster shows once by the HP meter. Only a confirmed direct attack earns the direct hit label.

Browsers without Web Audio can play the same duel recordings through their built-in media player. These cues are centered. They follow the volume and mute controls, stop when the page is hidden, and never replay missed impacts. A device that cannot honor the requested volume stays quiet. This path is only used when the mixer is unavailable. A paused or suspended mixer never triggers a second copy.

Reduced motion uses the confirmed result immediately and skips layered arrival beats. The listening room is a local review artifact. No audition interface or source exports are shipped.

## Recording sources

Eleven original Suno Sounds one-shots were generated and unlocked on the project's Pro account on 2026-12-13. Keep the original MP3 downloads with the account records. [Suno's terms](https://suno.com/terms) apply to these outputs.

| Recording | Export |
| --- | --- |
| Magical Healing Pulse | `suno-heal.mp3` |
| Colossal Tidal Wave | `suno-tidal-wave.mp3` |
| Obsidian Shatter | `suno-shatter.mp3` |
| Fortress Collapse | `suno-collapse.mp3` |
| Inferno Burst | `suno-fire.mp3` |
| Lightning Crack | `suno-bolt.mp3` |
| Gale Vortex | `suno-gale.mp3` |
| Triumphant Seal | `suno-win.mp3` |
| Jade Ward | `suno-ward.mp3` |
| Vanishing Ink | `suno-ink.mp3` |
| Chakra Strike | `suno-strike.mp3` |

Two existing mixes include [CC0](https://creativecommons.org/publicdomain/zero/1.0/) texture layers. Water uses the second through fourth FLAC recordings from [Water Waves](https://opengameart.org/content/water-waves) by transitking. The heal retains `cloth3.ogg` from Kenney Vleugels' [RPG Audio 1.0](https://kenney.nl/assets/rpg-audio). The [manifest](../shinobij.client/scripts/chronicle-foley.json) identifies all inputs by SHA-256.

## Verification

1. Place the listed files in a local source directory, such as `.ci-evidence/foley`. Put FFmpeg with libvorbis and AAC support on PATH or set `FFMPEG` to the executable path.
2. Run `node shinobij.client/scripts/render-chronicle-sounds.mjs .ci-evidence/foley` from the repository root. The renderer verifies inputs and writes WAV, Ogg and M4A files.
3. Check a quiet draw followed by a counter, a heal and a board clear. Verify that denying a pending cast suppresses its intended effect. Check reduced motion and master mute separately.
4. Listen to Thunder Cage with a surviving attacker, then one destroyed in battle. An electrical intervention precedes the real hit or break. Flash-Burial Tag seals its target without a fracture. Smoke Bomb stops a blow without an extra impact.
5. Compare Deep Sea Leviathan and Cosmic Phoenix against a quiet low-rarity summon. Follow with a back-row sweep and a crowded monster clear. Check that the water crest or fire burst reads above handling, and that clearing a row never stacks a cue per victim.
6. Set Deep Sea Leviathan face-down from either seat. Check for silence and a generic recap, then Flip Summon on a later turn and listen for a single wave.
7. Answer a direct attack with Long Watch. A common guard enters with a short inward rush. If the guard falls, the fracture follows at the point of impact. Piercing damage changes HP once without adding a second strike. Repeat with a surviving guard and with a pair moved intact to the Deck. Neither should fracture.
