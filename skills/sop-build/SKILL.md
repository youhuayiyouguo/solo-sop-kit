---
name: sop-build
description: >-
  S4 isolated implementation with Git branch/worktree discipline, Failure-First Red proof for bugfixes and core logic,
  AC-tagged tests, and Scope Guard enforcement. Use when writing code after S1-S3 planning passes.
---

# S4: Isolated Implementation & Red-Green-Refactor TDD

Prevent runaway edits, broken regressions, and fake tests by enforcing isolation, failure-first proof, and tagged commits.

## Procedure

1. **Enforce Branch / Worktree Isolation**
   - Unless `profile.json` marks the change as `low` risk `ui_tweak`, never edit directly on `main`/`master`.
   - Create a dedicated branch (`git checkout -b feat/<slug>` or `fix/<slug>`) or Git worktree.
2. **Failure-First Red Proof (Mandatory for Bugfixes & Recommended for All Core Logic)**
   - Write a minimal failing test tagged with `[AC-xxx.y]` that genuinely reproduces the bug or missing capability.
   - Record cryptographic Red proof before implementing the fix:
     ```bash
     solo-sop record-red --cmd "<command to run the new failing test>" --id BUG-001
     ```
   - If `record-red` rejects the test (because it exited `0`), your test does NOT catch the failure—fix the test first!
3. **Minimal Scope-Guarded Implementation (Green & Refactor)**
   - Implement one `TASK-xxx` slice at a time, touching ONLY files planned in `.sop/current/03-design.md` (if scope genuinely needs to expand, update `03-design.md` first).
   - Tag every test case covering an acceptance criterion with `[AC-xxx.y]` in its test title or comment so `solo-sop trace` can verify 100% coverage.
   - Commit each completed slice with traceable IDs:
     ```bash
     git commit -m "feat(TASK-001): implement idempotent checkout [REQ-001]"
     ```
4. **Check S4 Exit Gate**
   ```bash
   solo-sop gate --stage S4
   ```
   This verifies branch isolation, Red proof (when required), and runs the Anti-Cheat Diff Audit before moving to `S5`.
