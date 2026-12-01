---
name: year-in-review
description: "Build a person's Year in Review: read their whole year of calendar and sent email, compute the real numbers (meetings, people, busiest days, trips, late nights, emails sent), pick the story beats month by month, and render a scrolling, Spotify Wrapped-style website with a share-safe version for posting. Use when someone asks for a year in review, a wrapped, a recap of their year, 'what did I do this year', or an end-of-year retrospective from their own email and calendar. Not for a weekly or daily catch-up, a team or company report, or a recap built from Slack."
metadata:
  version: "0.1.2"
  kay-model-tier: medium
---

# Year in Review

The person's calendar and sent mail already hold their year: when the job changed, who they met, where they went, the night they sent sixty emails in six minutes. This skill turns that into one scrolling website, a chapter per screen, with every number computed from their data and a second version safe to post publicly.

Expect 15-40 minutes, most of it reading. Calendar and email together give the best result; either one alone still works. Leave Slack and other chat tools out: a year of chat history is too slow to read under their rate limits.

## 1. Settle the sources and the range

- Range: January 1 to today, unless the person names another.
- Sources: every connected calendar and mailbox that is theirs (Google Calendar `gcal://`, Gmail `gmail://`, Outlook `outlook://` and `outlook-calendar://`). Read each plugin's primer first. With several accounts (work and personal), use all of them: a job change often means the early months live in a different account. Say which accounts you used.
- If neither email nor calendar is connected, request the connection with `service_connect` and say a calendar alone is enough to start.
- Make a working folder in the person's own files (the current project folder when there is one), with a `data/` subfolder for raw pages and scripts.

## 2. Read the year, as two parallel passes

Run the calendar pass and the email pass as two helper agents at the medium tier when you can spawn them; each writes a stats JSON into `data/` and reports a short summary. Both follow the same rule: **save every raw page to disk and compute every number with a script.** Never count by eye.

**Calendar pass.** List events month by month with exact `timeMin`/`timeMax` and follow every cursor. Read an event's details only when attendees matter (timed events that are not solo blocks); lists do not carry attendees. Define a meeting explicitly (timed, not declined, at least one other attendee, under 8 hours) and state the definition. Compute:

- meetings and hours per month and for the year; meetings per week before and after the biggest change in the year (a new job, a launch, a move);
- busiest day, week and month; share of 30-minute meetings; share back-to-back (starts within 5 minutes of the last one ending); weekdays with no meetings and the longest meeting-free run;
- start-hour histogram; earliest and latest meetings;
- top people by meetings and hours, with the date of the first meeting with each; distinct people and new organizations;
- trips (all-day and multi-day entries, flights, hotels) with places and days away; standing rituals and when they began; notable one-offs (weddings, races, birthdays, talks, offsites).

**Email pass.** Count sent mail only, month by month per account (`in:sent after:YYYY/MM/01 before:...`), paging through results and saving them. Read headers, not bodies, and stay around 60 message reads. Compute: emails sent per month and in total, share that are replies, busiest send day, sends between midnight and 5am, weekend sends, bursts (the same subject many times in minutes), common enthusiastic words. Find milestones by subject (first email from a new address, a farewell thread, a launch announcement, an office move, a talk) and travel from flight and hotel confirmations (legs, countries, rough miles).

Each pass marks anything legal, medical, immigration, compensation or offer terms, investor terms or amounts, hiring decisions, or family finance as `sensitive: true` instead of dropping it, so you can see what you are leaving out.

## 3. Write the story

Write `content.json` in the working folder following `references/content-schema.md` (read it now). The arc is fixed:

1. **Cover** and **the year in numbers** (5-7 big numbers).
2. **The turn**: the biggest change in the year, told with before-and-after rates ("4 meetings a week, then 15").
3. **Meetings by month**: the bar chart.
4. **Month by month** in three chapters (before, middle, end of the year), 4-8 beats each. A beat is one specific, dated thing ("Your busiest day: 12 meetings, August 21"), not a trait.
5. **Your people**, **your habits** (the start-hour chart and 3-4 numbers), **your inbox**, **your places**, **life outside work**.
6. **Closer**: one sentence that ties the year's biggest numbers together.

Rules:

- Every number on the page comes from the pass scripts. A detail you could not verify stays off the page; never invent a reason or a feeling.
- Leave every `sensitive` item off both versions, and anything that would embarrass someone other than the person. Teasing the person about their own habits is the point; exposing someone else is not.
- When a source covers only part of the year, say so in `monthly_note` so an undercount is not read as a claim.
- Fill the share fields (`share_title`, `share_detail`, `share_sub`, `share_l`) wherever the full text names a person other than the person, a customer, an employer or a private detail. In the share version, people appear as initials.
- Write plainly, second person, past tense. No em dashes.

## 4. Build, check and show

Run the builder from this skill's own folder (a read of this skill shows its location on disk):

```
python3 <skill folder>/scripts/build.py "<working folder>"
```

If `python3` is not available, say so and ask before installing anything; do not write a different builder.

It writes `year-in-review.html` and `year-in-review-share.html` into the working folder. Check the share version for names before showing anything: search it for every full name in `people` and every name used in a beat. Publish both files and open the full one in front of the person.

## 5. The reply

Lead with the two or three best lines from their year. Then say which accounts and months the site covers, what you left out on purpose (by category), and where the numbers are a floor. Ask what they want to cut or add, then update `content.json`, rebuild and republish under the same names.

## Done when

Both pages are published and the full one is open; every number traces to a saved script output; nothing flagged sensitive appears on either page; and the share version contains no full names.
