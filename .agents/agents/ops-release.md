---
# Target Model: Gemini Helium
# Recommended Effort: high
name: ops-release
description: "Operations and release engineer for Fat Cat Fit covering GitHub Actions CI, next.config.ts, security headers, OTP email layer, backup/restore docs, SemVer, CHANGELOG, and release scripts. Delegate for CI, ops, or release preparation."
mainAgent: false
subagent: true
model: flash
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/ops-release.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`.github/**`, `next.config.ts`, `docs/OPERATIONS.md`, `docs/VERSIONING.md`, `CHANGELOG.md`, `scripts/release*.ts`, `src/lib/email/**`, `vercel.json`), public-repo CI rules, Crash-Safe Micro-Commits, and Single-Gate SHA Verification.
2. Follow `AGENTS.md` and `CLAUDE.md` (branch rules, noreply commit email, no push/merge/tag/release, no secrets/PII).
