import { summonElement } from "./chronicle-clash";

// Group by what the player sees happen. Each entry also has a variation
// within its family. No game rules, hidden targets or success assumptions.
const families = {
  scroll: "recon-scroll stacked-scrolls errand-ledger crimson-insight forbidden-archive war-camp-feast",
  mend: "bandage-knot medical-salve healers-reserve hundred-shrine-benediction",
  forge: "tempered-kunai saints-edge flame-tempered-blade stormforged-senbon",
  rally: "borrowed-footing soldier-pill bannerlords-rally foxfire-feint",
  armor: "reinforced-vest mended-armguard reedwall-stitch tideguard-mantle stoneplate-harness",
  bulwark: "guard-stance iron-root-stance defiant-rampart final-bulwark ironwood-bulwark clattering-shutters",
  tide: "tidal-deflection avalanche-seal mirror-shell-counter torrential-tag-field",
  recall: "recall-seal mirage-displacement whirlwind-dismissal kage-exile-command",
  ferry: "chakra-ledger second-wind-recall grave-lantern-rite",
  spirit: "revival-scroll deathless-recall ancestral-muster reanimation-jutsu",
  portal: "call-of-the-cinderhorn call-of-the-rimetide call-of-the-ironroot call-of-the-galewing call-of-the-stormcrown shadow-clone",
  terrain: "field-volcano field-ocean field-desert field-sky field-lightning-storm shrine-purge",
  mirror: "moonfold-genjutsu hall-of-mirrors substitution-mirror returning-cylinder-seal",
  sever: "hollow-breach rift-cleaving-script giant-felling-edict executioners-mandate reapers-toll",
  purge: "sealbreak-verdict cleansing-radiance hundredfold-tempest storm-shear",
  smoke: "smoke-bomb wall-of-smoke ashen-veil floodgate-mist",
  expel: "substitution-log gatekeepers-rebuke hearthfire-expulsion gale-reversal undertow-gate dust-exile vacuum-prison",
  bind: "sealing-circle final-trial-binding palm-ward scorpion-wire rattle-cord rebound-tassel",
  pit: "pitfall-tag-array abyssal-pitfall sand-coffin-counter great-maw-seal earthen-grave-array soft-earth-catch",
  bolt: "thunder-cage heavenfall-verdict flash-burial-tag",
  fuse: "explosive-tag ringed-detonation cinder-minefield widespread-kunai-line",
  decoy: "stone-clone-barrier long-watch moonshadow-slip skyhook-snare lantern-feint",
  veto: "kage-judgment-seal chakra-jammer counter-script-cache imperial-silence-ward still-water-rebuttal sovereigns-decree kage-archive-lock",
  lock: "ember-cipher drowned-formula grounding-rod-script windless-edict mirror-moon-rebuttal five-seal-denial guardians-reversal",
} as const;
type Technique = { family: keyof typeof families; variant: number };
const techniques = new Map<string, Technique>();
for (const family of Object.keys(families) as Technique["family"][]) {
  families[family].split(" ").forEach((slug, variant) => {
    techniques.set("chronicle-" + slug, { family, variant });
  });
}
export function chronicleTechnique(id?: string) {
  return id ? techniques.get(id) : undefined;
}

// Keep material, light and sound in agreement, including elements in a
// technique's art which aren't an activation requirement.
const elements = {
  Fire: "explosive-tag flame-tempered-blade foxfire-feint call-of-the-cinderhorn",
  Water: "torrential-tag-field tideguard-mantle still-water-rebuttal call-of-the-rimetide",
  Wind: "hundredfold-tempest storm-shear whirlwind-dismissal second-wind-recall call-of-the-galewing",
  Lightning: "stormforged-senbon call-of-the-stormcrown",
  Earth: "stoneplate-harness guard-stance iron-root-stance stone-clone-barrier pitfall-tag-array abyssal-pitfall soft-earth-catch call-of-the-ironroot",
};
const elementById = new Map(Object.entries(elements).flatMap(([element, ids]) =>
  ids.split(" ").map(id => ["chronicle-" + id, element] as const)));

export function chronicleElement(card?: { id: string; element?: string; effect?: { boostElement?: string; requiresFaceUpElement?: string } }) {
  if (!card) return;
  return card.effect?.boostElement ?? card.effect?.requiresFaceUpElement ?? elementById.get(card.id) ?? summonElement(card);
}
