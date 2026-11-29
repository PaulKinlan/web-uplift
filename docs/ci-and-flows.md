# Scorecard, CI Gates, User Flows & Eval

## The Scorecard

`web-uplift scorecard <host>` rolls a site's retained runs into a single
self-contained `reports/<host>/scorecard.html` (plus `scorecard.json`) that
leads with **outcomes**, not a raw list of findings. `fix` runs emit it
automatically. It shows:

- Lighthouse-style circular score gauges, one per owner outcome (**Speed &
  Stability, Memory Health, Usability & UX, Inclusivity & Reach, Discoverability
  & AI, Trust & Resilience**), each 0-100, computed from the model's principle
  verdicts weighted by finding severity (`not-applicable` and `opted-out`
  principles are excluded, never penalised).
- A **"if you do nothing else, do these"** top-3 pulled from the prioritised
  task list.
- A findings deep-dive where every finding opens a native dialog with its
  evidence, suggested fix, effort, and the actual screenshots/video captured.
- A **history** view: the overall score across every retained run, a per-run
  **delta** column, and a per-outcome trend (sparkline + change since the first
  run).
- A **before/after** panel from the latest `compare.json` (resolved count, Core
  Web Vitals deltas, paired before/after screenshots).

The page is a single HTML file with all CSS/JS inline and screenshots inlined as
data URIs, so it makes no external requests and is safe to publish as a CI
artifact. Running `web-uplift scorecard <host>` also prints a compact **text
scorecard** to stdout (overall + the six outcome scores + the top-3).

## Continuous Integration: Gate On Score

`web-uplift scorecard <host>` writes `scorecard.json` (overall + per-outcome
scores, finding counts by severity) next to the HTML and can **fail the build**
when the site slips below thresholds you set:

```sh
web-uplift scorecard http://localhost:8080 \
  --min-overall 80 \        # fail if the overall score drops below 80
  --min discoverable=70 \   # fail if the Discoverability & AI outcome drops below 70
  --max-critical 0 \        # fail on any critical finding
  --max-high 2              # fail if more than two high findings
```

It prints a PASS/FAIL line per threshold and **exits non-zero** if any gate
fails (exit 0 when all pass, or when no gate flags are given). A not-applicable
outcome (`null`) never fails its gate. Outcome keys: `speed`, `memory`,
`usability`, `inclusive`, `discoverable`, `trust`.

A GitHub Actions recipe lives at
[.github/workflows/web-uplift-scorecard.example.yml](../.github/workflows/web-uplift-scorecard.example.yml):
audit a preview URL, generate the scorecard, gate on thresholds, and upload
`scorecard.html` + `scorecard.json` as build artifacts.

## User Flows (Audit A Journey, Not Just A Page)

Audit a real journey (checkout, signup, search) for MPA **and** SPA sites, so
the audit covers the pages a user actually reaches:

```sh
# Record a journey (headed browser with a small "Recording... Done" overlay).
web-uplift flow record https://example.com --out checkout.json

# Replay it (or a Chrome DevTools Recorder export, or a hand-authored flow.json),
# capturing a screenshot per step.
web-uplift flow replay checkout.json --out reports/checkout/evidence
```

### Flow Safety & Redaction Guarantees

- **Recording sanitation:** By default, passwords, hidden inputs, payment
  details, and credential/PII-shaped fields (email, phone, name, address,
  tokens) are sanitized/redacted from `flow.json`, and so are sensitive
  navigation URLs (credential-named query parameters like `?code=`, `?key=`,
  `?session=`, token-shaped path segments and fragments like
  `/reset-password/<tok>`, and URL userinfo). Innocent parameters (`postalCode`,
  `sortKey`, numeric order ids) keep their values. Use `--capture-hidden` to
  retain hidden inputs, or `--capture-sensitive` to record sensitive values for
  test replay.
- **Trusted user gestures only:** Recording captures real user gestures only;
  synthetic events dispatched by page script (`element.click()`,
  `dispatchEvent(...)`) are ignored, and the recorder runs in its own isolated
  browser execution world so page scripts cannot forge steps.
- **Dry-run replay by default:** Replay is read-only by default. It follows
  navigation and read-only links and refuses anything that can write: submit
  buttons (including bare `<button>` without `type="button"`), checkboxes,
  selects, ARIA controls, inline handlers, labels, `change` steps, password
  fields, write-named navigation/link URLs, Enter on a form field, and links
  whose text carries a destructive verb (e.g. "Delete"). Explicitly typed
  `type="button"` controls (such as a "Details" toggle) still replay. Pass
  `--allow-mutations` to authorize mutating steps against a live target.
- **Scheme gate on replay:** Replay navigates `http:`/`https:` only (dry-run or
  live). Any other scheme (`file:`, `data:`, `blob:`) or relative URL is
  refused before driving the browser (`schemeRefused: true`), and
  `--allow-mutations` does not lift that gate. Serve local fixtures over HTTP
  (e.g. `npx serve`) before replaying.

The flow format **is** Chrome DevTools' Recorder JSON (`{ title, steps }`), so
`web-uplift`'s recorder, a DevTools Recorder export, and hand-authored
`flow.json` files share one replayer with resilient selectors (`data-testid` /
`aria` / role+text before CSS path).

## URL Lists For Batch Audits

`web-uplift audit` accepts URLs as command arguments or from a text file:

```txt
# urls.txt
# One URL per line. Lines starting with # are ignored.
https://example.com
https://developer.chrome.com/
```

```sh
web-uplift audit --urls ./urls.txt --concurrency 2
web-uplift audit https://example.com https://developer.chrome.com/
```

For broader surveys, good URL sources are:

1. **CrUX rank via HTTP Archive / BigQuery** for traffic-weighted origins.
2. **Tranco** for a research-grade ranked CSV list.
3. **A hand-picked pilot set** to calibrate cost and blocked-site rate first.

Lists usually provide origins; let recon decide which public paths matter.
Logged-in experiences are out of scope unless you provide access and explicit
instructions. Bot-walled sites should be reported as `blocked`, not retried
indefinitely.

## Examples, Eval & Repository Layout

- [examples/playground-report.md](../examples/playground-report.md) is a real
  agentic audit of the seeded-issues fixture.
- [examples/playground-report-fixed.md](../examples/playground-report-fixed.md)
  is the product guard against the fixed playground and reports zero findings.
- [eval/README.md](../eval/README.md) explains the ground truth.
- [.github/workflows/audit-playground.yml](../.github/workflows/audit-playground.yml)
  smoke-tests the evidence primitives and eval ground truth in CI.

```
evidence/                   Raw-CDP evidence primitives
.claude/skills/web-audit/   Canonical audit methodology
knowledge/                  Principles and Modern Web Guidance protocol
schema/                     Findings and config schemas
playground/                 Fixed demo site
eval/                       Seeded-issues fixture and expected findings
examples/                   Committed example reports
runner/                     Headless batch orchestration
aggregate/                  Cross-site summaries, run comparison, scorecard
reports/                    Retained audit output, gitignored
```

Before publishing (no build step; ships source ESM files directly):

```sh
npm test
npm publish --dry-run
npm publish --access public
```
