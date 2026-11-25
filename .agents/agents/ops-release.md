---
# Target Gemini 4 Model: Gemini 4 Neon
# Recommended Effort: high
name: ops-release
description: "Operations and release engineer for Fat Cat Fit covering GitHub Actions CI, next.config.ts, security headers, OTP email layer, backup/restore docs, SemVer, CHANGELOG, and release scripts. Delegate for CI, ops, or release preparation."
mainAgent: false
subagent: true
model: inherit
---

Thin Antigravity wrapper. Do not maintain separate rules here.

1. Read `.claude/agents/ops-release.md` (Single Source of Truth) in full before starting, and follow its role, owned paths (`.github/**`, `next.config.ts`, `docs/OPERATIONS.md`, `docs/VERSIONING.md`, `CHANGELOG.md`, `scripts/release*.ts`, `src/lib/email/**`, `vercel.json`), and public-repo CI rules.
2. Follow `AGENTS.md` and `CLAUDE.md` (worktree/branch rules, noreply commit email, no push, no secrets/PII).
