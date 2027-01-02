import { AvatarBannerFrame } from './AvatarBannerFrame';
import { GameArtIcon } from './GameArtIcon';
import { avatarBannerById } from '../../../shared/avatar-banners';
import type { StoryBossSettleResult } from '../lib/story-combat-api';
import { storyDeliverySummary, storyRewardSummary } from '../lib/story-result-presentation';

/** Receipt copy within the existing story result card. */
export function StoryRewardSummary({ result, story = false }: { result: StoryBossSettleResult; story?: boolean }) {
    const reward = storyRewardSummary(result);
    const banner = result.progress === 1 ? avatarBannerById('first-light') : result.progress === 9 ? avatarBannerById('daybreak') : undefined;
    const details = [
        result.villageConfirmationPending && 'Your personal reward is saved. Waiting for village confirmation.',
        result.title && `${result.replayed ? 'Title recorded' : 'Title earned'}: ${result.title}`,
        result.finale && result.character?.inventory?.includes('hollow-gate-key') && 'Hollow Gate Key confirmed.',
        result.chronicleCards?.length && `${result.chronicleCards.length} Chronicle ${result.chronicleCards.length === 1 ? 'card' : 'cards'} recorded for this victory.`,
        ...storyDeliverySummary(result),
    ].filter(Boolean);
    return <div className="story-fight-complete-rewards" role="status">
        <span>{result.replayed ? 'Reward already received' : 'Reward received'}{reward ? `: ${reward}` : '.'}</span>
        {story && !result.replayed && banner && (
            <div className="story-banner-earned">
                <AvatarBannerFrame id={banner.id}>
                    <span className="story-banner-emblem"><GameArtIcon kind="storyHall" size={24} /></span>
                </AvatarBannerFrame>
                <div>
                    <small>Avatar banner earned</small>
                    <strong>{banner.name}</strong>
                    <small>Equip it in Profile under Avatar Banners.</small>
                </div>
            </div>
        )}
        {details.map((line, index) => <span className="story-fight-complete-title" key={index}>{line}</span>)}
    </div>;
}
