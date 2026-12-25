import { equippedAvatarBanner, type AvatarBannerId } from '../../shared/avatar-banners.js';
import { hasReservedTitleTerm, sanitizeUserText, TEXT_LIMITS } from '../_text-moderation.js';
import { TITLE_ICON_SET, TITLE_STYLE_IDS, isKnownEarnedTitle } from '../_titles-registry.js';
import { ownsKnownProfileTitle } from './_profile-title-ownership.js';

export type PublicFlair = {
    customTitle?: string;
    customTitleStyle?: string;
    customTitleIcon?: string;
    avatarBanner?: AvatarBannerId | '';
};

/** Project only from a stored character. Keep explicit clears in the roster
 * so a reader can replace an older chat snapshot. Never disclose the proof. */
export function publicFlair(character: Record<string, unknown>): PublicFlair {
    const result: PublicFlair = {};
    if (typeof character.customTitle === 'string') {
        // Older saves predate reserved-term moderation.
        const title = sanitizeUserText(character.customTitle, TEXT_LIMITS.customTitle);
        // Older records can carry a matching name without the corresponding honor.
        const allowed = title && !hasReservedTitleTerm(title)
            && (!isKnownEarnedTitle(title) || ownsKnownProfileTitle(character, title));
        result.customTitle = allowed ? title : '';
    }
    const style = character.customTitleStyle;
    if (typeof style === 'string') result.customTitleStyle = TITLE_STYLE_IDS.has(style) ? style : '';
    const icon = character.customTitleIcon;
    if (typeof icon === 'string') result.customTitleIcon = TITLE_ICON_SET.has(icon) ? icon : '';
    if (typeof character.avatarBanner === 'string') result.avatarBanner = equippedAvatarBanner(character);
    return result;
}
