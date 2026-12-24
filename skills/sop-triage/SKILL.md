---
name: sop-triage
description: >-
  S7 bidirectional root-cause analysis and phase containment triage. Use IMMEDIATELY whenever a test fails unexpectedly,
  a regression appears, or a production bug is reported—before editing any code.
---

# S7: Root-Cause & Phase-Containment Triage (No Blind Patching)

When a defect appears, **do NOT guess and immediately patch code**. First reconstruct the full traceability chain to pinpoint TWO independent facts:
1. **Injected Stage (根因引入节点)**: Which stage introduced the flaw (`S1` requirement gap, `S2` architecture/contract bug, `S3` detailed design gap, `S4` coding bug, or `S6` deploy/env config)?
2. **Escaped Stage (测试漏检节点)**: Why wasn't it caught earlier (`S0` missed risk domain, `S5-L1/L2/L3/L4` missing test or fake mock, or `S5` gate bypassed)?

## Procedure

1. **Run Automated Forensic Triage**
   Pass whatever clue you have (`--ac`, `--req`, `--file`, `--commit`, and `--symptom`):
   ```bash
   solo-sop triage --ac AC-001.1 --symptom "duplicate charge on retry" --create-incident
   ```
   This reconstructs `REQ -> AC -> ADR -> TASK -> Commit(s) -> Historical Verify Snapshot`, outputs primary Injected/Escaped hypotheses, and creates `.sop/incidents/INC-xxx.md`.
2. **Confirm Both Coordinates in `INC-xxx.md`**
   - Inspect the suspect commits and whether a passing verification snapshot existed at that SHA.
   - Verify whether the defect violated `01-req.md` (coding/design bug) or exposed a missing rule in `01-req.md` / `02-arch.md`.
3. **Execute Mandatory Dual-Fix Closure**
   - **Fix 1 (Injected Stage)**: Fix the actual root cause at the stage that introduced it (update `01-req.md` / `02-arch.md` if it was a spec/architecture defect, not just a band-aid in code).
   - **Fix 2 (Escaped Stage)**:
     - Write a minimal test reproducing the exact defect and prove failure first:
       ```bash
       solo-sop record-red --cmd "<repro test command>" --id INC-001
       ```
     - Implement the fix until green, then run `solo-sop verify --strict` and close the checklist in `.sop/incidents/INC-xxx.md`.
