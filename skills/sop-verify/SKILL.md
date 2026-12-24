---
name: sop-verify
description: >-
  S5 4-layer testing verification (L1 static/build, L2 unit/integration, L3 E2E/smoke, L4 fresh-context UAT),
  anti-AI-cheating diff audit, and V-Model traceability gate. Use before claiming any task is done or ready to merge.
---

# S5: Four-Layer Verification & Anti-Cheat Gate

**Iron Rule: No fresh `05-verify-report.json` matching the current `HEAD` SHA and working-tree fingerprint = NO PASS.** Never declare "tests pass" from memory or stale logs.

## The Four Verification Layers

- **L1 (Static & Build)**: Typecheck, lint, compile/build, secret scan.
- **L2 (Logic & Contract)**: Real unit + integration tests (no mocking the system under test; include negative/idempotency/migration tests required by `profile.json`).
- **L3 (Real Runtime / E2E)**: Actually launch the app/API/CLI and run real end-to-end user paths with zero console/5xx errors.
- **L4 (Fresh-Context UAT)**: When `profile.json` requires `L4` (high/critical risk), open a clean context or independent reviewer subagent that inspects ONLY `01-req.md`, `05-verify-report.json`, and `git diff`, then signs off `.sop/current/05-uat-signoff.md`.

## Procedure

1. **Run Deterministic Verification Suite**
   ```bash
   solo-sop verify --strict
   ```
   This executes configured L1–L3 commands, runs `solo-sop diff-audit` (blocking `.skip`, `.only`, `@ts-ignore`, `eslint-disable`, empty `catch {}`, weakened assertions, and secrets), and verifies 100% `AC-xxx.y` traceability.
2. **Inspect V-Model Traceability Matrix**
   ```bash
   solo-sop trace
   ```
   Confirm `untestedAcs` is empty and `reportIsFresh` is `true`.
3. **Complete L4 Fresh-Context UAT Signoff (when required by `profile.json`)**
   Write `.sop/current/05-uat-signoff.md` from an independent reviewer perspective referencing the exact `runId` from `05-verify-report.json` and containing:
   ```markdown
   STATUS: APPROVED
   Run ID: <exact runId>
   ```
4. **Pass S5 Exit Gate**
   ```bash
   solo-sop gate --stage S5
   ```
   If even a single character of code changes after `solo-sop verify`, the report fingerprint automatically goes stale—re-run `solo-sop verify`!
