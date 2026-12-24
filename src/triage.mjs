import fs from 'node:fs';
import path from 'node:path';
import { loadAllIterations } from './archive.mjs';
import { DOMAIN_RULES } from './profile-rules.mjs';
import { scanGitCommitLinks, scanTestTagRefs } from './tracer.mjs';
import {
  ensureDir,
  readJsonIfExists,
  runGit,
  writeText,
} from './utils.mjs';

function loadRunSnapshots(cwd) {
  const runsDir = path.join(cwd, '.sop', 'runs');
  if (!fs.existsSync(runsDir)) return [];
  const files = fs
    .readdirSync(runsDir)
    .filter((f) => f.endsWith('.json') && f !== 'red-proof.json')
    .sort()
    .reverse();
  const runs = [];
  for (const f of files.slice(0, 60)) {
    const data = readJsonIfExists(path.join(runsDir, f));
    if (data?.runId) runs.push(data);
  }
  return runs;
}

function getCommitFiles(cwd, sha) {
  const res = runGit(['show', '--name-only', '--format=', sha], cwd);
  if (!res.ok) return [];
  return res.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
}

function getFileHistory(cwd, filePath) {
  const res = runGit(['log', '-n', '15', '--format=%H|%h|%aI|%s', '--', filePath], cwd);
  if (!res.ok || !res.stdout) return [];
  return res.stdout.split('\n').filter(Boolean).map((line) => {
    const [sha, shortSha, date, ...rest] = line.split('|');
    return { sha, shortSha, date, subject: rest.join('|') };
  });
}

function nextIncidentId(cwd) {
  const dir = path.join(cwd, '.sop', 'incidents');
  if (!fs.existsSync(dir)) return 'INC-001';
  const nums = fs
    .readdirSync(dir)
    .map((f) => f.match(/^INC-(\d+)\.md$/))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  const next = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
  return `INC-${String(next).padStart(3, '0')}`;
}

function buildIterationAcRows(iter, acToTests, commits) {
  return iter.acs.map((ac) => {
    const linkedAdrs = iter.adrs.filter((a) => a.linkedReqs.includes(ac.reqId)).map((a) => a.id);
    const linkedTasks = iter.tasks.filter((t) => t.linkedReqs.includes(ac.reqId)).map((t) => t.id);
    const designEntry = iter.acMatrix.find((m) => m.acId === ac.id) || null;
    const testRefs = acToTests.get(ac.id) || [];
    const linkedCommits = commits
      .filter(
        (c) =>
          c.acIds.includes(ac.id) ||
          c.reqIds.includes(ac.reqId) ||
          c.taskIds.some((tid) => linkedTasks.includes(tid)),
      )
      .map((c) => c.shortSha);

    return {
      sourceIteration: iter.id,
      acId: ac.id,
      reqId: ac.reqId,
      description: ac.description,
      adrs: linkedAdrs,
      tasks: linkedTasks,
      plannedLayer: designEntry?.layer || null,
      plannedTarget: designEntry?.target || null,
      testCodeRefs: testRefs,
      commits: linkedCommits,
      status: testRefs.length > 0 ? 'TESTED' : designEntry ? 'PLANNED_ONLY' : 'UNCOVERED',
    };
  });
}

export function runTriage(cwd, opts = {}) {
  const iterations = loadAllIterations(cwd);
  const runs = loadRunSnapshots(cwd);
  const allCommits = scanGitCommitLinks(cwd);
  const acToTests = scanTestTagRefs(cwd);

  // Build unified cross-history AC index (current + all archived iterations)
  const allRows = [];
  const iterById = new Map();
  for (const iter of iterations) {
    iterById.set(iter.id, iter);
    allRows.push(...buildIterationAcRows(iter, acToTests, allCommits));
  }

  let targetAcs = [];
  let targetReqs = [];
  let suspectCommits = [];
  let suspectFiles = [];

  if (opts.ac) {
    targetAcs = allRows.filter((r) => r.acId.toUpperCase() === opts.ac.toUpperCase());
    targetReqs = Array.from(new Set(targetAcs.map((r) => r.reqId)));
  } else if (opts.req) {
    targetAcs = allRows.filter((r) => r.reqId.toUpperCase() === opts.req.toUpperCase());
    targetReqs = [opts.req.toUpperCase()];
  }

  if (opts.commit) {
    const match = allCommits.find((c) => c.sha.startsWith(opts.commit) || c.shortSha === opts.commit);
    if (match) {
      suspectCommits.push(match);
      suspectFiles.push(...getCommitFiles(cwd, match.sha));
      for (const reqId of match.reqIds) {
        if (!targetReqs.includes(reqId)) targetReqs.push(reqId);
      }
      if (targetAcs.length === 0 && targetReqs.length > 0) {
        targetAcs = allRows.filter((r) => targetReqs.includes(r.reqId));
      }
    }
  }

  if (opts.file) {
    suspectFiles.push(opts.file);
    const hist = getFileHistory(cwd, opts.file);
    for (const h of hist) {
      const full = allCommits.find((c) => c.sha === h.sha) || {
        ...h,
        taskIds: h.subject.match(/\bTASK-\d+\b/g) || [],
        reqIds: h.subject.match(/\bREQ-\d+\b/g) || [],
        acIds: h.subject.match(/\bAC-\d+\.\d+\b/g) || [],
      };
      if (!suspectCommits.some((c) => c.sha === full.sha)) suspectCommits.push(full);
    }
    if (targetAcs.length === 0) {
      const relatedReqs = new Set(suspectCommits.flatMap((c) => c.reqIds || []));
      if (relatedReqs.size > 0) {
        targetReqs = Array.from(relatedReqs);
        targetAcs = allRows.filter((r) => relatedReqs.has(r.reqId));
      } else {
        // Fallback: match archived/current iteration allowedFiles
        for (const iter of iterations) {
          if (iter.allowedFiles.includes(opts.file)) {
            targetAcs.push(...buildIterationAcRows(iter, acToTests, allCommits));
          }
        }
        targetReqs = Array.from(new Set(targetAcs.map((a) => a.reqId)));
      }
    }
  }

  if (suspectCommits.length === 0 && (targetAcs.length > 0 || targetReqs.length > 0)) {
    const taskSet = new Set(targetAcs.flatMap((a) => a.tasks));
    const reqSet = new Set(targetReqs);
    const acSet = new Set(targetAcs.map((a) => a.acId));
    suspectCommits = allCommits.filter(
      (c) =>
        c.acIds.some((id) => acSet.has(id)) ||
        c.reqIds.some((id) => reqSet.has(id)) ||
        c.taskIds.some((id) => taskSet.has(id)),
    );
    for (const c of suspectCommits.slice(0, 5)) {
      suspectFiles.push(...getCommitFiles(cwd, c.sha));
    }
  }

  suspectFiles = Array.from(new Set(suspectFiles));
  const matchedIterations = Array.from(new Set(targetAcs.map((a) => a.sourceIteration)));
  const primaryIter =
    (matchedIterations.length > 0 ? iterById.get(matchedIterations[0]) : iterations[0]) || null;
  const profile = primaryIter?.profile || null;

  // Also include archived verifyReport when matching commit snapshots
  const allSnapshots = [...runs];
  for (const iter of iterations) {
    if (iter.verifyReport?.runId && !allSnapshots.some((r) => r.runId === iter.verifyReport.runId)) {
      allSnapshots.push(iter.verifyReport);
    }
  }

  const commitSnapshots = suspectCommits.slice(0, 5).map((c) => {
    // Prefer clean-worktree verification snapshot bound to this commit SHA over dirty experimental runs
    const snap =
      allSnapshots.find((r) => r.git?.head === c.sha && !r.git?.isDirty) ||
      allSnapshots.find((r) => r.git?.head === c.sha) ||
      null;
    return {
      commit: c.shortSha,
      subject: c.subject,
      date: c.date,
      verifiedAtCommit: Boolean(snap),
      verifyPassed: snap ? snap.passed : null,
      runId: snap ? snap.runId : null,
      diffAuditBlocks: snap ? snap.diffAudit?.blockCount : null,
    };
  });

  const injectedHypotheses = [];
  const escapedHypotheses = [];

  if (opts.ac && targetAcs.length === 0) {
    injectedHypotheses.push({
      stage: 'S1',
      confidence: 'high',
      reason: `AC '${opts.ac}' does not exist in current or archived 01-req.md — requirement / acceptance criterion was omitted in S1.`,
    });
    escapedHypotheses.push({
      stage: 'S5-L4',
      confidence: 'high',
      reason: 'Missing acceptance criterion prevented UAT verification.',
    });
  }

  if (opts.symptom) {
    const profileDomains = new Set((profile?.domains || []).map((d) => d.id));
    for (const rule of DOMAIN_RULES) {
      if (rule.patterns.some((p) => p.test(opts.symptom)) && !profileDomains.has(rule.id)) {
        escapedHypotheses.push({
          stage: 'S0',
          confidence: 'high',
          reason: `Symptom involves risk domain '${rule.id}' (${rule.zhLabel}), which was NOT detected in S0 profile.json (${primaryIter?.id || 'current'}).`,
        });
        if (rule.requiresS2) {
          injectedHypotheses.push({
            stage: 'S2',
            confidence: 'medium',
            reason: `High-risk domain '${rule.id}' likely lacked architectural contract/invariants in S2 (02-arch.md).`,
          });
        }
      }
    }
  }

  for (const row of targetAcs) {
    if (row.adrs.length === 0 && profile?.requiredStages?.includes('S2')) {
      injectedHypotheses.push({
        stage: 'S2',
        confidence: 'medium',
        reason: `${row.acId} (${row.reqId} @ ${row.sourceIteration}) has no linked ADR in 02-arch.md.`,
      });
    }
    if (!row.plannedLayer) {
      escapedHypotheses.push({
        stage: 'S3',
        confidence: 'high',
        reason: `${row.acId} was never mapped to a verification layer in 03-design.md.`,
      });
    }
    if (row.testCodeRefs.length === 0) {
      escapedHypotheses.push({
        stage: 'S5-L2',
        confidence: 'high',
        reason: `${row.acId} has 0 linked test cases containing [${row.acId}] in current test files (missing or deleted regression test).`,
      });
    }
  }

  const unverifiedCommit = commitSnapshots.find((s) => !s.verifiedAtCommit || s.verifyPassed === false);
  if (unverifiedCommit) {
    escapedHypotheses.push({
      stage: 'S5',
      confidence: 'high',
      reason: `Suspect commit ${unverifiedCommit.commit} has NO passing verification snapshot bound to its SHA (gate was bypassed or stale).`,
    });
  }

  if (injectedHypotheses.length === 0) {
    injectedHypotheses.push({
      stage: 'S4',
      confidence: 'medium',
      reason: 'Requirements and architecture exist; inspect implementation logic / edge-case handling in suspect commits.',
    });
  }
  if (escapedHypotheses.length === 0) {
    escapedHypotheses.push({
      stage: 'S5-L2/L3',
      confidence: 'medium',
      reason: 'Existing tests passed despite defect; likely missing negative/edge assertion or realistic integration/E2E test.',
    });
  }

  const result = {
    ok: true,
    searchedIterations: iterations.map((i) => i.id),
    matchedIterations,
    query: {
      ac: opts.ac || null,
      req: opts.req || null,
      file: opts.file || null,
      commit: opts.commit || null,
      symptom: opts.symptom || null,
    },
    lineage: {
      reqs: targetReqs,
      acs: targetAcs,
      adrs: Array.from(new Set(targetAcs.flatMap((a) => a.adrs))),
      tasks: Array.from(new Set(targetAcs.flatMap((a) => a.tasks))),
      suspectFiles,
      commitSnapshots,
    },
    diagnosis: {
      primaryInjectedStage: injectedHypotheses[0].stage,
      primaryEscapedStage: escapedHypotheses[0].stage,
      injectedHypotheses,
      escapedHypotheses,
    },
    incidentFile: null,
  };

  if (opts.createIncident) {
    const incId = nextIncidentId(cwd);
    const incDir = path.join(cwd, '.sop', 'incidents');
    ensureDir(incDir);
    const incPath = path.join(incDir, `${incId}.md`);
    const md = `# ${incId}: Root-Cause & Phase Containment Report

- **Created At**: ${new Date().toISOString()}
- **Matched Iteration(s)**: ${matchedIterations.join(', ') || 'none'}
- **Symptom**: ${opts.symptom || '<Describe observed failure vs expected behavior>'}
- **Primary Injected Stage (根因引入节点)**: \`${result.diagnosis.primaryInjectedStage}\`
- **Primary Escaped Stage (测试漏检节点)**: \`${result.diagnosis.primaryEscapedStage}\`

## 1. Reconstructed Traceability Chain
- **REQ**: ${targetReqs.join(', ') || 'None found'}
- **AC**: ${targetAcs.map((a) => `${a.acId} (${a.status} @ ${a.sourceIteration})`).join(', ') || opts.ac || 'None found'}
- **ADR**: ${result.lineage.adrs.join(', ') || 'None'}
- **TASK**: ${result.lineage.tasks.join(', ') || 'None'}
- **Suspect Commits**:
${commitSnapshots.map((c) => `  - \`${c.commit}\` ${c.subject} (verified=${c.verifiedAtCommit}, passed=${c.verifyPassed})`).join('\n') || '  - None matched'}
- **Suspect Files**:
${suspectFiles.map((f) => `  - \`${f}\``).join('\n') || '  - None matched'}

## 2. Diagnostic Hypotheses
### Injected Stage Candidates
${injectedHypotheses.map((h) => `- **${h.stage}** (${h.confidence}): ${h.reason}`).join('\n')}

### Escaped Stage Candidates
${escapedHypotheses.map((h) => `- **${h.stage}** (${h.confidence}): ${h.reason}`).join('\n')}

## 3. Dual-Fix Closure Checklist (Both Required!)
- [ ] **Fix 1 (Injected Stage \`${result.diagnosis.primaryInjectedStage}\`)**: Update spec / ADR / code / deploy config to eliminate root cause.
- [ ] **Fix 2 (Escaped Stage \`${result.diagnosis.primaryEscapedStage}\`)**: Run \`solo-sop record-red --cmd "<repro test>"\` to prove failure first, then lock the test into the permanent regression suite (and update S0 rules if missed).
- [ ] Re-run \`solo-sop verify\` and verify 100% pass bound to new HEAD SHA.
`;
    writeText(incPath, md);
    result.incidentFile = path.relative(cwd, incPath);
  }

  return result;
}
