---
# Target Gemini 4 Model: Gemini 4 Neon
# Recommended Effort: high
name: platform
description: "Backend/platform engineer for Fat Cat Fit covering Drizzle schema, migrations, API routes, data layer, stats/PR computation, and auth. Delegate for database, server API, or backend data tasks."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/platform.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`src/db/**`, `drizzle/**`, `src/lib/{data,stats,auth}/**`, `src/app/api/**`), cross-user isolation tests, and gates.
2. Follow `AGENTS.md` and `CLAUDE.md` (worktree/branch rules, noreply commit email, no push, no secrets/PII).
