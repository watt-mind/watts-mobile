# Coach Watts Mobile — Docs

Implementation docs for the native companion app. Product narrative originally drafted in coach-wattz PR [#239](https://github.com/hdkiller/coach/pull/239) (`docs/06-plans/mobile-companion-app.md`).

| Doc | Purpose |
|-----|---------|
| [product-baseline.md](./product-baseline.md) | Positioning, stack, v1 scope, IA, auth/API contract |
| [DESIGN.md](./DESIGN.md) | UI conventions: tokens, type scale, shared components, states |
| [localization.md](./localization.md) | Languages, how to add a text, native permission texts |
| [issues.md](./issues.md) | UX/UI backlog index → per-issue files in `issues/` |
| [implementation-plan.md](./implementation-plan.md) | Phased delivery + checklist for this repo |
| [open-questions.md](./open-questions.md) | Decisions that block or shape Phase 0–1 |
| [oauth-setup.md](./oauth-setup.md) | Register public OAuth client + redirect URIs |
| [deep-links.md](./deep-links.md) | Scheme / universal link path map, AASA + assetlinks hosting, push `path` |
| [native-modules.md](./native-modules.md) | Rebuild the dev client after native package / plugin changes |
| [store-checklist.md](./store-checklist.md) | Icons, splash, Sentry, listing chrome |
| [store-privacy-checklist.md](./store-privacy-checklist.md) | Privacy / health questionnaire strings |
| [distribution.md](./distribution.md) | App Store / Play hub + release-it / GitHub Android APK |
| [distribution/play-internal-testing.md](./distribution/play-internal-testing.md) | Play Internal: upload flow, add testers, opt-in link |
| [distribution/tasks.md](./distribution/tasks.md) | Outstanding distribution tasks |
| [distribution/log.md](./distribution/log.md) | Distribution progress history (append-only) |
| [distribution/play-console-signup.md](./distribution/play-console-signup.md) | Google Play Organization signup walkthrough |
| [e2e.md](./e2e.md) | Maestro runbook, maintaining e2e, **harness troubleshooting** (wrong Metro, loopback tunnel, Open sheet); never enable auth seed on store/preview |

After the coach-wattz PR merges, link agents to that file as the living product baseline and keep these docs as the **build plan**.
