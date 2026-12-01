# Year in Review

Builds a scrolling, Wrapped-style website of the person's year from their calendar and sent email, plus a share-safe version for posting.

## Sources

- Calendar and sent email only, from every account that is the person's; a calendar alone still works.
- Leave Slack and chat out: a year of history is too slow under rate limits.

## How it runs

1. Settle the range (Jan 1 to today) and the accounts; make a working folder with `data/`.
2. Run a calendar pass and an email pass, ideally as two parallel medium helpers.
3. Save every raw page to disk and compute every number with a script, never by eye.
4. Write `content.json` from `references/content-schema.md`: numbers, the turn, monthly bars, month-by-month beats, people, habits, inbox, places, life, closer.
5. Run `scripts/build.py <folder>`, check the share version for names, publish both, open the full one.

## Rules

- No unverified details, reasons or feelings on the page.
- Nothing flagged sensitive (legal, medical, immigration, pay, investor terms, hiring, family finance) on either version.
- Tease the person, never expose someone else.
- Note undercounts when a source covers only part of the year.
