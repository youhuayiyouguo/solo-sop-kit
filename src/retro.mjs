import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, readJsonIfExists, readTextIfExists } from './utils.mjs';

const EVENTS_REL = '.sop/metrics/events.jsonl';

export function recordSopEvent(cwd, payload) {
  const sopDir = path.join(cwd, '.sop');
  if (!fs.existsSync(sopDir)) return false;

  const entry = {
    ts: new Date().toISOString(),
    ...payload,
  };
  const filePath = path.join(cwd, EVENTS_REL);
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, JSON.stringify(entry) + '\n', 'utf8');
  return true;
}

function readEvents(cwd, cutoffMs) {
  const filePath = path.join(cwd, EVENTS_REL);
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const events = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      const t = Date.parse(parsed.ts || '');
      if (!cutoffMs || Number.isNaN(t) || t >= cutoffMs) {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed line cleanly
    }
  }
  return events;
}

function readIncidents(cwd) {
  const dir = path.join(cwd, '.sop', 'incidents');
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^INC-\d+\.md$/i.test(f))
    .sort();
  const incidents = [];
  for (const file of files) {
    const text = readTextIfExists(path.join(dir, file)) || '';
    const injected = text.match(/Primary\s+Injected\s+Stage[^`]*`([^`]+)`/i)?.[1] || 'UNKNOWN';
    const escaped = text.match(/Primary\s+Escaped\s+Stage[^`]*`([^`]+)`/i)?.[1] || 'UNKNOWN';
    const createdAt = text.match(/\*\*Created At\*\*:\s*(\S+)/i)?.[1] || null;
    incidents.push({ id: file.replace(/\.md$/i, ''), file: `.sop/incidents/${file}`, injected, escaped, createdAt });
  }
  return incidents;
}

function readArchiveManifests(cwd) {
  const root = path.join(cwd, '.sop', 'archive');
  if (!fs.existsSync(root)) return [];
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
  const manifests = [];
  for (const d of dirs) {
    const m = readJsonIfExists(path.join(root, d.name, 'archive-manifest.json'));
    if (m) manifests.push(m);
  }
  return manifests;
}

function sortedCounts(map) {
  return Array.from(map.entries())
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function mapCheckToTarget(checkKey) {
  const [stage, id = ''] = checkKey.split(':');
  if (stage === 'S0' || id.includes('profile') || id.includes('spec_drift')) {
    return { targetFile: 'src/profiler.mjs & skills/sop-intake/SKILL.md', hint: 'Review S0 risk rules or requirement intake clarity' };
  }
  if (stage === 'S1') {
    return { targetFile: 'skills/sop-intake/SKILL.md', hint: 'Tighten S1 requirement/AC template examples so AI fills all sections cleanly' };
  }
  if (stage === 'S2') {
    return { targetFile: 'skills/sop-architect/SKILL.md & src/gates.mjs', hint: 'Clarify required domain architecture sections in S2 guidance' };
  }
  if (stage === 'S3') {
    return { targetFile: 'skills/sop-architect/SKILL.md & src/tracer.mjs', hint: 'Check V-Model AC matrix formatting guidance or tracer table parser' };
  }
  if (stage === 'S4') {
    return { targetFile: 'skills/sop-build/SKILL.md & src/gates.mjs', hint: 'Reinforce branch isolation, Scope Guard, or failure-first Red proof steps' };
  }
  if (stage === 'S5') {
    return { targetFile: 'skills/sop-verify/SKILL.md & .sop/config.json', hint: 'Verify L1-L3 commands, [AC-xxx.y] tagging discipline, and fresh-verify flow' };
  }
  if (stage === 'S6') {
    return { targetFile: 'skills/sop-ship/SKILL.md', hint: 'Clarify release checklist and clean-worktree handoff steps' };
  }
  return { targetFile: 'src/gates.mjs', hint: 'Inspect gate condition and agent prompt alignment' };
}

function mapEscapeStageToTarget(stage) {
  if (stage === 'S0') {
    return { targetFile: 'src/profile-rules.mjs', action: 'Add missing risk-domain keywords or semantic signals to S0 DOMAIN_RULES' };
  }
  if (stage === 'S1') {
    return { targetFile: 'skills/sop-intake/SKILL.md', action: 'Add explicit boundary/edge-case checklist questions to S1 intake' };
  }
  if (stage === 'S2' || stage === 'S3') {
    return { targetFile: 'skills/sop-architect/SKILL.md', action: 'Require explicit contract/invariant verification in S2/S3 design review' };
  }
  if (stage.startsWith('S5-L3') || stage.includes('L3')) {
    return { targetFile: '.sop/config.json (L3) & skills/sop-verify/SKILL.md', action: 'Strengthen real runtime E2E/smoke tests for user journeys and concurrency' };
  }
  if (stage.startsWith('S5-L2') || stage.includes('L2')) {
    return { targetFile: 'skills/sop-verify/SKILL.md', action: 'Enforce realistic integration & negative-case tests (avoid shallow mocks)' };
  }
  if (stage === 'S5') {
    return { targetFile: '.git/hooks/pre-push & skills/sop-verify/SKILL.md', action: 'Close S5 gate bypass paths; ensure verify runs on every final commit' };
  }
  return { targetFile: 'skills/sop-triage/SKILL.md', action: 'Inspect incident history and lock new regression test into baseline' };
}

export function runRetro(cwd, opts = {}) {
  const days = Number(opts.days || 30);
  const cutoffMs = days > 0 ? Date.now() - days * 24 * 60 * 60 * 1000 : 0;

  const events = readEvents(cwd, cutoffMs);
  const incidents = readIncidents(cwd);
  const archives = readArchiveManifests(cwd);

  const failedCheckCounts = new Map();
  const cheatBlockCounts = new Map();
  const waiverCounts = new Map();
  const stagePassCounts = new Map();
  const stageFailCounts = new Map();
  let forceBypassCount = 0;

  for (const ev of events) {
    if (ev.stage) {
      const targetMap = ev.ok ? stagePassCounts : stageFailCounts;
      targetMap.set(ev.stage, (targetMap.get(ev.stage) || 0) + 1);
    }
    for (const chk of ev.failedChecks || []) {
      failedCheckCounts.set(chk, (failedCheckCounts.get(chk) || 0) + 1);
    }
    for (const ruleId of ev.blockingRules || []) {
      cheatBlockCounts.set(ruleId, (cheatBlockCounts.get(ruleId) || 0) + 1);
    }
    for (const ruleId of ev.waivedRules || []) {
      waiverCounts.set(ruleId, (waiverCounts.get(ruleId) || 0) + 1);
    }
    if (ev.forceBypass) forceBypassCount++;
  }

  // Also include archivedWithForce manifests not already counted via events
  const forcedArchives = archives.filter((m) => m.archivedWithForce).length;
  forceBypassCount = Math.max(forceBypassCount, forcedArchives);

  const injectedCounts = new Map();
  const escapedCounts = new Map();
  for (const inc of incidents) {
    injectedCounts.set(inc.injected, (injectedCounts.get(inc.injected) || 0) + 1);
    escapedCounts.set(inc.escaped, (escapedCounts.get(inc.escaped) || 0) + 1);
  }

  const frictionHotspots = sortedCounts(failedCheckCounts).map((item) => ({
    check: item.key,
    failures: item.count,
    ...mapCheckToTarget(item.key),
  }));

  const waiverHotspots = sortedCounts(waiverCounts).map((item) => ({
    ruleId: item.key,
    waivers: item.count,
    targetFile: 'src/diff-audit.mjs or .sop/config.json',
    hint: item.count >= 2 ? 'High waiver frequency indicates possible false-positive rule friction; tune rule or add ignore path' : 'Monitor waiver frequency',
  }));

  const cheatBlockHotspots = sortedCounts(cheatBlockCounts).map((item) => ({
    ruleId: item.key,
    blockedCount: item.count,
  }));

  const defectEscapeHotspots = sortedCounts(escapedCounts).map((item) => ({
    stage: item.key,
    incidents: item.count,
    ...mapEscapeStageToTarget(item.key),
  }));

  const defectInjectedHotspots = sortedCounts(injectedCounts).map((item) => ({
    stage: item.key,
    incidents: item.count,
  }));

  // Generate prioritized, concrete SOP update recommendations
  const recommendations = [];

  for (const esc of defectEscapeHotspots) {
    recommendations.push({
      priority: 'P0',
      category: 'defect_escape',
      signal: `${esc.incidents} incident(s) escaped stage ${esc.stage}`,
      targetFile: esc.targetFile,
      action: esc.action,
    });
  }

  for (const w of waiverHotspots.filter((x) => x.waivers >= 2)) {
    recommendations.push({
      priority: 'P1',
      category: 'false_positive_waiver',
      signal: `Rule '${w.ruleId}' was waived ${w.waivers} time(s)`,
      targetFile: w.targetFile,
      action: `Tune '${w.ruleId}' regex/scope in src/diff-audit.mjs or add legitimate pattern exceptions`,
    });
  }

  for (const fr of frictionHotspots.filter((x) => x.failures >= 2).slice(0, 3)) {
    recommendations.push({
      priority: 'P1',
      category: 'gate_friction',
      signal: `Check '${fr.check}' failed ${fr.failures} time(s)`,
      targetFile: fr.targetFile,
      action: fr.hint,
    });
  }

  if (forceBypassCount > 0) {
    recommendations.push({
      priority: 'P1',
      category: 'process_bypass',
      signal: `${forceBypassCount} forced archive/bypass event(s) recorded`,
      targetFile: 'src/profiler.mjs & src/profile-rules.mjs',
      action: 'Check if S0 risk escalation is too strict for routine changes and tune thresholds',
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      priority: 'P2',
      category: 'healthy',
      signal: 'No repeated gate friction, waiver noise, or defect escapes detected in this window',
      targetFile: 'none',
      action: 'Keep running normal S0-S7 iterations; re-run `solo-sop retro` after shipping 3-5 features',
    });
  }

  return {
    ok: true,
    windowDays: days,
    summary: {
      totalEvents: events.length,
      archivedIterations: archives.length,
      incidentCount: incidents.length,
      forceBypassCount,
      totalCheatsBlocked: cheatBlockHotspots.reduce((acc, x) => acc + x.blockedCount, 0),
      totalWaivers: waiverHotspots.reduce((acc, x) => acc + x.waivers, 0),
    },
    stageStats: Array.from(new Set([...stagePassCounts.keys(), ...stageFailCounts.keys()]))
      .sort()
      .map((stage) => ({
        stage,
        passes: stagePassCounts.get(stage) || 0,
        fails: stageFailCounts.get(stage) || 0,
      })),
    frictionHotspots,
    waiverHotspots,
    cheatBlockHotspots,
    defectInjectedHotspots,
    defectEscapeHotspots,
    recommendations,
  };
}
