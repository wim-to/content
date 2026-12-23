# Baseline
CI on main green (lead checked).
Local gates: web `npm ci` ok; `npm test` 43 files / 410 tests pass; `npm run lint` (oxlint) no output/warnings. worker `npm ci` ok; `npm test` 7 files / 138 tests pass; `npm run typecheck` clean.
`npm audit --omit=dev`: worker 0 vulnerabilities; web 1 high: dompurify 3.4.17 (<=3.4.18), GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j, both SAFE_FOR_TEMPLATES bypasses. Not reached: web/src never sets SAFE_FOR_TEMPLATES (grep). Still worth bumping.
Locale key sets: Android values-{de,es,fr,it,nl} each have all 362 base keys (script diff); web packs are typed Record<Key,string> so tsc enforces completeness. No hard-coded user text found (only brand name "Content").

# Full audit of 2026-12-22, before and after
Before (main 073338f): all checks pass. After: web 592 tests (without the simulator), worker 169, Android 750 unit tests; lint, type checks and builds clean.

# Full audit 4 of 2026-12-23, before and after
Before (main 9702bc7): web 57 files / 653 tests, lint clean, build ok (JS 1,113.63 kB, 336.36 kB gzip); worker 176 tests, typecheck clean; scripts 39 tests; Android `testDebugUnitTest lintDebug` passes (778 tests). After: web 659, worker 176, scripts 39, Android 785; lint, types and build clean; simulator seeds 1000 to 1299 pass.

# Full audit 5 of 2026-12-23, before and after
Before (main 3ee88b6): web 57 files / 659 tests, lint clean, build ok (JS 1,114.66 kB, 336.66 kB gzip); worker 176 tests, typecheck clean; scripts 39 tests; Android `testDebugUnitTest lintDebug` passes (785 tests, 32 lint warnings). After: web 702, worker 187, scripts 39, Android 792 (31 lint warnings); lint, types and build clean.
