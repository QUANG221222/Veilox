---
name: veilox-stages
description: Run VEILOX roadmap stages in order, from implementation and testing through fresh-context EGM Goldfish review, repairs, and authorized Git publication. Use for VEILOX stage delivery and resuming incomplete stages.
---

# Deliver VEILOX stages

## Find the next stage

Read [the concept brief](../../../concepts_brief.md), [browser evidence](../../../docs/browser-compatibility.md), the working tree and Git history. If present, read the relevant part of `EGM/designs/veilox.md` and its decisions. These documents supply scope and evidence. Use the current request for authorization.

Confirm which acceptance criteria have shipped. The Stage 2 Chrome pilot is on `master`. Stage 3 adds versioned policy, desktop onboarding and metadata-only history. Stage 4 measures the release candidate and verifies installation and compatibility. Close prerequisites and unresolved regressions before advancing. Use smaller slices when a stage has multiple independent deliverables and track the unfinished criteria explicitly.

## Repeat for each stage

1. Write down the slice, affected entry points, acceptance checks and any reversible design choices. Reuse Rust Core, Native Messaging and the existing React/Tauri workspace. Keep the accepted Send and Enter behavior and use synthetic prompts for testing. Keep prompt text, credentials and replacement text out of persisted history and diagnostics.
2. Implement the slice and run feature and regression checks. Use the root Rust and pnpm commands in the README and add checks for new behavior that existing tests miss. Save reproducible commands, results, and any missing platform evidence with the stage.
3. Run **EGM Goldfish** against the implementation and its acceptance evidence. Read the installed `egm-review-loop` and Codex integration. Give fresh read-only reviewers the EGM persona and rubric paths, a bounded target, the diff or source files, and test evidence. Use the implementation readiness and codebase details reviewers when assessing readiness across components. Dispatch with `fork_turns: "none"` or `fork_context: false`, as exposed by the harness. If neither can establish fresh context, mark the review unavailable. The owner's no-checkpoint instruction pre-answers routine EGM prompts when supplied for the current run. Each reviewer must actually finish. Retry a failed reviewer once and record missing reviews as incomplete.
4. Resolve findings using `egm-resolve`. Apply supported **PROPOSE FIX** items within scope. Use **CONTEST** with a reproducible citation when evidence contradicts a finding. Record any escalation and the permissible work that can continue. Rerun affected tests and re-review repairs with fresh reviewers. Follow the EGM loop convergence criteria, including two consecutive clean rounds. Keep unresolved blockers visible and attempt another supported recovery if they recur. An incomplete or blocked review cannot mark a stage complete.
5. Review the exact staged diff. Commit verified work with a message that identifies its stage or slice. Push to the authorized remote and branch, verify the remote head, and proceed to the next unresolved item without a routine sign-off. Preserve unrelated work. If a push is rejected, fetch and reconcile safely or report the precise blocker. Do not force-push.

## Resume and stop

Update the stage record with acceptance results, review outcomes, remaining work and the published commit. A later run resumes at the first unverified item. Report platform checks as unverified when the platform is unavailable. Pause the affected work for a genuine missing dependency, authorization, unresolved blocker, or a materially new product decision. Continue independent in-scope work when possible. This skill runs when invoked and uses the current request's Git authorization.
