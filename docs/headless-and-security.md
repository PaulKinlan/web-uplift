# Headless Runner, Chrome Sandbox & Running Safely

## Default Path: Run In Your Agent

For individual use, run the audit inside your normal coding agent session. That
uses your existing agent subscription or plan: the agent does the reasoning and
calls the local evidence CLI only when it needs browser evidence.

```sh
# Audit a live site.
/web-audit https://example.com

# Audit a local app.
/web-audit http://localhost:8080

# Audit and fix local source.
/web-audit http://localhost:8080 --source ./src --fix

# Choose a report directory.
/web-audit https://example.com --out reports/example
```

Fix mode is a model-driven hill-climb:

1. Audit the site (searching Modern Web Guidance for every principle first).
2. Read the prioritised task list.
3. Retrieve the relevant Modern Web Guidance (**required**: every fix must be
   backed by a live guidance lookup, never the model's memory).
4. Edit the source under `--source`.
5. Re-gather the same evidence.
6. Repeat until no outstanding `issues` remain, or the iteration cap is hit.

## Headless Runner For CI And Batch Work

For unattended work, use the headless CLI commands. These spawn an agent CLI in
`-p` or `exec` mode and can bill API tokens, so they are not the default path
for personal use.

```sh
# Batch audit one or more URLs.
web-uplift audit https://example.com
# NOTE: agent runs inside a batch are scope-accounted one at a time, so --concurrency
# applies to the queue but the spawned audits themselves run serially by design.
web-uplift audit --urls ./urls.txt --concurrency 2 --agent claude

# Audit a URL AND a user journey: the flow is replayed into each run first, then
# the agent judges the journey's per-step states as extra paths.
web-uplift audit https://example.com --flow ./checkout.json

# Model-driven fix hill climb against local source.
# --isolation is REQUIRED and it RECORDS an assertion - it does NOT isolate anything
# itself. Run the tool from INSIDE a boundary you have already built, and name it here.
web-uplift fix --target ./src --audit-url http://localhost:8080 --agent claude --max-iterations 4 \
  --isolation <your-boundary>
web-uplift fix --target ./src --audit-url http://localhost:8080 --dry-run

# Hill-climb to a SCORE target instead of chasing every last issue.
web-uplift fix --target ./src --audit-url http://localhost:8080 \
  --isolation <your-boundary> --goal-overall 80 --goal-min discoverable=70 --goal-max-critical 0

# Aggregate findings across retained reports.
web-uplift aggregate

# Compare the two most recent runs for a host.
web-uplift compare localhost_8080
web-uplift compare http://localhost:8080 <runId-before> <runId-after>
```

See [runner/README.md](../runner/README.md) for full headless orchestration
details.

## Chrome Safety Posture

### OS Sandbox Is On By Default

Every evidence primitive navigates a page you do not control, so `web-uplift`
launches Chrome with its **OS sandbox enabled**: renderers run in their own user
namespace, and a renderer exploit reached through an audited page is not
automatic code execution as you.

`--no-sandbox` is passed in exactly two cases:

- **`WEB_UPLIFT_NO_SANDBOX=1`** - you explicitly opted out, for an environment
  where the sandbox genuinely cannot start (a container without unprivileged
  user namespaces, a restricted seccomp profile).
- **You are running as root (uid 0)** - Chrome refuses to start its sandbox as
  root, so the flag is added automatically rather than failing every launch.

Any other value (`0`, empty, unset) keeps the sandbox on. A launch with the
sandbox disabled says so on stderr:
`[browser] launching ... [OS sandbox DISABLED: <reason>]`. The trade-off is
real in both directions: with the sandbox off, a hostile page that exploits the
renderer holds your account; with it on, an environment that cannot start it
reports three failed launches and no evidence.

### Keychain, Audio & Isolated Profile Safety

Every Chrome spawn in `evidence/cdp.mjs` passes `--use-mock-keychain`,
`--password-store=basic`, and `--mute-audio`, along with a fresh temporary
`--user-data-dir` created under the OS temp directory and removed on `close()`.
This ensures automated audits never trigger macOS Keychain password prompts,
unintended audio playback, or cross-run profile/service-worker contamination.

## Running It Safely: The Isolation Is Yours

Fix mode hands a write-capable agent a task while its context carries untrusted
page content, so it will not start without you saying which boundary is
protecting that agent.

**There is no command here to copy, deliberately.** A single outer `bwrap`
cannot be presented as protecting the report history: the fixer parent and its
agent child share one namespace, and therefore the same write access to the
reports tree and the publication pointer. A copy-pasteable command that is wrong
for some operator layouts is worse than no command, so here is what your
boundary MUST guarantee instead:

- **The tool tree is not writable by the agent.** It contains the skill and the
  vendored evidence CLI, which later iterations execute; if the agent can rewrite
  it, the next iteration runs the agent's code.
- **The dependency tree is not writable by the agent**, for the same reason.
- **Your provider credentials, SSH keys, cloud config and other checkouts are
  not writable by the agent** - and ideally not readable either, except for the
  single credential the agent CLI needs to authenticate.
- **The agent's boundary does NOT include write access to the report history or
  the publication pointer.** This is the one a naive outer wrapper gets wrong:
  if the agent shares the fixer's mount, it can rewrite the reports it is being
  judged by.
- **The source tree is the only writable area**, plus whatever directory the run
  writes its own report into.
- **Network egress is explicitly out of scope.** The agent must reach the
  audited page, the guidance feed and its provider, so whatever boundary you
  build almost certainly leaves it with network access - which means it can
  exfiltrate any credential it can read. A filesystem boundary does not address
  that; if you need it addressed, use a VM or an egress policy you control.

### What The Tool Guarantees (And Its Residual)

- **Isolation assertion + write-scope tripwire:** It refuses to spawn the agent
  unless you assert a boundary (`--isolation`); it records that assertion as
  *unverified* in `<out>/run-security.json`; it warns on stderr that it did not
  check it; and it snapshots the tree around every agent run and refuses the run
  when a change lands outside `--target`/`--out`. The snapshot stamps the
  first-party executed set (`evidence/`, `runner/`, `fixer/`, `aggregate/`,
  `schema/`, `knowledge/`, `bin/`, `install-surface.mjs`, and `.web-uplift/`
  including its dependency closure) with content hashes, and walks
  `node_modules/` at stat strength. Batch runs additionally re-verify the
  hashed set against a batch-start baseline before every agent spawn.
- **Agent child environment allowlist (`buildAgentEnv`):** Only
  PATH/HOME/locale/proxies (with proxy credentials stripped), the targeted
  CLI's own provider credential family (`ANTHROPIC_*` for `claude`, never
  `OPENAI_API_KEY`), and `WEB_UPLIFT_*` tunables pass. Everything else
  (`GITHUB_TOKEN`, cloud keys, SSH agent sockets, registry tokens) is withheld
  and its name (never its value) is warned on. `--agent-env KEY=VALUE` is the
  explicit opt-in for anything else a run genuinely needs. RESIDUAL: the child
  still holds its own provider credential and `--agent-env` additions while
  keeping network egress.
- **Snapshot gaps:** Detection of realistic escapes, not confinement. Writes
  outside the walked roots, through pre-existing symlinks or hard links,
  metadata-only changes, and (on stat-stamped paths only, i.e. project
  `node_modules/`) content rewrites preserving size and mtime are not seen. For
  confinement rather than a tripwire, use docker, `bwrap`, a VM, or an OS
  permission model you control.
- **CDP transport & endpoint binding:** Default runs use `--remote-debugging-pipe`
  (no TCP port exposed). When port transport is requested, launch pins
  `--remote-debugging-address=127.0.0.1` and verifies both kernel socket
  bindings (`/proc/<pid>/fd` + `/proc/net/tcp{,6}`) and non-loopback
  reachability (`web-uplift-4rv`), failing closed if exposed. RESIDUAL: local
  processes on the same host can still reach a loopback debug port when port
  transport is used; run audits on a host whose local users you trust and let
  teardown kill the browser process group.
