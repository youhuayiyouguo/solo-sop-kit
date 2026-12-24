import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listKitSkills } from './installer.mjs';
import { readJsonIfExists, readTextIfExists, runGit, runShell } from './utils.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validateSkillMd(skillName) {
  const filePath = path.join(KIT_ROOT, 'skills', skillName, 'SKILL.md');
  const content = readTextIfExists(filePath);
  if (!content) return { skill: skillName, ok: false, error: 'Missing SKILL.md' };
  const fm = content.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return { skill: skillName, ok: false, error: 'Missing YAML frontmatter' };
  const hasName = /^name:\s*\S+/m.test(fm[1]);
  const hasDesc = /^description:\s*\S+/m.test(fm[1]);
  if (!hasName || !hasDesc) {
    return { skill: skillName, ok: false, error: 'Frontmatter must declare name and description' };
  }
  return { skill: skillName, ok: true, bytes: Buffer.byteLength(content, 'utf8') };
}

export function runDoctor(cwd = process.cwd(), home = os.homedir()) {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const gitRes = runGit(['--version'], cwd);
  const skills = listKitSkills();
  const skillChecks = skills.map(validateSkillMd);

  const agyPlugin = readJsonIfExists(path.join(KIT_ROOT, 'plugin.json'));
  const claudePlugin = readJsonIfExists(path.join(KIT_ROOT, '.claude-plugin', 'plugin.json'));

  const whichCmd = process.platform === 'win32' ? 'where solo-sop' : 'command -v solo-sop';
  const whichCli = runShell(whichCmd, cwd);
  const cliOnPath = whichCli.exitCode === 0 ? whichCli.stdout.split(/\r?\n/)[0].trim() : null;

  const hostDetection = [
    { host: 'antigravity', path: path.join(home, '.gemini', 'config'), detected: fs.existsSync(path.join(home, '.gemini', 'config')) },
    { host: 'claude', path: path.join(home, '.claude'), detected: fs.existsSync(path.join(home, '.claude')) },
    { host: 'cursor', path: path.join(home, '.cursor'), detected: fs.existsSync(path.join(home, '.cursor')) },
    { host: 'codex', path: path.join(home, '.codex'), detected: fs.existsSync(path.join(home, '.codex')) },
    { host: 'copilot', path: path.join(home, '.copilot'), detected: fs.existsSync(path.join(home, '.copilot')) },
  ];

  const hasClaudeDir = fs.existsSync(path.join(KIT_ROOT, '.claude-plugin'));
  const allSkillsOk = skillChecks.length >= 6 && skillChecks.every((s) => s.ok);
  const manifestsOk = Boolean(agyPlugin?.name) && (!hasClaudeDir || Boolean(claudePlugin?.name));
  const ok = nodeMajor >= 18 && gitRes.ok && allSkillsOk && manifestsOk;

  return {
    ok,
    nodeVersion: process.version,
    gitVersion: gitRes.ok ? gitRes.stdout : null,
    kitRoot: KIT_ROOT,
    cliOnPath,
    cliPathHint: cliOnPath
      ? null
      : 'Run `npx --yes github:youhuayiyouguo/solo-sop-kit install --target auto --scope global --link-bin` (or `node ./bin/solo-sop.mjs install --target auto --scope global --link-bin`) to install the global `solo-sop` CLI.',
    skillsCount: skillChecks.length,
    skillChecks,
    manifests: {
      antigravity: Boolean(agyPlugin?.name),
      claudeCode: Boolean(claudePlugin?.name),
    },
    detectedHosts: hostDetection,
  };
}
