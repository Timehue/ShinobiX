// The battle room and the Pet Yard use the same authored moves for these
// species. Keep these separate from saved jutsus used in other modes.
const SHOWDOWN_KIT_OVERRIDES: Record<string, Array<{ name: string; power: number; kind: string; signature?: boolean }>> = {
    /*
     * Authored kits, re-cut for the round-44 variety rule (2026-08-14).
     *
     * Two structural facts drove this pass. First, every pet — override kits
     * included — is now handed one DERIVED utility and the authored list is
     * sliced to THREE, so a fourth authored technique was being silently
     * dropped: both Lightning mythics were quietly losing their 168-172 power
     * stun finisher, which is exactly why they measured 29.6% and 37.0%.
     * Second, several kits now duplicated their own derived utility (a
     * legendary/mythic assassin already gets `mark`, so an authored mark was a
     * wasted slot). Each kit is therefore cut to three techniques that do not
     * overlap the utility its role receives.
     *
     * Measured before this pass: Worldstorm Dragon 29.6 · Stormgod Raijin 37.0
     * · Storm Roc 52.9 · Storm Lion 54.0 · Armored Polar Bear 62.1 · Storm
     * Wyvern 62.1 · Tempest Pegasus 63.2 · Abyssal Oni Hound 85.2.
     */
    'mythic-0': [   // Eclipse Kitsune — Wind sage, the flagship kitsune and the
                    // only mythic the catalog never gave an authored kit. It
                    // fielded ONE 92-power attack behind three setup slots
                    // (buff, barrier, derived weather) on the thinnest stamina
                    // pool of its tier and measured 14.8% — under the hard
                    // band. It keeps its identity (the aegis, the sage's sky)
                    // and gains a second live blade so it can actually close.
        // Both blades are `damage` ON PURPOSE: the kind decides the class, and
        // this is a SPECIAL attacker (spAtk 80 vs atk 69). A `wound` second
        // blade read thematically but rolled the physical axis at a 0.82
        // multiplier — the wrong stat and a penalty on top, which is how a
        // 148/126 kit measured WORSE (3.7%) than the 92-power kit it replaced.
        { name: 'Eclipse Fang', power: 132, kind: 'damage' },
        { name: 'Moonfire Lash', power: 104, kind: 'damage' },
        { name: 'Lunar Aegis', power: 96, kind: 'barrier' },
        { name: 'Lunar Eclipse: Ninetail Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-1': [   // Worldstorm Dragon — Lightning assassin. Its stun is the
                    // finisher the tier is built around; the authored mark was
                    // dropped because the derived assassin utility IS a mark.
        { name: 'Stormfang Dive', power: 138, kind: 'crush' },
        { name: 'Skybreaker Bolt', power: 168, kind: 'stun' },
        { name: 'Thunderhead Rake', power: 124, kind: 'damage' },
        { name: 'Worldstorm Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-3': [   // Solar Stag — Fire tracker. Measured 23.8% in the bench
                    // format. Two problems compounding: it carries the highest
                    // raw budget of its tier (226 against a 188 median), so the
                    // species normalization scales it DOWN ~14%, and every
                    // damage move it owned was kind `damage` — which always
                    // rolls SPECIAL — while the pet is a physical attacker
                    // (atk 58, spAtk 56). It was hitting on its weaker axis
                    // with a normalized-down statline behind it.
                    //
                    // Same repair as Turtle Duck, which has the identical stat
                    // pair: the haymaker moves to the PHYSICAL axis, and the
                    // solar burn it always carried becomes a real slot instead
                    // of a second setup turn. Priced under Turtle Duck's 152
                    // because that one already sits near the top of comfort.
        { name: 'Sunfall Judgment', power: 130, kind: 'crush' },
        { name: 'Radiant Horn', power: 110, kind: 'damage' },
        { name: 'Solar Flare', power: 96, kind: 'burn' },
        { name: 'Supernova: Solar Communion', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-4': [   // Abyssal Oni Hound — Earth assassin, 85.2% and the only
                    // species over the hard band. Two heavy crushes on a mythic
                    // assassin frame was simply the best kit in the game; the
                    // pair comes down and the third slot becomes sustain rather
                    // than a third way to hit.
        { name: 'Abyssal Rend', power: 118, kind: 'crush' },
        { name: 'Graveearth Jaws', power: 112, kind: 'damage' },
        { name: 'Hungering Maw', power: 104, kind: 'lifesteal' },
        { name: 'Oni Gate Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-7': [   // Turtle Duck — Wind tracker. A mythic carrying legendary
                    // stats (698 hp / 86 atk against Storm Roc's 715 / 87) AND
                    // a weaker kit than that legendary: its best technique was
                    // 132 power to the Roc's 149, so in a bracket of mythics it
                    // measured 22.2%. Its catalog list is deep and thematic —
                    // the tempest crush at the bottom of it is the technique
                    // this species should have been fielding all along.
        { name: 'Heavenfall: Crow Tempest', power: 152, kind: 'crush' },
        { name: 'Gale Slash', power: 118, kind: 'damage' },
        { name: "Heaven's Vortex", power: 96, kind: 'confuse' },
        { name: 'Tengu Sky Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'mythic-8': [   // Stormgod Raijin — Lightning assassin, same repair as its
                    // sibling, priced DOWN from it: restoring the piercer at
                    // its authored 172/140 took Raijin to 74.1% against
                    // Worldstorm Dragon's 55.6% on a near-identical kit, so the
                    // statline underneath is doing more work. Its numbers sit
                    // below the Dragon's to land the pair together.
        { name: 'Raijin Claw', power: 126, kind: 'crush' },
        { name: 'Heavenly Piercer', power: 152, kind: 'stun' },
        { name: 'Thundergod Arc', power: 112, kind: 'damage' },
        { name: 'Stormgod Judgement', power: 300, kind: 'damage', signature: true },
    ],

    /*
     * The legendary comfort-band outliers (first surgery 2026-08-12). The four
     * HIGH species shared one engine: a power-0 `slow` that priced at the 10-EN
     * cost floor — persistent control at jab price — spammed from a 480-511 HP
     * statline. That surgery held; these kits are only re-cut to three so the
     * derived utility no longer displaces an authored technique.
     */
    'legendary-8': [    // Storm Lion — Lightning defender. Keeps wall + lash;
                        // the derived utility is Protect, so the barrier stays
                        // as its cheap between-rounds cover.
        { name: 'Storm Lion Maul', power: 118, kind: 'crush' },
        { name: 'Static Lash', power: 96, kind: 'damage' },
        { name: 'Roaring Bulwark', power: 90, kind: 'barrier' },
        { name: "Heaven's Sundering", power: 300, kind: 'damage', signature: true },
    ],
    'legendary-13': [   // Armored Polar Bear keeps the tracker's snare.
        { name: 'Glacial Claw', power: 96, kind: 'damage' },
        { name: 'Icefall', power: 68, kind: 'freeze' },
        { name: 'Glacier Guard', power: 58, kind: 'shield' },
        { name: 'Absolute Zero', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-21': [   // Storm Roc — Wind tracker, talons over shackles.
        { name: 'Gale Talons', power: 110, kind: 'damage' },
        { name: 'Skyshear', power: 85, kind: 'wound' },
        { name: 'Roc Screech', power: 70, kind: 'debuff' },
        { name: 'Skytalon: Tempest Dive', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-22': [   // Tempest Pegasus — Wind assassin. Death Mark retired:
                        // a legendary assassin's derived utility is already a
                        // mark, so the slot goes back to the blade that fixed
                        // its round-one problem in the first place.
        { name: 'Wind Slash', power: 96, kind: 'damage' },
        { name: 'Skydance Blades', power: 118, kind: 'damage' },
        { name: 'Lacerate', power: 87, kind: 'wound' },
        { name: 'Skydancer: Gale Requiem', power: 300, kind: 'damage', signature: true },
    ],
    'legendary-25': [   // Storm Wyvern whips up a sustained squall.
        { name: 'Shear Fang', power: 104, kind: 'damage' },
        { name: 'Storm Coil', power: 80, kind: 'dot' },
        { name: 'Force Pulse', power: 89, kind: 'push' },
        { name: 'Tempest Sundering', power: 300, kind: 'damage', signature: true },
    ],
    'standard-19': [ // Mud Toad — Earth sage. The catalog's heal + crush +
                     // lifesteal package let a high-bulk standard stall through
                     // an entire bench team. Keep the patient mud-sage identity,
                     // but make weather/debuff turns cost real finishing tempo.
        { name: 'Mire Bolt', power: 72, kind: 'damage' },
        { name: 'Bog Hex', power: 62, kind: 'debuff' },
        { name: 'Heavy Stone', power: 36, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'standard-23': [ // Rock Badger — the strongest species in the full sweep.
                     // Its top-tier bulk no longer also carries two independent
                     // sustain loops; it wins by steady pressure and disruption.
        { name: 'Burrow Breaker', power: 68, kind: 'damage' },
        { name: 'Faultline Feint', power: 58, kind: 'debuff' },
        { name: 'Stone Rake', power: 34, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'standard-36': [ // Dust Swift — its original barrier + confuse + derived
                     // Protect gave a defender three setup turns and one weak
                     // attack. Preserve a single brace and restore live pressure.
        { name: 'Dustwing Strike', power: 82, kind: 'damage' },
        { name: 'Flint Peck', power: 58, kind: 'crush' },
        { name: 'Iron Feather', power: 58, kind: 'barrier' },
        { name: 'Sandstorm Rend', power: 90, kind: 'damage', signature: true },
    ],
    'standard-47': [ // Dune Armadillo — same sustain stack on almost the same
                     // stat frame as Rock Badger. Sand Shell is tactical cover,
                     // not another full heal layered over weather control.
        { name: 'Dune Roll', power: 70, kind: 'damage' },
        { name: 'Sand Scour', power: 60, kind: 'debuff' },
        { name: 'Shell Ram', power: 35, kind: 'crush' },
        { name: "Gaia's Feast", power: 90, kind: 'damage', signature: true },
    ],
    'rare-21': [    // Frostbite Cub — Water tracker, 79.6% and the strongest
                    // species in the bench format. It stacks three forms of
                    // attrition (a wound haymaker on its better physical axis,
                    // plus slow AND debuff) which compounds over a ~19-round
                    // team fight in a way it never could in the old one-pet
                    // shape. It keeps the identity — the freezing bite that
                    // wears you down — with the haymaker priced back and one of
                    // the two control slots given up for a live blade, so it
                    // has to spend turns killing rather than only grinding.
        { name: 'Riptide Rend', power: 86, kind: 'wound' },
        { name: 'Frostbite Cub Strike', power: 78, kind: 'damage' },
        { name: 'Icefang Rake', power: 70, kind: 'damage' },
        { name: 'Glacier Breaker', power: 240, kind: 'damage', signature: true },
    ],
    'rare-38': [    // Squall Plover — a fragile assassin whose catalog spent
                    // two of three live slots setting up marks/debuffs. Give it
                    // physical finishers on its better axis; the role-derived
                    // pivot still supplies the tactical escape turn.
        { name: 'Squall Dive', power: 118, kind: 'crush' },
        { name: 'Arcing Talons', power: 98, kind: 'wound' },
        { name: 'Flash Slash', power: 88, kind: 'damage' },
        { name: 'Voltaic Sunder', power: 240, kind: 'damage', signature: true },
    ],
};

/** Intercept keeps its saved identity. In Showdown it draws fire as Taunt. */
export function showdownAbilityKind(kind: string): string {
    return kind === 'redirect' ? 'taunt' : kind;
}

/** The server can also receive a timestamped instance or clone id. */
export function showdownKitFor(id: string) {
    const key = id.replace(/-\d{10,}$/, '').split(':')[0];
    return Object.hasOwn(SHOWDOWN_KIT_OVERRIDES, key) ? SHOWDOWN_KIT_OVERRIDES[key] : undefined;
}
