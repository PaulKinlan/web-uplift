# web-uplift

**Find the handful of changes that make your site faster, easier to use, and
more visible to search and AI - then fix them, and prove the improvement.**

Point `web-uplift` at a URL and it tells you where the site stands on the six
owner outcomes that matter to visitors and search/AI crawlers: **Speed &
Stability, Memory Health, Usability, Inclusivity, Discoverability & AI, Trust &
Resilience** - scores each 0-100, and hands you the top three things to do
first. When it can reach your source, it applies guidance-backed fixes and
re-audits until the score climbs.

There is no hard-coded check runner and no fast path: the model is the auditor.
It gathers multi-modal browser evidence over raw Chrome DevTools Protocol (CDP),
queries Modern Web Guidance, judges declarative principles, and verifies every
fix with before/after comparisons and a self-contained `scorecard.html`.

## Quick Start

Install the audit skill and vendored evidence CLI into your project:

```sh
npx -y web-uplift@latest install --agent codex   # or: claude, gemini, pi, opencode, all
```

Then run inside your own coding agent session (the default, subscription-friendly path):

```sh
# Audit a live or local URL
/web-audit https://example.com

# Audit and fix local source via the model-driven hill-climb
/web-audit http://localhost:8080 --source ./src --fix

# Choose an explicit report directory
/web-audit https://example.com --out reports/example
```

Reports are retained under `reports/<host>/<runId>/` with a `latest` pointer,
writing `report.md`, `report.json` (validated against
[schema/findings.schema.json](schema/findings.schema.json)), `evidence/`
artifacts, and a self-contained `scorecard.html`.

### Agent Install Matrix

| Agent | Install | Run |
|---|---|---|
| Claude Code | `npx -y web-uplift@latest install --agent claude` | `/web-audit <url>` |
| Codex | `npx -y web-uplift@latest install --agent codex` | `/web-audit <url>` |
| Gemini CLI | `npx -y web-uplift@latest install --agent gemini` | `/web-audit <url>` |
| Antigravity | `npx -y web-uplift@latest install --agent antigravity` | `/web-audit <url>` |
| GitHub Copilot | `npx -y web-uplift@latest install --agent copilot` | `/web-audit <url>` |
| opencode | `npx -y web-uplift@latest install --agent opencode` | `/web-audit <url>` |
| pi | `npx -y web-uplift@latest install --agent pi` | `/skill:web-audit <url>` |
| all | `npx -y web-uplift@latest install --agent all` | per agent |

See [docs/install-and-agents.md](docs/install-and-agents.md) for vendored
`.web-uplift/` details, `pi` global package mode, Claude Code plugin setup,
opt-in update checks, and adding new agents.

## How It Works

```mermaid
flowchart LR
  P["principles.json (17 principles, 58 checks)"] --> M["Agent + SKILL.md (the auditor)"]
  G["Modern Web Guidance feed (search / retrieve)"] --> M
  E["evidence/cli.mjs (19 raw-CDP primitives)"] --> M
  M --> R["report.json + report.md + scorecard.html"]
  M -->|"--source --fix"| F["Source edits + re-audit hill-climb"]
```

`web-uplift` intentionally uses **one** skill over a declarative principle set
and shared evidence engine rather than seventeen separate skills:

1. **Evidence is gathered once and shared:** one Chrome run feeds speed,
   sustainability, privacy, inclusivity, and discoverability together.
2. **Synthesis lives above any single principle:** one prioritised top-3, one
   six-outcome scorecard, before/after deltas, and CI score gates.
3. **Cross-cutting fix loop:** re-judging the full set after each edit catches
   regressions across dimensions.
4. **Principles as data:** 17 declarative principles and 58 checks in
   [knowledge/principles.json](knowledge/principles.json), mapped 1:1 to Modern
   Web Guidance with per-project opt-outs via `web-uplift.json`.

## Feature Overview

- **Interactive Scorecard & CI Gates:** `web-uplift scorecard <host>` generates
  a single-file `scorecard.html` (outcome gauges, top-3, finding dialogs with
  inline screenshots, history deltas, before/after panel) plus `scorecard.json`,
  and fails CI builds with `--min-overall`, `--min <outcome>=n`,
  `--max-critical`, and `--max-high`. See [docs/ci-and-flows.md](docs/ci-and-flows.md).
- **19 Raw-CDP Evidence Primitives:** `node evidence/cli.mjs <primitive> <url>`
  gathers `screenshot`, `video`, `heap`, `layout`, `dom`, `evaluate`, `trace`,
  `har`, `discoverability` (no-JS crawler diff + dual screenshots), `console`,
  `secrets`, `headers`, `cookies`, `trackers`, `images`, `resilience`,
  `a11ytree`, `targets`, and `features`, plus `axe` via vendored `axe-core` and
  optional Lighthouse (`http(s)` targets only). See
  [docs/evidence-primitives.md](docs/evidence-primitives.md).
- **User Flows:** `web-uplift flow record` and `flow replay` drive real
  multi-step journeys using Chrome DevTools Recorder JSON, with sensitive field
  redaction, trusted-gesture capture, read-only dry-run defaults, and
  `http:`/`https:` scheme enforcement. See [docs/ci-and-flows.md](docs/ci-and-flows.md).
- **Headless CI & Fix Hill-Climb:** `web-uplift audit` and `web-uplift fix`
  run unattended batch audits and `--isolation`-gated fix loops via agent CLIs.
  See [docs/headless-and-security.md](docs/headless-and-security.md) and
  [runner/README.md](runner/README.md).
- **Failure-Matrix Composability (`web-resilience`):** Pair `web-uplift`'s
  baseline quality audit with the Node 22.18+ `web-resilience` failure-matrix
  CLI (`wr audit <url> --all --screenshot`) for combined baseline + failure-state
  audits (`offline`, `dns-fail`, `block-js`/`css`/`fonts`, 2G/CPU throttling,
  memory pressure, tab crash/freeze, storage quota). See
  [docs/resilience-integration.md](docs/resilience-integration.md).

### Running it safely

Every evidence primitive launches Chrome with its **OS sandbox enabled**
(override only intentionally via `WEB_UPLIFT_NO_SANDBOX=1` or when running as
uid 0), passes `--use-mock-keychain --password-store=basic --mute-audio` with a
fresh temporary `--user-data-dir` cleaned up on exit, and pins CDP to a pipe
(default) or verified loopback port.

In headless fix mode (`web-uplift fix --isolation <your-boundary>`), the
operator supplies the confinement boundary (docker, `bwrap`, VM, or OS
permissions) so the tool tree, dependencies, credentials, and report history
stay read-only to the agent. The runner enforces a write-scope hash tripwire
and a scoped child environment allowlist (`buildAgentEnv`), recording the
unverified assertion in `run-security.json`. Full security guarantees,
residuals, and boundary rules live in
[docs/headless-and-security.md](docs/headless-and-security.md).

## Documentation Index

| Guide | Covers |
|---|---|
| [docs/install-and-agents.md](docs/install-and-agents.md) | Cross-agent install matrix, `.web-uplift/` manifest, `pi` global mode, Claude plugin, updates, adding agents |
| [docs/evidence-primitives.md](docs/evidence-primitives.md) | All 19 CDP primitives, common flags, deadlines, scheme gate, quality model, single-skill architecture |
| [docs/headless-and-security.md](docs/headless-and-security.md) | Run in your agent vs headless CI, Chrome sandbox & safety flags, "Running it safely" isolation rules |
| [docs/ci-and-flows.md](docs/ci-and-flows.md) | Scorecard, CI threshold gates, user flow record/replay, batch URL lists, examples, eval, publishing |
| [docs/resilience-integration.md](docs/resilience-integration.md) | Composing `web-uplift` with Node 22.18+ `web-resilience` (`wr audit <url>`) |
| [runner/README.md](runner/README.md) | Headless batch orchestration and adding an agent provider |
| [docs/principles-analysis.md](docs/principles-analysis.md) | Principle taxonomy and Modern Web Guidance coverage map |
| [docs/speed.md](docs/speed.md) | Fast test gate routing policy, omission rules, and concurrency benchmarks |
| [PLAN.md](PLAN.md) | Roadmap and architectural rationale |
| [eval/README.md](eval/README.md) | Seeded-issues ground truth and playground eval |

## Requirements & Development

- **Requirements:** Node 20+, Chrome or Chromium (`CHROME_BIN` override),
  `ffmpeg` (optional, for `video`), and network access for `npx` / Modern Web
  Guidance. No Playwright, Puppeteer, or browser-automation MCP server needed.
- **Examples:** [examples/playground-report.md](examples/playground-report.md)
  and [examples/playground-report-fixed.md](examples/playground-report-fixed.md).

```sh
npm run test:fast     # Affected-only fast gate
npm test              # Full suite (sync:vendored + all 14 *.test.mjs suites)
npm run playground    # Serve fixed demo site on :8080
npm run evidence -- dom "http://localhost:8080/#no-dark-mode" --selector ".ndm-card"
```

## License

[Apache 2.0](LICENSE)
