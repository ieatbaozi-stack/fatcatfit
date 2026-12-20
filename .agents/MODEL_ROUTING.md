# Antigravity Model Routing (v2 Dual-Harness Parity)

This folder (`.agents/`) is a **thin wrapper** layer for Antigravity on top of `.claude/agents/`, which remains the **Single Source of Truth** for all role definitions, file boundaries, and checklists. Never duplicate full prompt bodies from `.claude/` into `.agents/`.

## Dual-Harness Parity Table

Antigravity YAML supports `model: inherit | flash | pro` and does not expose a per-subagent `effort` key. Use the table below as the operational guide when invoking subagents or launching a `mainAgent` directly via `/agents`.

| # | Role | Primary (`.claude/agents/`) | Claude Model | Antigravity Wrapper (`.agents/agents/`) | Antigravity Target & YAML | `mainAgent` | Tool Scope |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| 0 | **Main / Lead** | `CLAUDE.md` | `opus` | `AGENTS.md` | `Gemini Neon (high–xhigh)` | — | Orchestration, contracts, final gates & PRs (never writes feature code) |
| 1 | **Platform (Backend)** | `platform.md` | `sonnet` *(escalate `opus` on Auth/Schema/Transaction or 2 rejections)* | `platform.md` | `Gemini Neon (high)` · `inherit` *(escalate `xhigh` on same triggers)* | `false` | Owned backend paths + unit/integration tests |
| 2 | **Front-end** | `frontend.md` | `sonnet` | `frontend.md` | `Gemini Neon (medium–high)` · `inherit` *(`medium` routine UI/i18n · `high` complex state)* | `false` | Owned UI/i18n paths + component tests |
| 3 | **Tech Lead** | `tech-lead.md` | `opus` | `tech-lead.md` | `Gemini Carbon (medium–high)` · `pro` | `false` | **No Edit/Write** (`view_file`, `grep_search`, `find_by_name`, `list_dir`, `run_command`) |
| 4 | **QA & Test** | `qa-test.md` | `sonnet` | `qa-test.md` | `Gemini Helium (high)` · `flash` | `false` | Read + E2E + clear small bugfixes only (`qa:`; 1-round cap; no `waitForTimeout`/skip) |
| 5 | **Security & Privacy** | `security-privacy.md` | `opus` | `security-privacy.md` | `Gemini Carbon (medium–high)` · `pro` | `true` | **STRICT Read-Only** (`view_file`, `grep_search`, `find_by_name`, `list_dir`) |
| 6 | **Secretary** | `secretary.md` | `haiku` | `secretary.md` | `Gemini Helium (medium)` · `flash` | `false` | Docs only (`*.md`, non-code `docs/**`, `docs/HANDOFF.md`; never code or `CHANGELOG.md`) |
| 7 | **Architect & Research** | `architect.md` | `opus` | `architect.md` | `Gemini Carbon (high)` · `pro` | `false` | Docs + web research (`docs/adr/**`, `docs/design/ARCHITECTURE.md`, `docs/research/**`; no app code) |
| 8 | **OPS & Release** | `ops-release.md` | `sonnet` | `ops-release.md` | `Gemini Helium (high)` · `flash` | `false` | CI, Next.js config, email/backup docs, `CHANGELOG.md` (no push/merge/tag/release) |
| 9 | **UX & Brand** *(project-specific)* | `ux-brand.md` | `opus` | `ux-brand.md` | `Gemini Neon (high)` · `inherit` | `false` | Design specs, wireframes, SVG/sprite scripts (`docs/design/**`, `src/components/doodle/**`) |
| 10 | **PWA & Offline** *(project-specific)* | `pwa-offline.md` | `opus` | `pwa-offline.md` | `Gemini Neon (high–xhigh)` · `inherit` *(`xhigh` for sync/queue/race conditions)* | `false` | Offline queue, SW, manifest, timers (`src/pwa/**`, `src/lib/offline/**`, `src/app/serwist/**`) |
| 11 | **Catalog & i18n** *(project-specific)* | `catalog.md` | `sonnet` | `catalog.md` | `Gemini Neon (medium–high)` · `inherit` | `false` | Exercise catalog data + seed scripts/tests (`content/exercises/**`, `scripts/seed*.ts`, `docs/content/**`) |

## Operational Policies (v2)

- **Speed Tracks & Lean Dispatch:**
  - **Track S (Express):** ≤ 3 files, no Schema/Auth/core API → Micro-Contract (5 lines) → 1 Dev → Tech Lead (quick diff review) → PR *(skip QA/Security; docs-only may skip Tech Lead)*.
  - **Track M (Standard):** Standard feature → Full Contract → Dev (parallelizable) → Tech Lead → QA → Secretary → PR.
  - **Track L (Heavy):** Schema/Migration, Auth/RBAC, Sync/Offline, PDPA/Health data, or major refactor → Architect (ADR if needed) → Contract (`boss` approval) → Dev (escalate `opus` / `Gemini Neon (xhigh)` on risky areas) → Tech Lead → QA ∥ Security → Secretary → PR.
- **Single-Gate SHA Verification:** Dev runs full gates on the latest commit and records Commit SHA + real output in the Contract `## Execution Log & Checkpoint`. Tech Lead checks `git rev-parse HEAD` against that SHA: if matching and green, perform deep diff review + targeted tests only; if mismatched or suspicious, run the full gate suite.
- **Two-Strike Escalation:** After 2 consecutive rejections (`REQUEST CHANGES` / `FAIL`) on the same issue, Tech Lead/QA flags `[ESCALATION REQUIRED]`. Main immediately upgrades the model (`sonnet` → `opus` or `Gemini Helium` → `Gemini Neon (high)` → `Gemini Neon (xhigh)` / `Gemini Carbon (high)`) or stops to consult the boss.
- **Strict Sequential Relay & Hot-Swap:** Run **one harness at a time** (never edit the same branch concurrently in Claude Code and Antigravity). Follow Crash-Safe Micro-Commits (1 task = 1 commit + check `[x]`) and the 4-Step Takeover Protocol in `AGENTS.md` and `docs/HANDOFF.md` when handing off or taking over mid-contract.
- **Direct deep security audit:** Because `security-privacy` has `mainAgent: true`, you can launch it directly via `/agents` on **Gemini Carbon** with `/effort high` for high-risk auth, sync, or PDPA audits.
- **Public-repo hygiene:** Never store secrets, PII, or local machine paths in `.agents/`. Local-only overrides (such as `.agents/settings.local.json`) are ignored by `.gitignore`.
