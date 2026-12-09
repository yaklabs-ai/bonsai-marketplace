# Yak Runner

The endless runner from the offline page, with Yako in the lead, for the wait while Bonsai works.

Once a turn has been working for fifteen seconds, Yako stands just above the message box. Click him, or focus him and press Space, and the strip opens into the game: Space or the up arrow jumps, the down arrow ducks, M or the speaker mutes. Clicking away pauses the run; a click on the game goes on. When the reply lands, a run in progress pauses and folds to Yako with its score until the next message; a Yako who was only waiting leaves. A game you are still playing stays open through the next turn; a finished one makes way for a fresh wait. Keys reach the game only while it has focus, so Space in the message box still dictates.

Every sprite is drawn in code (shapes rasterized onto a pixel grid), so there are no image files. It uses the strip above the message box that Bonsai's own pills sit in (`registerPinnedInfo`), on a line of its own under them, lined up with the message box. It only reads whether Bonsai is working, sends nothing and has no tools; the best score and the mute stay in this window's local storage.

## Working on it

- `src/game.ts` is the game, `src/wait.ts` when Yako shows and folds, `src/chat.tsx` the strip above the message box.
- `node scripts/build.mjs` joins them into `kay-ui.tsx`, the one file Bonsai loads. Rebuild after any change in `src/`.
- `node --test test/*.test.ts` checks when Yako shows, folds, leaves or stays.
