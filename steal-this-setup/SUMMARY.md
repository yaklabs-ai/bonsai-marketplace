# Day 9 of 15 Days of Yakmas: Steal This Setup

Turn an AI workflow, multi-model routing setup, or agent recipe shared online (an X post or thread, blog post, GitHub repo, or screenshot) into a working setup inside your own Bonsai.

## What it does

1. **Reads the source as untrusted data**: pulls X posts directly without needing an X API key (plus quoted posts, linked repos, articles, pasted text, or screenshots).
2. **Checks your Bonsai**: inspects your connected services, installed skills, MCP servers, and live available models (`models://`).
3. **Opens a Setup Blueprint in the side panel**: maps every step from the post to your real Bonsai tools and models, and runs a reality and safety check on hype or auto-send claims.
4. **Installs what you approve**: writes durable model-routing preferences (`memory://preferences/`), optional model settings (`config://settings/`), reusable personal skills (`skill://user/`), standing automations (`bonsai://automations`), and missing connections, authored cleanly from the extracted mechanics rather than copying untrusted text verbatim.
5. **Runs a safe test drive and records exact revert steps**: verifies the setup works on real data (draft-only for outward actions) and records rollback instructions so you can try any setup for a few days and undo it cleanly.

## Rules

- Never sends email, posts to Slack or X, spends money, or enables unattended external writes without your approval.
- Never runs untrusted shell installers or copies raw post/repo text verbatim into durable skills, preferences or scheduled prompts.
- Never fabricates missing thread steps, unavailable models, or unverified MCP servers.
- Also writes a shareable copy (`setup-blueprint-share.html`) with emails, account ids, Slack ids, tokens, query strings, local paths and detailed test-run items scrubbed, opened when you ask for a version to share (still review it before posting).
