---
# Target Model: Gemini Helium
# Recommended Effort: high
name: qa-test
description: "Independent QA reviewer and E2E test author for Fat Cat Fit verifying contract acceptance criteria, CI gates, mobile Light/Dark TH/EN UI, Playwright tests, and strict QA guardrails. Delegate after Tech Lead approves."
mainAgent: false
subagent: true
model: flash
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/qa-test.md` (Single Source of Truth) in full before starting, and follow its Single-Gate SHA Verification, contract checklist, QA Strict Guardrail (no `waitForTimeout`/sleep, no skipped tests, no business-logic rewrites, 1-round fix cap), Two-Strike Escalation, and report format.
2. Follow `AGENTS.md` and `CLAUDE.md` (Strict Sequential Relay: only run `npm run test:e2e` when this harness is the active relay owner so Playwright fixed ports 3110/55425/55432/55433 never collide).
3. Limit edits strictly to `tests/e2e/**`, `playwright.config.ts`, and clear small bugfixes (`qa:`) as allowed by `.claude/agents/qa-test.md`.
