# Mobile quality and performance report

Date: 2026-12-02. Scope: local/staging branch only; production was not changed.

## Test matrix

Automated browser checks cover 320, 360, 375, 390, 412, 480, 768, 1024, 1280, and 1600 px widths, plus 720×540 and 1350×720 landscape/fold-class layouts. The suite also checks safe-area/fold CSS, 200% zoom, keyboard dialog entry/exit and focus containment, semantic landmarks, serious/critical Axe findings, target sizing, and horizontal overflow.

## Before and after

| Measure | Before | After | Enforced budget |
| --- | ---: | ---: | ---: |
| JavaScript source | 463 KB | 469 KB | 500 KB |
| CSS source | 169 KB | 174 KB | 190 KB |
| Image assets in the active budget | 3,890 KB | 840 KB | 2,200 KB |
| Primary hero derivative | 2,150 KB PNG | 27 KB mobile / 64 KB desktop WebP | responsive source required |
| Header/footer logo | 657 KB PNG | 10 KB WebP | optimized source required |
| Throttled mobile LCP | Initial run exceeded 6 seconds | 2,888 ms | 5,000 ms |
| CLS | 0 | 0 | ≤ 0.10 |
| Menu interaction response | Initial run exceeded 500 ms | 119 ms | ≤ 300 ms |
| Horizontal overflow | No desktop-only average used | 0 at every tested viewport and 200% zoom | 0 |
| Undersized tested controls | Mobile home links and 40–42 px icon controls found | 0 | 0 |
| Serious/critical Axe findings | 0 in sampled baseline widths | 0 | 0 |

The first automated LCP probe incorrectly allowed the opened navigation drawer to replace the page LCP. That result was rejected rather than reported as an improvement. The final comparison captures LCP before interaction, under a documented mid-range profile: 100 ms latency, 4 Mbps down, 1.5 Mbps up, and 2× CPU slowdown.

## Changes

- Added safe-area, folded/unfolded, portrait/landscape, reduced-motion, forced-colors, and 200% zoom safeguards.
- Increased mobile navigation, footer, icon, form, and action targets; retained visible keyboard focus.
- Added mobile filter disclosure, scrollable labelled table regions, sticky application actions, focused validation summaries, and dialog focus containment/Escape/return-focus.
- Retained progressive application steps and existing save/resume behavior.
- Kept JavaScript under the enforced source budget while preserving the established route registration order.
- Added responsive WebP hero and logo derivatives while preserving all original brand assets unchanged.

Run `npm run test:mobile-quality` after a production build. A regression in any enforced budget fails the command.
