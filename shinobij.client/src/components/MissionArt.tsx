import { artBackdropStyle } from '../lib/card-art-backdrop';
import '../styles/art-backdrop.css';

const ALT = {
    'bandit-holdout': 'A bandit stockade with a watchtower',
    'beast-migration': 'Wild beasts running through a mountain meadow',
    infiltration: 'A key and a ledger in a guarded cellar',
    manhunt: 'A deserter running up a stream',
    'merchant-run': 'A merchant cart on the road',
    'rift-surge': 'Stone steps leading down into a rift',
    'sealed-messenger': 'A courier carrying a sealed satchel',
    'smuggler-run': 'A hooded smuggler offering a purse',
    'wandering-master': 'An old master crossing a log bridge',
    'weekly-operation': 'A bandit captain outside his camp',
};

/** A mission's painting, in the picture slot of the Combat cards (styles/hub-screens-skin.css). */
export function MissionArt({ name }: { name: keyof typeof ALT }) {
    const src = `/ui/missions/${name}.webp`;
    return <div className="mh-combat-avatar art-backdrop" style={artBackdropStyle(src)}>
        <img className="art-backdrop-feather" src={src} alt={ALT[name]} width={256} height={256} loading="lazy" decoding="async" />
    </div>;
}
