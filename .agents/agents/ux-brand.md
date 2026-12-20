---
# Target Model: Gemini Neon
# Recommended Effort: high
name: ux-brand
description: "UX and brand designer for Fat Cat Fit covering mobile flows, wireframes, design tokens, and the hand-drawn cat SVG/sprite system. Delegate before new screen design or when updating cat illustrations."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/ux-brand.md` (Single Source of Truth) in full before starting, and follow its owned paths (`docs/design/**`, `src/components/doodle/**`, `assets/stickers/**`, `scripts/export-stickers.mjs`, `scripts/sprites/**`), locked boss decisions, Crash-Safe Micro-Commits, and export workflow.
2. Follow `AGENTS.md` and `CLAUDE.md` (branch rules, noreply commit email, no push, no secrets/PII; never commit untracked `assets/stickers/sprites/`).
