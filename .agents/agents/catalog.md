---
# Target Model: Gemini Neon
# Recommended Effort: medium–high
name: catalog
description: "Exercise catalog and TH/EN naming engineer for Fat Cat Fit covering dataset imports, licenses/credits, Thai transliteration, MET values, and idempotent seed scripts. Delegate for catalog or seed work."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/catalog.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`content/exercises/**`, `scripts/seed*.ts`, `docs/content/**`), license verification rules, Crash-Safe Micro-Commits, and Single-Gate SHA Verification.
2. Follow `AGENTS.md` and `CLAUDE.md` (branch rules, noreply commit email, no push, no secrets/PII).
