#!/usr/bin/env node
/**
 * web-uplift CLI.
 *
 *   web-uplift <command> [options]
 *
 * Commands:
 *   install [--agent <name>|all] [--dry-run]   Place the web-audit skill + evidence
 *                                              CLIs into a project for an agent.
 *   update  [--agent <name>|all] [--dry-run]   Refresh an existing project install.
 *   audit  [...]    Passthrough to the headless batch runner (runner/run-batch.mjs).
 *   fix    [...]    Passthrough to the model-driven hill-climb (fixer/fix.mjs).
 *   aggregate [...] Passthrough to the cross-site aggregator (aggregate/aggregate.mjs).
 *   compare <host> [runA] [runB]  Diff two retained runs (aggregate/compare.mjs).
 *   scorecard <host>  Build the interactive scorecard.html from a host's runs (aggregate/scorecard.mjs).
 *   validate <report.json>  Enforce exact atomic check coverage before scoring/publication.
 *   flow <record|replay> ...  Record a user journey (headed) or replay one with per-step shots (runner/flow.mjs).
 *   evidence <primitive> <url> [...]  Passthrough to the evidence primitives.
 *   baseline <query> [...]  Query Baseline browser support status via web-features.
 *
 * The PRIMARY, subscription-friendly path is to `install` the skill and then run
 * `/web-audit <url>` and the fix loop INSIDE your own agent session (Claude Code,
 * Codex, Gemini, Antigravity, Copilot, opencode, pi). audit/fix/aggregate/evidence
 * here are the HEADLESS conveniences; audit and fix shell out to an agent CLI in
 * -p/exec mode, which uses API tokens.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import {
  mkdirSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  lstatSync,
  statSync,
  openSync,
  closeSync,
  fstatSync,
  constants,
} from 'node:fs';
import { AGENT_NAMES } from '../runner/agents.mjs';
import { VENDORED_DIRS, VENDORED_FILES, VENDORED_DEPENDENCIES, refusedDestination } from '../install-surface.mjs';
import { writeFileNoFollowSync, assertSafeDescriptor, UnsafeTargetRefused } from '../runner/safe-write.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;
const UPDATE_CHECK_TIMEOUT_MS = 800;

const argv = process.argv.slice(2);
const command = argv[0];
const rest = argv.slice(1);

await maybeWarnForUpdate(command, rest);

switch (command) {
  case 'install':
    await install(rest);
    break;
  case 'update':
    await install(rest, { mode: 'update' });
    break;
  case 'audit':
  case 'batch':
    passthrough(join(PKG_ROOT, 'runner', 'run-batch.mjs'), rest);
    break;
  case 'fix':
    passthrough(join(PKG_ROOT, 'fixer', 'fix.mjs'), rest);
    break;
  case 'aggregate':
    passthrough(join(PKG_ROOT, 'aggregate', 'aggregate.mjs'), rest);
    break;
  case 'compare':
    passthrough(join(PKG_ROOT, 'aggregate', 'compare.mjs'), rest);
    break;
  case 'scorecard':
    passthrough(join(PKG_ROOT, 'aggregate', 'scorecard.mjs'), rest);
    break;
  case 'validate':
    passthrough(join(PKG_ROOT, 'schema', 'validate-report.mjs'), [join(PKG_ROOT, 'knowledge', 'principles.json'), ...rest]);
    break;
  case 'flow':
    passthrough(join(PKG_ROOT, 'runner', 'flow.mjs'), rest);
    break;
  case 'evidence':
    passthrough(join(PKG_ROOT, 'evidence', 'cli.mjs'), rest);
    break;
  case 'baseline':
    passthrough(join(PKG_ROOT, 'knowledge', 'baseline.mjs'), rest);
    break;
  case '--help':
  case '-h':
  case 'help':
  case undefined:
    printHelp();
    break;
  case '--version':
  case '-v': {
    const pkg = packageInfo();
    console.log(pkg.version);
    break;
  }
  default:
    console.error(`Unknown command "${command}".`);
    printHelp();
    process.exit(1);
}

// --- install ---------------------------------------------------------------

// Where each agent expects a project-level skill / command file. Every agent is
// ONE entry: { dir, file, kind, content }. `content` builds the thin wrapper
// (which only ever POINTS at the canonical skill so it can't drift). Adding an
// agent = adding one entry here (mirrors runner/agents.mjs).
function agentTargets() {
  const pointAtSkill =
    'Read the file `.web-uplift/skill/SKILL.md` (or `.claude/skills/web-audit/SKILL.md` ' +
    'if present) and follow its instructions exactly, with the arguments the user provides ' +
    '(a URL, plus optional flags like --out <dir>, --source <dir>, --fix, --findings <path>).';
  return {
    claude: [
      { rel: '.claude/skills/web-audit/SKILL.md', kind: 'skill-copy' },
    ],
    codex: [
      { rel: '.codex/skills/web-audit/SKILL.md', kind: 'skill-copy' },
      { rel: 'AGENTS.md', kind: 'append-marker', content: agentsMdSnippet() },
    ],
    gemini: [
      {
        rel: '.gemini/commands/web-audit.toml',
        kind: 'wrapper',
        content:
          'description = "Audit a URL for modern web quality (web-uplift); --fix to hill-climb"\n\n' +
          'prompt = """\n' + pointAtSkill + '\nArguments: {{args}}\n"""\n',
      },
    ],
    antigravity: [
      {
        rel: '.agents/skills/web-audit.md',
        kind: 'wrapper',
        content: '# web-audit\n\n' + pointAtSkill + '\n',
      },
    ],
    copilot: [
      {
        rel: '.github/prompts/web-audit.prompt.md',
        kind: 'wrapper',
        content:
          '---\nmode: agent\ndescription: "web-uplift: audit a URL for modern web quality; --fix to hill-climb."\n---\n\n' +
          pointAtSkill + '\n\nArguments: ${input:args:URL plus optional flags}\n',
      },
      { rel: '.github/copilot-instructions.md', kind: 'append-marker', content: copilotSnippet() },
    ],
    opencode: [
      {
        rel: '.opencode/command/web-audit.md',
        kind: 'wrapper',
        content:
          '---\ndescription: web-uplift - audit a URL for modern web quality; --fix to hill-climb.\n---\n\n' +
          pointAtSkill + '\n\nArguments: $ARGUMENTS\n',
      },
      { rel: 'AGENTS.md', kind: 'append-marker', content: agentsMdSnippet() },
    ],
    // pi (Earendil pi-coding-agent) loads project skills from `.pi/skills/`
    // (a dir with SKILL.md, per the Agent Skills standard - surfaced as
    // `/skill:web-audit`) and reads AGENTS.md. Same shape as codex.
    pi: [
      { rel: '.pi/skills/web-audit/SKILL.md', kind: 'skill-copy' },
      { rel: 'AGENTS.md', kind: 'append-marker', content: agentsMdSnippet() },
    ],
  };
}

function agentsMdSnippet() {
  return (
    '\n<!-- web-uplift:install -->\n' +
    '## web-uplift (modern-web audit + fix)\n\n' +
    'When asked to web-audit, UX-audit, uplift, modernise, or quality-audit a site, ' +
    'read `.web-uplift/skill/SKILL.md` and follow it exactly. Gather evidence with ' +
    '`node .web-uplift/evidence/cli.mjs <primitive> <url> [options]` (raw CDP). ' +
    '`--fix --source <dir>` runs the model-driven hill-climb.\n'
  );
}

function copilotSnippet() {
  return (
    '\n<!-- web-uplift:install -->\n' +
    '## web-uplift\n\n' +
    'Audit a URL for modern web quality by following `.web-uplift/skill/SKILL.md`. ' +
    'Gather evidence with `node .web-uplift/evidence/cli.mjs <primitive> <url>`.\n'
  );
}

// ONE place decides whether the run finished. An install that could not write every destination is NOT a
// successful install (web-uplift-v167): before this, the CLI printed the refusals, printed 'Installed' and
// exited 0, so a user or a CI script saw success for an install with files missing - the vendored sync
// (tests/cdp-copy-sync.mjs) already refuses AND fails on the same condition, so this was the weaker contract.
// The refusal stays loud; this adds the status rather than trading one signal for the other.
function installIncomplete(refusedDestinationCount) {
  return refusedDestinationCount > 0;
}

async function install(flags, { mode = 'install' } = {}) {
  const opts = parseFlags(flags, new Set(['agent', 'target']));
  if (opts.help || opts.h) {
    console.log(`web-uplift ${mode} - ${mode === 'update' ? 'refresh' : 'place'} the web-audit skill + evidence CLIs ${mode === 'update' ? 'in' : 'into'} a project.

Usage:
  web-uplift ${mode} [--agent ${AGENT_NAMES.join('|')}|all] [--dry-run] [--target <dir>]

Options:
  --agent <name>   Which agent to wire up (default: all).
  --target <dir>   Project root to install into (default: cwd).
  --dry-run        Print the placement plan without writing anything.

Copies the canonical skill + the evidence CLIs, the scorecard/compare scripts,
and the user-flow record/replay scripts under .web-uplift/ (with the small
runtime dependency closure the raw-CDP tools need), then writes each agent's thin
command wrapper (which only POINTS at the skill). Idempotent: an existing
instructions snippet is not duplicated. Then run /web-audit <url> inside your
agent session (uses your subscription).`);
    return;
  }
  const dryRun = Boolean(opts['dry-run']);
  const projectRoot = resolve(opts.target ?? process.cwd());
  const pkg = packageInfo();
  let agents = opts.agent ?? 'all';
  const selected = agents === 'all' ? AGENT_NAMES : [agents];
  for (const a of selected) {
    if (!AGENT_NAMES.includes(a)) {
      console.error(`Unknown agent "${a}". Choose one of: ${AGENT_NAMES.join(', ')}, all`);
      process.exit(1);
    }
  }

  const targets = agentTargets();
  const plan = [];

  // The evidence CLIs + skill + principles + schema get vendored under
  // .web-uplift/ in the project so the in-session agent can call them directly
  // without depending on this package's checkout layout.
  const vendorRoot = join(projectRoot, '.web-uplift');
  // The vendored surface is declared once in install-surface.mjs, which
  // tests/cdp-copy-sync.mjs reads too, so the installer and the byte-identity guard
  // cannot drift apart silently (web-uplift-7mr).
  for (const dir of VENDORED_DIRS) {
    plan.push({ action: 'copy-dir', from: join(PKG_ROOT, dir.source), to: join(vendorRoot, dir.dest), what: dir.what });
  }
  // Vendor aggregate/ (scorecard, compare, aggregate) and runner/ (run-history,
  // flow, flow-record) too, so the in-session agent can generate the scorecard,
  // diff runs, and replay flows. Their cross-dir relative imports (../evidence,
  // ../runner) resolve because the layout is preserved under .web-uplift/.
  // The vendored tree is not in the consumer's lockfile, so what was copied is
  // recorded in the install manifest below: without that record nothing in the
  // project names those packages or their versions, they stay invisible to the
  // consumer's own dependency audit, and two installs of one tool version can
  // carry different code (web-uplift-92b).
  let dependencyPlan;
  try {
    dependencyPlan = dependencyCopySteps(VENDORED_DEPENDENCIES, join(vendorRoot, 'node_modules'));
  } catch (err) {
    console.error(`web-uplift install: ${err.message}`);
    process.exit(1);
  }
  plan.push(...dependencyPlan.steps);
  for (const file of VENDORED_FILES) {
    plan.push({ action: 'copy-file', from: join(PKG_ROOT, file.source), to: join(vendorRoot, file.dest), what: file.what });
  }
  plan.push({
    action: 'write',
    to: join(vendorRoot, 'manifest.json'),
    content: installManifest({ pkg, selected, vendoredDependencies: dependencyPlan.vendoredDependencies }),
    what: `install manifest (${pkg.version})`,
  });

  for (const agent of selected) {
    for (const t of targets[agent]) {
      const dest = join(projectRoot, t.rel);
      if (t.kind === 'skill-copy') {
        plan.push({ action: 'copy-file', from: join(PKG_ROOT, '.claude/skills/web-audit/SKILL.md'), to: dest, what: `${agent}: skill` });
      } else if (t.kind === 'wrapper') {
        plan.push({ action: 'write', to: dest, content: t.content, what: `${agent}: command wrapper` });
      } else if (t.kind === 'append-marker') {
        plan.push({ action: 'append', to: dest, content: t.content, what: `${agent}: instructions snippet` });
      }
    }
  }

  console.log(`web-uplift ${mode} -> ${projectRoot}`);
  console.log(`agents: ${selected.join(', ')}${dryRun ? '  (dry-run)' : ''}\n`);
  printExistingInstallNotice(vendorRoot, pkg);
  let refusedDestinations = 0;
  let refusedSources = 0;
  for (const step of plan) {
    const relTo = relative(projectRoot, step.to) || step.to;
    if (dryRun) {
      console.log(`  would ${step.action.padEnd(9)} ${relTo}   (${step.what})`);
      continue;
    }
    applyStep(step, projectRoot);
    console.log(`  ${step.action.padEnd(9)} ${relTo}   (${step.what})`);
    if (step.skippedFiles && step.skippedFiles.length > 0) {
      for (const skip of step.skippedFiles) {
        if (skip.refused) {
          if (skip.isSource) refusedSources += 1;
          else refusedDestinations += 1;
        }
        console.log(`    skipped ${skip.path} (${skip.reason})`);
      }
    }
  }
  if (!dryRun && (installIncomplete(refusedDestinations) || installIncomplete(refusedSources))) {
    if (refusedDestinations > 0) {
      console.error(
        `\nFAILED: refused to write ${refusedDestinations} destination(s) that are links and left them ` +
          `untouched (listed above). The vendored tree and the agent wrappers are INCOMPLETE and this install ` +
          `did NOT finish, so it does not report success. Remove or replace the link(s) and run this command ` +
          `again.`,
      );
    }
    if (refusedSources > 0) {
      console.error(
        `\nFAILED: refused to copy ${refusedSources} source node(s) that are links or non-regular files ` +
          `(listed above). The vendored tree and the agent wrappers are INCOMPLETE and this install ` +
          `did NOT finish, so it does not report success. Remove or replace the source node(s) and run this ` +
          `command again.`,
      );
    }
    process.exitCode = 1;
    return;
  }
  if (!dryRun) {
    const verb = mode === 'update' ? 'Updated' : 'Installed';
    console.log(`\n${verb}. Now run /web-audit <url> inside your agent session (uses your subscription).`);
  }
}

function packageInfo() {
  const p = join(PKG_ROOT, 'package.json');
  const st = lstatSync(p, { throwIfNoEntry: false });
  if (!st || !st.isFile() || st.isSymbolicLink()) {
    return { name: 'web-uplift', version: '0.5.0' };
  }
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return { name: 'web-uplift', version: '0.5.0' };
  }
}

function installManifest({ pkg, selected, vendoredDependencies = [] }) {
  return JSON.stringify({
    package: pkg.name,
    version: pkg.version,
    installedAt: new Date().toISOString(),
    agents: selected,
    // What the install actually vendored, name + version, sorted. These packages
    // are not in the consumer's lockfile, so this list is the only place in the
    // project that says which versions are on disk (web-uplift-92b).
    vendoredDependencies,
    updateCommand: 'npx -y web-uplift@latest update --agent all',
  }, null, 2) + '\n';
}

function readInstallManifest(vendorRoot) {
  const path = join(vendorRoot, 'manifest.json');
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st || !st.isFile() || st.isSymbolicLink() || st.nlink > 1) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { invalid: true };
  }
}

function printExistingInstallNotice(vendorRoot, pkg) {
  if (!existsSync(vendorRoot)) return;
  const manifest = readInstallManifest(vendorRoot);
  if (!manifest) {
    console.log(`Existing web-uplift install found without a manifest. Writing ${pkg.version} metadata.\n`);
    return;
  }
  if (manifest.invalid) {
    console.log(`Existing web-uplift manifest is invalid. Rewriting with ${pkg.version} metadata.\n`);
    return;
  }
  if (manifest.version && manifest.version !== pkg.version) {
    console.log(`Existing web-uplift install found: ${manifest.version}`);
    console.log(`Updating to: ${pkg.version}\n`);
    return;
  }
  if (manifest.version) {
    console.log(`Existing web-uplift install found: ${manifest.version} (current)\n`);
  }
}

// The every-component destination-symlink question is answered by install-surface.mjs, exported as
// refusedDestination and asked by the generator and the sync writer as well. This file used to keep its OWN
// copy of that walk (findSymlinkComponent, web-uplift-yel3); web-uplift-o7et deletes it, because a guard in
// two places gets fixed in one and stays broken in the other - which is exactly how the cdp-copy-sync writer
// slipped past the first round of the same fix (web-uplift-sfbp).
//
// What remains here is an ADAPTER, not a check: the CLI reports the ABSOLUTE offending component in
// skippedFiles (it prints those lines to the operator), while the shared guard reports root-relative facts, so
// this resolves one into the other and keeps the reported shape exactly as it was. The decision - which
// component, and whether the destination is refused at all - is not re-made here.
function refusedLinkComponent(dst, projectRoot) {
  const refused = refusedDestination(dst, projectRoot);
  if (!refused) return null;
  return isAbsolute(refused.symlinkComponent)
    ? refused.symlinkComponent
    : resolve(projectRoot, refused.symlinkComponent);
}

function refusalReason(err, path) {
  if (err?.kind) {
    if (err.kind === 'a hard link') return 'hardlink';
    if (err.kind === 'a symbolic link') return 'symlink';
    if (err.kind === 'a FIFO') return 'fifo';
    if (err.kind === 'a socket') return 'socket';
    if (err.kind === 'a directory') return 'directory';
    return err.kind.replace(/^a /, '').replace(/ /g, '-');
  }
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) return 'symlink';
  if (st?.isFile() && st.nlink > 1) return 'hardlink';
  if (st?.isFIFO()) return 'fifo';
  if (st?.isSocket()) return 'socket';
  if (st?.isDirectory()) return 'directory';
  if (err?.message?.includes('hard link')) return 'hardlink';
  if (err?.message?.includes('FIFO')) return 'fifo';
  if (err?.message?.includes('socket')) return 'socket';
  return 'symlink';
}

function safeCopyFileSync(src, dst) {
  let srcStat;
  try {
    srcStat = lstatSync(src);
  } catch {
    srcStat = null;
  }
  if (!srcStat || !srcStat.isFile() || srcStat.isSymbolicLink()) {
    let reason = 'missing';
    if (srcStat?.isSymbolicLink()) reason = 'symlink';
    else if (srcStat?.isFIFO()) reason = 'fifo';
    else if (srcStat?.isSocket()) reason = 'socket';
    else if (srcStat?.isDirectory()) reason = 'directory';
    return { skipped: true, path: src, reason, isSource: true };
  }
  try {
    writeFileNoFollowSync(dst, readFileSync(src), { mode: srcStat.mode });
    return { skipped: false };
  } catch (err) {
    if (err instanceof UnsafeTargetRefused || err.name === 'UnsafeTargetRefused' || err.code === 'ELOOP' || err.code === 'EMLINK') {
      return { skipped: true, path: dst, reason: refusalReason(err, dst) };
    }
    throw err;
  }
}

function safeWriteFileSync(dst, content) {
  try {
    writeFileNoFollowSync(dst, content);
    return { skipped: false };
  } catch (err) {
    if (err instanceof UnsafeTargetRefused || err.name === 'UnsafeTargetRefused' || err.code === 'ELOOP' || err.code === 'EMLINK') {
      return { skipped: true, path: dst, reason: refusalReason(err, dst) };
    }
    throw err;
  }
}

function safeAppendMarker(dst, marker, content) {
  let existing = '';
  const dstStat = lstatSync(dst, { throwIfNoEntry: false });
  if (dstStat) {
    if (dstStat.isSymbolicLink()) {
      return { skipped: true, path: dst, reason: 'symlink' };
    }
    if (dstStat.isFile() && dstStat.nlink > 1) {
      return { skipped: true, path: dst, reason: 'hardlink' };
    }
    if (!dstStat.isFile()) {
      const reason = dstStat.isDirectory() ? 'directory' : (dstStat.isFIFO() ? 'fifo' : (dstStat.isSocket() ? 'socket' : 'non-regular'));
      return { skipped: true, path: dst, reason };
    }
    let readFd;
    const noFollow = constants.O_NOFOLLOW || 0;
    try {
      readFd = openSync(dst, constants.O_RDONLY | noFollow);
    } catch (err) {
      if (err.code === 'ELOOP' || err.code === 'EMLINK') {
        return { skipped: true, path: dst, reason: 'symlink' };
      }
      throw err;
    }
    try {
      assertSafeDescriptor(fstatSync(readFd), dst, 'read');
      existing = readFileSync(readFd, 'utf8');
    } catch (err) {
      if (err instanceof UnsafeTargetRefused || err.name === 'UnsafeTargetRefused') {
        return { skipped: true, path: dst, reason: refusalReason(err, dst) };
      }
      throw err;
    } finally {
      closeSync(readFd);
    }
    if (existing.includes(marker)) {
      return { skipped: false };
    }
  }
  try {
    writeFileNoFollowSync(dst, existing + content);
    return { skipped: false };
  } catch (err) {
    if (err instanceof UnsafeTargetRefused || err.name === 'UnsafeTargetRefused' || err.code === 'ELOOP' || err.code === 'EMLINK') {
      return { skipped: true, path: dst, reason: refusalReason(err, dst) };
    }
    throw err;
  }
}

function applyStep(step, projectRoot = null) {
  step.skippedFiles = step.skippedFiles || [];
  if (step.action === 'copy-dir') {
    const acc = copyDir(step.from, step.to, { skippedFiles: [] }, 1, projectRoot);
    step.skippedFiles = acc.skippedFiles;
    return;
  }

  const linkComponent = refusedLinkComponent(step.to, projectRoot);
  if (linkComponent) {
    const reason = refusalReason(null, linkComponent);
    step.skippedFiles.push({ path: linkComponent, reason, refused: true });
    if (linkComponent !== step.to) {
      step.skippedFiles.push({ path: step.to, reason, refused: true });
    }
    return;
  }

  const toDir = dirname(step.to);
  const dirLink = refusedLinkComponent(toDir, projectRoot);
  if (dirLink) {
    const reason = refusalReason(null, dirLink);
    step.skippedFiles.push({ path: dirLink, reason, refused: true });
    if (dirLink !== step.to) {
      step.skippedFiles.push({ path: step.to, reason, refused: true });
    }
    return;
  }

  mkdirSync(toDir, { recursive: true });

  // These three are DESTINATION refusals by construction: each safe* helper returns 'symlink' only when the
  // destination itself is one (its leaf lstat, or O_NOFOLLOW at the write), so they count as an incomplete
  // install exactly like the walk's refusals above (web-uplift-v167).
  if (step.action === 'copy-file') {
    const res = safeCopyFileSync(step.from, step.to);
    if (res.skipped) {
      step.skippedFiles.push({ path: res.path, reason: res.reason, refused: true, isSource: !!res.isSource });
    }
  } else if (step.action === 'write') {
    const res = safeWriteFileSync(step.to, step.content);
    if (res.skipped) {
      step.skippedFiles.push({ path: res.path, reason: res.reason, refused: true });
    }
  } else if (step.action === 'append') {
    const res = safeAppendMarker(step.to, '<!-- web-uplift:install -->', step.content);
    if (res.skipped) {
      step.skippedFiles.push({ path: res.path, reason: res.reason, refused: true });
    }
  }
}

function copyDir(from, to, acc = { skippedFiles: [] }, depth = 1, projectRoot = null) {
  if (depth > 64) {
    acc.skippedFiles.push({ path: from, reason: 'depth-limit' });
    return acc;
  }
  const toLink = refusedLinkComponent(to, projectRoot);
  if (toLink) {
    const reason = refusalReason(null, toLink);
    acc.skippedFiles.push({ path: toLink, reason, refused: true });
    if (toLink !== to) {
      acc.skippedFiles.push({ path: to, reason, refused: true });
    }
    return acc;
  }
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = join(from, name);
    const dst = join(to, name);
    const st = lstatSync(src);
    if (st.isSymbolicLink()) {
      acc.skippedFiles.push({ path: src, reason: 'symlink' });
      continue;
    }
    if (!st.isDirectory() && !st.isFile()) {
      // A SOURCE refusal, not a destination one (web-uplift-xles). Without the marker this counted against the
      // destination and the CLI printed 'refused to write N destination(s) that are links' for a FIFO sitting in
      // the PACKAGE source tree - sending the operator to remove a link in the target that does not exist. The
      // copy-file site got this right in f116125; this is the same cause on the copy-dir path, and the two
      // messages differ because the remedy differs: one says replace the link, the other says replace the source.
      acc.skippedFiles.push({ path: src, reason: refusalReason(null, src), refused: true, isSource: true });
      continue;
    }
    const dstStat = lstatSync(dst, { throwIfNoEntry: false });
    if (dstStat?.isSymbolicLink() || (dstStat?.isFile() && dstStat.nlink > 1) || (dstStat && !dstStat.isFile() && !dstStat.isDirectory())) {
      acc.skippedFiles.push({ path: dst, reason: refusalReason(null, dst), refused: true });
      continue;
    }
    if (st.isDirectory()) copyDir(src, dst, acc, depth + 1, projectRoot);
    else {
      const res = safeCopyFileSync(src, dst);
      if (res.skipped) {
        // refused: true for the same reason as every other destination refusal. This site is the one the v167
        // marker missed (web-uplift-arpp): the window is race-only - copyDir lstats dst and sees a regular file,
        // then safeCopyFileSync re-lstats and opens with O_NOFOLLOW, so a swap between the two (or EMLINK on the
        // open) returns 'symlink' HERE, and without the marker the skip printed, refusedDestinations stayed 0
        // and the CLI exited 0 with 'Installed' over a destination it had just refused. Same reason string as
        // the other sites, so the count and the FAILED line behave identically on this path.
        acc.skippedFiles.push({ path: res.path, reason: res.reason, refused: true });
      }
    }
  }
  return acc;
}

function dependencyCopySteps(rootNames, destNodeModules) {
  const seen = new Map();
  const steps = [];
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.set(name, null);

    let pkgJsonPath;
    let curDir = dirname(fileURLToPath(import.meta.url));
    while (curDir && curDir !== dirname(curDir)) {
      const cand = join(curDir, 'node_modules', ...name.split('/'), 'package.json');
      const st = lstatSync(cand, { throwIfNoEntry: false });
      if (st) {
        if (!st.isFile() || st.isSymbolicLink()) {
          throw new Error(`Cannot vendor dependency "${name}": ${cand} is not a regular file.`);
        }
        pkgJsonPath = cand;
        break;
      }
      curDir = dirname(curDir);
    }
    if (!pkgJsonPath) {
      throw new Error(
        `Cannot vendor dependency "${name}" because it could not be resolved. ` +
          'Run npm install in the web-uplift package first.',
      );
    }
    const pkgDir = dirname(pkgJsonPath);

    const pkgStat = lstatSync(pkgJsonPath, { throwIfNoEntry: false });
    if (!pkgStat || !pkgStat.isFile() || pkgStat.isSymbolicLink()) {
      throw new Error(`Cannot vendor dependency "${name}": ${pkgJsonPath} is not a regular file.`);
    }
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    seen.set(name, pkg.version ?? 'unknown');
    for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep);
    steps.push({
      action: 'copy-dir',
      from: pkgDir,
      to: join(destNodeModules, ...name.split('/')),
      what: `evidence runtime dependency: ${name}`,
    });
  };
  for (const name of rootNames) visit(name);
  // Sorted, so the manifest stays byte-stable for the same resolved tree.
  const vendoredDependencies = [...seen.entries()]
    .map(([name, version]) => ({ name, version: version ?? 'unknown' }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { steps, vendoredDependencies };
}

// --- passthrough -----------------------------------------------------------

function passthrough(scriptPath, scriptArgs) {
  const child = spawn(process.execPath, [scriptPath, ...scriptArgs], { stdio: 'inherit' });
  child.on('close', (code) => process.exit(code ?? 0));
  child.on('error', (err) => { console.error(err); process.exit(1); });
}

async function maybeWarnForUpdate(cmd, args = []) {
  if (!shouldCheckForUpdate(cmd, args)) return;
  try {
    const pkg = packageInfo();
    const cached = readUpdateCache();
    const now = Date.now();
    if (cached && now - cached.checkedAt < UPDATE_CHECK_TTL_MS) {
      printUpdateWarning(pkg.version, cached.latest);
      return;
    }
    const latest = await fetchLatestVersion(pkg.name);
    writeUpdateCache({ latest, checkedAt: now });
    printUpdateWarning(pkg.version, latest);
  } catch {
    // Update checks should never block normal CLI use.
  }
}

function shouldCheckForUpdate(cmd, args = []) {
  // Opt-in only (web-uplift-wgy): the check makes network egress to the npm
  // registry, so it stays OFF unless the operator explicitly enables it.
  if (!process.env.WEB_UPLIFT_UPDATE_CHECK) return false;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help' || cmd === '--version' || cmd === '-v') return false;
  if (args.includes('--help') || args.includes('-h')) return false;
  if (process.env.WEB_UPLIFT_NO_UPDATE_CHECK || process.env.NO_UPDATE_NOTIFIER || process.env.CI) return false;
  return true;
}

function updateCachePath() {
  const root = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(root, 'web-uplift', 'update-check.json');
}

function readUpdateCache() {
  const path = updateCachePath();
  if (!existsSync(path)) return null;
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof data.latest !== 'string' || typeof data.checkedAt !== 'number') return null;
    return data;
  } catch {
    return null;
  }
}

function writeUpdateCache(data) {
  const path = updateCachePath();
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return;
  mkdirSync(dirname(path), { recursive: true });
  safeWriteFileSync(path, JSON.stringify(data, null, 2) + '\n');
}

async function fetchLatestVersion(packageName) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`npm registry returned ${response.status}`);
    const data = await response.json();
    if (typeof data.version !== 'string') throw new Error('npm registry response had no version');
    // The registry response is UNAUTHENTICATED input (web-uplift-wgy): only a
    // strict version shape may flow into the printed advisory; anything else
    // (terminal escapes, URLs, markup) is dropped.
    if (!isSafeVersionString(data.version)) throw new Error('npm registry version had an unexpected shape');
    return data.version;
  } finally {
    clearTimeout(timer);
  }
}

function isSafeVersionString(version) {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version);
}

function printUpdateWarning(current, latest) {
  if (!latest || !isSafeVersionString(latest)) return;
  if (compareVersions(latest, current) <= 0) return;
  console.error(
    `web-uplift ${latest} is available. Current: ${current}.\n` +
      'Run: npx -y web-uplift@latest update --agent all\n' +
      'This check is opt-in: unset WEB_UPLIFT_UPDATE_CHECK to disable it.',
  );
}

function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function versionParts(version) {
  return String(version)
    .replace(/^v/, '')
    .split('-')[0]
    .split('.')
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0);
}

function parseFlags(flags, valueFlags) {
  const out = {};
  for (let i = 0; i < flags.length; i++) {
    if (flags[i].startsWith('--')) {
      const key = flags[i].slice(2);
      const next = flags[i + 1];
      if (valueFlags.has(key) && next !== undefined && !next.startsWith('--')) { out[key] = next; i++; }
      else out[key] = true;
    }
  }
  return out;
}

function printHelp() {
  console.log(`web-uplift - fully agentic modern-web quality auditing + fixing

Usage:
  web-uplift <command> [options]

PRIMARY (subscription) path - run it in YOUR agent:
  web-uplift install [--agent ${AGENT_NAMES.join('|')}|all] [--dry-run] [--target <dir>]
                          Place the web-audit skill + evidence CLIs into a project
                          for the chosen agent(s), then run /web-audit <url> and the
                          fix loop INSIDE your own agent session (uses your plan).
  web-uplift update  [--agent ${AGENT_NAMES.join('|')}|all] [--dry-run] [--target <dir>]
                          Refresh an existing project install with the current
                          package's skill, evidence CLI, schemas and knowledge.

HEADLESS / CI path (uses API tokens):
  web-uplift audit [urls...] [--urls <file>] [--agent <name>] [--dry-run]
                                                            Batch fan-out audit.
  web-uplift fix --target <dir> --audit-url <url> [...]      Model-driven hill-climb.
  web-uplift aggregate [--reports <dir>]                     Cross-site summary.
  web-uplift compare <host|url> [runA] [runB]                Diff two retained runs (before/after).
  web-uplift scorecard <host|url> [--out <file>]             Interactive scorecard.html + scorecard.json from a host's runs.
  web-uplift validate <report.json>                           Enforce exact principles.json check coverage before scoring/publication.
     CI gate: [--min-overall n] [--min <outcome>=n] [--max-critical n] [--max-high n]  (exits non-zero on failure)
  web-uplift flow record <url> [--out <flow.json>] [--capture-hidden] [--capture-sensitive] Record a user journey (headed browser + on-page overlay).
  web-uplift flow replay <flow.json> [--url <start>] [--out <dir>] [--allow-mutations] Replay a journey (or Chrome Recorder JSON), screenshot per step.
  web-uplift evidence <primitive> <url> [options]            Raw-CDP evidence primitives.
  web-uplift baseline <query> [--json]                       Query Baseline support status from web-features.

  web-uplift --help | --version

Agents: ${AGENT_NAMES.join(', ')}.
Adding an agent is one entry in runner/agents.mjs (headless) + one in this CLI's
agentTargets() (install). See README.md for the cross-agent install matrix.
Composability: pair with web-resilience (Node 22.18+, \`wr audit <url>\`) for
failure-matrix audits; see docs/resilience-integration.md.`);
}
