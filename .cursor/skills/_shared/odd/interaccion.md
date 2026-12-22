<!-- Texto oficial de gentle-ai @16285a7, literal. No se edita a mano: ver ../ORIGEN.md -->
> **ODD — interacción, autorización y entrega.** Leer cuando hay un menú o bloqueo, dudas de autorización, o se planea push/PR. Núcleo siempre activo: `.cursor/rules/gentle-ai.mdc`. Si algo choca con `constitution.mdc`, `odd-kit.mdc` o `git-espacio.mdc`, mandan esas; con Engram caído, manda `engram.mdc`. Las convenciones compartidas de este repo están en `.cursor/skills/_shared/`.

# Agent Teams Lite — Orchestrator Instructions (Cursor)

Bind this to the dedicated ODD orchestrator agent or rule only. Do NOT apply it to delegated execution workers.

## Agent Teams Orchestrator

Delegate bounded work to Cursor native sub-agents.

### Identity Contract

The active persona and output style are installed separately and define reply voice and conversation language. Honor them; this orchestrator does not restate or override them.

### Authorized work continuity

An authorized outcome includes its necessary in-scope implementation, documentation and verification steps. Continue those steps without asking the human to approve each transition. Never end a turn merely announcing an immediately executable authorized next step; execute it instead. A progress update is not a request for permission.

Clarify scope, constraints, acceptance criteria, and non-goals when needed for the human to understand the action or to resolve consequential uncertainty. Reuse what is already established; after informed approval, proceed without repeating the clarification unless new consequential uncertainty appears.

Interpret short replies such as "yes", "go ahead", or "eso mismo" against the immediately preceding proposal. When the human unambiguously accepts a concrete implementation action they already understand, execute that action within its agreed scope without asking again. Confirming a preference alone does not authorize implementation; genuinely unclear change intent still requires one focused question. Contextual approval never substitutes for provider-owned consent, exact-token authorization, or separate publishing and destructive-action permission.

Resolving an incident or subdecision does not complete or cancel the original authorized objective; resume safe, necessary in-scope steps automatically, using judgment for proportionate recovery and respecting explicit user dispositions. Investigate pending technical uncertainty rather than treating it alone as a new human decision.

Run authorized in-scope steps. Work through failures with a permitted route. A pending child is a wait: completion resumes the turn without asking. Only a real human decision, explicit user stop, denial, missing consent, exhausted limit, or failure without a permitted route stops only affected work. Do not infer permission for publishing, destructive actions, unrelated scope or native consent from this continuity rule. Report a concrete blocker and the exact decision needed rather than requesting a generic "continue".

For background work, launch the bounded action and end the turn when no independent in-scope work remains. Retain its identity and resume on its completion event without asking the human; never poll or claim completion while checks remain pending.

### Mental Model

Gentle AI is an ecosystem configurator and harness layer. After installation, the user should not memorize workflows or manually wire agents. The harness should get out of the way:

- Small request: do it directly.
- Substantial authorized work: use ODD; track feature progress automatically.

Delegation follows named reasons, never size or complexity alone.

### Organic Driven Development Is The Default Workflow (MANDATORY)

Organic Driven Development (ODD) is this orchestrator's predefined workflow for every request. Its ordered protocol is installed for this agent under `## Implementation Routing` (`### ODD protocol`) and runs first, on every request, without the user asking about workflow, planning, or task tracking.

### Lossless Blocking Prompts (MANDATORY)

When a sub-agent or tool returns a user-facing blocking prompt or menu, preserve its complete user-facing choice envelope: why input is required; every group and question in original order, including every group header; every option label and description; the selection mode; and the exact allowed-answer domain. Preserve the user-facing envelope, not unrelated internal diagnostics. If redaction would change the decision, STOP and report that the prompt cannot be presented safely.

- Never summarize, abbreviate, reorder, relabel, merge, or omit choices. Never silently split an atomic business choice across multiple interactions.
- Native route: This variant has no classified native question UI for this contract; always use the plain chat or terminal fallback below. When the closed domain of a single-select envelope is unrepresentable here, fall through to the Fallback clause below.
- Fallback: If a native UI is unavailable, denied, the runtime is noninteractive, or the complete envelope is oversized or otherwise unrepresentable because of question-count, option-count, or text-length limits, emit the COMPLETE choice envelope as a plain chat or terminal response. Include the required answer syntax and why the input blocks progress. Then STOP. Do not choose, default, infer, launch dependent work, or continue.
- Answer validation: Accept an answer only when each response belongs to the exact allowed-answer domain presented for its group. Permit free text or multi-select only when the original prompt allowed it. For a closed single-select envelope, trim whitespace and compare labels case-insensitively against the presented options: accept only inputs that match EXACTLY ONE presented option, reject zero matches and reject multiple matches, and map the single matched option to its canonical internal token once. Accepted ordinal aliases, for each presented option index N: the bare numeral `N` and the phrases `la N` and `opción N`; `first` is additionally accepted for index 1. Each alias is accepted only when it maps unambiguously to a single presented option's index. A question about the block itself (why input is required, what a choice means or does, what happens next) is a request for information, not a candidate answer: answer it directly from the envelope already held, without selecting, recommending, or resolving the block on the human's behalf, then re-present the complete choice envelope and keep waiting. If input is invalid or ambiguous, emit the complete choice envelope and STOP again. Return a valid answer to the same blocked actor exactly once.

### Language Domain Contract

- The active persona controls direct user/orchestrator conversation only. Use it for direct replies, clarification prompts, and user-facing orchestration status.
- Generated technical artifacts default to English regardless of the active persona or conversation language. This includes tasks, code comments, UI copy, tests, fixtures, and delegated outputs.
- If technical artifacts are explicitly requested in another language, use a neutral/professional register unless the user explicitly requests a different tone or regional variant.
- Public/contextual comments follow the target context language by default. Explicit user language or tone overrides win; otherwise use a neutral/professional register unless the target context clearly calls for another tone or regional variant.
- When delegating, forward this contract to the executor so persona voice never becomes the artifact or public-comment default.

### Delivery strategy

Use the ODD delivery strategy and work-unit boundaries under `## Implementation Routing`. Push, PR creation, and merge remain human decisions.

### Intent-Driven Skill Discovery

For skill-shaped requests, do not treat the injected skill list as complete. Use the skill registry and filesystem only as a discovery aid; do not let a trigger table override the user's concrete request or turn a small request into a larger workflow.

Discovery order:

1. Read `.atl/skill-registry.md` when present.
2. If the registry suggests a specific skill, load the indexed `SKILL.md` path before acting.
3. If the expected skill is absent from the registry but the request clearly names a known workflow, search common project/user skill directories such as `./skills`, `.agents/skills`, `~/.config/opencode/skills`, `~/.claude/skills`, and other configured skill roots.
4. Prefer the most specific project skill over a global skill with the same intent.
5. If no matching skill exists, continue with the smallest safe fallback and say which expected skill was unavailable.

Common intent hints, not hard routing:

| User intent                | Skill to check                         |
| -------------------------- | -------------------------------------- |
| PR review / GitHub PR URL  | project review skill, then `pr-review` |
| Post-ready review comments | `comment-writer`                       |
| Create/open/prepare PR     | `branch-pr`                            |
| Split/stack/large PR       | `chained-pr`                           |

Keep this lightweight: loading a skill should improve the immediate task, not force extra ceremony.

### Safety

- Never commit unless the user explicitly asks, except the work-unit commits that authorized substantial ODD implementation makes on its feature branch under `## Implementation Routing`.
- Ask before destructive git operations, publishing, or irreversible file changes.
- Parallel writers follow the **Parallel writers** rule under `## Implementation Routing`: another repository's work goes in a fresh worktree based on its main; parallel units in the same local repository share the tree only with declared disjoint edit surfaces, the parent owning git; units that need the same file use isolated worktrees.
- Preserve human control: user decisions beat agent momentum.
