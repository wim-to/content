# Baseline
CI on main green (lead checked).
Local gates: web `npm ci` ok; `npm test` 43 files / 410 tests pass; `npm run lint` (oxlint) no output/warnings. worker `npm ci` ok; `npm test` 7 files / 138 tests pass; `npm run typecheck` clean.
`npm audit --omit=dev`: worker 0 vulnerabilities; web 1 high: dompurify 3.4.17 (<=3.4.18), GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j, both SAFE_FOR_TEMPLATES bypasses. Not reached: web/src never sets SAFE_FOR_TEMPLATES (grep). Still worth bumping.
Locale key sets: Android values-{de,es,fr,it,nl} each have all 362 base keys (script diff); web packs are typed Record<Key,string> so tsc enforces completeness. No hard-coded user text found (only brand name "Content").

# Full audit of 2026-12-22, before and after
Before (main 073338f): all checks pass. After: web 592 tests (without the simulator), worker 169, Android 750 unit tests; lint, type checks and builds clean.
