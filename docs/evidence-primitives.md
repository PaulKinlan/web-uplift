# Evidence Primitives & Quality Model

`web-uplift` provides the spec, method, and raw-CDP evidence primitives; the
model supplies the judgement. Tool choice is an inspection-time decision, not a
runtime constant: the model may run Lighthouse, inject axe, take screenshots,
record video, inspect layout metrics, capture a HAR, compare heap snapshots, or
write its own ad-hoc probe.

## Evidence Primitives

[evidence/cli.mjs](../evidence/cli.mjs) is a plain Node CLI of generic,
content-agnostic browser primitives over Chrome DevTools Protocol:

```sh
node evidence/cli.mjs <primitive> <url> [options]
```

| Primitive | Returns | CDP |
|---|---|---|
| `screenshot` | PNG screenshot, full viewport or selector clipped | `Page.captureScreenshot` |
| `video` | MP4 screencast assembled with `ffmpeg` | `Page.startScreencast` |
| `heap` | readable V8 heap summary | `HeapProfiler.takeHeapSnapshot` |
| `layout` | layout metrics, CLS observer, long tasks, overflow | `Page.getLayoutMetrics` + observers |
| `dom` | DOM, computed styles, page HTML/CSS, optional local source | `DOM` / `CSS` / `Runtime` |
| `evaluate` | model-supplied JavaScript probe result | `Runtime.evaluate` |
| `trace` | DevTools trace plus compact summary | `Tracing.start/end` |
| `har` | HAR 1.2 plus compact network summary | `Network` domain |
| `discoverability` | raw server HTML (no JS) vs the rendered DOM: how much content a non-JS crawler sees (`coveragePct`, `isJsShell`, empty SPA mounts), plus a browser-view/crawler-view screenshot pair | `fetch` + `DOM` |
| `console` | what the page logged while it was being measured: console errors and warnings, uncaught exceptions, and browser log errors/warnings (failed subresource requests, CSP violations), deduplicated with repeat counts and split by source | `Runtime` + `Log` domains |
| `secrets` | exposed API keys, tokens and credentials in page HTML, inline scripts, external JS and meta tags (redacted matches, descriptive signal). External scripts it could NOT read (HTTP error, HTML response, fetch deadline) are reported in `externalScriptFailures` with redacted URLs and are NOT counted in `externalScriptsScanned`, so a miss there is not evidence of absence. Subresource failures, stack frames, and page logs captured in the `console` block are credential-redacted (`web-uplift-lsn3`). | `Runtime.evaluate` + `fetch` |
| `headers` | the main document's security response headers: CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy | `Network` domain |
| `cookies` | every cookie the page sets, with Secure / SameSite / HttpOnly / expiry / third-party flags and per-cookie issues | `Network` domain |
| `trackers` | third-party request origins matched against a built-in list of known tracker and analytics domains | `Network` domain |
| `images` | image inventory: width/height attributes, lazy-loading, srcset, legacy vs modern format, oversized images, missing alt | `Runtime.evaluate` |
| `resilience` | offline and installable evidence: service worker registrations and versions from the ServiceWorker CDP domain (attributed per origin) plus the page controller, the resolved manifest fields and icons, and a real offline reload - net error or rendered fallback - with a screenshot of that state | `ServiceWorker` + `Network` + `Page` |
| `a11ytree` | what assistive technology actually receives: the computed accessibility tree (`Accessibility.getFullAXTree`) projected to role, computed name, ignored subtrees with reasons and the flag properties the checks use; plus the real tab order walked with CDP key events, recording each stop, its on-screen state, its focus indicator, and whether it sits inside `aria-hidden` | `Accessibility` + `Input` |
| `targets` | WCAG 2.2 SC 2.5.8 target-size inventory: every pointer target box in CSS px, undersized flags, and the inline-in-text and spacing exceptions read from geometry, measured at both a 1280x720 desktop and a 360x800 narrow layout | `DOM` / `Runtime` |
| `features` | modern-CSS and overlay census from the LIVE CSSOM (document, adopted and shadow-root sheets plus inline styles): at-rules, conditions, properties, functions and selectors with counts, the tracked feature rows the checks turn on, and native `dialog` / `[popover]` / `details` vs div-based modals | `CSS` / `DOM` / `Runtime` |

These primitives make no quality judgement. They only return evidence.

## Common Options & Deadlines

```sh
--emulate-media prefers-color-scheme=dark,prefers-reduced-motion=reduce
--viewport 360x800
--wait <ms>
  # settle after the load event. discoverability defaults to 3500ms (SPA hydration);
  # an explicit --wait overrides that default rather than being floored by it (web-uplift-5w69).
--selector <css>
--interact "<js>"
--duration <ms>
--bodies
--source <dir>
--out <path>
--cdp-deadline <ms>
--fetch-deadline <ms>
--allow-scheme <scheme,..>
```

- `--cdp-deadline` bounds every CDP attach/navigation wait (default `30000`; env
  `WEB_UPLIFT_CDP_DEADLINE_MS`).
- `--fetch-deadline` bounds each raw-HTML fetch exchange, per hop (default
  `30000`; env `WEB_UPLIFT_FETCH_DEADLINE_MS`).
- `--allow-scheme` opts a non-`http(s)` audited target in explicitly, scheme by
  scheme (`file`, `data`, ...). The target-URL scheme gate refuses everything
  but `http`/`https` before any browser is launched; the refusal names the
  scheme and this flag, and a run made under an opt-in records the full policy
  as `targetUrlPolicy` on its JSON result. The gate lives where the target URL
  becomes a navigation in the harness; the MCP web-audit path is covered by the
  same gate for its CLI invocation forms, and optional inspection tools the
  rendered prompt names (Lighthouse launches its own Chrome, `web-resilience`)
  are scheme-conditional in the skill text (`http(s)` targets only). The gate
  covers the target URL only; redirects and page-initiated subresource loads
  after an allowed navigation are the page's own audited behaviour, bounded by
  Chrome's origin rules, and Node-side fetches a page can cause are guarded per
  hop by `safeFetch`.
- When you shorten `--fetch-deadline`, note `discoverability` semantics: when
  the raw fetch fails or times out, or the response is not a success (a 404 page
  is about the resource, not the document), the discoverability comparison is
  reported as UNKNOWN (`rawComparisonUsable: false`): every raw-derived
  comparison field is `null` (`coveragePct`, `isJsShell`, the presence
  comparisons, the empty-mount list, the raw size stats), not a finding about
  the page. Run facts survive by design (`fetchedStatus`, `fetchError`,
  `finalUrl`) so an operator reads a 404 as a status rather than as an absence.
  A completed, empty 200 stays usable because observed emptiness is real
  evidence. A short budget therefore produces absence of evidence, never
  evidence of absence.

## The Quality Model

`web-uplift` uses two knowledge layers:

1. **Principles** - [knowledge/principles.json](../knowledge/principles.json)
   defines seventeen modern web-quality principles. The set draws from Una
   Kravets' five modern-UX principles, Lighthouse dimensions, privacy/security,
   resilience, internationalisation, core task success, trust, sustainability,
   agent readiness, and memory efficiency. Each check is phrased as an outcome,
   with evidence hints, source metadata, Modern Web Guidance pointers, and
   non-MWG references where useful.
2. **Modern Web Guidance** - [knowledge/guidance.md](../knowledge/guidance.md)
   documents how the model queries the `modern-web-guidance` npm feed before
   judging and while fixing.

Not every principle applies to every site. A project can add `web-uplift.json`
(see [web-uplift.example.json](../web-uplift.example.json)) to declare
`siteType`, `scope`, principle opt-outs with reasons, and intent. Reports keep
`pass`, `issues`, `not-applicable`, and `opted-out` separate so contextual
principles are not treated as failures.

## Why One Skill, Not Seventeen?

`web-uplift` is deliberately **one** skill (the audit method) over a
**declarative** principle set and a **shared** evidence/scoring/fix engine. The
principles are the *rubric the one skill applies*, not independent tasks:

1. **Evidence is gathered once and shared.** Launching Chrome and capturing
   screenshots, traces, HARs, heaps, and the no-JS crawler view is the expensive
   part. One trace feeds `be-fast-and-stable` and `be-sustainable`; one HAR feeds
   performance, sustainability, and third-party privacy; the rendered DOM feeds
   inclusivity, discoverability, and forms. Seventeen independent skills would
   re-gather 17x or share nothing.
2. **The value lives *above* any single principle.** Seventeen disconnected
   checklists force you to assemble a picture yourself. Cross-principle
   synthesis produces one prioritised top-3, one scorecard rolling seventeen
   principles into six outcomes, before/after deltas, a trend over time, and a
   CI gate.
3. **The fix loop is cross-cutting.** Hill-climbing to a goal means re-judging
   the whole set after each edit, because fixing one principle can regress
   another (killing render-blocking JS can shift layout).
4. **Principles as data buy what prose cannot.** Because principles are
   declarative (outcomes + guidance pointers + applicability), they are
   versioned, mapped 1:1 to Modern Web Guidance, scored, reweighted, and
   opted-out per project without changing the method or tools.

The honest boundary: at small scale a single skill is enough (e.g. "check my
colour contrast"). `web-uplift`'s architecture earns its keep once you care
about multiple dimensions at once.
