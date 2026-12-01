# content.json for the Year in Review builder

`scripts/build.py` reads `content.json` and renders the site. Strings are plain text (the builder escapes them). Optional keys can be left out. Fields starting with `share_` replace their plain counterpart in the share version.

```json
{
  "title": "2026 Year in Review",
  "kicker": "Your 2026, from your email and calendar",
  "cover_title": "The year you started something.",
  "cover_lede": "One or two sentences on what this page is.",
  "footer_left": "Jan 1 - Dec 1",

  "numbers_title": "It was a lot.",
  "numbers": [{"n": "120", "l": "work meetings", "c": "moss-t"}],

  "turn_title": "Then you jumped.",
  "turn_lede": "One sentence naming the change and when it happened.",
  "eras": [{"n": "4", "l": "meetings a week before the new job"}, {"n": "15", "l": "a week after it", "c": "coral-t"}],

  "monthly_title": "October was the busiest month.",
  "monthly_note": "Optional: where a month is an undercount and why.",
  "monthly": [{"m": "Jan", "v": 20}],

  "beats_chunks": [
    {"kicker": "January - May", "title": "The before.", "beats": [
      {"when": "March", "title": "Ran a 10k.", "detail": "March 14.",
       "share_title": "optional", "share_detail": "optional"}
    ]}
  ],

  "people_title": "Who you spent it with.",
  "people_lede": "Ranked by meetings together.",
  "people": [{"name": "Full Name", "sub": "First meeting in April", "share_sub": "Teammate, first meeting in April", "meetings": 40}],

  "habits_title": "Your calendar has a type.",
  "hours": {"9": 30, "10": 42},
  "habits": [{"n": "60%", "l": "of your meetings were exactly 30 minutes"}],

  "email": {"title": "You wrote back. A lot.", "lede": "optional",
            "stats": [{"n": "800", "l": "emails sent", "share_l": "optional"}]},

  "places_title": "You were not home a lot.",
  "places_stats": [{"n": "6", "l": "trips"}],
  "places": ["Lisbon", "Chicago"],

  "life_kicker": "Outside work",
  "life_title": "And somehow, a life.",
  "life": [{"n": "3", "l": "weddings", "share_l": "optional"}],

  "closer": "One sentence tying the year's biggest numbers together.",
  "closer_kicker": "2026",
  "closer_sub": "Here's to next year.",
  "closer_footer": "Made by Bonsai from your email and calendar.",
  "footer_right": "bonsai.yaklabs.ai"
}
```

Notes:

- `c` on a number picks its color: `moss-t`, `gold-t`, `sky-t` or `coral-t`.
- `hours` maps a start hour (0-23, in the person's time zone) to the count of meetings starting then; the chart labels its first, peak and last hour.
- Omit `email` entirely when no mailbox was read; the inbox chapter is then skipped.
- `beats_chunks` should be three chunks; the builder colors them in turn.
- In the share version every `people[].name` becomes its first initial.
