import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function fileSha256(filePath) {
  return sha256(fs.readFileSync(filePath));
}

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function writeJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8');
}

export function writeText(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf8');
}

export function runShell(command, cwd, opts = {}) {
  const start = Date.now();
  const childEnv = { ...process.env, ...(opts.env || {}) };
  delete childEnv.NODE_TEST_CONTEXT;
  const result = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    maxBuffer: 10 * 1024 * 1024,
    env: childEnv,
  });
  return {
    command,
    exitCode: result.status ?? (result.error ? 1 : 0),
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error ? String(result.error.message || result.error) : null,
    durationMs: Date.now() - start,
  };
}

export function runGit(args, cwd) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    ok: result.status === 0,
    exitCode: result.status ?? 1,
    stdout: (result.stdout || '').trimEnd(),
    stderr: (result.stderr || '').trimEnd(),
  };
}

export function getGitState(cwd) {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!inside.ok || inside.stdout !== 'true') {
    return {
      isGitRepo: false,
      head: null,
      shortHead: null,
      branch: null,
      isDirty: false,
      statusLines: [],
      worktreeFingerprint: computeNonGitFingerprint(cwd),
    };
  }

  const headRes = runGit(['rev-parse', 'HEAD'], cwd);
  const head = headRes.ok ? headRes.stdout : 'UNBORN';
  const shortHead = head === 'UNBORN' ? 'UNBORN' : head.slice(0, 8);
  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  const branch = branchRes.ok ? branchRes.stdout : 'unknown';

  const statusRes = runGit(['status', '--porcelain=v1', '--untracked-files=all'], cwd);
  const statusLines = statusRes.stdout
    ? statusRes.stdout
        .split('\n')
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .filter((l) => !isVolatileSopFile(l.slice(3)))
    : [];

  const worktreeFingerprint = computeGitWorktreeFingerprint(cwd, head, statusLines);

  return {
    isGitRepo: true,
    head,
    shortHead,
    branch,
    isDirty: statusLines.length > 0,
    statusLines,
    worktreeFingerprint,
  };
}

/**
 * Exclude verification run artifacts & UAT signoff from the code fingerprint
 * so writing the verification report itself does not invalidate the code hash.
 */
export function isVolatileSopFile(relPath) {
  const norm = relPath.replace(/\\/g, '/').replace(/^"|"$/g, '');
  return (
    norm.startsWith('.sop/runs/') ||
    norm.startsWith('.sop/metrics/') ||
    norm === '.sop/current/05-verify-report.json' ||
    norm === '.sop/current/05-uat-signoff.md' ||
    norm === '.sop/current/06-release.md' ||
    norm.startsWith('.sop/incidents/')
  );
}

function computeGitWorktreeFingerprint(cwd, head, statusLines) {
  const hash = crypto.createHash('sha256');
  hash.update(`HEAD:${head}\n`);

  const diffWork = runGit(['diff', '--', '.', ':!.sop/runs', ':!.sop/metrics', ':!.sop/current/05-verify-report.json', ':!.sop/current/05-uat-signoff.md', ':!.sop/current/06-release.md', ':!.sop/incidents'], cwd);
  hash.update(`DIFF_WORK:${diffWork.stdout}\n`);

  const diffCached = runGit(['diff', '--cached', '--', '.', ':!.sop/runs', ':!.sop/metrics', ':!.sop/current/05-verify-report.json', ':!.sop/current/05-uat-signoff.md', ':!.sop/current/06-release.md', ':!.sop/incidents'], cwd);
  hash.update(`DIFF_CACHED:${diffCached.stdout}\n`);

  for (const line of statusLines) {
    const code = line.slice(0, 2);
    const rel = line.slice(3).replace(/^"|"$/g, '');
    hash.update(`ST:${code}:${rel}\n`);
    if (code === '??') {
      const full = path.join(cwd, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        hash.update(fileSha256(full));
        hash.update('\n');
      }
    }
  }
  return hash.digest('hex').slice(0, 24);
}

function computeNonGitFingerprint(cwd) {
  const hash = crypto.createHash('sha256');
  hash.update(`NON_GIT:${cwd}`);
  return hash.digest('hex').slice(0, 24);
}

export function getBranchMergeBase(cwd, mainBranches = ['main', 'master']) {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!inside.ok || inside.stdout !== 'true') return null;

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  const currentBranch = branchRes.ok ? branchRes.stdout : '';
  if (!currentBranch || mainBranches.includes(currentBranch)) return null;

  for (const baseBranch of mainBranches) {
    const verifyRef = runGit(['rev-parse', '--verify', baseBranch], cwd);
    if (!verifyRef.ok) continue;
    const mb = runGit(['merge-base', baseBranch, 'HEAD'], cwd);
    if (mb.ok && mb.stdout) {
      return { baseBranch, mergeBase: mb.stdout };
    }
  }
  return null;
}

export function getChangedFilesOnBranch(cwd, mainBranches = ['main', 'master']) {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!inside.ok || inside.stdout !== 'true') return [];

  const mbInfo = getBranchMergeBase(cwd, mainBranches);
  const hasHead = runGit(['rev-parse', '--verify', 'HEAD'], cwd).ok;
  const files = new Set();

  let diffRes;
  if (mbInfo) {
    diffRes = runGit(['diff', '--name-only', mbInfo.mergeBase], cwd);
  } else if (hasHead) {
    diffRes = runGit(['diff', '--name-only', 'HEAD'], cwd);
  } else {
    diffRes = runGit(['diff', '--cached', '--name-only'], cwd);
  }
  if (diffRes.ok && diffRes.stdout) {
    for (const f of diffRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
      files.add(f);
    }
  }

  const untracked = runGit(['ls-files', '--others', '--exclude-standard'], cwd);
  if (untracked.ok && untracked.stdout) {
    for (const f of untracked.stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
      files.add(f);
    }
  }
  return Array.from(files);
}

export function walkFiles(rootDir, opts = {}) {
  const ignoreDirs = new Set([
    '.git',
    'node_modules',
    '.venv',
    'venv',
    'dist',
    'build',
    '.next',
    'coverage',
    '__pycache__',
    '.sop',
    ...(opts.ignoreDirs || []),
  ]);
  const results = [];
  function visit(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignoreDirs.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
  }
  visit(rootDir);
  return results;
}

export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const key = token.slice(1);
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}
