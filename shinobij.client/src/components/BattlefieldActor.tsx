import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cueBattlefieldActor } from "../lib/battlefield-cues";
import { DEFAULT_PLAYER_BATTLE_SPRITE } from '../lib/battlefield-fighter-art';
import { isImageAvatar } from "../lib/avatar";
import { PetSummonEntrance } from './PetSummonEntrance';
import { useBattlefieldModelSprite, type BattlefieldModelSprite } from '../lib/use-battlefield-model-sprite';
import type { PlayerModel } from '../../../shared/player-model-ref';
import {
    inferSpriteKind,
    inferSpriteNativeFacing,
    type BattlefieldSpriteFacing,
    type BattlefieldSpriteKind,
} from "../lib/battlefield-sprite";

type BattlefieldActorProps = {
    side: "player" | "enemy";
    /** Stable actor id stamped as `data-battlefield-actor-id`, so the hit-reaction
     *  layer (lib/battlefield-reactions) can find this anchor without React state. */
    actorId?: string;
    /** Sealed NPC identity when a road encounter shares a generic still. */
    visual?: string;
    /** Advance only when the screen reveals the new form after its scene. */
    bossPhase?: number;
    bossAura?: string;
    /** On the tower board the parent button owns these coordinates. */
    boardPoint?: { left: number; top: number };
    label: string;
    fallbackSprite?: string | null;
    sprite?: string | null;
    model?: PlayerModel;
    loadedModel?: BattlefieldModelSprite | null;
    spriteKind?: BattlefieldSpriteKind;
    facing?: BattlefieldSpriteFacing;
    nativeFacing?: BattlefieldSpriteFacing;
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
    summon?: boolean;
    /** A clan spirit's painted arrival, played in place of the Beast Seal. */
    summonPlate?: string;
};

// Re-exported so existing importers keep their one-stop `BattlefieldActor`
// import; the geometry itself (and `battlefieldSpriteHeadroom`, which overlays
// use to clear a sprite's head) lives in lib/battlefield-sprite.ts.
export type { BattlefieldSpriteKind };

/**
 * Each fighter's fixed anchor carries movement, reactions and targeting.
 * The equipped model can finish loading after the bundled battle sprite.
 */
export function BattlefieldActor({
    side,
    actorId,
    visual,
    bossPhase,
    bossAura,
    boardPoint,
    label,
    fallbackSprite,
    sprite,
    model,
    loadedModel,
    spriteKind,
    facing,
    nativeFacing,
    className = "",
    style,
    children,
    summon = false,
    summonPlate,
}: BattlefieldActorProps) {
    const [failed, setFailed] = useState<readonly string[]>([]);
    const localModel = useBattlefieldModelSprite(model);
    const modelSprite = loadedModel ?? localModel;
    const spriteSrc = [modelSprite?.url, sprite, fallbackSprite ?? DEFAULT_PLAYER_BATTLE_SPRITE]
        .find((url): url is string => !!url && isImageAvatar(url) && !failed.includes(url));
    const resolvedSpriteKind = spriteKind ?? inferSpriteKind(spriteSrc ?? "");
    const resolvedNativeFacing = nativeFacing ?? inferSpriteNativeFacing(spriteSrc ?? "");
    const resolvedFacing = facing ?? resolvedNativeFacing;
    const anchor = useRef<HTMLSpanElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const left = boardPoint?.left ?? Number(style?.left);
    const top = boardPoint?.top ?? Number(style?.top);
    const last = useRef({ left, top, actorId, bossPhase });

    useEffect(() => {
        const root = anchor.current;
        const surface = canvas.current;
        if (!root || !surface || !spriteSrc) return;
        let stopped = false;
        let dispose: (() => void) | undefined;
        void import("../lib/battlefield-motion").then(({ mountBattleMotion }) => {
            if (!stopped) dispose = mountBattleMotion(root, surface, spriteSrc, visual,
                modelSprite?.url === spriteSrc ? modelSprite : undefined);
        }).catch(() => { /* The permanent still remains visible offline. */ });
        return () => {
            stopped = true;
            dispose?.();
        };
    }, [actorId, spriteSrc, visual, summon, summonPlate, modelSprite]);

    useEffect(() => {
        const before = last.current;
        last.current = { left, top, actorId, bossPhase };
        if (!anchor.current || before.actorId !== actorId) return;
        const x = left - before.left, y = top - before.top;
        if (bossPhase != null && before.bossPhase != null && bossPhase > before.bossPhase) {
            cueBattlefieldActor(anchor.current, { kind: "transform", key: bossAura, at: performance.now() });
        } else if (Math.hypot(x, y) > 1) {
            cueBattlefieldActor(anchor.current, { kind: "move", dir: { x, y }, at: performance.now() });
        }
    }, [actorId, left, top, bossPhase, bossAura]);

    const art = spriteSrc && (
        <>
            <img key={spriteSrc} className="battlefield-actor-sprite" src={spriteSrc} alt={label} draggable={false}
                onError={() => setFailed(urls => urls.includes(spriteSrc) ? urls : [...urls, spriteSrc])} />
            {(!summon || summonPlate) && (
                <canvas key={`poses-${spriteSrc}`} ref={canvas} className="battlefield-motion" width={160} height={160} />
            )}
        </>
    );

    return (
        <span
            key={actorId}
            ref={anchor}
            aria-hidden="true"
            className={[
                "avatar-orb",
                "battlefield-actor",
                side === "enemy" ? "enemy-orb battlefield-actor--enemy" : "battlefield-actor--player",
                "battlefield-actor--sprite",
                className,
            ].filter(Boolean).join(" ")}
            data-battlefield-actor={side}
            data-battlefield-actor-id={actorId}
            data-battlefield-presentation="sprite"
            data-battlefield-sprite-kind={resolvedSpriteKind}
            data-battlefield-boss-phase={bossPhase}
            data-battlefield-facing={resolvedFacing}
            data-battlefield-native-facing={resolvedNativeFacing}
            data-battlefield-mirrored={String(resolvedFacing !== resolvedNativeFacing)}
            style={style}
        >
            {summon ? <PetSummonEntrance plate={summonPlate}>{art}</PetSummonEntrance> : art}
            {children}
        </span>
    );
}
