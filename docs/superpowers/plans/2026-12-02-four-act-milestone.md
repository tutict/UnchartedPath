# UnchartedPath 四幕流程补齐与节奏校准阶段计划

> Execute the supplied Final Polish brief inline, preserving the current uncommitted implementation. Track each deliverable here and verify before completion.

**Stage status:** The current commit is an implementation milestone. Completed items below record this round's functionality and verification; final polish remains a later stage, as clarified by the user.

**Goal:** Four distinct procedural HD-2D worlds, synchronized pixel forms and actions, a complete DMW finale, and a normal 210–250 second journey.

**Architecture:** Keep Game/Chapter systems as gameplay owners. GameScene owns a disposable theme group; EnvironmentRenderer generates its ground and props. Reuse the existing Player and FinaleSystem. No additional runtime dependency or external assets.

**Spec:** User attachment `ea319d9f-cd5c-421e-bb4b-eb477c9f3ecb/已粘贴的文本.txt`.

**Constraints:** Preserve four-act rules, UI architecture and vite-plugin-singlefile. Resources, textures and instancing allocations must be disposed on chapter changes/restart. User has authorized implementation and local build/playtest; no commits or publishing requested.

**Decisions:** Use the detailed 5.8-second ending timeline (the brief also says 5.5 seconds). Pace with exploration, successive pickup waves, four charged punches, three charged wall impacts and six timed rescues, rather than a forced victory timer. One owner is sufficient; LoopPilot Lightweight with full runtime/visual evidence.

- [x] Add behavioral regression checks for fragment breakthrough, four-punch progression, shortcut repair, three-layer wall, two poison cycles, finale completion and resource disposal.
- [x] Generate chapter-specific ground and props in a disposable theme group; disable exploration haze after act one. Retain up to 120 pixel seedlings along act-three movement.
- [x] Correct the four pixel palettes, expose chapter appearance switching, synchronize both HUD and virtual controls, preserve the HUD count node.
- [x] Tune pickup layouts/waves, shortcut recovery, wall impacts, rescue channel and boss phase transition.
- [x] Complete the 0/0.4/1.2/1.8/2.4/2.6/4.6/5.8 DMW timeline, sound cues, 80 feather points, gathering allies and camera reveal.
- [x] Play through, inspect screenshots, check both routes/restart/pause/mobile and resource counts, build and run file://dist/index.html.

## Review focus

Full charge must not consume surplus pickups. Repair must remain possible after the lock countdown. Crossing half HP must re-shield exactly once and preserve unique rescue count. Finale completion must fire once and stop gameplay input. Restart must reset labels, pooled props, fog, timing and all transient telemetry.

## Evidence ledger

- Initial pnpm build could not run because installed modules were from a different pnpm layout. `CI=true pnpm install --frozen-lockfile` repaired the local installation without changing dependencies.
- Milestone full offline keyboard runs: self-taught 220 seconds, shortcut 227 seconds, 60 pickups/4 unique rescues, no console errors. Ten regression checks pass. See `docs/four-act-milestone-verification.md` and `output/playwright/`.
- Independent reviewer found four interaction/cleanup gaps; each was reproduced before fixing. Bounded follow-up review passed all four fixes. Mobile, restart, final-file offline and warmed resource-cycle checks pass.
