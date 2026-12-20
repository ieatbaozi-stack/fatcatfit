# AGENTS.md

This file is for AI harnesses other than Claude Code (for example Antigravity or Codex). The full team rules are in [CLAUDE.md](CLAUDE.md). **Read CLAUDE.md, [TEAM.md](TEAM.md), and [PROCESS.md](PROCESS.md) before you start**, then **[docs/HANDOFF.md](docs/HANDOFF.md)** (active relay state, open contract, and allowed/forbidden areas), the active `*_CONTRACT.md`, and the latest report in `docs/reports/`.

Communicate with the project owner (**boss**) in Thai.

## Antigravity Subagents & Model Routing (v2 Dual-Harness Parity)

- Thin wrappers for all **11 subagent roles** (`platform`, `frontend`, `tech-lead`, `qa-test`, `security-privacy`, `secretary`, `architect`, `ops-release`, `ux-brand`, `pwa-offline`, `catalog`) live in `.agents/agents/*.md` and point to `.claude/agents/*.md` as the **Single Source of Truth** (never duplicate long rule bodies into `.agents/`).
- See [.agents/MODEL_ROUTING.md](.agents/MODEL_ROUTING.md) and [TEAM.md](TEAM.md) for the Dual-Harness Parity routing table:
  - **Main / Lead:** `Gemini Neon (high–xhigh)` (never writes feature code directly)
  - **Coding / Domain (`inherit` → `Gemini Neon`):** `platform`, `frontend`, `pwa-offline`, `ux-brand`, `catalog`
  - **Deep Review / Architecture / Audit (`pro` → `Gemini Carbon`):** `tech-lead` (**No Edit/Write**), `security-privacy` (**STRICT Read-Only**, `mainAgent: true`), `architect` (merged `researcher`, docs + web research only)
  - **QA / Ops / Docs (`flash` → `Gemini Helium`):** `qa-test` (strict guardrail, 1-round fix cap), `ops-release`, `secretary`

## Speed Tracks, SHA Verification & Escalation (v2)

- **Track S (Express):** ≤ 3 files, no Schema/Auth/core API → Micro-Contract (5 lines) → 1 Dev → `tech-lead` (quick diff review) → PR *(skip QA/Security; docs-only may skip Tech Lead)*.
- **Track M (Standard):** Standard feature → Full Contract → Dev (parallelizable) → `tech-lead` → `qa-test` → `secretary` → PR.
- **Track L (Heavy):** Schema/Migration, Auth/RBAC, Sync/Offline, PDPA/health data, or major refactor → `architect` (ADR if needed) → Contract (`boss` approval) → Dev (escalate to `Gemini Neon (xhigh)` / `opus` on risky areas) → `tech-lead` → `qa-test` ∥ `security-privacy` → `secretary` → PR.
- **Single-Gate SHA Verification:** Dev runs full gates on the latest commit and records Commit SHA + real output in `## Execution Log & Checkpoint`. `tech-lead` checks `git rev-parse HEAD` against that SHA: if matching and green, perform deep diff review + targeted tests only; if mismatched or suspicious, run full gates. Main re-runs full gates before push only if code changed after Tech Lead/QA.
- **Two-Strike Escalation:** After 2 consecutive rejections (`REQUEST CHANGES` / `FAIL`) on the same issue, `tech-lead`/`qa-test` flags `[ESCALATION REQUIRED]` → immediately escalate model/effort (`Gemini Helium` → `Gemini Neon (high)` → `Gemini Neon (xhigh)` / `Gemini Carbon (high)`) or stop and ask `boss`.

## Strict Sequential Relay & Hot-Swap (Claude Code ⇄ Antigravity)

Run **one harness at a time** (never run Claude Code and Antigravity concurrently on the same branch):

1. **Crash-Safe Micro-Commits (active harness):**
   - Finish 1 sub-task in the Contract = `git commit` immediately + tick `[x]` in the Contract. Never batch multiple unfinished tasks without committing.
   - At the end of each phase, update Commit SHA, status, and next action in `## Execution Log & Checkpoint` (at the bottom of the Contract) and `docs/HANDOFF.md`.
2. **4-Step Takeover Protocol (when resuming after clean handoff or usage-limit stop):**
   Before editing any code, always run these 4 steps:
   1. Inspect `git status`, `git diff`, and `git log -n 5 --stat` to detect any half-finished uncommitted/dirty files.
   2. Read the active Contract (`*_CONTRACT.md`) and `docs/HANDOFF.md`.
   3. Run targeted tests or gates to verify whether the current tree is green or where it fails.
   4. Report a brief status summary + plan for any dirty files (continue or revert broken files only) + next step to `boss`, then resume from the first unchecked `[ ]` task.

## Non-negotiable rules (summary; CLAUDE.md wins on any conflict)

- **This repo may be public.** Never commit secrets (keys, tokens, passwords, connection strings, invite codes), real emails, names or phone numbers, dashboard URLs, provider account IDs, or details of unfixed vulnerabilities. Tests and examples use `@example.com` and made-up names.
- Never push to `main`, never force push, never merge PRs, never enable auto-merge. Unless `boss` explicitly authorizes pushing a feature branch from Antigravity as the active Lead, leave commits on the feature branch for Lead verification and PR opening.
- Commits use the noreply email already set in this repo (`git config user.email`). Never change it and never use `--author`.
- Do not touch the `Pre-start/` folder, and never commit `.env*` (except `.env.example`) or the untracked `assets/stickers/sprites/`.
- No feature code without a contract `boss` has approved. Small non-feature work (bug fixes, UI polish, wording, docs) is fine — see `docs/HANDOFF.md`.
- Never disable tests, add `waitForTimeout`/sleep to mask flakes, or lower thresholds to make a gate pass.
- Do not create accounts or configure external services for `boss`. Write step-by-step instructions instead.
- **E2E ports safety:** `npm run test:e2e` uses fixed ports (3110, 55425, 55432, 55433). Under Strict Sequential Relay (sole active harness), E2E is safe to run; never run it concurrently while Claude Code QA is active on the same machine.

## Gates to run before handing back work

```
npm run lint
npm run typecheck
npm test -- --reporter=dot
```
*(Plus `npm run build`, `drizzle-kit check`, `npm run catalog:check`, or `npm run test:e2e` as required by the active Track and `PROCESS.md`.)*

Write in your hand-back (and update `docs/HANDOFF.md` / Contract `Execution Log & Checkpoint`): Commit SHA, what changed (files), why, real gate results, and anything you could not verify.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
