# SP SellBot V2.1 — Verification report

Date: 2026-12-29 (Vietnam time). Platform: Linux, Node.js 24.24.0, SQLite via node:sqlite, FFmpeg and ffprobe.

## Executed results
- `npm test`: **25 passed, 0 failed, 0 skipped**.
- `npm run test:legacy`: **PASS**.
- Browser harness Python syntax: **PASS**; actual Chromium end-to-end suite **not executed locally** because the browser binary is unavailable. The included GitHub Actions browser job is configured but not independently confirmed.
- MP4: generated H.264, 720×1280, 15 seconds; validated by ffprobe.
- AI integration: local mock verified request/response and HTTP-error fallback. A real Ollama model was not executed.
- Database tests use isolated temporary storage; affiliate destination is a fake HTTPS URL and is not visited; no real posting or payment occurs.

## Regression fixes

| ID | Previous behavior | Expected and verified in V2.1 |
|---|---|---|
| SB-01 | Unrelated question returned sample catalog | No recommendation without a matching keyword; budget-only search works |
| SB-02 | Empty input returned products | HTTP 400 for blank/invalid input |
| SB-03 | Unknown product ID returned success | HTTP 404 for missing product and HTTP 400 for malformed ID |

Other verified behaviors: auth, HTTPS URL validation, duplicate commission rejection, negative correction, exact price/budget boundary, hide/unhide and redirect protection, scheduled work cancellation, posting state validation, SQLite persistence, and asset responses.

## Remaining verification
Actual visual browser interaction, UI screenshots, real Ollama quality and latency, Docker runtime, external webhook integration, platform approval, production security and load testing. Do not interpret this report as certification of commercial readiness.
