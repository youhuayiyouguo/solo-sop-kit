import fs from 'node:fs';
import path from 'node:path';
import {
  CHANGE_TYPE_RULES,
  DOMAIN_RULES,
  STAGE_CATALOG,
  maxRisk,
} from './profile-rules.mjs';
import { readTextIfExists, sha256, writeJson, writeText } from './utils.mjs';

const OUT_OF_SCOPE_HEADING_RE =
  /^(#{1,6})\s+.*(?:out\s+of\s+scope|non[- ]?goals?|excluded|exclusions|非目标|本次不做|不做范围|不包含|排除项|暂不实现)/i;

const NEGATIVE_CLAUSE_PATTERNS = [
  /(?:本次)?(?:不做|不涉及|不包含|不包括|暂不支持|暂不实现|无需|不修改|不改动|不考虑)[^。；;\n,，]*/g,
  /\b(?:not\s+in\s+scope|out\s+of\s+scope|do\s+not\s+(?:implement|modify|change|touch)|does\s+not\s+(?:include|involve|require)|excluding|without\s+(?:modifying|changing|touching)|no\s+changes?\s+to)[^.;\n,]*/gi,
];

/**
 * Strip Out-of-Scope sections and explicit negation clauses before keyword profiling
 * so sentences like "本次不做支付功能，也不改数据库表结构" never trigger false positives.
 */
export function stripExcludedContent(text) {
  const lines = (text || '').split(/\r?\n/);
  const keptLines = [];
  const ignoredNegations = [];
  let skipHeadingLevel = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const headingMatch = raw.match(/^(#{1,6})\s+/);

    if (skipHeadingLevel !== null) {
      if (headingMatch && headingMatch[1].length <= skipHeadingLevel) {
        skipHeadingLevel = null;
      } else {
        if (raw.trim()) {
          ignoredNegations.push({ line: i + 1, reason: 'out_of_scope_section', excerpt: raw.trim().slice(0, 100) });
        }
        keptLines.push('');
        continue;
      }
    }

    const oosHeading = raw.match(OUT_OF_SCOPE_HEADING_RE);
    if (oosHeading) {
      skipHeadingLevel = oosHeading[1].length;
      ignoredNegations.push({ line: i + 1, reason: 'out_of_scope_heading', excerpt: raw.trim().slice(0, 100) });
      keptLines.push('');
      continue;
    }

    let cleaned = raw;
    for (const pat of NEGATIVE_CLAUSE_PATTERNS) {
      cleaned = cleaned.replace(pat, (matched) => {
        ignoredNegations.push({ line: i + 1, reason: 'negation_clause', excerpt: matched.trim().slice(0, 100) });
        return '';
      });
    }
    keptLines.push(cleaned);
  }

  return {
    cleanedText: keptLines.join('\n'),
    ignoredNegations,
  };
}

function extractEvidence(text, patterns) {
  const lines = text.split(/\r?\n/);
  const matches = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line) continue;
    for (const pat of patterns) {
      const m = line.match(pat);
      if (m) {
        matches.push({
          line: idx + 1,
          keyword: m[0],
          excerpt: line.slice(0, 120),
        });
        break;
      }
    }
    if (matches.length >= 3) break;
  }
  return matches;
}

function detectChangeType(text, overrideType) {
  if (overrideType) return overrideType;
  for (const rule of CHANGE_TYPE_RULES) {
    for (const pat of rule.patterns) {
      if (pat.test(text)) return rule.type;
    }
  }
  return 'new_feature';
}

export function analyzeRequirements(reqText, opts = {}) {
  const normalized = (reqText || '').trim();
  const { cleanedText, ignoredNegations } = stripExcludedContent(normalized);
  const changeType = detectChangeType(cleanedText, opts.changeType);

  const extraDomainIds = new Set(
    (Array.isArray(opts.extraDomains)
      ? opts.extraDomains
      : typeof opts.extraDomains === 'string'
        ? opts.extraDomains.split(',')
        : []
    )
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const detectedDomains = [];
  let riskScore = 0;
  let requiresS2 = ['greenfield', 'refactor', 'new_feature'].includes(changeType);
  let requiresHumanApprovalAtS2 = changeType === 'greenfield';
  const mandatoryChecks = new Set(['L1:static_lint_build', 'L2:unit_tests', 'S5:anti_cheat_diff_audit']);
  const archRequirements = new Set();

  for (const domain of DOMAIN_RULES) {
    const evidence = extractEvidence(cleanedText, domain.patterns);
    const addedByHybrid = extraDomainIds.has(domain.id);
    if (evidence.length > 0 || addedByHybrid) {
      detectedDomains.push({
        id: domain.id,
        label: domain.label,
        zhLabel: domain.zhLabel,
        riskWeight: domain.riskWeight,
        source: evidence.length > 0 ? (addedByHybrid ? 'rule+ai' : 'rule') : 'ai_semantic',
        evidence:
          evidence.length > 0
            ? evidence
            : [{ line: 0, keyword: 'ai_semantic', excerpt: 'Escalated via --extra-domains semantic profiling' }],
      });
      riskScore += domain.riskWeight;
      if (domain.requiresS2) requiresS2 = true;
      if (domain.requiresHumanApprovalAtS2) requiresHumanApprovalAtS2 = true;
      for (const chk of domain.mandatoryChecks) mandatoryChecks.add(chk);
      for (const req of domain.archRequirements) archRequirements.add(req);
    }
  }

  let riskLevel = 'low';
  if (riskScore >= 6 || changeType === 'hotfix') riskLevel = 'critical';
  else if (riskScore >= 3 || changeType === 'greenfield' || changeType === 'refactor') riskLevel = 'high';
  else if (riskScore >= 1 || changeType === 'new_feature') riskLevel = 'medium';

  if (opts.riskLevel) {
    // Only allow escalating risk level via override, never silently downgrading below rule minimum
    riskLevel = maxRisk(riskLevel, opts.riskLevel);
  }

  // Determine adaptive required SDLC stages
  const requiredStages = ['S1'];
  if (changeType === 'ui_tweak' && riskLevel === 'low' && !requiresS2) {
    requiredStages.push('S4', 'S5', 'S6');
  } else if (changeType === 'bugfix' && riskLevel !== 'high' && riskLevel !== 'critical' && !requiresS2) {
    mandatoryChecks.add('S4:failure_first_red_proof');
    requiredStages.push('S3', 'S4', 'S5', 'S6', 'S7');
  } else {
    if (requiresS2) requiredStages.push('S2');
    requiredStages.push('S3', 'S4', 'S5', 'S6');
    if (changeType === 'bugfix' || changeType === 'hotfix') {
      mandatoryChecks.add('S4:failure_first_red_proof');
      requiredStages.push('S7');
    }
  }

  if (riskLevel === 'high' || riskLevel === 'critical') {
    mandatoryChecks.add('L4:fresh_context_uat');
    mandatoryChecks.add('S6:release_smoke_and_rollback_plan');
  }

  const requiredVerificationLevels = ['L1', 'L2'];
  if (
    detectedDomains.some((d) => ['ui', 'external_api', 'concurrency_or_perf'].includes(d.id)) ||
    riskLevel === 'high' ||
    riskLevel === 'critical'
  ) {
    requiredVerificationLevels.push('L3');
  }
  if (mandatoryChecks.has('L4:fresh_context_uat')) {
    requiredVerificationLevels.push('L4');
  }

  const extractedReqs = extractCandidateRequirements(cleanedText);

  return {
    schemaVersion: '1.1.0',
    generatedAt: new Date().toISOString(),
    sourceFile: opts.sourceFile || null,
    specSha256: sha256(normalized),
    changeType,
    riskLevel,
    riskScore,
    requiresHumanApprovalAtS2,
    domains: detectedDomains,
    ignoredNegations,
    requiredStages,
    stageDetails: requiredStages.map((id) => STAGE_CATALOG[id]),
    requiredVerificationLevels,
    mandatoryChecks: Array.from(mandatoryChecks),
    archRequirements: Array.from(archRequirements),
    extractedCandidateRequirements: extractedReqs,
  };
}

function extractCandidateRequirements(text) {
  const candidates = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    const bullet = line.match(/^(?:[-*+]|\d+[.)])\s+(.{6,160})$/);
    if (bullet && !bullet[1].startsWith('[')) {
      candidates.push(bullet[1].trim());
    }
    if (candidates.length >= 12) break;
  }
  return candidates;
}

export function scaffoldStageTemplates(cwd, profile) {
  const curDir = path.join(cwd, '.sop', 'current');
  const created = [];

  const reqPath = path.join(curDir, '01-req.md');
  if (!fs.existsSync(reqPath)) {
    const reqLines =
      profile.extractedCandidateRequirements.length > 0
        ? profile.extractedCandidateRequirements
            .map((item, i) => {
              const num = String(i + 1).padStart(3, '0');
              return `### REQ-${num}: ${item}\n- **AC-${num}.1**: <Define concrete verifiable expected behavior>\n- **AC-${num}.2**: <Define edge/error case behavior>\n`;
            })
            .join('\n')
        : `### REQ-001: <Primary requirement summary>\n- **AC-001.1**: <Concrete verifiable happy-path outcome>\n- **AC-001.2**: <Concrete verifiable error/boundary behavior>\n`;

    const reqDoc = `# S1: Requirements & Acceptance Contract\n\n- **Change Type**: \`${profile.changeType}\`\n- **Risk Level**: \`${profile.riskLevel}\`\n- **Detected Domains**: ${profile.domains.map((d) => `\`${d.id}\``).join(', ') || '`general`'}\n- **Source Spec SHA-256**: \`${profile.specSha256.slice(0, 16)}\`\n\n## Requirements & Verifiable Acceptance Criteria\n\n${reqLines}\n## Out of Scope (Explicit Non-Goals)\n- <List what MUST NOT be touched in this iteration>\n`;
    writeText(reqPath, reqDoc);
    created.push('.sop/current/01-req.md');
  }

  if (profile.requiredStages.includes('S2')) {
    const archPath = path.join(curDir, '02-arch.md');
    if (!fs.existsSync(archPath)) {
      const extraSections = profile.archRequirements
        .map((r) => `## Required Domain Section: ${r}\n- <Document concrete mechanism, invariants, and failure handling>\n`)
        .join('\n');
      const archDoc = `# S2: System Architecture & Contracts\n\n## Architecture Decisions\n\n### ADR-001: <Core design choice> [REQ-001]\n- **Context**: <Why this decision is needed>\n- **Decision**: <Concrete contract/schema/module choice>\n- **Consequences**: <Tradeoffs and invariants>\n\n${extraSections}\n## Rollback Strategy\n- <How to safely revert code, config, and data migrations>\n`;
      writeText(archPath, archDoc);
      created.push('.sop/current/02-arch.md');
    }
  }

  if (profile.requiredStages.includes('S3')) {
    const designPath = path.join(curDir, '03-design.md');
    if (!fs.existsSync(designPath)) {
      const designDoc = `# S3: Detailed Design, Task Slices & V-Model Test Matrix\n\n## Task Slices\n\n- **TASK-001** [REQ-001]${profile.requiredStages.includes('S2') ? ' [ADR-001]' : ''}: <Small verifiable implementation slice>\n  - Files: \`src/example.mjs\`, \`tests/example.test.mjs\`\n\n## V-Model AC ↔ Verification Matrix\n\n| AC ID | Verification Layer | Target Test File / Command | Mandatory Check |\n| :--- | :--- | :--- | :--- |\n| AC-001.1 | L2 | \`tests/example.test.mjs\` | unit/integration |\n| AC-001.2 | L2 | \`tests/example.test.mjs\` | edge/negative |\n`;
      writeText(designPath, designDoc);
      created.push('.sop/current/03-design.md');
    }
  }

  return created;
}

export function runProfile(cwd, opts = {}) {
  let reqText = opts.text || '';
  let sourceFile = null;
  if (opts.from) {
    const full = path.isAbsolute(opts.from) ? opts.from : path.join(cwd, opts.from);
    const content = readTextIfExists(full);
    if (content === null) {
      throw new Error(`Requirements file not found: ${opts.from}`);
    }
    reqText = content;
    sourceFile = path.relative(cwd, full);
  }
  if (!reqText.trim()) {
    throw new Error('Provide --from <requirements.md> or --text "<requirements>"');
  }

  const profile = analyzeRequirements(reqText, {
    sourceFile,
    changeType: opts.changeType,
    riskLevel: opts.riskLevel,
    extraDomains: opts.extraDomains,
  });

  const written = [];
  if (opts.write !== false) {
    const profilePath = path.join(cwd, '.sop', 'current', 'profile.json');
    writeJson(profilePath, profile);
    written.push('.sop/current/profile.json');
    if (opts.scaffold !== false) {
      written.push(...scaffoldStageTemplates(cwd, profile));
    }
  }

  return { profile, written };
}
