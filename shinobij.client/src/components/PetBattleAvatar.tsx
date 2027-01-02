import { useState } from "react";
import { type Pet } from "../App";
import { petDisplayName } from "../lib/pet";
import { ROLE_META, derivePetRole } from "../lib/pet-roles";
import { ROLE_ICON } from "../lib/role-icons";
import { petCollarVisual, petTraitDescriptions } from "../data/pet-config";
import { petBattlefieldArt, petBattleLayers, petBattleSheet, petAvatarStateClass } from "../lib/pet-battle-anim";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import type { PetVisualState } from "../types/pet-battle";
import { GameArtIcon, type GameArtIconKind } from "./GameArtIcon";
import { PetArtwork } from "./PetArtwork";

const JUTSU_KIND_ART: Record<string, GameArtIconKind> = {
    damage: "attack",
    buff: "elementLightning",
    heal: "vitality",
    debuff: "warning",
    dot: "biomeShadow",
    move: "speed",
    barrier: "guard",
    movelock: "key",
};

export function PetBattleAvatar({ pet, side, active, hit, status, sharedImages = {}, visualState = "idle" }: { pet: Pet; side: "player" | "enemy"; active: boolean; hit?: boolean; status?: { poisoned?: number; atkBuff?: boolean; defBuff?: boolean }; sharedImages?: Record<string, string>; visualState?: PetVisualState }) {
    // A partial depth stack has missing body parts. Discard it as a unit.
    // Track failed URLs so a new upload or another pet can use its own art.
    const [failedSheet, setFailedSheet] = useState<string>();
    const [failedLayer, setFailedLayer] = useState<string>();
    const strip = petBattleSheet(pet, sharedImages);
    const sheet = strip?.src === failedSheet ? null : strip;
    const stack = sheet ? null : petBattleLayers(pet, sharedImages);
    const layers = stack && failedLayer && Object.values(stack).includes(failedLayer) ? null : stack;
    const art = petBattlefieldArt(pet, pet.id, sharedImages);
    const [failedSprite, setFailedSprite] = useState<string>();
    const src = failedSprite === art.sprite ? art.fallback : art.sprite;
    const modeClass = sheet ? " pet-sprite-sheet" : layers ? " pet-sprite-layered" : " pet-sprite-fullbody";
    const poseClass = ` ${petAvatarStateClass(visualState, side)}`;
    // Glow collar equipped → wrap the pet in a colored aura during battle.
    // Prismatic collars cycle through the rainbow instead of a single color.
    const collarVisual = petCollarVisual(pet.loadout?.collar);
    const collarClass = collarVisual ? (collarVisual.prismatic ? " pet-collar-prismatic" : " pet-collar-glow") : "";
    return (
        <div
            className={`pet-battle-avatar pet-sprite ${side}${active ? " active" : ""}${hit ? " hit" : ""}${status?.poisoned ? " poisoned" : ""}${collarClass}${modeClass}${poseClass} ${petVisualVariantClass(pet)}`}
            style={collarVisual ? { ["--collar-glow" as string]: collarVisual.glow } : undefined}
        >
            {sheet ? (
                // Overflow window shows one frame; the strip (N× wide) is stepped
                // across by CSS. The window carries the enemy mirror so the frame
                // animation composes inside it. --frames drives the step count.
                <span className="pet-sprite-sheet-window" aria-hidden="false">
                    <img className="pet-sprite-sheet-strip" src={sheet.src} alt={petDisplayName(pet)} onError={() => setFailedSheet(sheet.src)} style={{ ["--frames" as string]: sheet.frames }} />
                </span>
            ) : layers ? (
                // Inner wrapper carries the enemy mirror so the per-layer
                // parallax transforms compose cleanly inside it. near layer is
                // last (front-most) and carries the alt text + drop shadow.
                <span className="pet-sprite-layers" aria-hidden="false">
                    <img className="pet-sprite-layer far" src={layers.far} alt="" onError={() => setFailedLayer(layers.far)} />
                    <img className="pet-sprite-layer mid" src={layers.mid} alt="" onError={() => setFailedLayer(layers.mid)} />
                    <img className="pet-sprite-layer near" src={layers.near} alt={petDisplayName(pet)} onError={() => setFailedLayer(layers.near)} />
                </span>
            ) : <img src={src} alt={petDisplayName(pet)} onError={() => { if (src !== art.fallback) setFailedSprite(src); }} />}
            {collarVisual?.prismatic && <span className="pet-collar-sparkles" aria-hidden="true" />}
        </div>
    );
}

export function PetArenaCard({ owner, pet, sharedImages = {} }: { owner: string; pet: Pet; sharedImages?: Record<string, string> }) {
    // Native combat role (backfilled on load; derive as a fallback). Shown as a
    // colored badge so a player can read a pet's role + sub-role at a glance.
    const { role, subRole } = pet.role && pet.subRole ? { role: pet.role, subRole: pet.subRole } : derivePetRole(pet);
    const rm = ROLE_META[role];
    return (
        <div className={`pet-arena-card ${petVisualVariantClass(pet)}`}>
            <div className="pet-arena-avatar">
                <PetArtwork pet={pet} sharedImages={sharedImages} alt={petDisplayName(pet)} loading="eager" />
            </div>
            <div>
                <strong>{petDisplayName(pet)}</strong>
                {pet.paletteVariantId && <span className="pet-chromatic-label">Chromatic</span>}
                {rm && (
                    <span
                        className="pet-role-badge"
                        title={`${rm.label} (${subRole}): native combat role`}
                        style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 8, padding: "1px 8px", borderRadius: 999, border: `1px solid ${rm.color}`, color: rm.color, fontSize: "0.72em", fontWeight: 600, whiteSpace: "nowrap", verticalAlign: "middle" }}
                    >
                        <img src={ROLE_ICON[role]} alt="" aria-hidden="true" style={{ width: 15, height: 15, objectFit: "contain" }} /> {rm.label} · {subRole}
                    </span>
                )}
                <p>{owner} | {pet.rarity} | Lv {pet.level}</p>
                <p>HP {pet.hp} | ATK {pet.attack} | DEF {pet.defense} | SPD {pet.speed}</p>
                {pet.trait && <p><strong>Trait:</strong> {pet.trait}. {petTraitDescriptions[pet.trait]}</p>}
                <div className="pet-arena-jutsu-list">
                    {pet.jutsus?.length ? pet.jutsus.map((jutsu, index) => {
                        const kindColors: Record<string, string> = { damage: "var(--red-300)", buff: "var(--green-300)", heal: "var(--green-400)", debuff: "#f97316", dot: "var(--purple-400)", move: "var(--blue-300)", barrier: "#7dd3fc", movelock: "#fbbf24" };
                        const col  = kindColors[jutsu.kind] ?? "#aaa";
                        return (
                            <span key={`${jutsu.name}-${index}`} className="pet-arena-jutsu-chip" style={{ borderColor: col, color: col }}>
                                <GameArtIcon kind={JUTSU_KIND_ART[jutsu.kind] ?? "attack"} size={15} /> {jutsu.name}{jutsu.power > 0 ? ` · P${jutsu.power}` : ""} · CD{jutsu.cooldown}
                            </span>
                        );
                    }) : <span style={{ color: "var(--sj-text-secondary)" }}>No jutsu</span>}
                </div>
            </div>
        </div>
    );
}
