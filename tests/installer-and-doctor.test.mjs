import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { installKit, listKitSkills, runDoctor } from '../src/index.mjs';

describe('Doctor & Multi-Host Installer', () => {
  it('[AC-003.1] doctor validates all 6 SKILL.md files and both Antigravity & Claude Code manifests', () => {
    const report = runDoctor();
    assert.equal(report.ok, true);
    assert.equal(report.skillsCount, 6);
    assert.equal(report.manifests.antigravity, true);
    assert.equal(report.manifests.claudeCode, true);
    for (const s of report.skillChecks) {
      assert.equal(s.ok, true, `Skill ${s.skill} failed validation: ${s.error}`);
    }
  });

  it('[AC-003.2] installs cleanly across all 6 hosts (Antigravity plugin + Claude/Cursor/Codex/Copilot/Agents skills)', () => {
    const tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-install-cwd-'));
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-install-home-'));
    try {
      // Dry-run must not write files
      const dry = installKit({ cwd: tmpCwd, home: tmpHome, target: 'all', scope: 'project', dryRun: true });
      assert.equal(dry.ok, true);
      assert.equal(dry.results.length, 6);
      assert.equal(fs.existsSync(path.join(tmpCwd, '.agents')), false);

      // Actual project-scope install for all targets + executable CLI shim
      const tmpBin = path.join(tmpHome, 'bin');
      const real = installKit({ cwd: tmpCwd, home: tmpHome, target: 'all', scope: 'project', linkBin: tmpBin, dryRun: false });
      assert.equal(real.ok, true);
      const expectedSkills = listKitSkills();
      assert.equal(expectedSkills.length, 6);

      // Antigravity plugin bundle check (self-contained with bundled bin/ and src/)
      const agyDir = path.join(tmpCwd, '.agents', 'plugins', 'solo-sop');
      assert.ok(fs.existsSync(path.join(agyDir, 'plugin.json')));
      assert.ok(fs.existsSync(path.join(agyDir, 'rules', 'AGENTS.md')));
      assert.ok(fs.existsSync(path.join(agyDir, 'assets', 'logo.svg')));
      assert.ok(fs.existsSync(path.join(agyDir, 'bin', 'solo-sop.mjs')));
      assert.ok(fs.existsSync(path.join(agyDir, 'src', 'index.mjs')));
      for (const s of expectedSkills) {
        assert.ok(fs.existsSync(path.join(agyDir, 'skills', s, 'SKILL.md')));
      }

      // Executable CLI shim actually runs doctor from anywhere & Windows .cmd shim exists
      assert.ok(real.binShim && fs.existsSync(real.binShim.binPath));
      assert.ok(fs.existsSync(real.binShim.winCmdPath));
      assert.ok(fs.existsSync(path.join(tmpHome, '.solo-sop', 'runtime', 'bin', 'solo-sop.mjs')));
      const shimRun = spawnSync(real.binShim.binPath, ['doctor', '--json'], { cwd: tmpCwd, encoding: 'utf8' });
      assert.equal(shimRun.status, 0);
      assert.equal(JSON.parse(shimRun.stdout).ok, true);

      // Bundled Antigravity CLI also executes standalone
      const bundledRun = spawnSync(process.execPath, [path.join(agyDir, 'bin', 'solo-sop.mjs'), 'doctor', '--json'], {
        cwd: tmpCwd,
        encoding: 'utf8',
      });
      assert.equal(bundledRun.status, 0);
      assert.equal(JSON.parse(bundledRun.stdout).ok, true);

      // Cross-tool skills directories check
      const skillDirs = [
        path.join(tmpCwd, '.claude', 'skills'),
        path.join(tmpCwd, '.cursor', 'skills'),
        path.join(tmpCwd, '.codex', 'skills'),
        path.join(tmpCwd, '.github', 'skills'),
        path.join(tmpCwd, '.agents', 'skills'),
      ];
      for (const base of skillDirs) {
        for (const s of expectedSkills) {
          assert.ok(fs.existsSync(path.join(base, s, 'SKILL.md')), `Missing ${s}/SKILL.md in ${base}`);
        }
      }
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('[AC-003.3] survives npx temp cache deletion via permanent ~/.solo-sop/runtime and supports --target auto', () => {
    const tmpNpx = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-fake-npx-'));
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-fake-home-'));
    const tmpBin = path.join(tmpHome, 'bin');
    try {
      // Simulate a remote user who has Claude Code + Codex installed (but not Cursor)
      fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
      fs.mkdirSync(path.join(tmpHome, '.codex'), { recursive: true });

      const realKitRoot = runDoctor().kitRoot;
      for (const entry of ['bin', 'src', 'skills', 'rules', 'assets', 'plugin.json', '.claude-plugin', 'package.json', 'README.md', 'LICENSE']) {
        fs.cpSync(path.join(realKitRoot, entry), path.join(tmpNpx, entry), { recursive: true });
      }

      // Run install --target auto --scope global --link-bin FROM inside the temp npx folder
      const inst = spawnSync(
        process.execPath,
        [path.join(tmpNpx, 'bin', 'solo-sop.mjs'), 'install', '--target', 'auto', '--scope', 'global', '--link-bin', tmpBin, '--json'],
        {
          cwd: tmpHome,
          env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
          encoding: 'utf8',
        },
      );
      assert.equal(inst.status, 0, inst.stderr);
      const parsed = JSON.parse(inst.stdout);
      const targetIds = parsed.results.map((r) => r.target);
      assert.ok(targetIds.includes('claude'));
      assert.ok(targetIds.includes('codex'));
      assert.ok(targetIds.includes('agents'));
      assert.equal(targetIds.includes('cursor'), false);

      // Verify Windows .cmd shim points to permanent runtime, NOT tmpNpx
      const cmdContent = fs.readFileSync(path.join(tmpBin, 'solo-sop.cmd'), 'utf8');
      assert.ok(cmdContent.includes('.solo-sop'));
      assert.equal(cmdContent.includes(tmpNpx), false);

      // NOW COMPLETELY DELETE tmpNpx (simulating npm cleaning _npx cache!)
      fs.rmSync(tmpNpx, { recursive: true, force: true });
      assert.equal(fs.existsSync(tmpNpx), false);

      // The installed solo-sop command MUST STILL WORK cleanly!
      const afterDelete = spawnSync(path.join(tmpBin, 'solo-sop'), ['doctor', '--json'], {
        cwd: tmpHome,
        env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
        encoding: 'utf8',
      });
      assert.equal(afterDelete.status, 0, afterDelete.stderr);
      assert.equal(JSON.parse(afterDelete.stdout).ok, true);
    } finally {
      fs.rmSync(tmpNpx, { recursive: true, force: true });
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});
