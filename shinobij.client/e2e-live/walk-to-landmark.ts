import { expect, type Page } from '@playwright/test';
import { landmarkTile } from '../../shared/sector-landmark';
import { isWalkableTile } from '../../shared/sector-walk-mask';

/**
 * Walk from the road a player came in by to the middle of the sector, where a
 * shared event stands. A phone shows only the ground near the player, so the
 * figure cannot be tapped before that. The tile buttons take no pointer: the
 * canvas does, and a tile off the screen has nothing to tap, so the tile is
 * chosen from the keyboard as assistive tech does. `home` is the tile of
 * something that stands elsewhere.
 */
export async function walkToLandmark(page: Page, sector: number, home = landmarkTile(sector)) {
    const apart = (tile: number) => Math.max(Math.abs(tile % 12 - home % 12), Math.abs(Math.floor(tile / 12) - Math.floor(home / 12)));
    // Close by, but not under the figure.
    const beside = Array.from({ length: 144 }, (_, tile) => tile).filter((tile) => apart(tile) > 0 && isWalkableTile(sector, tile)).sort((a, b) => apart(a) - apart(b) || b - a)[0]!;
    const map = page.locator('.continuous-world-map');
    await expect(map).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
    const place = `tile row ${Math.floor(beside / 12) + 1} column ${beside % 12 + 1}`;
    const standing = page.getByRole('button', { name: `Current ${place}`, exact: true });
    // Where the player stands can still settle after the map stops loading, and the tile stood on has no Move button.
    await expect(async () => {
        if (await standing.count()) return;
        await page.getByRole('button', { name: `Move to ${place}`, exact: true }).press('Enter', { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(standing).toBeAttached({ timeout: 30_000 });
    // The figure walks there, and the view follows it.
    await page.waitForTimeout(4_000);
}
