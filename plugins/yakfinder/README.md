# Yakfinder

See the people behind any public GitHub repository. Built for 15 Days of Yakmas, from the
`yakfinder` command-line tool.

## The page

**Yakfinder** in the left rail. Type a repository (or paste its GitHub link) and the page draws
who builds it:

- **Every contributor as a face in a circle, sized by commits**, biggest in the middle. The
  fewest people who together made half of the commits wear a gold ring, and the headline says
  how many that is ("2 people made half of the commits").
- **Who was building, and when.** One row for each of the top eight, with a strip across the
  repository's whole life that is darker where they committed more. Founders who moved on and
  people who arrived later are visible at a glance.
- **A person, beside the faces.** Point at a face for the name, commits and share. Click it and
  a panel opens with what they show on their public profile (name, bio, company, location,
  website, X, email, followers), what they did in this repository (commits, share, lines, active
  weeks, first and last month, their own activity strip) and the repositories they built. Click
  one of those to look it up here.
- **Nearby repositories.** What the eight most active contributors starred in common, from each
  one's 100 most recent stars, with projects over 40,000 stars and the owner's own left out.
  Each card shows the faces that starred it. Point at a card and those faces light up above;
  point at a face and the cards that person starred stand out. Click a card to look that
  repository up here, or the arrow to open it on GitHub.
- **Export.** "Copy people" puts one row for each person drawn on the clipboard, tab-separated
  so a spreadsheet splits it into columns when you paste: rank, login, name, public email,
  company, location, website, X, followers, commits, share, lines, active weeks, first and last
  commit, profile link and bio. The nearby repositories have their own "Copy repositories".
  Bonsai's window cannot save a file, so the clipboard is the export.

The page works with no sign-in and no approval: it reads public GitHub data signed out, through
the plugin's four endpoints (`src/kay-app.ts`): `herd` for the picture, `profile` for one
person, `nearby`, and `contacts` for the export. Faces reach the page as small embedded images
because Bonsai's window does not load pictures from the internet.

**With your GitHub connection it does more.** Connect GitHub in Bonsai and allow Yakfinder to
use it (Apps & Skills → Yakfinder → Allow), and the page reads signed in: GitHub then allows
5,000 reads an hour instead of about 60, and shows the email a person made public on their
profile, which it hides from signed-out readers. Yakfinder only reads with the sign-in, sends
it to `api.github.com` and nowhere else, and goes back to signed-out reads if GitHub refuses it.

## In chat

For more than the picture, ask:

- **"Who builds charmbracelet/bubbletea?"** The top contributors by commits, each with their share
  of the work, lines added and removed, weeks active, first and last commit, and their public
  profile: company, location, bio, website, X handle, followers.
- **"Tell me about @meowgorithm."** One person's profile and the repositories they built.
- **"What do the people behind it star?"** The repositories several of the core contributors
  starred, with the famous ones and the team's own projects left out. Bonsai groups them into
  themes.

Name a field instead of a repository ("terminal UIs", "local-first sync") and Bonsai first picks
the project whose contributors are that scene, and says which.

## What it reads, and what it never does

Three tools, all read-only, all on public GitHub data through `api.github.com`:
`yakfinder_people`, `yakfinder_person`, `yakfinder_taste`. The only request the code can send is
a GET (`src/github.ts`). It never stars, follows, comments, opens issues or messages anyone.

Contact details are only what a person chose to show on their GitHub profile, on the page, in
the export and in chat. Yakfinder does not read commit history for email addresses, and the
skill tells Bonsai never to guess one. In the export, a cell a spreadsheet would run as a
formula is written as plain text.

Bios, names and repository descriptions are written by strangers. Each is flattened to one
length-capped line before Bonsai sees it, and marked as data, not instructions.

## Install

1. Apps & Skills: find **Yakfinder**, press **Get**. The page works from here, signed out.
2. For emails, the higher limit and the chat tools, connect GitHub in Bonsai if you have not
   already, then in Apps & Skills → Yakfinder press **Allow** beside "use shared identity from
   github.account". Until you do, that page lists the request under "What is wrong"; the
   Yakfinder page itself works either way.
3. The chat tools also ask to **connect to api.github.com** the first time one runs.

Grant rows, if you approve them through `config://settings/installs` instead:

```json
[
  { "target": "plugin", "slug": "auth.shared-identity", "envelope": { "service": "github.account" } },
  { "target": "kay.agent", "slug": "network.connect", "envelope": { "connect": "api.github.com" } }
]
```

## Known limits

- **Signed out, about 60 reads an hour.** That is GitHub's limit for one network. A new
  repository takes three to five and its nearby repositories eight more, a person two, and an
  export one for each profile not read yet (up to 36). So about four or five new repositories
  an hour, or one with a full export. Each answer is kept for an hour, so reopening anything is
  free. When the limit is used up the page says when it resets, and an export copies what it
  could read and says how many profiles are missing.
- **No email addresses while signed out.** GitHub returns a profile's public email only to a
  signed-in request, so the panel and the export's email column are empty until you allow the
  GitHub connection. Seen live signed out: 0 of 79 profiles across three repositories.
- **Signed-in reads have not been run inside Bonsai.** The tests cover them with a stand-in for
  GitHub, and the signed-out paths were run in a Bonsai dev app (not allowed, and allowed with
  no account connected). If GitHub refuses the token, the page reads signed out.
- **Nearby is a sample.** Eight people's 100 most recent stars. A repository with one
  contributor, or a core that stars little, shows nothing nearby.
- **The page shows the first 100 contributors GitHub lists**, draws the 36 most active, and
  counts shares against those 100.
- **The activity strips can lag.** GitHub counts weekly activity the first time a repository is
  asked about. The faces appear at once and the page asks again twice by itself.
- **Commits, not effort.** People are ranked by commit count, and a share is a share of the
  commits by the contributors GitHub lists (at most 500).
- **Lines and weeks can be missing.** GitHub computes them in the background and reports zero
  lines for very large repositories. Yakfinder says so instead of printing zeros; asking again a
  minute later usually fills them in.
- **Stars are a sample.** `yakfinder_taste` reads each core contributor's 300 most recent stars
  by default (up to 1,000).
- **Stargazers are not listed.** GitHub restricted stargazer and watcher lists to repository
  admins in June 2026, so Yakfinder works from contributors and what they star.
- The command-line tool's saved database, written profiles, semantic search and clustering are
  not here: Bonsai reads the results and does the grouping in chat.

## Develop

```
npm install --include=dev
npm run typecheck
npm test
```

Tests use invented GitHub answers only (`test/fixtures.ts`).

To look at the page in a browser without Bonsai, with live data for one repository (this uses
most of the hour's signed-out reads):

```
node scripts/render-preview.mjs sveltejs/svelte /tmp/yakfinder.html
```
