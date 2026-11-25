---
# Target Gemini 4 Model: Gemini 4 Hydrogen
# Recommended Effort: high (medium for quick single-fact lookups)
name: researcher
description: "Technical researcher for Fat Cat Fit verifying external facts from official documentation (provider limits, pricing, library capabilities, browser behavior, licenses). Delegate before decisions relying on external facts."
mainAgent: false
subagent: true
model: flash
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/researcher.md` (Single Source of Truth) in full before starting, and follow its official-source verification rules, confidence labels, and report structure in `docs/research/**`.
2. Follow `AGENTS.md` and `CLAUDE.md` (never include boss/project private details in external queries; never touch code outside `docs/research/**`).
