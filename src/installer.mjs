import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir } from './utils.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const HOST_TARGETS = {
  antigravity: {
    id: 'antigravity',
    mode: 'plugin',
    detectDir: (home) => path.join(home, '.gemini', 'config'),
    projectDir: (cwd) => path.join(cwd, '.agents', 'plugins', 'solo-sop'),
    globalDir: (home) => path.join(home, '.gemini', 'config', 'plugins', 'solo-sop'),
  },
  claude: {
    id: 'claude',
    mode: 'skills+plugin',
    detectDir: (home) => path.join(home, '.claude'),
    projectDir: (cwd) => path.join(cwd, '.claude', 'skills'),
    globalDir: (home) => path.join(home, '.claude', 'skills'),
  },
  cursor: {
    id: 'cursor',
    mode: 'skills',
    detectDir: (home) => path.join(home, '.cursor'),
    projectDir: (cwd) => path.join(cwd, '.cursor', 'skills'),
    globalDir: (home) => path.join(home, '.cursor', 'skills'),
  },
  codex: {
    id: 'codex',
    mode: 'skills',
    detectDir: (home) => path.join(home, '.codex'),
    projectDir: (cwd) => path.join(cwd, '.codex', 'skills'),
    globalDir: (home) => path.join(home, '.codex', 'skills'),
  },
  copilot: {
    id: 'copilot',
    mode: 'skills',
    detectDir: (home) => path.join(home, '.copilot'),
    projectDir: (cwd) => path.join(cwd, '.github', 'skills'),
    globalDir: (home) => path.join(home, '.copilot', 'skills'),
  },
  agents: {
    id: 'agents',
    mode: 'skills',
    detectDir: () => null,
    projectDir: (cwd) => path.join(cwd, '.agents', 'skills'),
    globalDir: (home) => path.join(home, '.agents', 'skills'),
  },
};

const SELF_CONTAINED_ENTRIES = [
  'plugin.json',
  '.claude-plugin',
  'package.json',
  'README.md',
  'LICENSE',
  'skills',
  'rules',
  'assets',
  'bin',
  'src',
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    ensureDir(dest);
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    ensureDir(path.dirname(dest));
    fs.copyFileSync(src, dest);
    const mode = stat.mode & 0o777;
    if (process.platform !== 'win32' && (mode & 0o111)) {
      fs.chmodSync(dest, mode);
    }
  }
}

export function listKitSkills() {
  const skillsDir = path.join(KIT_ROOT, 'skills');
  if (!fs.existsSync(skillsDir)) return [];
  return fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(skillsDir, d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort();
}

export function detectInstalledTargets(home = os.homedir()) {
  const found = [];
  for (const [id, spec] of Object.entries(HOST_TARGETS)) {
    const dir = spec.detectDir(home);
    if (dir && fs.existsSync(dir)) {
      found.push(id);
    }
  }
  // Always include universal `.agents/skills` target as cross-tool fallback
  if (!found.includes('agents')) {
    found.push('agents');
  }
  return found;
}

/**
 * Copy the self-contained runtime into a permanent directory (~/.solo-sop/runtime)
 * and write both POSIX (`solo-sop`) and Windows (`solo-sop.cmd`) shims so
 * `npx github:<owner>/solo-sop-kit install --link-bin` stays working permanently
 * even after npm purges its `_npx` temporary cache or a cloned repo is deleted.
 */
export function installBinShim(binDir, opts = {}) {
  const home = opts.home || os.homedir();
  const dryRun = Boolean(opts.dryRun);
  const runtimeDir = path.join(home, '.solo-sop', 'runtime');
  const runtimeCli = path.join(runtimeDir, 'bin', 'solo-sop.mjs');

  const posixBin = path.join(binDir, 'solo-sop');
  const winCmdBin = path.join(binDir, 'solo-sop.cmd');

  const posixShim = `#!/usr/bin/env sh\nexec node "${runtimeCli}" "$@"\n`;
  const winCmdShim = `@echo off\r\nnode "${runtimeCli}" %*\r\n`;

  if (!dryRun) {
    // Only wipe and recopy runtime if KIT_ROOT differs from runtimeDir
    if (path.resolve(KIT_ROOT) !== path.resolve(runtimeDir)) {
      fs.rmSync(runtimeDir, { recursive: true, force: true });
      ensureDir(runtimeDir);
      for (const entry of SELF_CONTAINED_ENTRIES) {
        const src = path.join(KIT_ROOT, entry);
        if (fs.existsSync(src)) {
          copyRecursive(src, path.join(runtimeDir, entry));
        }
      }
    }

    ensureDir(binDir);
    fs.writeFileSync(posixBin, posixShim, 'utf8');
    if (process.platform !== 'win32') {
      fs.chmodSync(posixBin, 0o755);
    }
    fs.writeFileSync(winCmdBin, winCmdShim, 'utf8');
  }

  const pathDirs = (process.env.PATH || '').split(path.delimiter);
  const inPath = pathDirs.includes(binDir);
  const pathHint = inPath
    ? null
    : process.platform === 'win32'
      ? `Add '${binDir}' to your User PATH (PowerShell: [Environment]::SetEnvironmentVariable("Path", $env:Path + ";${binDir}", "User"))`
      : `Add '${binDir}' to your PATH (e.g. echo 'export PATH="${binDir}:$PATH"' >> ~/.zshrc && source ~/.zshrc)`;

  return {
    runtimeDir,
    cliEntry: runtimeCli,
    binPath: posixBin,
    winCmdPath: winCmdBin,
    inPath,
    dryRun,
    pathHint,
  };
}

export function installKit(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const home = opts.home || os.homedir();
  const scope = opts.scope === 'global' ? 'global' : 'project';
  const dryRun = Boolean(opts.dryRun);

  const rawTargets = opts.target
    ? String(opts.target)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : ['auto'];

  let targets;
  if (rawTargets.includes('all')) {
    targets = Object.keys(HOST_TARGETS);
  } else if (rawTargets.includes('auto')) {
    targets = detectInstalledTargets(home);
  } else {
    targets = rawTargets;
  }

  const skills = listKitSkills();
  const results = [];

  for (const targetId of targets) {
    const spec = HOST_TARGETS[targetId];
    if (!spec) {
      throw new Error(
        `Unknown install target '${targetId}'. Supported: auto, all, ${Object.keys(HOST_TARGETS).join(', ')}`,
      );
    }
    const destRoot = scope === 'global' ? spec.globalDir(home) : spec.projectDir(cwd);
    const items = [];

    if (spec.mode === 'plugin') {
      const bundleEntries = ['plugin.json', 'package.json', 'README.md', 'skills', 'rules', 'assets', 'bin', 'src'];
      for (const entry of bundleEntries) {
        const src = path.join(KIT_ROOT, entry);
        if (!fs.existsSync(src)) continue;
        const dst = path.join(destRoot, entry);
        if (!dryRun) copyRecursive(src, dst);
        items.push(entry);
      }
    } else {
      for (const skillName of skills) {
        const src = path.join(KIT_ROOT, 'skills', skillName);
        const dst = path.join(destRoot, skillName);
        if (!dryRun) copyRecursive(src, dst);
        items.push(`skills/${skillName}`);
      }
    }

    results.push({
      target: targetId,
      scope,
      mode: spec.mode,
      destination: destRoot,
      dryRun,
      installedCount: skills.length,
      items,
    });
  }

  let binShim = null;
  if (opts.linkBin) {
    const defaultBinDir =
      process.platform === 'win32'
        ? path.join(home, '.solo-sop', 'bin')
        : path.join(home, '.local', 'bin');
    const binDir = typeof opts.linkBin === 'string' ? opts.linkBin : defaultBinDir;
    binShim = installBinShim(binDir, { home, dryRun });
  }

  return {
    ok: true,
    kitRoot: KIT_ROOT,
    skillCount: skills.length,
    skills,
    results,
    binShim,
  };
}
