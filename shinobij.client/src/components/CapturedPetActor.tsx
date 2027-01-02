import { useCallback, useEffect, useState } from 'react';
import type { Pet } from '../types/pet';
import { petCombatModel } from '../lib/pet-3d-models';
import { petCaptureFacing } from '../lib/pet-capture-facing';
import { petPaletteVariant } from '../lib/pet-visual-variant';
import { petPoseImage } from '../lib/pet-battle-anim';
import { companionDurations } from '../lib/field-pet-motion';
import { PET_PAINT_REVISION } from '../generated/pet-travel';
import { PetPreviewStage } from './PetPreviewStage';

export function CapturedPetActor({ pet, showModel }: { pet: Pet; showModel: boolean }) {
    const model = petCombatModel(pet);
    const atlas = model && `/pet-capture/${model.visualId}.webp?v=${PET_PAINT_REVISION}`;
    const pose = petPoseImage(pet);
    const [failedAtlas, setFailedAtlas] = useState('');
    const [stage, setStage] = useState<'loading' | 'ready' | 'failed'>('loading');
    const ready = useCallback(() => setStage('ready'), []);
    const fail = useCallback(() => setStage('failed'), []);
    const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    useEffect(() => {
        const media = window.matchMedia('(prefers-reduced-motion: reduce)');
        const update = () => setPaused(media.matches);
        media.addEventListener('change', update);
        return () => media.removeEventListener('change', update);
    }, []);

    return <>
        {showModel && model && stage !== 'failed' && <div className="wild-binding-model" data-ready={stage === 'ready'}>
            <PetPreviewStage pet={pet} paused={paused} turn={petCaptureFacing(model.visualId)} take={0} appearance="current"
                collarId={pet.loadout?.collar ?? ''} fallback={null} onFail={fail} onRevealReady={ready} />
        </div>}
        {(!showModel || stage !== 'ready') && <div className="wild-binding-actor" data-chromatic={petPaletteVariant(pet) ? true : undefined}>
            {atlas && atlas !== failedAtlas
                ? <img className="wild-binding-actor-sheet" src={atlas} alt="" onError={() => setFailedAtlas(atlas)}
                    style={{ animationDuration: companionDurations(model.visualId)[0] + 'ms', animationPlayState: paused ? 'paused' : undefined }} />
                : pose && <img src={pose} alt={pet.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />}
        </div>}
    </>;
}
