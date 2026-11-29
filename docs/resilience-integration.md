# Composing `web-uplift` With `web-resilience`

`web-uplift` and `web-resilience` solve complementary halves of web quality
verification over raw Chrome DevTools Protocol (CDP):

- **`web-uplift`** (Node 20+) runs a full 17-principle, 58-check agentic quality
  audit (accessibility, Core Web Vitals, memory health, security headers,
  cookies, trackers, discoverability, Modern Web Guidance fixes, scorecard, and
  before/after comparisons). Its built-in `resilience` primitive checks service
  worker registrations, manifest/installability signals, and an offline reload.
- **`web-resilience`** (Node 22.18+, `wr`) stress-tests a URL or user-flow plan
  across a systematic **failure-state matrix** over raw CDP: `offline`,
  `dns-fail`, `block-js`, `block-css`, `block-fonts`, `throttled-slow`,
  `throttled-2g`, `cpu-6x`, `cpu-20x`, `memory-critical`, `tab-crash`,
  `backgrounded`, `no-cache`, `storage-quota`, and `hardware-concurrency`.

## When To Pair Them

Pair `web-uplift` with `wr audit <url>` when:

1. Auditing `be-resilient`, `be-fast-and-stable`, or `be-memory-efficient` on
   an interactive app or offline-first site where a single offline reload is not
   enough.
2. You want to validate that third-party script blocking, DNS interception,
   slow 2G networks, zero storage quota, or tab freezing do not blank the page
   or trap users before running `/web-audit ... --source <dir> --fix`.

## Combined Baseline + Failure-Matrix Workflow

All commands below apply to **`http(s)` targets only** (never pass `file:`,
`javascript:`, `data:`, or scheme-less targets).

```sh
# 1. Verify Node (22.18+ for wr) and Chrome CDP readiness
wr doctor

# 2. Run the web-resilience failure matrix into a scratch/temp directory
wr audit https://example.com --all --screenshot --out /tmp/wr-example

# Or target specific failure states with service-worker priming
wr audit https://example.com --scenario offline,dns-fail,block-js --prime --screenshot

# 3. Run the web-uplift audit and fix hill-climb in your coding agent
/web-audit https://example.com --source ./src --fix

# 4. Re-run the failure matrix + scorecard to prove both baseline and failure states
wr audit http://localhost:8080 --all --screenshot --out /tmp/wr-after
web-uplift scorecard localhost_8080 --min-overall 80 --max-critical 0
```

If you already have a `web-uplift` user journey (`flow.json`, Chrome DevTools
Recorder format), `wr audit` also accepts `--plan <flow.json>` (or
`--derive-plan` to synthesize a plan from the DOM) to drive the journey under
each failure condition.

## Shared Browser Safety Contract

Both `web-uplift` (`evidence/cdp.mjs`) and `web-resilience` launch Chrome over
raw CDP with identical local safety defaults:

- `--use-mock-keychain` and `--password-store=basic` (no macOS Keychain prompts)
- `--mute-audio` (no unexpected page audio during headless runs)
- Fresh isolated temp `--user-data-dir` per launch, removed on exit so service
  workers and caches never leak between runs
