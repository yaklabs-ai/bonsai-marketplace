# setup-blueprint.json

`scripts/build.py` reads this file and writes `setup-blueprint.html` (private, with exact URIs and test-run details) and `setup-blueprint-share.html` (a shareable copy with emails, account ids, Slack ids, tokens, URL query strings, local paths and detailed test-run items scrubbed) into the same folder.

```json
{
  "title": "7am Founder Autopilot",
  "subtitle": "Reads overnight mail and Slack, preps external meeting briefs, drafts top replies in your voice, and audits dropped promises.",
  "status": "live",
  "date": "2026-12-09",
  "source": {
    "platform": "X",
    "author": "@alexbuilds",
    "url": "https://x.com/alexbuilds/status/2130000000000000001",
    "excerpt": "My 7am chief-of-staff setup: scans overnight Gmail + Slack, writes briefs for every external meeting, drafts my top 5 replies on Claude Fable, and runs an Opus pass to catch dropped promises.",
    "metrics": "142K views · 4.8K bookmarks"
  },
  "mappings": [
    {
      "from": "Overnight Gmail + Slack scan",
      "to": "Gmail (work) and Slack plugins in Bonsai",
      "status": "ready",
      "detail": "Both already connected; read-only scan scoped to last 14 hours."
    },
    {
      "from": "Briefs for every external meeting",
      "to": "Google Calendar + web & inbox context",
      "status": "ready",
      "detail": "Skips internal standups; opens one clean brief per external call."
    },
    {
      "from": "Draft replies on Fable + Opus promise pass",
      "to": "Model routing preference + subagent roles",
      "status": "ready",
      "detail": "Saved to memory://preferences/morning-autopilot-models with verified models."
    },
    {
      "from": "7am weekday cron job",
      "to": "Bonsai standing automation (0 7 * * 1-5)",
      "status": "ready",
      "detail": "Runs automatically weekdays at 7:00 AM in your local time zone."
    },
    {
      "from": "Auto-sends routine replies",
      "to": "Drafts only (approval-gated)",
      "status": "flagged",
      "detail": "Changed from auto-send to Gmail and Slack drafts so nothing goes out without your click."
    }
  ],
  "model_routing": [
    {
      "role": "Orchestrator & triage",
      "requested": "Fast default",
      "resolved": "models://tier/medium (Claude Sonnet 5.5)",
      "availability": "available"
    },
    {
      "role": "Reply drafting",
      "requested": "Claude Fable 5.2",
      "resolved": "anthropic/claude-fable-5-2",
      "availability": "available"
    },
    {
      "role": "Dropped-promise audit",
      "requested": "Claude Opus 5.5",
      "resolved": "models://tier/large (Claude Opus 5.5)",
      "availability": "available"
    }
  ],
  "reality_checks": [
    {
      "kind": "safety",
      "title": "Auto-sending turned into draft-only",
      "detail": "The original post claimed unattended sends. Bonsai prepares drafts and stops until you press Send, unless you add a standing permission rule."
    },
    {
      "kind": "note",
      "title": "Slack rate limits respected",
      "detail": "Scoped to mentions, DMs and active channels instead of crawling full workspace history."
    }
  ],
  "artifacts": [
    {
      "kind": "preference",
      "label": "Model routing preference",
      "uri": "memory://preferences/morning-autopilot-models",
      "detail": "Routes morning reply drafts to Fable 5.2 and promise audits to Opus 5.5 across future sessions.",
      "state": "installed"
    },
    {
      "kind": "skill",
      "label": "Reusable workflow skill",
      "uri": "skill://user/morning-founder-autopilot",
      "detail": "Run on demand anytime by asking for your morning founder autopilot.",
      "state": "installed"
    },
    {
      "kind": "automation",
      "label": "Weekday 7:00 AM schedule",
      "uri": "bonsai://automations/morning-founder-autopilot",
      "detail": "Next run: Thu Dec 10, 7:00 AM. Switch off anytime in Settings -> Automations.",
      "state": "installed"
    }
  ],
  "test_drive": {
    "summary": "Safe dry run finished in 38s, nothing sent or modified externally.",
    "highlights": [
      "3 external meetings prepped with recent email context",
      "4 reply drafts staged in your voice (awaiting your review)",
      "2 unclosed 'I'll send that' promises flagged from sent mail"
    ],
    "private_detail": "Read alex@acme.example (Gmail) and #founders (Slack)."
  },
  "revert": {
    "command": "Say 'undo my stolen 7am founder autopilot setup'",
    "steps": [
      "Delete memory://preferences/morning-autopilot-models",
      "Delete skill://user/morning-founder-autopilot",
      "Pause or delete the automation in Settings -> Automations"
    ]
  },
  "footer_note": "Recorded with a sample post and sample inbox."
}
```

## Field rules

- `status`: `"planned"` (before user approval) or `"live"` (after installation and test drive).
- `mappings[].status`: `"ready"`, `"needs_connect"`, `"adapted"`, or `"flagged"`.
- `model_routing`: optional; include whenever the setup names models or agent roles. `availability` is `"available"`, `"substituted"`, or `"unavailable"`.
- `reality_checks[].kind`: `"safety"`, `"hype"`, `"missing"`, or `"note"`.
- `artifacts[].kind`: `"preference"`, `"config"`, `"skill"`, `"automation"`, `"mcp"`, or `"connection"`. `state` is `"planned"`, `"installed"`, or `"pending_approval"`.
- `test_drive`: omit while `status` is `"planned"`. Put any account emails, channel names or personal details in `private_detail` so the share page strips them automatically.
- `revert`: include whenever any preference, config, skill or automation will be written so the user always sees how to undo it.
