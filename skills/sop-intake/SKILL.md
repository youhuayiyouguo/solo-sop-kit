---
name: sop-intake
description: >-
  S0 requirement risk profiling and S1 requirements analysis with verifiable acceptance criteria (REQ-xxx / AC-xxx.y).
  Use at the start of any feature, bugfix, refactor, or greenfield project before writing design docs or production code.
---

# S0/S1: Requirement Intake, Adaptive Profiling & Acceptance Contract

Never start coding directly from a vague prompt or raw PRD. This skill converts raw requirements into a deterministic risk profile and a testable acceptance contract.

## Procedure

1. **Initialize `.sop/` if missing**
   ```bash
   solo-sop init --hooks
   ```
2. **Run S0 Deterministic Requirement Profiler**
   Feed the user's requirements document (or prompt text) to the profiler so required stages (`S1..S7`), risk level (`low|medium|high|critical`), and domain-specific test checks (`auth_or_payment`, `db_schema`, `ui`, `external_api`, `concurrency_or_perf`, `data_privacy`, `cli_or_sdk`) are computed deterministically (Out-of-Scope sections and negation clauses are stripped automatically):
   ```bash
   solo-sop profile --from <path/to/requirements.md>
   # If semantic review spots an implicit high-risk domain missed by keywords, escalate via:
   # solo-sop profile --from <path/to/requirements.md> --extra-domains concurrency_or_perf
   ```
3. **Present Profile Summary & Confirm High-Risk Escalations**
   - Report the detected `changeType`, `riskLevel`, `domains`, `requiredStages`, and `requiredVerificationLevels`.
   - Never manually downgrade `riskLevel` or delete stages from `.sop/current/profile.json`.
4. **Complete `.sop/current/01-req.md`**
   - Replace all template placeholders with concrete, testable statements:
     - Number every requirement `REQ-001`, `REQ-002`, ...
     - Under each requirement, list verifiable acceptance criteria `AC-001.1`, `AC-001.2`, ... covering BOTH happy path and failure/boundary paths.
     - Explicitly fill **Out of Scope (非目标)** to prevent scope creep.
5. **Pass S1 Exit Gate (Mandatory)**
   ```bash
   solo-sop gate --stage S1
   ```
   Do not proceed to `S2`/`S3` or code changes until `S1` exits `0`.
