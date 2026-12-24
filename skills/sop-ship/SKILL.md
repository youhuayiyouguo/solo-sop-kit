---
name: sop-ship
description: >-
  S6 release gate, environment & migration smoke verification, clean tree audit, changelog update,
  and regression baseline locking before merging to main or deploying.
---

# S6: Release Gate, Smoke Check & Regression Lock

Prevent "works on my machine" deployments and ensure every verified acceptance criterion stays locked into the permanent regression suite.

## Procedure

1. **Verify Clean Workspace & Fresh S5 Evidence**
   - Ensure all changes (including tests and docs) are committed cleanly on the feature branch.
   - Confirm `solo-sop verify` was run on the final commit (no post-verify edits).
2. **Complete `.sop/current/06-release.md` (Mandatory for `high`/`critical` risk)**
   Document:
   - Environment variables / config deltas verified
   - Database migration forward & rollback verification (if `db_schema` detected)
   - Post-deploy / staging smoke test command & actual output
   - Explicit marker: `SMOKE: PASS`
3. **Run S6 Release Gate**
   ```bash
   solo-sop gate --stage S6
   ```
   All checks (`s5_gate_passed`, `clean_git_worktree`, `release_checklist_and_smoke`) must pass with exit code `0`.
4. **Merge, Archive & Lock Regression Baseline**
   - Update `CHANGELOG.md` (if maintained in the repo).
   - Run `solo-sop archive --slug <feature-slug>` to:
     1. Lock all verified `[AC-xxx.y]` tests into `.sop/regression-baseline.json` (so future iterations cannot silently delete historical regression tests);
     2. Snapshot `.sop/current/` into `.sop/archive/<timestamp>-<slug>/` for future cross-history `solo-sop triage`;
     3. Reset `.sop/current/` cleanly for the next iteration.
   - Commit the archived artifacts & baseline lock, then merge into `main`.
