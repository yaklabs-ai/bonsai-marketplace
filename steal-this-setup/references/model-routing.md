# Translating model-routing and orchestration setups

Many viral setups are about **which model plays which role**, for example:

> "Neon as the main agent, Fable 5.2 as the advisor, Opus 5.5 as the subagent, Astra 6.2 reviews the code."

Bonsai supports these setups directly across four real layers. Always inspect the person's live models and current settings before proposing edits.

## 1. Check live model availability first

1. Run `list models://tier` to see what `small`, `medium`, `large` and `ultra` resolve to right now.
2. Run `search models://` for each model name mentioned in the post (for example `neon`, `fable`, `opus`, `astra`, `sol`).
3. Keep only entries whose status is `availability: available`, recording the exact `modelReference` (such as `bonsai/gemini-4-neon`, `anthropic/claude-fable-5-2`, `openai-codex/gpt-6.2-astra`).
4. Respect Bonsai's subagent pinning rule:
   - A subagent can pin an exact `model` (like `openai-codex/gpt-6.2-astra` or `anthropic/claude-opus-5-5`) when the person has their own connected provider route for it, or a bare model id when an eligible provider serves it.
   - An agent cannot directly pin a **Bonsai-hosted** Anthropic or OpenAI model in `agent_spawn` (only the person chooses those in the model picker). For Bonsai-hosted setups, use Bonsai's **tiers** (`medium`, `large`, `ultra`), `vendor` / `notVendor` (for independent cross-vendor checks), or map the tier itself in `config://settings/modelPrecedence` (`personalTierSlots` or `providerTierOverrides`, which the person approves).
5. If a named model is `unavailable` on every provider the person has connected, never fake it: offer either the closest available model on their account or connecting the missing provider.

## 2. Read current settings and schema so rollback is exact

Before proposing any setting change, read `config://schema` for the exact accepted field shapes, and read the live values:

- `config://settings/defaultProvider` and `config://settings/defaultModelReference`
- `config://settings/modelPrecedence` (check existing `personalTierSlots`, `providerTierOverrides`, `enabledPrecedence`)
- `list memory://preferences` (check if an older model-routing preference already exists so you update or supersede it cleanly rather than leaving conflicting rules)

Record whether each key **was previously unset** or its exact prior nested value so rollback works without leaving stale overrides behind.

## 3. Place each role in the right Bonsai layer

| Role in the viral setup | Where it lives in Bonsai | Why |
| --- | --- | --- |
| **Tier or main session default** ("use Neon as my main agent", "Ultra is always X") | `config://settings/modelPrecedence` (`personalTierSlots` for per-tier pins across providers, or `providerTierOverrides` per provider), or `defaultProvider` + `defaultModelReference` (check exact shape in `config://schema`), or the person's model picker | Takes effect on new chats once the person approves the settings diff. Prefer `edit` on the single key over replacing the whole block. Only use `config://settings/agentOverrides` when explicitly patching a shipped built-in agent definition from `agents://`. |
| **Standing orchestration & delegation rules** ("use Fable as advisor, Opus for subagents, Astra to review code") | `memory://preferences/<slug>` (for example `memory://preferences/model-routing-coding`) | Preference notes are retrieved by relevance before matching work in future sessions, so future chats find and apply the person's routing preferences before coding, delegating or reviewing, even when they don't name a skill. |
| **Repeatable multi-model workflow** ("plan with A, implement with B, adversarial review with C") | `skill://user/<slug>` | Encodes the exact sequence, `agent_spawn` parameters (`model`, `tier`, `vendor`, `notVendor`), handoff shape and verification gate. |
| **Scheduled job on a specific tier** | `bonsai://automations` (`tier` field on `spawn-session`) | Keeps scheduled background jobs on the right cost/quality tier. |

## 4. Shape the preference note so future sessions retrieve and obey it

Read `skill://memory/authoring` and `help memory://preferences/<slug>` before writing. Make the preference note work reliably in future chats:

- **Description** (the trigger line surfaced by recall and search): state plainly when to read it, for example: *"Read before coding, spawning subagents, asking for a second opinion, or reviewing a PR: active multi-model routing preferences (main agent, advisor, subagents, reviewer) and exact revert steps."*
- **Body**:
  - Name the scope clearly (for example coding & PR work only, or research & writing).
  - List each role, its exact verified `modelReference` (or tier / `notVendor` rule), and when to invoke it.
  - State the fallback if a pinned provider is temporarily unavailable, quota-limited, or if subagent tools are absent in a session.
  - Include a **Source & revert** section recording where the setup came from, when it was adopted, and exact rollback steps.
- Do not overwrite unrelated preferences. If the person already has a routing preference for the same scope, ask whether to replace it or keep the new one scoped to a specific task type.

## 5. Exact rollback rules (never leave stale config behind)

Remember how `config://settings/<key>` actually behaves (verify with `help config://settings/<key>`):

- Top-level keys refuse `null`. To clear a previously unset string key such as `defaultModelReference` or `defaultProvider`, write an empty string (`""`).
- Nested objects such as `modelPrecedence` deep-merge, so writing a partial object will **not** delete a nested override you added. Record the exact nested keys added (`personalTierSlots.<tier>` or `providerTierOverrides.<provider>.<tier>`) and revert them by restoring their recorded prior value or setting the nested entry to `null` where `config://schema` allows it (check `config://schema` first; prefer `edit`).
- Always include a **Try it & undo** block on the Blueprint page and in chat with:
  - one concrete prompt to try in a new session (so new defaults and preferences take effect);
  - one plain sentence to undo (*"Undo my stolen coding model setup from Dec 9"*) plus the exact addresses to delete or restore.
