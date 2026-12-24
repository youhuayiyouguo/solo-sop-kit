import fs from 'node:fs';
import path from 'node:path';
import { getBranchMergeBase, isVolatileSopFile, readJsonIfExists, runGit } from './utils.mjs';

const TEST_FILE_RE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\/|\.(?:test|spec)\.[a-z0-9]+$|_test\.go$|^test_.*\.py$/i;
const DOC_FILE_RE = /\.(?:md|markdown|mdx|txt|rst)$/i;

const AUDIT_RULES = [
  {
    id: 'test_skip_or_only',
    severity: 'block',
    scopes: ['test'],
    message: 'Skipped or focused test detected (AI test-bypass pattern)',
    regex: /\b(?:it|test|describe|context|suite)\.(?:skip|only|todo)\s*\(|\b(?:xit|xdescribe|fit|fdescribe)\s*\(|@pytest\.mark\.skip|@unittest\.skip|@Disabled\b|\bt\.Skip\s*\(|\bskip:\s*true\b/,
  },
  {
    id: 'fake_trivial_assertion',
    severity: 'block',
    scopes: ['test'],
    message: 'Trivial / tautological assertion detected',
    regex: /expect\s*\(\s*true\s*\)\s*\.to(?:Be|Equal)\s*\(\s*true\s*\)|assert\s+True\b|assert\.(?:ok|strictEqual)\s*\(\s*true(?:\s*,\s*true)?\s*\)/,
  },
  {
    id: 'self_mock_under_test',
    severity: 'block',
    scopes: ['test'],
    message: 'Mocking local source module directly inside test (possible fake-green mock test; add sop-waiver if mocking external boundary)',
    regex: /\b(?:vi|jest|mock)\.mock(?:Module)?\s*\(\s*['"`]\.\.?(?:\/[^'"`]+)*(?:\/src\/|\/lib\/|\/app\/)[^'"`]+['"`]|\bmock\.module\s*\(\s*['"`]\.\.?\/[^'"`]+['"`]/,
  },
  {
    id: 'lint_or_type_suppression',
    severity: 'block',
    scopes: ['source', 'test'],
    message: 'Type-check or lint suppression added without explicit waiver',
    regex: /@ts-ignore|@ts-nocheck|eslint-disable(?:-next-line|-line)?|#\s*type:\s*ignore|#\s*noqa\b/,
  },
  {
    id: 'empty_catch_swallow',
    severity: 'block',
    scopes: ['source', 'test'],
    message: 'Empty catch/except block swallows errors silently',
    regex: /catch\s*(?:\([^)]*\))?\s*\{\s*\}|except(?:\s+[^:]+)?\s*:\s*pass\b/,
  },
  {
    id: 'hardcoded_secret',
    severity: 'block',
    scopes: ['source', 'test', 'doc'],
    message: 'Potential hardcoded secret or private key detected',
    regex: /AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bsk-(?:live|proj|ant)-[A-Za-z0-9_-]{16,}/,
  },
  {
    id: 'debug_or_mock_residue',
    severity: 'warn',
    scopes: ['source'],
    message: 'Debug breakpoint or mock/stub placeholder left in production code',
    regex: /\bdebugger\s*;|\bTODO\s*:\s*(?:mock|stub|hack|implement\s+later)\b/i,
  },
];

const ASSERTION_LINE_RE =
  /\b(?:expect|assert|assertEqual|assertThrows|assertRejects|should|t\.(?:Error|Fatal|Errorf|Fatalf)|pytest\.raises)\b/;
const WAIVER_RE = /sop-waiver\s*:\s*(.+)/i;

function isTestFile(relPath) {
  return TEST_FILE_RE.test(relPath.replace(/\\/g, '/'));
}

function shouldIgnore(relPath, ignorePaths) {
  const norm = relPath.replace(/\\/g, '/');
  if (isVolatileSopFile(norm)) return true;
  if (norm.startsWith('.sop/')) return true;
  for (const prefix of ignorePaths) {
    const clean = prefix.replace(/\\/g, '/');
    if (norm === clean || norm.startsWith(clean)) return true;
  }
  return false;
}

function parseUnifiedDiff(diffText) {
  const files = new Map();
  let currentFile = null;
  let newLineNum = 0;

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith('+++ b/')) {
      currentFile = rawLine.slice(6);
      if (!files.has(currentFile)) {
        files.set(currentFile, { added: [], removed: [] });
      }
      continue;
    }
    if (rawLine.startsWith('+++ /dev/null')) {
      currentFile = null;
      continue;
    }
    const hunk = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLineNum = Number(hunk[1]);
      continue;
    }
    if (!currentFile) continue;

    if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
      files.get(currentFile).added.push({ line: newLineNum, text: rawLine.slice(1) });
      newLineNum++;
    } else if (rawLine.startsWith('-') && !rawLine.startsWith('---')) {
      files.get(currentFile).removed.push({ text: rawLine.slice(1) });
    } else if (!rawLine.startsWith('\\')) {
      newLineNum++;
    }
  }
  return files;
}

/**
 * Inspect whole test file for any test/it block tagged with [AC-xxx.y] that contains ZERO assertions.
 */
function scanEmptyAcTests(cwd, relPath, findings, waivers) {
  const full = path.join(cwd, relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);

  // JS/TS test('...[AC-001.1]...', () => { ... })
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const jsStart = line.match(/\b(?:it|test)\s*\(\s*['"`]([^'"`]*\bAC-\d+\.\d+\b[^'"`]*)['"`]/);
    if (!jsStart) continue;

    // Collect balanced brace block for this test callback
    let depth = 0;
    let started = false;
    const blockLines = [];
    for (let j = i; j < Math.min(lines.length, i + 250); j++) {
      const l = lines[j];
      blockLines.push(l);
      for (const ch of l) {
        if (ch === '{') {
          depth++;
          started = true;
        } else if (ch === '}') {
          depth--;
        }
      }
      if (started && depth <= 0) break;
    }

    const body = blockLines.join('\n');
    const hasAssertion = ASSERTION_LINE_RE.test(body);
    if (!hasAssertion) {
      const prevLine = i > 0 ? lines[i - 1] : '';
      const waiverMatch = body.match(WAIVER_RE) || prevLine.match(WAIVER_RE);
      if (waiverMatch) {
        waivers.push({
          ruleId: 'empty_ac_test',
          file: relPath,
          line: i + 1,
          reason: waiverMatch[1].trim(),
        });
      } else {
        findings.push({
          ruleId: 'empty_ac_test',
          severity: 'block',
          file: relPath,
          line: i + 1,
          message: `Test case '${jsStart[1]}' carries an AC tag but contains 0 assertions (shell/fake test)`,
          excerpt: line.trim().slice(0, 120),
        });
      }
    }
  }
}

function scanAddedLines(cwd, relPath, addedLines, removedLines, findings, waivers) {
  const testFile = isTestFile(relPath);
  const docFile = DOC_FILE_RE.test(relPath);
  const scopeType = docFile ? 'doc' : testFile ? 'test' : 'source';

  for (let i = 0; i < addedLines.length; i++) {
    const { line, text } = addedLines[i];
    const prevText = i > 0 ? addedLines[i - 1].text : '';
    const waiverMatch = text.match(WAIVER_RE) || prevText.match(WAIVER_RE);

    for (const rule of AUDIT_RULES) {
      if (!rule.scopes.includes(scopeType)) continue;
      if (!rule.regex.test(text)) continue;

      if (waiverMatch) {
        waivers.push({
          ruleId: rule.id,
          file: relPath,
          line,
          reason: waiverMatch[1].trim(),
        });
      } else {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          file: relPath,
          line,
          message: rule.message,
          excerpt: text.trim().slice(0, 120),
        });
      }
    }
  }

  // Detect net assertion deletion inside existing test files
  if (testFile && removedLines.length > 0) {
    const removedAssertions = removedLines.filter((r) => ASSERTION_LINE_RE.test(r.text)).length;
    const addedAssertions = addedLines.filter((a) => ASSERTION_LINE_RE.test(a.text)).length;
    if (removedAssertions > addedAssertions) {
      const hasWaiver = addedLines.some((a) => WAIVER_RE.test(a.text));
      if (!hasWaiver) {
        findings.push({
          ruleId: 'assertion_net_deletion',
          severity: 'block',
          file: relPath,
          line: addedLines[0]?.line || 1,
          message: `Test file removed ${removedAssertions} assertion line(s) while adding only ${addedAssertions} (possible assertion weakening)`,
          excerpt: `removed=${removedAssertions}, added=${addedAssertions}`,
        });
      }
    }
  }

  if (testFile && !docFile) {
    scanEmptyAcTests(cwd, relPath, findings, waivers);
  }
}

export function runDiffAudit(cwd, opts = {}) {
  const config = readJsonIfExists(path.join(cwd, '.sop', 'config.json')) || {};
  const ignorePaths = config.diffAudit?.ignorePaths || ['.sop/'];
  const mainBranches = config.mainBranches || ['main', 'master'];
  const strict = opts.strict ?? config.diffAudit?.strict ?? true;

  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!inside.ok || inside.stdout !== 'true') {
    return {
      ok: true,
      passed: true,
      mode: 'non-git',
      scannedFiles: 0,
      blockCount: 0,
      warnCount: 0,
      findings: [],
      waivers: [],
    };
  }

  let diffArgs;
  let mode;
  const hasHead = runGit(['rev-parse', '--verify', 'HEAD'], cwd).ok;
  if (opts.staged) {
    diffArgs = ['diff', '--cached', '-U0'];
    mode = 'staged';
  } else if (opts.base) {
    diffArgs = ['diff', `${opts.base}`, '-U0'];
    mode = `base:${opts.base}`;
  } else {
    // On feature branches, audit the ENTIRE branch diff since merge-base with main + working tree!
    // This closes the loophole where AI commits cheating code before running `verify`.
    const mbInfo = getBranchMergeBase(cwd, mainBranches);
    if (mbInfo) {
      diffArgs = ['diff', mbInfo.mergeBase, '-U0'];
      mode = `branch-since:${mbInfo.baseBranch}@${mbInfo.mergeBase.slice(0, 8)}`;
    } else if (hasHead) {
      diffArgs = ['diff', 'HEAD', '-U0'];
      mode = 'head-to-worktree';
    } else {
      diffArgs = ['diff', '--cached', '-U0'];
      mode = 'unborn-staged';
    }
  }

  const diffRes = runGit(diffArgs, cwd);
  const fileDiffs = parseUnifiedDiff(diffRes.stdout);

  // Also scan untracked files unless --staged only
  if (!opts.staged) {
    const untracked = runGit(['ls-files', '--others', '--exclude-standard'], cwd);
    if (untracked.ok && untracked.stdout) {
      for (const rel of untracked.stdout.split('\n').filter(Boolean)) {
        if (shouldIgnore(rel, ignorePaths)) continue;
        const full = path.join(cwd, rel);
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
        if (fs.statSync(full).size > 512 * 1024) continue;
        const content = fs.readFileSync(full, 'utf8');
        if (content.includes('\u0000')) continue;
        const lines = content.split(/\r?\n/).map((text, idx) => ({ line: idx + 1, text }));
        fileDiffs.set(rel, { added: lines, removed: [] });
      }
    }
  }

  const findings = [];
  const waivers = [];
  let scannedFiles = 0;

  for (const [relPath, change] of fileDiffs.entries()) {
    if (shouldIgnore(relPath, ignorePaths)) continue;
    scannedFiles++;
    scanAddedLines(cwd, relPath, change.added, change.removed, findings, waivers);
  }

  const blockCount = findings.filter((f) => f.severity === 'block').length;
  const warnCount = findings.filter((f) => f.severity === 'warn').length;
  const passed = blockCount === 0 && (!strict || warnCount === 0);

  return {
    ok: passed,
    passed,
    mode,
    strict,
    scannedFiles,
    blockCount,
    warnCount,
    findings,
    waivers,
  };
}
