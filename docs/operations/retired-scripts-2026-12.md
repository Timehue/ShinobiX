# Retired scripts (2026-12-12)

These one-off scripts were deleted in the December cleanup. Nothing referenced
them: no `package.json` script, workflow, doc, art-source README, review JSON or
other code. Most are finished art bakes, rig repairs and QA probes.

Scripts committed in the last 30 days, `.d.mts` type files, and any script
named as the source of record for shipped art were kept.

They were deleted rather than moved, because about half of them locate files
relative to their own folder and would have broken silently in an archive folder.

To restore one exactly as it was:

```powershell
git checkout 6f4f3455a3 -- <path>
```

## The 122 files

- `scripts/author-continuous-world.mts`
- `scripts/bake-chronicle-stop-painting.mjs`
- `scripts/bake-midlands-field-paintings.mjs`
- `scripts/bake-regional-shrine-paintings.mjs`
- `scripts/bake-sector-life-painting.mjs`
- `scripts/bake-shrine-memory-painting.mjs`
- `scripts/bake-winter-supply-paintings.mjs`
- `scripts/build-achievement-badge-v3-contact-sheets.mjs`
- `scripts/chronicle-art-pilot.cjs`
- `scripts/compress-pet-glbs.mjs`
- `scripts/finalize-achievement-badges-v3.mjs`
- `scripts/gen-coliseum-arenas.mjs`
- `scripts/gen-prereg-reward-icon.cjs`
- `scripts/gen-warfront-rite-art.mjs`
- `scripts/hunt-shrine-followup-probe.ts`
- `scripts/measure-exchange-browse.mts`
- `scripts/package-sector-landmarks.mjs`
- `scripts/pet-autobattler-review.ts`
- `scripts/pet-cinematic-harness.ts`
- `scripts/pet-spatial-calibration.mts`
- `scripts/prepare-sector-fleet.mjs`
- `scripts/prepare-sector-rifts.mjs`
- `scripts/record-sector-art-job.mjs`
- `scripts/refresh-sector-world-prompts.mjs`
- `scripts/render-sector-world.mjs`
- `scripts/sector-floor-contact.mjs`
- `scripts/sector-guide-contact.mjs`
- `scripts/sector-seam-contact.mjs`
- `scripts/sector-seam-edit-guide.mjs`
- `scripts/shrine-route-density-audit.ts`
- `scripts/summarize-pve-close-fights.mjs`
- `scripts/v2-resource-sim.ts`
- `scripts/verify-regional-shrine-paintings.mjs`
- `shinobij.client/scripts/academy-guide-qa.mjs`
- `shinobij.client/scripts/audit-independent-pet-faces.mjs`
- `shinobij.client/scripts/audit-rally-pet-adapters.mjs`
- `shinobij.client/scripts/audit-reviewed-pet-skulls.mjs`
- `shinobij.client/scripts/audit-starter-glb-scenes.mjs`
- `shinobij.client/scripts/bake-pet-rally-sprites.mjs`
- `shinobij.client/scripts/board-contact-sheets.mjs`
- `shinobij.client/scripts/build-cinematic-vn-contact-sheet.mjs`
- `shinobij.client/scripts/capture-celestial-lion-colosseum.mjs`
- `shinobij.client/scripts/capture-pet-companion-techniques.mjs`
- `shinobij.client/scripts/capture-pet-quality-roster.mjs`
- `shinobij.client/scripts/capture-warfront-garden.mjs`
- `shinobij.client/scripts/capture-warfront-terrain.mjs`
- `shinobij.client/scripts/chronicle-effects-qa.mjs`
- `shinobij.client/scripts/clean-pose-darkbg.mjs`
- `shinobij.client/scripts/collect-pet-review-metrics.mjs`
- `shinobij.client/scripts/compact-pet-glb-streams.mjs`
- `shinobij.client/scripts/compact-pet-review-sheets.mjs`
- `shinobij.client/scripts/compare-pet-articulation.mjs`
- `shinobij.client/scripts/compose-first-pact-colosseum.mjs`
- `shinobij.client/scripts/compress-pet-performance-curves.mjs`
- `shinobij.client/scripts/convert-badge-artwork.mjs`
- `shinobij.client/scripts/finalize-pet-performance-bindings.mjs`
- `shinobij.client/scripts/finish-pet-battle-textures.mjs`
- `shinobij.client/scripts/fixtures/combat-grid-appearance.tsx`
- `shinobij.client/scripts/fixtures/weekly-model-qa.tsx`
- `shinobij.client/scripts/gen-ai-opponent-art.mjs`
- `shinobij.client/scripts/gen-echoes-splash-art.mjs`
- `shinobij.client/scripts/gen-first-pact-colosseum-approach.mjs`
- `shinobij.client/scripts/gen-first-pact-gateworks.mjs`
- `shinobij.client/scripts/gen-map-flux.mjs`
- `shinobij.client/scripts/generate-dawnmane-candidate.mjs`
- `shinobij.client/scripts/generate-play-games-achievement-contact-sheet.mjs`
- `shinobij.client/scripts/generate-raijin-pro-candidate.mjs`
- `shinobij.client/scripts/hollow-hound/render.mjs`
- `shinobij.client/scripts/package-fortress-purpose-props.mjs`
- `shinobij.client/scripts/package-fortress-room-maps.mjs`
- `shinobij.client/scripts/package-hollow-wanderers.mjs`
- `shinobij.client/scripts/package-underground-art.mjs`
- `shinobij.client/scripts/pet-constrained-qa.mjs`
- `shinobij.client/scripts/pet-hardware-performance-qa.mjs`
- `shinobij.client/scripts/pet-render-performance-qa.mjs`
- `shinobij.client/scripts/pet-smoothness-qa.mjs`
- `shinobij.client/scripts/player-friction-rally-qa.mjs`
- `shinobij.client/scripts/pose-cleanup.mjs`
- `shinobij.client/scripts/pose-despeckle.mjs`
- `shinobij.client/scripts/prepare-celestial-lion-reference.mjs`
- `shinobij.client/scripts/process-cinematic-vn-assets.mjs`
- `shinobij.client/scripts/process-cinematic-vn-environment-assets.mjs`
- `shinobij.client/scripts/process-first-pact-bell-quarter.mjs`
- `shinobij.client/scripts/process-first-pact-citizens.mjs`
- `shinobij.client/scripts/process-first-pact-exteriors.mjs`
- `shinobij.client/scripts/process-first-pact-gardens-north.mjs`
- `shinobij.client/scripts/process-first-pact-gateworks.mjs`
- `shinobij.client/scripts/process-first-pact-high-court.mjs`
- `shinobij.client/scripts/process-first-pact-tiles.mjs`
- `shinobij.client/scripts/profile-warfront-cold.mjs`
- `shinobij.client/scripts/promote-pet-character-motion.mjs`
- `shinobij.client/scripts/promote-pet-performance-assets.mjs`
- `shinobij.client/scripts/promote-pet-skin-repairs.mjs`
- `shinobij.client/scripts/promote-reviewed-pet-skulls.mjs`
- `shinobij.client/scripts/publish-aoe-art.mjs`
- `shinobij.client/scripts/publish-generals-art.mjs`
- `shinobij.client/scripts/qa-combat-grid-appearance.mjs`
- `shinobij.client/scripts/qa-story-twin-trials.mts`
- `shinobij.client/scripts/refine-pet-performance-bindings.mjs`
- `shinobij.client/scripts/refine-pet-skin-seams.mjs`
- `shinobij.client/scripts/refresh-pet-atlas-certificates.mjs`
- `shinobij.client/scripts/render-dawnmane-review.mjs`
- `shinobij.client/scripts/repair-crystal-bear-rig.mjs`
- `shinobij.client/scripts/repair-oni-coordinated-attack.mjs`
- `shinobij.client/scripts/report-starter-mesh-components.mjs`
- `shinobij.client/scripts/restore-reviewed-pet-foot-contacts.mjs`
- `shinobij.client/scripts/review-underground-room-captures.mjs`
- `shinobij.client/scripts/sector-hud-benchmark.mjs`
- `shinobij.client/scripts/serve-pet-quality-review.mjs`
- `shinobij.client/scripts/shrine-qa-composites.mjs`
- `shinobij.client/scripts/summarize-pet-hardware-performance.mjs`
- `shinobij.client/scripts/summarize-pet-motion.mjs`
- `shinobij.client/scripts/sync-reviewed-pet-motion-pairs.mjs`
- `shinobij.client/scripts/training-guide-qa.mjs`
- `shinobij.client/scripts/trim-pet-model-duplicate-islands.mjs`
- `shinobij.client/scripts/verify-oni-skull-runtime.mjs`
- `shinobij.client/scripts/verify-pet-incubation.mjs`
- `shinobij.client/scripts/verify-pet-progression-ui.mjs`
- `shinobij.client/scripts/verify-pet-ranked-techniques.mjs`
- `shinobij.client/scripts/verify-pet-yard-care.mjs`
- `shinobij.client/scripts/verify-ranked-carried-pets.mjs`
- `shinobij.client/scripts/warfront-terrain/garden.tsx`
