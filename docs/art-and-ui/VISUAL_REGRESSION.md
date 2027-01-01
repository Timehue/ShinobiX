# Visual regression checks

The suite covers the landing hero, village cards, gameplay gallery, story, companion art, final invitation, footer, character creator and signed-in Central Hub. It captures individual sections to keep scrolling and sticky navigation from splitting a painting. The same suite exercises keyboard navigation, account entry, paused registration, legal links, resource cleanup and the wide-screen composition.

## Canonical environment

- Run on Windows with the project's Chromium version. The default viewport is 1366 × 768. The suite also checks 600 × 900, 390 × 844, 768 × 1024, short landscape windows and panoramic screens.
- Use dark mode and the full presentation. The game selects a lighter rendering path when the browser requests reduced motion. Dedicated interaction tests switch that preference and check that motion stops.
- Keep the fixture clock fixed. Load fonts and illustrations, hide carets, freeze CSS animations and hide canvas and video during screenshot comparisons. Check the mist canvas with the separate lifecycle test. Its one visible animation loop must stop offscreen, with reduced motion and on leaving the page.
- These fixtures supply local API responses. The live server checks run in `e2e-live`.

## Reviewing a change

Build from the repository root with `npm run build`. In `shinobij.client`, run the following with Playwright browsers installed.

```powershell
npm run test:e2e:visual
npm run test:e2e:visual:size
```

Inspect the expected, actual and difference images in `test-results/visual`. Verify the intended artwork and text, check that controls are visible and review the neighboring breakpoints. Investigate missing images, clipping, unexpected fonts and unstable captures before changing a reference image.

For a deliberate change, update only the relevant tests. This example limits the update to Central.

```powershell
npm run test:e2e:visual:update -- -g "authenticated Central Hub shell"
npm run test:e2e:visual
npm run test:e2e:visual:size
```

Review the PNG changes in the diff. The [baseline size check](../../shinobij.client/scripts/check-visual-baselines.mjs) allows at most 20 PNGs totaling 12 MiB. Keep comparison artifacts outside the snapshots folder. The Windows workflow runs on demand through `workflow_dispatch` and is separate from pull request CI.
