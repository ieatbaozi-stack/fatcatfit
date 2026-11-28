# Antigravity Model Routing (Gemini 4)

This folder (`.agents/`) is a **thin wrapper** layer for Antigravity on top of `.claude/agents/`, which remains the **Single Source of Truth** for all role definitions, file boundaries, and checklists. Never duplicate full prompt bodies from `.claude/` into `.agents/`.

## Main Window (User-Controlled)

| Surface | Target Gemini 4 Model | Recommended `/effort` | Notes |
| :--- | :--- | :--- | :--- |
| Main Chat Window (Orchestration / Lead) | **Gemini 4 Neon** | `high` (bump to `xhigh` for complex cross-file design or debugging) | Set manually in the Antigravity UI; subagents with `model: inherit` run on this tier. |

## Subagent Routing Table

Antigravity YAML currently supports `model: inherit | flash | pro` and does not expose a per-subagent `effort` key. Use the table below as the operational guide when invoking subagents or launching a `mainAgent` directly via `/agents`.

| Agent | Category | Target Gemini 4 Model | Recommended `/effort` | YAML `model` | `mainAgent` | Tool Scope | Source of Truth |
| :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| `architect` | A | Gemini 4 Neon | `high` (`xhigh` for major ADRs / data-model changes) | `inherit` | `false` | Standard (docs in `docs/adr/**`, `docs/design/ARCHITECTURE.md`) | `.claude/agents/architect.md` |
| `platform` | A | Gemini 4 Neon | `high` | `inherit` | `false` | Standard (coding + unit/integration tests) | `.claude/agents/platform.md` |
| `frontend` | A | Gemini 4 Neon | `high` | `inherit` | `false` | Standard (coding + component tests) | `.claude/agents/frontend.md` |
| `pwa-offline` | A | Gemini 4 Neon | `high` (`xhigh` for offline sync / queue / race conditions) | `inherit` | `false` | Standard (coding + offline tests) | `.claude/agents/pwa-offline.md` |
| `ux-brand` | A | Gemini 4 Neon | `high` | `inherit` | `false` | Standard (design specs, SVG/sprite scripts) | `.claude/agents/ux-brand.md` |
| `catalog` | A | Gemini 4 Neon | `high` | `inherit` | `false` | Standard (catalog data + seed scripts/tests) | `.claude/agents/catalog.md` |
| `ops-release` | A | Gemini 4 Neon | `high` | `inherit` | `false` | Standard (CI, Next.js config, release scripts/docs) | `.claude/agents/ops-release.md` |
| `qa-test` | B | Gemini 4 Hydrogen | `high` (`medium` for tiny PRs) | `flash` | `false` | Read + test-run + E2E/small bugfix per source agent (respect `AGENTS.md` E2E port rule when Claude Code is active) | `.claude/agents/qa-test.md` |
| `researcher` | B | Gemini 4 Hydrogen | `high` (`medium` for quick lookups) | `flash` | `false` | Read + web lookup + write `docs/research/**` only | `.claude/agents/researcher.md` |
| `secretary` | B | Gemini 4 Hydrogen | `medium` (`high` for full round-close audit) | `flash` | `false` | Read + test-run + edit `*.md` / `docs/**` only (never code) | `.claude/agents/secretary.md` |
| `security-privacy` | C | Gemini 4 Carbon | `medium` (routine); `high` (high-risk PRs / auth / PDPA deep audit) | `pro` | `true` | **STRICT Read-Only** (`view_file`, `grep_search`, `find_by_name`, `list_dir`) | `.claude/agents/security-privacy.md` |

## Usage Notes

- **Direct deep security audit:** Because `security-privacy` has `mainAgent: true`, you can launch it directly via `/agents` on **Gemini 4 Carbon** with `/effort high` for high-risk auth, sync, or PDPA reviews. It is strictly read-only in Antigravity and returns findings for the Lead or owning coding agent to patch.
- **Coexistence with Claude Code:** Follow `AGENTS.md` and `docs/HANDOFF.md` for worktree isolation (`ag/<topic>`), branch rules, and E2E port safety.
- **Public-repo hygiene:** Never store secrets, PII, or local machine paths in `.agents/`. Local-only overrides (such as `.agents/settings.local.json`) are ignored by `.gitignore`.
