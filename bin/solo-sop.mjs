#!/usr/bin/env node
import {
  archiveIteration,
  buildTraceabilityMatrix,
  checkGate,
  checkRegressionBaseline,
  initProject,
  installKit,
  lockRegressionBaseline,
  recordRedProof,
  recordSopEvent,
  runDiffAudit,
  runDoctor,
  runProfile,
  runRetro,
  runTriage,
  runVerify,
} from '../src/index.mjs';
import { parseArgs } from '../src/utils.mjs';

const HELP = `SoloSOP CLI (solo-sop) — Adaptive S0-S7 V-Model SDLC & Verification Gate

Usage:
  solo-sop <command> [options]

Commands:
  init        Initialize .sop/ workspace, AGENTS.md protocol, and optional git pre-push hook
              Options: --stack auto|node|python|go|generic  --hooks  --force
  profile     Analyze a requirements doc (S0, negation-aware) and generate adaptive stages & templates
              Options: --from <file.md> | --text "<text>"  --change-type <type>
                       --extra-domains <d1,d2>  --risk-level <lvl>  --no-write
  gate        Run deterministic Exit Gate for a lifecycle stage (incl. S4 Scope Guard & S5 Baseline)
              Options: --stage <S1|S2|S3|S4|S5|S6|all>
  record-red  Execute a reproduction test and assert it FAILS (Failure-First Proof)
              Options: --cmd "<test command>"  --id <BUG-001>
  verify      Run L1-L3 commands + branch-wide diff-audit + traceability + regression baseline
              Options: --levels L1,L2,L3  --strict  --base <git-ref>
  diff-audit  Run Anti-AI-Cheating scanner across feature branch (merge-base) + working tree
              Options: --base <git-ref>  --staged  --strict
  trace       Build V-Model Traceability Matrix (REQ -> AC -> ADR -> TASK -> Commit -> Test)
  archive     Lock verified ACs into regression baseline and archive .sop/current/ -> .sop/archive/
              Options: --slug <name>  --keep-current  --force
  baseline    Manage historical regression baseline lock (.sop/regression-baseline.json)
              Subcommands: baseline lock | baseline check
  triage      Cross-history S7 forensic triage (searches .sop/current + .sop/archive/*)
              Options: --ac <AC-001.1>  --req <REQ-001>  --file <path>  --commit <sha>
                       --symptom "<text>"  --create-incident
  retro       SOP self-diagnostic retrospective (analyzes events.jsonl, waivers, and incidents)
              Options: --days <N> (default: 30)
  install     Install skills / self-contained plugins to AI coding tools + permanent CLI shim
              Options: --target auto|all|antigravity,claude,cursor,codex,copilot,agents
                       --scope project|global  --link-bin [dir]  --dry-run
  doctor      Verify kit integrity, manifests, skills, PATH availability, and detect local AI hosts

Global Options:
  --cwd <dir>  Target repository directory (default: current working directory)
  --json       Output machine-readable JSON
  --help       Show this help message
`;

function printResult(command, data, asJson) {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  switch (command) {
    case 'init': {
      console.log(`[solo-sop] Initialized (stack=${data.stack})`);
      if (data.created.length) console.log(`  Created: ${data.created.join(', ')}`);
      if (data.skipped.length) console.log(`  Skipped: ${data.skipped.join(', ')}`);
      break;
    }
    case 'profile': {
      const p = data.profile;
      console.log(`[solo-sop] S0 Profile Generated`);
      console.log(`  Change Type : ${p.changeType}`);
      console.log(`  Risk Level  : ${p.riskLevel} (score=${p.riskScore})`);
      console.log(`  Domains     : ${p.domains.map((d) => `${d.id}(${d.zhLabel},${d.source})`).join(', ') || 'general'}`);
      if (p.ignoredNegations?.length) {
        console.log(`  Excluded    : ${p.ignoredNegations.length} out-of-scope / negation clause(s) ignored`);
      }
      console.log(`  Stages      : ${p.requiredStages.join(' -> ')}`);
      console.log(`  Verify Lvl  : ${p.requiredVerificationLevels.join(', ')}`);
      console.log(`  Checks      : ${p.mandatoryChecks.join(', ')}`);
      if (data.written.length) console.log(`  Written     : ${data.written.join(', ')}`);
      break;
    }
    case 'gate': {
      console.log(`[solo-sop] Gate [${data.stage}] -> ${data.passed ? 'PASS' : 'FAIL'} (${data.passedCount}/${data.checks.length})`);
      for (const c of data.checks) {
        console.log(`  ${c.passed ? '✓' : '✗'} [${c.stage}] ${c.id}: ${c.detail}`);
      }
      break;
    }
    case 'record-red': {
      console.log(`[solo-sop] ${data.ok ? '✓' : '✗'} ${data.message}`);
      break;
    }
    case 'verify': {
      const r = data.report;
      console.log(`[solo-sop] Verify Run ${r.runId} -> ${r.passed ? 'PASS' : 'FAIL'}`);
      console.log(`  Git         : branch=${r.git.branch} HEAD=${r.git.shortHead} fp=${r.git.worktreeFingerprint}`);
      for (const c of r.commandResults) {
        console.log(`  ${c.passed ? '✓' : '✗'} [${c.level}] ${c.command} (exit=${c.exitCode}, ${c.durationMs}ms)`);
      }
      if (r.missingLevelCommands.length) {
        console.log(`  ✗ Missing configured commands for required levels: ${r.missingLevelCommands.join(', ')}`);
      }
      console.log(`  ${r.diffAudit.passed ? '✓' : '✗'} [DiffAudit ${r.diffAudit.mode}] blocks=${r.diffAudit.blockCount}, warns=${r.diffAudit.warnCount}`);
      console.log(`  ${r.traceability.passed ? '✓' : '✗'} [Trace] AC test coverage=${r.traceability.summary.acTestCodeCoveragePct}% (${r.traceability.summary.acCount} ACs)`);
      console.log(`  ${r.regressionBaseline.passed ? '✓' : '✗'} [Baseline] intact=${r.regressionBaseline.intactCount}/${r.regressionBaseline.lockedCount}`);
      console.log(`  Report      : ${data.latestPath}`);
      break;
    }
    case 'diff-audit': {
      console.log(`[solo-sop] Diff Audit (${data.mode}) -> ${data.passed ? 'PASS' : 'FAIL'} (scanned=${data.scannedFiles}, blocks=${data.blockCount}, warns=${data.warnCount})`);
      for (const f of data.findings) {
        console.log(`  ✗ [${f.severity.toUpperCase()}] ${f.file}:${f.line} (${f.ruleId}) — ${f.message}`);
      }
      for (const w of data.waivers) {
        console.log(`  ! [WAIVED] ${w.file}:${w.line} (${w.ruleId}) — ${w.reason}`);
      }
      break;
    }
    case 'trace': {
      const s = data.summary;
      console.log(`[solo-sop] V-Model Traceability Matrix (freshReport=${data.reportIsFresh})`);
      console.log(`  REQs=${s.reqCount}  ACs=${s.acCount}  ADRs=${s.adrCount}  TASKs=${s.taskCount}`);
      console.log(`  Design Coverage=${s.acDesignCoveragePct}%  Test Code Coverage=${s.acTestCodeCoveragePct}%`);
      for (const row of data.rows) {
        console.log(`  - ${row.acId} [${row.status}] REQ=${row.reqId} ADR=${row.adrs.join(',') || '-'} TASK=${row.tasks.join(',') || '-'} Layer=${row.plannedLayer || '-'} Tests=${row.testCodeRefs.length} Commits=${row.commits.join(',') || '-'}`);
      }
      break;
    }
    case 'archive': {
      console.log(`[solo-sop] Archived iteration -> ${data.archivePath}`);
      console.log(`  Files Archived  : ${data.archivedFiles.length} (clearedCurrent=${data.clearedCurrent})`);
      console.log(`  Baseline Locked : ${data.baselineLockedCount} total AC(s) (+${data.newlyLockedAcs.length} new)`);
      break;
    }
    case 'baseline': {
      if (data.baselinePath) {
        console.log(`[solo-sop] Regression Baseline Locked -> ${data.totalLocked} AC(s) (+${data.newlyLocked.length} new)`);
      } else {
        console.log(`[solo-sop] Regression Baseline Check -> ${data.passed ? 'PASS' : 'FAIL'} (${data.intactCount}/${data.lockedCount} intact)`);
        for (const m of data.missingAcs) {
          console.log(`  ✗ Missing ${m.acId} (from ${m.iteration}, expected in ${m.expectedFiles.join(', ')})`);
        }
      }
      break;
    }
    case 'triage': {
      console.log(`[solo-sop] S7 Cross-History Root-Cause & Phase Containment Triage`);
      console.log(`  Searched Iterations                   : ${data.searchedIterations.join(', ') || 'none'}`);
      console.log(`  Matched Iteration(s)                  : ${data.matchedIterations.join(', ') || 'none'}`);
      console.log(`  Primary Injected Stage (根因引入节点) : ${data.diagnosis.primaryInjectedStage}`);
      console.log(`  Primary Escaped Stage  (测试漏检节点) : ${data.diagnosis.primaryEscapedStage}`);
      console.log(`  Lineage: REQ=${data.lineage.reqs.join(',') || '-'} ADR=${data.lineage.adrs.join(',') || '-'} TASK=${data.lineage.tasks.join(',') || '-'}`);
      for (const h of data.diagnosis.injectedHypotheses) {
        console.log(`  [Injected ${h.stage}/${h.confidence}] ${h.reason}`);
      }
      for (const h of data.diagnosis.escapedHypotheses) {
        console.log(`  [Escaped  ${h.stage}/${h.confidence}] ${h.reason}`);
      }
      if (data.incidentFile) {
        console.log(`  Incident Report Created: ${data.incidentFile}`);
      }
      break;
    }
    case 'retro': {
      const s = data.summary;
      console.log(`[solo-sop] SOP Self-Retrospective (last ${data.windowDays} days)`);
      console.log(`  Events=${s.totalEvents}  Archived=${s.archivedIterations}  Incidents=${s.incidentCount}  CheatsBlocked=${s.totalCheatsBlocked}  Waivers=${s.totalWaivers}  ForceBypass=${s.forceBypassCount}`);
      if (data.frictionHotspots.length) {
        console.log(`  Friction Hotspots (门禁卡点):`);
        for (const f of data.frictionHotspots.slice(0, 5)) {
          console.log(`    - ${f.check}: ${f.failures}x -> ${f.targetFile}`);
        }
      }
      if (data.waiverHotspots.length) {
        console.log(`  Waiver Hotspots (规则误报/豁免):`);
        for (const w of data.waiverHotspots.slice(0, 5)) {
          console.log(`    - ${w.ruleId}: waived ${w.waivers}x -> ${w.targetFile}`);
        }
      }
      if (data.defectEscapeHotspots.length) {
        console.log(`  Defect Escape Hotspots (故障漏检节点):`);
        for (const d of data.defectEscapeHotspots) {
          console.log(`    - ${d.stage}: ${d.incidents} incident(s) -> ${d.targetFile}`);
        }
      }
      console.log(`  Actionable SOP Update Recommendations:`);
      for (const rec of data.recommendations) {
        console.log(`    [${rec.priority}] ${rec.signal} -> Update ${rec.targetFile}: ${rec.action}`);
      }
      break;
    }
    case 'install': {
      console.log(`[solo-sop] Multi-Host Install (${data.skillCount} skills)`);
      for (const r of data.results) {
        console.log(`  ✓ ${r.target} (${r.scope}, ${r.mode})${r.dryRun ? ' [DRY-RUN]' : ''} -> ${r.destination}`);
      }
      if (data.binShim) {
        console.log(`  ✓ Permanent Runtime${data.binShim.dryRun ? ' [DRY-RUN]' : ''} -> ${data.binShim.runtimeDir}`);
        console.log(`  ✓ CLI shim${data.binShim.dryRun ? ' [DRY-RUN]' : ''} -> ${data.binShim.binPath} (+ .cmd) (inPATH=${data.binShim.inPath})`);
        if (data.binShim.pathHint) console.log(`    Tip: ${data.binShim.pathHint}`);
      }
      break;
    }
    case 'doctor': {
      console.log(`[solo-sop] Doctor -> ${data.ok ? 'HEALTHY' : 'ISSUES FOUND'}`);
      console.log(`  Node=${data.nodeVersion}  Git=${data.gitVersion || 'MISSING'}`);
      console.log(`  Skills=${data.skillsCount} (${data.skillChecks.filter((s) => s.ok).length}/${data.skillsCount} valid)`);
      console.log(`  Manifests: antigravity=${data.manifests.antigravity}, claudeCode=${data.manifests.claudeCode}`);
      console.log(`  CLI on PATH: ${data.cliOnPath || 'not linked yet'}`);
      if (data.cliPathHint) console.log(`  Tip: ${data.cliPathHint}`);
      console.log(`  Detected Hosts: ${data.detectedHosts.filter((h) => h.detected).map((h) => h.host).join(', ') || 'none'}`);
      break;
    }
    default:
      console.log(JSON.stringify(data, null, 2));
  }
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];

  if (!cmd || flags.help || flags.h || cmd === 'help') {
    console.log(HELP);
    process.exit(0);
  }

  const cwd = flags.cwd ? String(flags.cwd) : process.cwd();
  const asJson = Boolean(flags.json);

  try {
    let result;
    switch (cmd) {
      case 'init':
        result = initProject(cwd, {
          stack: flags.stack,
          hooks: Boolean(flags.hooks),
          force: Boolean(flags.force),
        });
        break;
      case 'profile':
        result = runProfile(cwd, {
          from: flags.from,
          text: flags.text,
          changeType: flags['change-type'],
          riskLevel: flags['risk-level'],
          extraDomains: flags['extra-domains'],
          write: !flags['no-write'],
          scaffold: !flags['no-scaffold'],
        });
        recordSopEvent(cwd, {
          event: 'profile',
          stage: 'S0',
          ok: true,
          meta: {
            changeType: result.profile.changeType,
            riskLevel: result.profile.riskLevel,
            domains: result.profile.domains.map((d) => d.id),
          },
        });
        break;
      case 'gate':
        result = checkGate(cwd, String(flags.stage || 'all'));
        recordSopEvent(cwd, {
          event: 'gate',
          stage: String(flags.stage || 'all').toUpperCase(),
          ok: result.passed,
          failedChecks: result.checks.filter((c) => !c.passed).map((c) => `${c.stage}:${c.id}`),
        });
        break;
      case 'record-red':
        result = recordRedProof(cwd, { cmd: flags.cmd, id: flags.id });
        recordSopEvent(cwd, {
          event: 'record-red',
          stage: 'S4',
          ok: result.ok,
          failedChecks: result.ok ? [] : ['S4:record_red_not_failing'],
        });
        break;
      case 'verify':
        result = runVerify(cwd, {
          levels: flags.levels,
          strict: Boolean(flags.strict),
          base: flags.base,
          staged: Boolean(flags.staged),
        });
        recordSopEvent(cwd, {
          event: 'verify',
          stage: 'S5',
          ok: result.ok,
          failedChecks: [
            ...result.report.commandResults.filter((c) => !c.passed).map((c) => `S5:${c.level}_cmd_failed`),
            ...(!result.report.diffAudit.passed ? ['S5:diff_audit_failed'] : []),
            ...(!result.report.traceability.passed ? ['S5:ac_traceability_incomplete'] : []),
            ...(!result.report.regressionBaseline.passed ? ['S5:regression_baseline_breach'] : []),
          ],
          blockingRules: result.report.diffAudit.findings
            .filter((f) => f.severity === 'block')
            .map((f) => f.ruleId),
          waivedRules: result.report.diffAudit.waivers.map((w) => w.ruleId),
        });
        break;
      case 'diff-audit':
        result = runDiffAudit(cwd, {
          base: flags.base,
          staged: Boolean(flags.staged),
          strict: flags.strict === undefined ? undefined : Boolean(flags.strict),
        });
        recordSopEvent(cwd, {
          event: 'diff-audit',
          stage: 'S5',
          ok: result.passed,
          blockingRules: result.findings.filter((f) => f.severity === 'block').map((f) => f.ruleId),
          waivedRules: result.waivers.map((w) => w.ruleId),
        });
        break;
      case 'trace':
        result = buildTraceabilityMatrix(cwd);
        break;
      case 'archive':
        result = archiveIteration(cwd, {
          slug: flags.slug,
          keepCurrent: Boolean(flags['keep-current']),
          force: Boolean(flags.force),
        });
        recordSopEvent(cwd, {
          event: 'archive',
          stage: 'S6',
          ok: result.ok,
          forceBypass: Boolean(flags.force),
        });
        break;
      case 'baseline': {
        const sub = positionals[1] || 'check';
        if (sub === 'lock') {
          result = lockRegressionBaseline(cwd, { iteration: flags.iteration });
        } else if (sub === 'check') {
          result = checkRegressionBaseline(cwd);
        } else {
          throw new Error(`Unknown baseline subcommand '${sub}'. Use 'baseline lock' or 'baseline check'.`);
        }
        break;
      }
      case 'triage':
        result = runTriage(cwd, {
          ac: flags.ac,
          req: flags.req,
          file: flags.file,
          commit: flags.commit,
          symptom: flags.symptom,
          createIncident: Boolean(flags['create-incident']),
        });
        recordSopEvent(cwd, {
          event: 'triage',
          stage: 'S7',
          ok: true,
          meta: {
            injected: result.diagnosis.primaryInjectedStage,
            escaped: result.diagnosis.primaryEscapedStage,
          },
        });
        break;
      case 'retro':
        result = runRetro(cwd, { days: flags.days ? Number(flags.days) : 30 });
        break;
      case 'install':
        result = installKit({
          cwd,
          target: flags.target,
          scope: flags.scope,
          linkBin: flags['link-bin'],
          dryRun: Boolean(flags['dry-run']),
        });
        break;
      case 'doctor':
        result = runDoctor(cwd);
        break;
      default:
        console.error(`[solo-sop] Unknown command: ${cmd}\nRun \`solo-sop --help\` for usage.`);
        process.exit(2);
    }

    printResult(cmd, result, asJson);
    const ok = result.ok !== undefined ? result.ok : true;
    process.exit(ok ? 0 : 1);
  } catch (err) {
    if (asJson) {
      console.error(JSON.stringify({ ok: false, error: err.message }));
    } else {
      console.error(`[solo-sop] Error: ${err.message}`);
    }
    process.exit(2);
  }
}

main();
