# travel-assistant-engine

Universal Travel Assistant PWA engine. **This repository is private for now and must only ever contain fictional demo data.** Real trip packages (`TRIP_PACKAGE.json`) live in the owner's private storage and are imported on the phone.

Status: contract drafts are PROPOSED (not yet agreed with the Travel Architect). The importer is not implemented.

## Layout
- `contract/` - TRIP_PACKAGE and TRIP_STATE JSON Schemas, fictional example, semantics and migration spec.
- `tools/schema-lite.mjs` - dependency-free validator for the schema subset we use (also reusable in the PWA).
- `tools/validate-package.mjs` - size, JSON, forbidden keys, schema, cross-reference and privacy checks. `node tools/validate-package.mjs file.json`
- `tools/privacy-scan.mjs` - generic privacy/publication scanner (files and commit metadata). Concrete private strings go in a file **outside** the repo: `PRIVACY_DENYLIST_FILE=/path/list.txt`. Findings print only file, line and rule id.
- `test/` - `npm test`; `npm run check` runs scanner + tests (also in CI).

## Rules
- No real dates, bookings, addresses, names, documents or child mentions in code, tests, logs, comments or CI artifacts.
- Commit e-mails must be GitHub noreply addresses (scanner checks).
- Work via pull requests; nothing is published from this repo without the owner's approval.
