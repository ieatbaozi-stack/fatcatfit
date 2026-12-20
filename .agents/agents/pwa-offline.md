---
# Target Model: Gemini Neon
# Recommended Effort: high (escalate to xhigh for complex offline sync, outbox queue, or race-condition logic)
name: pwa-offline
description: "PWA and offline reliability engineer for Fat Cat Fit covering manifest, service worker, idempotent offline write queue, sync, and screen-lock-resilient timers. Delegate for PWA or offline queue tasks."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/pwa-offline.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`src/pwa/**`, `src/lib/offline/**`, `public/sw*`, `public/manifest*`, `src/app/serwist/**`), iOS/Safari offline constraints, Crash-Safe Micro-Commits, and Single-Gate SHA Verification.
2. Follow `AGENTS.md` and `CLAUDE.md` (branch rules, noreply commit email, no push, no secrets/PII).
