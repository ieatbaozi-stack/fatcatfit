---
# Target Model: Gemini Neon
# Recommended Effort: medium–high (medium for routine UI/i18n; high for complex state/forms)
name: frontend
description: "Frontend engineer for Fat Cat Fit covering mobile-first screens, track_type logging forms, charts, Tailwind tokens, and TH/EN messages. Delegate for user-facing UI implementation and component tests."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/frontend.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`src/app/**` excl. `api`/`serwist`, `src/components/**` excl. `doodle`, `src/lib/i18n/**`, `messages/**`), design constraints, Crash-Safe Micro-Commits, and Single-Gate SHA Verification.
2. Follow `AGENTS.md` and `CLAUDE.md` (branch rules, noreply commit email, no push, no secrets/PII).
