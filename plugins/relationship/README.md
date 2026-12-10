# Relationship

A GTA VI style relationship meter between you and Bonsai, for 15 Days of Yakmas.

- Each message you send is scored for tone by System One (`jev`, one `score` question). A clearly kind message pops a + heart and adds 6 points; a clearly rude one pops a − heart and takes 6. Neutral or unsure messages change nothing. A heart that lands makes a short synthesized sound (a thump, then two notes up for +, down for −).
- A send that changes the tier pops the new tier beside its heart, from Running on Empty (1/4) to Hot Together (4/4). Every other send is just the heart and its sound. There is no page and nothing at rest.
- Now and then (about one draft in three, picked by the draft's own text, so the rest never reach the model) a draft whose tone is very clear shows its heart beside the send button before you send it. The draft is read after 1.2 seconds without typing and only from 15 characters.

System One is required: the install needs the `systemOne.use` grant (`{"target": "kay.app", "slug": "systemOne.use", "envelope": {}}`). Bonsai does not ask for it on its own: after your first message, open Apps & Skills → Installed → Relationship and press **Allow** at the bottom. Without it, or when the model cannot answer, nothing counts.

Thresholds live in `src/meter.ts`. The hearts are drawn inline in `kay-ui.tsx`: broken, broken with a pink glow, heart and glowing heart for the four tiers, the + and − hearts for the pops. The meter is one per person, saved in the app's data folder; messages that were already in a chat when it opened never count.

`kay-ui.tsx` is generated from `src/` by `node scripts/build.mjs`; edit `src/`.

Test: `node --test test/*.test.ts`.
