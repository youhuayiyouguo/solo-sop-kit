# SoloSOP Engineering Protocol (Universal Agent Entry Rule)

This repository follows the **SoloSOP Adaptive S0–S7 V-Model Engineering Protocol**.
Every AI coding agent (Antigravity, Claude Code, Cursor, Codex, Copilot, or Orca-dispatched agents) MUST obey these hard rules:

1. **No Spec & Profile, No Code (`S0/S1`)**
   - Before modifying production code, ensure `.sop/current/profile.json` and `.sop/current/01-req.md` (with `REQ-xxx` and verifiable `AC-xxx.y`) exist and pass `solo-sop gate --stage S1`.
   - Never silently downgrade risk level or skip stages required by `.sop/current/profile.json`.

2. **Respect Architecture & Scope Guard (`S2/S3/S4`)**
   - Follow required design artifacts (`02-arch.md`, `03-design.md`) and commit changes with `[TASK-xxx][REQ-xxx]` tags.
   - For bug fixes, prove failure first (`solo-sop record-red`) before writing the fix.
   - Do not refactor unrelated files outside the approved task scope.

3. **Evidence-First Verification & Zero Test Cheating (`S5`)**
   - Never claim "tests pass" from memory. Run `solo-sop verify` and ensure `.sop/current/05-verify-report.json` matches the current `HEAD` commit and working-tree fingerprint.
   - Never introduce `.skip`, `.only`, `@ts-ignore`, `eslint-disable`, empty `catch {}`, or weakened assertions to force a green build. `solo-sop diff-audit` will block the gate.

4. **No Blind Patching on Bugs (`S7`)**
   - When a defect occurs, run `solo-sop triage` first (it searches both `.sop/current/` and all historical `.sop/archive/*` iterations) to identify BOTH the **Injected Stage** (root cause) and the **Escaped Stage** (missed test gate), then execute a Dual-Fix (fix root cause + lock a Red-to-Green regression test).

> **CLI Fallback**: If `solo-sop` is not yet on `$PATH`, invoke the bundled plugin script directly: `node ~/.gemini/config/plugins/solo-sop/bin/solo-sop.mjs <command>` (or install the shim via `--link-bin`).
