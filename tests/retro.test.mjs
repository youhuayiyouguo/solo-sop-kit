import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { recordSopEvent, runRetro } from '../src/index.mjs';

describe('SOP Self-Telemetry & Retro Diagnostics', () => {
  it('[AC-005.1] aggregates gate friction, waiver false positives, defect escapes, and force bypasses into concrete update recommendations', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-retro-'));
    try {
      fs.mkdirSync(path.join(dir, '.sop', 'incidents'), { recursive: true });

      // Simulate repeated gate friction on S3 and waiver noise on self_mock_under_test
      recordSopEvent(dir, {
        event: 'gate',
        stage: 'S3',
        ok: false,
        failedChecks: ['S3:all_acs_mapped_in_v_matrix'],
      });
      recordSopEvent(dir, {
        event: 'gate',
        stage: 'S3',
        ok: false,
        failedChecks: ['S3:all_acs_mapped_in_v_matrix'],
      });
      recordSopEvent(dir, {
        event: 'verify',
        stage: 'S5',
        ok: true,
        blockingRules: [],
        waivedRules: ['self_mock_under_test'],
      });
      recordSopEvent(dir, {
        event: 'verify',
        stage: 'S5',
        ok: true,
        blockingRules: [],
        waivedRules: ['self_mock_under_test'],
      });
      recordSopEvent(dir, {
        event: 'archive',
        stage: 'S6',
        ok: true,
        forceBypass: true,
      });

      // Add an incident showing S0 escape
      fs.writeFileSync(
        path.join(dir, '.sop', 'incidents', 'INC-001.md'),
        [
          '# INC-001: Leakage',
          '- **Created At**: 2026-12-24T06:00:00.000Z',
          '- **Primary Injected Stage (根因引入节点)**: `S2`',
          '- **Primary Escaped Stage (测试漏检节点)**: `S0`',
        ].join('\n') + '\n',
      );

      const retro = runRetro(dir, { days: 30 });
      assert.equal(retro.ok, true);
      assert.equal(retro.summary.totalEvents, 5);
      assert.equal(retro.summary.incidentCount, 1);
      assert.equal(retro.summary.totalWaivers, 2);
      assert.equal(retro.summary.forceBypassCount, 1);

      assert.equal(retro.frictionHotspots[0].check, 'S3:all_acs_mapped_in_v_matrix');
      assert.equal(retro.frictionHotspots[0].failures, 2);
      assert.equal(retro.waiverHotspots[0].ruleId, 'self_mock_under_test');
      assert.equal(retro.defectEscapeHotspots[0].stage, 'S0');

      const categories = new Set(retro.recommendations.map((r) => r.category));
      assert.ok(categories.has('defect_escape'));
      assert.ok(categories.has('false_positive_waiver'));
      assert.ok(categories.has('gate_friction'));
      assert.ok(categories.has('process_bypass'));
      assert.ok(
        retro.recommendations.some((r) => r.category === 'defect_escape' && r.targetFile.includes('profile-rules.mjs')),
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[AC-005.2] returns healthy baseline recommendation when no friction or escapes exist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-retro-clean-'));
    try {
      fs.mkdirSync(path.join(dir, '.sop'), { recursive: true });
      recordSopEvent(dir, { event: 'verify', stage: 'S5', ok: true, failedChecks: [], blockingRules: [], waivedRules: [] });
      const retro = runRetro(dir);
      assert.equal(retro.ok, true);
      assert.equal(retro.recommendations.length, 1);
      assert.equal(retro.recommendations[0].category, 'healthy');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
