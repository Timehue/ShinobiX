import { useEffect, useState } from 'react';
import type { PlayerModel } from '../../../shared/player-model-ref';
import { isModelWeapon, type ModelWeapon } from '../../../shared/model-medallions';
import { readSectorModelObject } from './sector-model-object';
import { useSectorModelArtBase } from './sector-obstacles';

export type BattlefieldModelSprite = {
    url: string; folder: string; home: unknown; combatWeapon?: ModelWeapon; reactions: boolean;
};

async function readBattleSprite(folder: string, revision: string) {
    const bytes = await readSectorModelObject(folder, `${revision}.json`, '.json', 128 * 1024);
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.format !== 'sector-motion-v2' || typeof manifest.battleSprite !== 'string') return null;
    const still = await readSectorModelObject(folder, manifest.battleSprite, '.webp', 256 * 1024);
    return { still, home: manifest.home as unknown,
        reactions: manifest.combatReactions === 'recoil-v1',
        combatWeapon: isModelWeapon(manifest.combatWeapon) ? manifest.combatWeapon : undefined };
}

export function useBattlefieldModelSprite(model?: PlayerModel): BattlefieldModelSprite | null {
    const artBase = useSectorModelArtBase(!!model);
    const folder = artBase && model ? `${artBase.replace(/\/$/, '')}/players/${model.assetId}/` : '';
    const revision = model?.version;
    const key = folder && revision ? folder + revision : '';
    const [sprite, setSprite] = useState<BattlefieldModelSprite & { key: string }>();

    useEffect(() => {
        if (!key || !revision) return;
        let active = true;
        let url: string | undefined;
        void readBattleSprite(folder, revision).then(async data => {
            if (!active || !data) return;
            url = URL.createObjectURL(new Blob([data.still], { type: 'image/webp' }));
            const image = new Image();
            image.src = url;
            await image.decode();
            if (active) setSprite({ key, url, folder, home: data.home, combatWeapon: data.combatWeapon,
                reactions: data.reactions });
        }).catch(() => {
            if (url) URL.revokeObjectURL(url);
        });
        return () => {
            active = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [folder, key, revision]);

    return sprite && sprite.key === key ? sprite : null;
}
