# Installing & Keeping Agents Current

`web-uplift install` copies the single canonical audit skill and the raw-CDP
evidence tools into your project. Every coding agent receives only a thin
wrapper pointing at the same `SKILL.md`, so the methodology never drifts.

## Agent Install Matrix

| Agent | Install | What gets placed | Run |
|---|---|---|---|
| Claude Code | `npx -y web-uplift@latest install --agent claude` | `.claude/skills/web-audit/SKILL.md` | `/web-audit <url>` |
| Codex | `npx -y web-uplift@latest install --agent codex` | `.codex/skills/web-audit/SKILL.md` + `AGENTS.md` snippet | `/web-audit <url>` |
| Gemini CLI | `npx -y web-uplift@latest install --agent gemini` | `.gemini/commands/web-audit.toml` | `/web-audit <url>` |
| Antigravity | `npx -y web-uplift@latest install --agent antigravity` | `.agents/skills/web-audit.md` | `/web-audit <url>` |
| GitHub Copilot | `npx -y web-uplift@latest install --agent copilot` | `.github/prompts/web-audit.prompt.md` + instructions snippet | `/web-audit <url>` |
| opencode | `npx -y web-uplift@latest install --agent opencode` | `.opencode/command/web-audit.md` + `AGENTS.md` snippet | `/web-audit <url>` |
| pi | `npx -y web-uplift@latest install --agent pi` | `.pi/skills/web-audit/SKILL.md` + `AGENTS.md` snippet | `/skill:web-audit <url>` |
| all | `npx -y web-uplift@latest install --agent all` | everything above | per agent |

Preview any install without writing files:

```sh
npx -y web-uplift@latest install --dry-run --agent all
```

### What Gets Vendored Under `.web-uplift/`

Every install also vendors the evidence CLI, scorecard/compare scripts,
user-flow record/replay scripts, principles, schemas, and guidance lookup notes
under `.web-uplift/` so the in-session model can call them directly. It also
writes `.web-uplift/manifest.json` with the package version that produced the
installed copy, plus `vendoredDependencies`: the name and version of every
package the install vendored into `.web-uplift/node_modules`. Those packages are
in no consumer lockfile, so that list is the only record of what is on disk and
makes the vendored tree auditable from the project itself.

### pi: Per-Project or Global Package

The `--agent pi` install above is per-project. Because `web-uplift` also
declares a `pi.skills` entry in [package.json](../package.json), pi can instead
load the skill from the **installed package globally**: add `web-uplift` as a
pi package once and `/skill:web-audit` is available in every project, with no
per-repo file drop. In that global mode nothing is vendored locally, so the
skill calls the evidence CLI through the `web-uplift evidence <primitive> <url>`
bin (or `npx -y web-uplift evidence ...`), which resolves from any directory.
`web-uplift` needs no pi *extension* (custom tools/commands); a skill is all it
is.

### Claude Code Plugin

This repo also ships a Claude plugin manifest at
[.claude-plugin/plugin.json](../.claude-plugin/plugin.json) and marketplace
entry at [.claude-plugin/marketplace.json](../.claude-plugin/marketplace.json).
In Claude Code you can add the marketplace and install `web-uplift` as a plugin
to get the same `/web-audit` skill.

## Keeping Installs Current

Use `@latest` whenever you install or refresh the skill:

```sh
npx -y web-uplift@latest update --agent all
```

`web-uplift update` refreshes the canonical skill, evidence CLI, schemas,
principles, guidance notes, wrappers, and `.web-uplift/manifest.json`. If an
older manifest is present, the CLI prints the installed version and the version
it is updating to.

The CLI can perform a lightweight npm registry update check at most once every
24 hours and print a warning to stderr when a newer package is available. The
check makes network egress, so it is **opt-in**: set
`WEB_UPLIFT_UPDATE_CHECK=1` to enable it (and `WEB_UPLIFT_NO_UPDATE_CHECK=1`,
`NO_UPDATE_NOTIFIER=1`, or `CI` to keep it off). The registry response is treated
as untrusted: only a strict version shape is ever printed. For serious broken
releases, maintainers can additionally use `npm deprecate` on old versions so
npm itself warns during install.

## Adding an Agent

Adding a new agent is one entry in `runner/agents.mjs` (for headless CI
execution) plus one entry in `agentTargets()` in
[bin/web-uplift.mjs](../bin/web-uplift.mjs) (for `install` / `update`). See
[runner/README.md](../runner/README.md) for the headless orchestration contract
and "How to add an agent" details.
