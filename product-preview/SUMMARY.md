# Record a product preview

Records a short, captioned GIF of a real product flow or a matched before/after comparison.

## Hard rules

- Show the real product doing the real flow, in under a minute.
- Keep actions at real speed; shorten only waits, each with a visible speed label.
- Put one plain caption above each scene.
- Never redraw answers, hide errors or alter the recorded UI; only a pointer and click rings are drawn.

## Set up the take

1. Plan three to six captioned scenes; for before/after, record the old version first, repeating the same task.
2. Use a running, signed-in dev or sandbox Chromium instance, discovering its real CDP endpoint, never assuming it.
3. Read the recording guide and copy the scripts to a writable folder; never edit the installed copy.
4. Write explicit prepare, run and cleanup hooks; cleanup stops only this take's own work.

## Protect real data

- Use invented demo content and sandbox destinations; never change real accounts for a demo.
- Assistant demo prompts, helpers' included, say "don't save anything"; that's no permission boundary, so withhold write tools where possible.
- Don't approve tool or sign-in prompts while recording.
- Compare writable files before and after the take; report changes, never reverting unrelated work.

## Record and review

1. Record without resizing, navigating or touching the page, warning the person if it needs the screen.
2. Wait on real UI state at each scene boundary, and retake anything broken.
3. Show every relied-on key press as keycap tiles, then encode the GIF.
4. Inspect the outputs for true captions, readability and private content; verify saving or persistence separately if claimed.

## Deliver

- Archive the reproduction files and a README saying what was and wasn't verified.
- Keep working scripts and private raw footage out of public repositories.
- In Bonsai, publish the final GIF and open it for the person.
- A presentation page or cover is optional; if brand assets are requested, use only authorized ones.
- Posting or sending needs approval of the exact destination, text and attachments.
- Done means it's viewable, the take's work is stopped, side effects are checked, and files are findable.
