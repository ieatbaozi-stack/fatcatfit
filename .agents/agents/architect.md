---
# Target Gemini 4 Model: Gemini 4 Neon
# Recommended Effort: high (xhigh for complex cross-system ADRs or data-model changes)
name: architect
description: "System architect for Fat Cat Fit covering data modeling, ADRs, offline sync strategy, and ARCHITECTURE.md. Delegate before starting feature code, major structural decisions, or refactors."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/architect.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`docs/adr/**`, `docs/design/ARCHITECTURE.md`), ADR format, and report structure.
2. Follow `AGENTS.md` and `CLAUDE.md` (public-repo hygiene, no secrets/PII, Thai communication with the boss).
