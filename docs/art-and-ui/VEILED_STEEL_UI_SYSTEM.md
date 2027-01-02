# Shinobi Journey UI system

Use ink, charcoal, warm paper and restrained gold throughout the game. A character, village scene or painted location establishes where the player is. Keep the surrounding controls quiet enough to read in a fight or on a small phone.

## Source of truth

| Responsibility | Implementation |
| --- | --- |
| Base palette, spacing, type, elevation, motion, village, rarity and status tokens | [tokens.css](../../shinobij.client/src/styles/tokens.css) |
| Shared components and common states | [ui.css](../../shinobij.client/src/styles/ui.css) and [components/ui](../../shinobij.client/src/components/ui) |
| Common charcoal and gold styling | [veiled-steel.css](../../shinobij.client/src/styles/veiled-steel.css) |
| Signed-in surfaces, dialogs, brush treatments and screen-specific ink styles | [signed-in.ts](../../shinobij.client/src/styles/signed-in.ts) and [ink-game.css](../../shinobij.client/src/styles/ink-game.css) |
| Screen identity, village, main layout, rails and navigation clearance | [AdaptiveGameShell](../../shinobij.client/src/components/layout/AdaptiveGameShell.tsx) and [adaptive-shell.css](../../shinobij.client/src/styles/layout/adaptive-shell.css) |
| Landing and account entry | [StartScreen](../../shinobij.client/src/screens/StartScreen.tsx) and [landing-home.css](../../shinobij.client/src/styles/landing-home.css) |

New components use semantic `--sj-*` tokens. Keep geometry in the adaptive styles and use the ink styles for surface treatment. A portal lives outside its trigger's DOM tree. Check its inherited colors, village and focus handling separately.

## Art direction

- Aim for roughly 70% quiet structure, 20% material variation and 10% emphasis. Use one dominant illustration per view.
- Put tactical information on dark surfaces. Use paper for records and ceremonial details, with dark ink for the text. Reserve special materials for supernatural effects and permanent achievements.
- Use gold to identify the selected destination and primary action. Pair red with clear language for danger or destructive choices. Show the current page to assistive technology.
- Match the surrounding frames. Signed-in ink surfaces use square edges, painted strokes and fine dividers. Keep pills for short statuses and counts. A long requirement should wrap as body copy.
- A disabled or locked action still needs an explanation. Dim the illustration independently so the text keeps its contrast.

## Core colors

The signed-in theme overrides the base tokens on the shell and selected overlays. These values are reference swatches. Use the token itself in new code. Check computed colors on the final surface, particularly inside dialogs and over paintings.

| Token | Base | Signed in |
| --- | --- | --- |
| `--sj-void` | `#0c0b0b` | `#0e0d0d` |
| `--sj-background` | `#131212` | `#0e0d0d` |
| `--sj-surface-low` | `#1a1919` | `#171514` |
| `--sj-surface` | `#222020` | `#211e1b` |
| `--sj-surface-high` | `#2b2828` | `#302a23` |
| `--sj-text-primary` | `#f0ede5` | `#f4efe4` |
| `--sj-text-secondary` | `#cec7bc` | `#cfc9c0` |
| `--sj-text-muted` | `#a9a29a` | `#9a938a` |
| `--sj-gold-bright` | `#e6c477` | `#d0b17b` |
| `--sj-spirit` | `#74adbd` | `#b8975a` |
| `--sj-seal` | `#a83e45` | `#8a2a1e` |

Use `--sj-success`, `--sj-warning`, `--sj-danger` and `--sj-info` for their named states. Village affiliation uses `--village-accent` and `--village-accent-soft`.

## Typography and numbers

SJ Sans uses separate variable files for body copy and emphasis. The browser selects the second file from weight 600. Renderers that use only the default outlines still show regular text and semibold actions. Keep both declarations in `tokens.css` and the matching font preloads in `index.html` together. Run `shinobij.client/scripts/derive-interface-fonts.py` to verify the two files against the bundled original. The build uses the checked-in WOFF2 files.

- Use `--font-body` for instructions, fields, buttons, tables and combat data. The interface family is SJ Sans, a local variant of Source Sans 3. Aim for 15 px or larger for body copy.
- Use `--font-display` for titles, village names, bosses and short ceremonial text. The shipped display face is Marcellus. For authored brush lettering, retain a text equivalent in the heading. Keep decorative display type at 18 px or larger.
- Use tabular numerals for health, chakra, stamina, AP, currency, timers, rankings and totals. Keep the resource label next to the number and name any icon-only control.
- Use the spacing scale from `--sp-1` to `--sp-16` for ordinary layouts. Keep smaller controls compact while preserving the hit area.

## Components and states

| Component | Use |
| --- | --- |
| `Button` | Choose primary, secondary, ghost, danger, success or info. Supply a loading label for pending actions. |
| `Panel` | Choose base, steel, scroll, spirit or prestige according to the material. |
| `Modal` | Name the dialog, keep focus inside and restore the trigger. Use the dismissal options for required choices. Give the safest choice initial focus for irreversible actions. |
| `Badge` | Use neutral, gold, success, danger, info or spirit with a text label and optional icon. |
| `EmptyState` and `LoadingState` | Describe the state and make the next safe action clear. |

Use the shared components when they cover a screen's behavior. Expose a progress meter's name, current value and maximum. For scenes that manage their own close rules, [useOverlayFocus](../../shinobij.client/src/lib/useOverlayFocus.ts) keeps Tab inside the overlay without taking over Escape.

## Rarity

| Rarity | Token | Required communication |
| --- | --- | --- |
| Common | `--rarity-common` | Text label + neutral frame |
| Uncommon | `--rarity-uncommon` | Text label + green frame |
| Rare | `--rarity-rare` | Text label + blue frame |
| Epic | `--rarity-epic` | Text label + violet frame |
| Legendary | `--rarity-legendary` | Text label + antique-gold frame |
| Mythic | `--rarity-mythic` | Text label + seal-red frame |

Rarity must never rely on glow or color alone. Animation is limited to legendary and mythic reveals and is removed under `prefers-reduced-motion`.

## Status effects

Statuses use icon + name + duration + stacks (when applicable) + positive/negative/neutral classification. Canonical category tokens are `--status-positive`, `--status-negative`, `--status-neutral`, `--status-control`, and `--status-shield`.

## Village accents

| Village | Accent |
| --- | --- |
| Ashen Leaf | Ember and burnt orange |
| Stormveil | Storm teal and rain silver |
| Frostfang | Frost blue and cold silver |
| Moonshadow | Midnight violet and cold lavender |

Carry village identity into crests, location art, map markers, navigation, briefings and character sheets. Keep the same success and danger cues across villages.

## Motion

Use `--motion-instant` (80 ms), `--motion-fast` (120 ms), `--motion-normal` (180 ms), `--motion-slow` (280 ms) and `--motion-scene` (400 ms). Motion may reinforce selection, button presses, resource changes and reward reveals. Keep input available during transitions. Stop decorative work when the scene is hidden and respect reduced motion.

## Responsive layout

- Below 560 px, stack secondary details and long headings before shrinking text. Keep actions and return paths visible. Test both phone orientations.
- Below 980 px, make room for bottom navigation, sheets, the software keyboard and safe areas. Keep the document free of horizontal scrolling. In an intentionally scrollable row, bring the whole focused button into view.
- At 980 px the desktop rails appear. Through 1179 px, let wide inventory and training groups stack. Bound the width of the rails on larger displays and keep line lengths comfortable.
- In the noncombat screen audit the target is 48 × 48 CSS pixels for touch or a coarse pointer and at least 24 × 24 for a fine pointer. Measure the whole clickable label when it activates the input. The landing page checks 44 px touch controls on short landscape windows.
- Keep the village shell in lobbies. Active combat reserves the viewport for its board, commands, status and log. Keep chat between the top bar and navigation. Avoid a second page scroller inside a feature panel.
- Put item decisions first. Show relevant slot, level, action cost, range, damage, cooldown, value, traits and bonuses. Omit authoring flags and unused fields.

## Review before release

Use a keyboard in both directions. Check for a visible focus ring, a named dialog, safe dismissal and return to the trigger. Test forced colors and reduced motion. Verify labels, state, hit areas, illustrations, long names and empty data. Test any dedicated map or battle stage separately.

See the [menu audit](./MENU_UI_AUDIT.md) for measured examples and [visual checks](./VISUAL_REGRESSION.md) for reference-image review.
