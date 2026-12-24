---
name: sop-architect
description: >-
  S2 system architecture decisions (ADR-xxx, data schema, API contracts, rollback) and S3 detailed design
  with task slices (TASK-xxx) and a V-Model AC-to-Test verification matrix. Use after S1 passes and before coding.
---

# S2/S3: Architecture Contracts, Task Slicing & V-Model Test Matrix

Turn verified requirements into concrete technical invariants and a test-first execution plan before editing production source code.

## Procedure

1. **Check Active Stages in `.sop/current/profile.json`**
   - If `S2` is required, complete `.sop/current/02-arch.md` first.
   - If `S2` is skipped (for example, low-risk bugfix or minor UI tweak), proceed directly to `S3` (or `S4` for `ui_tweak`).
2. **Author S2 Architecture & Contracts (`.sop/current/02-arch.md`)**
   - Record every major technical choice as `### ADR-001: <Decision> [REQ-001]`.
   - Address every mandatory domain section listed in `profile.json` (`archRequirements`), such as:
     - `db_schema`: table definitions, indexes, forward migration, and rollback steps.
     - `auth_or_payment`: authorization boundaries, idempotency keys, and audit logs.
     - `external_api`: explicit timeouts, retries, circuit breaking, and fallback contracts.
   - If `requiresHumanApprovalAtS2` is `true`, stop and ask the developer to confirm `02-arch.md` before coding.
   - Verify S2 Exit Gate:
     ```bash
     solo-sop gate --stage S2
     ```
3. **Author S3 Detailed Design & V-Model Matrix (`.sop/current/03-design.md`)**
   - Break work into small, independently testable slices: `- **TASK-001** [REQ-001] [ADR-001]: ...` with explicit `Files:` list (this acts as your Scope Guard).
   - Fill the **V-Model AC ↔ Verification Matrix** so 100% of `AC-xxx.y` entries map to an explicit layer (`L1`, `L2`, `L3`, `L4`) and concrete test file/command.
   - Verify S3 Exit Gate:
     ```bash
     solo-sop gate --stage S3
     ```
   Do not write production code until required `S2`/`S3` gates exit `0`.
