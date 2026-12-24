import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJsonIfExists, readTextIfExists, writeJson, writeText } from './utils.mjs';

export function detectStack(cwd) {
  if (fs.existsSync(path.join(cwd, 'package.json'))) return 'node';
  if (
    fs.existsSync(path.join(cwd, 'pyproject.toml')) ||
    fs.existsSync(path.join(cwd, 'requirements.txt')) ||
    fs.existsSync(path.join(cwd, 'pytest.ini'))
  ) {
    return 'python';
  }
  if (fs.existsSync(path.join(cwd, 'go.mod'))) return 'go';
  if (fs.existsSync(path.join(cwd, 'Cargo.toml'))) return 'rust';
  return 'generic';
}

function buildDefaultConfig(cwd, stack) {
  const pkg = stack === 'node' ? readJsonIfExists(path.join(cwd, 'package.json')) : null;
  const scripts = pkg?.scripts || {};

  if (stack === 'node') {
    const l1 = [];
    if (scripts.typecheck) l1.push('npm run typecheck');
    if (scripts.lint) l1.push('npm run lint');
    if (scripts.build) l1.push('npm run build');
    const l2 = [];
    if (scripts.test) l2.push('npm test');
    const l3 = [];
    if (scripts['test:e2e']) l3.push('npm run test:e2e');
    else if (scripts.e2e) l3.push('npm run e2e');
    else if (scripts.smoke) l3.push('npm run smoke');
    return {
      schemaVersion: '1.0.0',
      stack: 'node',
      mainBranches: ['main', 'master'],
      verification: {
        L1: l1,
        L2: l2,
        L3: l3,
      },
      diffAudit: {
        strict: true,
        ignorePaths: ['.sop/'],
      },
      traceability: {
        testFileGlobs: ['test', 'tests', '__tests__', 'spec', 'e2e'],
      },
    };
  }

  if (stack === 'python') {
    return {
      schemaVersion: '1.0.0',
      stack: 'python',
      mainBranches: ['main', 'master'],
      verification: {
        L1: ['python3 -m py_compile $(git ls-files "*.py" 2>/dev/null || echo ".")'],
        L2: ['pytest -q'],
        L3: [],
      },
      diffAudit: {
        strict: true,
        ignorePaths: ['.sop/'],
      },
      traceability: {
        testFileGlobs: ['tests', 'test'],
      },
    };
  }

  if (stack === 'go') {
    return {
      schemaVersion: '1.0.0',
      stack: 'go',
      mainBranches: ['main', 'master'],
      verification: {
        L1: ['go vet ./...'],
        L2: ['go test -race ./...'],
        L3: [],
      },
      diffAudit: {
        strict: true,
        ignorePaths: ['.sop/'],
      },
      traceability: {
        testFileGlobs: ['_test.go'],
      },
    };
  }

  return {
    schemaVersion: '1.0.0',
    stack,
    mainBranches: ['main', 'master'],
    verification: {
      L1: [],
      L2: [],
      L3: [],
    },
    diffAudit: {
      strict: true,
      ignorePaths: ['.sop/'],
    },
    traceability: {
      testFileGlobs: ['test', 'tests', 'spec', 'e2e'],
    },
  };
}

const PRE_PUSH_HOOK = `#!/usr/bin/env sh
# Managed by solo-sop-kit: enforce S5 verification gate before git push
if command -v solo-sop >/dev/null 2>&1; then
  solo-sop gate --stage S5
elif [ -f "./bin/solo-sop.mjs" ]; then
  node ./bin/solo-sop.mjs gate --stage S5
else
  echo "[solo-sop] CLI not found in PATH; skipping pre-push hook."
fi
`;

const AGENTS_SNIPPET_MARKER = '<!-- solo-sop:protocol -->';

export function initProject(cwd, opts = {}) {
  const stack = opts.stack && opts.stack !== 'auto' ? opts.stack : detectStack(cwd);
  const sopDir = path.join(cwd, '.sop');
  const created = [];
  const skipped = [];

  ensureDir(path.join(sopDir, 'current'));
  ensureDir(path.join(sopDir, 'runs'));
  ensureDir(path.join(sopDir, 'incidents'));

  const configPath = path.join(sopDir, 'config.json');
  if (!fs.existsSync(configPath) || opts.force) {
    writeJson(configPath, buildDefaultConfig(cwd, stack));
    created.push('.sop/config.json');
  } else {
    skipped.push('.sop/config.json');
  }

  const agentsPath = path.join(cwd, 'AGENTS.md');
  const kitAgentsRule = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../rules/AGENTS.md',
  );
  const protocolBlock = `${AGENTS_SNIPPET_MARKER}\n${fs.readFileSync(kitAgentsRule, 'utf8').trim()}\n<!-- /solo-sop:protocol -->\n`;

  const existingAgents = readTextIfExists(agentsPath);
  if (!existingAgents) {
    writeText(agentsPath, protocolBlock);
    created.push('AGENTS.md');
  } else if (!existingAgents.includes(AGENTS_SNIPPET_MARKER)) {
    writeText(agentsPath, `${existingAgents.trimEnd()}\n\n${protocolBlock}`);
    created.push('AGENTS.md (appended SoloSOP protocol)');
  } else {
    skipped.push('AGENTS.md');
  }

  if (opts.hooks) {
    const gitHooksDir = path.join(cwd, '.git', 'hooks');
    if (fs.existsSync(gitHooksDir)) {
      const hookPath = path.join(gitHooksDir, 'pre-push');
      writeText(hookPath, PRE_PUSH_HOOK);
      fs.chmodSync(hookPath, 0o755);
      created.push('.git/hooks/pre-push');
    } else {
      skipped.push('.git/hooks/pre-push (not a git repo)');
    }
  }

  return {
    ok: true,
    cwd,
    stack,
    created,
    skipped,
  };
}
