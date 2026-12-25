# Bonsai Marketplace

Skills and apps for [Bonsai](https://bonsai.yaklabs.ai), made by YakLabs. Browse them at
[bonsai.yaklabs.ai/get](https://bonsai.yaklabs.ai/get).

## Get something into Bonsai

Browse items on [bonsai.yaklabs.ai/get](https://bonsai.yaklabs.ai/get). The next Bonsai release builds this marketplace in, with nothing to set up, and each item's page gets an Open in Bonsai button.

## How publishing works

- Only YakLabs staff can merge to `main`, and every change needs a review.
- Each merge to `main` runs [`publish.yml`](.github/workflows/publish.yml):
  1. It regenerates `marketplace.index.json` with [`tools/validate.mjs`](tools/validate.mjs) and checks the tree with [`tools/check-tree.mjs`](tools/check-tree.mjs).
  2. It stamps the index with a rising `sequence` and the `yanked` list ([`tools/publish-index.mjs`](tools/publish-index.mjs)).
  3. It signs the index with the repository's Ed25519 key ([`tools/sign.mjs`](tools/sign.mjs)).
  4. It pushes the signed snapshot to the `release` branch, unless `release` already has a higher `sequence`. Re-running an old publish run stops here; start a new one with "Run workflow" instead.
- Bonsai reads only `release`. It refuses anything whose files do not match the signed index.
- `main` carries no generated files. Never commit `marketplace.index.json` or `marketplace.index.sig` there.

## The signing key

- The private key lives in Doppler, project `bonsai-marketplace`, config `prd`, as `MARKETPLACE_SIGNING_KEY`. Doppler syncs it to this repository's `release-signing` environment, which only `main` may use. Change it in Doppler, never in GitHub's secret settings: the next sync overwrites a value set there.
- Its public half is built into Bonsai (`FIRST_PARTY_MARKETPLACE.signingKeys` in the Bonsai app source). To rotate, add the new public key to Bonsai and ship that release to every channel first, then set the new private key in Doppler. A Bonsai that only knows the old key refuses everything signed with the new one. The secret's note in Doppler has the full steps.

## Add a skill or an app

- **Skill:** create `<name>/SKILL.md` at the repository root (start at `metadata.version: 0.1.0`). Add `{ "path": "<name>", "category": "<id>" }` to `skills` in `marketplace.json`.
- **App:** create `plugins/<name>/kay-plugin.json`. Give it a `compatibility.sdk` range that covers every production Bonsai we still support. Add it to `plugins` in `marketplace.json`.
- An app imports only from its own folder, its `tsconfig`/`jsconfig` (`extends`, `baseUrl`, `paths`) stays in that folder too, and nothing goes at the repository root or in `plugins/` named `package.json`, `tsconfig.json`, `jsconfig.json` or `node_modules`: Bonsai refuses the whole marketplace if one appears there ([`tools/check-tree.mjs`](tools/check-tree.mjs) checks both).
- Check locally with `node tools/validate.mjs --fix && node tools/check-tree.mjs && node tools/publish-index.mjs --sequence 1`, then open a pull request. Don't commit the generated index.

## Pull an item

Add its path to [`yanked.json`](yanked.json) and merge. Bonsai stops loading it at its next sync, even where it is already installed. Removing the folder alone is not enough: Bonsai keeps an installed copy of an item that disappears.
