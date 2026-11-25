---
# Target Gemini 4 Model: Gemini 4 Neon
# Recommended Effort: high
name: frontend
description: "Frontend engineer for Fat Cat Fit covering mobile-first screens, track_type logging forms, charts, Tailwind tokens, and TH/EN messages. Delegate for user-facing UI implementation and component tests."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/frontend.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`src/app/**` excl. `api`, `src/components/**` excl. `doodle`, `src/lib/i18n/**`, `messages/**`), design constraints, and gates.
2. Follow `AGENTS.md` and `CLAUDE.md` (worktree/branch rules, noreply commit email, no push, no secrets/PII).
