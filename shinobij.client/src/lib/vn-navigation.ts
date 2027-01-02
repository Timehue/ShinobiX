import type { StoryCursor } from '../types/character';
import { STORY_HISTORY_LIMIT } from './story-history';

// Restored positions can outlive a chapter edit. Drive dialogue, choice gates,
// Back and the next progress write from the same position in the current text.
export function resolveVnNavigation(
    pages: readonly { dialogue: readonly string[] }[],
    fallback: readonly string[],
    requested: StoryCursor,
    previous: readonly StoryCursor[],
) {
    const pageExists = (index: number) => Number.isInteger(index) && index >= 0 && index < pages.length;
    const lineExists = ({ pageIndex, lineIndex }: StoryCursor) => Number.isInteger(lineIndex) && lineIndex >= 0
        && lineIndex < (pages[pageIndex].dialogue.length || fallback.length || 1);
    if (!pageExists(requested.pageIndex)) return { pageIndex: 0, lineIndex: 0, history: [] as StoryCursor[] };

    const pageIndex = requested.pageIndex;
    const lineIndex = lineExists(requested) ? requested.lineIndex : 0;
    const history: StoryCursor[] = [];
    // Drop unreadable positions and adjacent duplicates, preserving legitimate
    // revisits to a hub by way of other pages.
    let next = { pageIndex, lineIndex };
    const entries = Array.isArray(previous) ? previous : [];
    for (let i = entries.length - 1; i >= Math.max(0, entries.length - STORY_HISTORY_LIMIT); i--) {
        const entry = entries[i];
        if (!entry || !pageExists(entry.pageIndex) || !lineExists(entry)) continue;
        if (entry.pageIndex === next.pageIndex && entry.lineIndex === next.lineIndex) continue;
        history.push(entry);
        next = entry;
    }
    return { pageIndex, lineIndex, history: history.reverse() };
}
