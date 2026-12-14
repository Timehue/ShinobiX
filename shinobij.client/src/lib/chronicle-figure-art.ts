import {
  CHRONICLE_PAINTED_ART,
  CHRONICLE_PAINTED_FIGURES,
} from "../../../shared/chronicle-painted-art";

/** The long, free tails need extra clearance above the stat plate. */
export function isLeviathan(cardId: string): boolean {
  return cardId === "tc-116" || cardId === "tc-132" || cardId === "summon-rimetide-leviathan";
}

/** Never pair a newly painted card with a creature from the old illustration.
 * Until its matching pair is packaged the board displays the new card standee. */
export function chronicleFigureSources(cardId: string, back = false): string[] {
  const painted = CHRONICLE_PAINTED_FIGURES[cardId];
  if (painted) return back ? [painted.back, painted.front] : [painted.front];
  if (CHRONICLE_PAINTED_ART[cardId]) return [];
  return back
    ? [`/chronicle/figures/${cardId}-back.webp`, `/chronicle/figures/${cardId}.webp`]
    : [`/chronicle/figures/${cardId}.webp`];
}
