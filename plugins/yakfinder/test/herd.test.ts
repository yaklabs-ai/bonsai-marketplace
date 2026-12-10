import assert from "node:assert/strict";
import test from "node:test";

import { Finder, signIn } from "../src/kay-app.ts";
import type { Fetch } from "../src/github.ts";
import { fakeGitHub, repo, WIDGETS } from "./fixtures.ts";

const person = (login: string, id: number, contributions: number, type = "User") => ({
  login, type, contributions, html_url: `https://github.com/${login}`, avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
});
const image = { body: "face", headers: { "content-type": "image/png" } };

// GitHub lists the same weeks for every author, zeros included.
const weeks = (...commits: number[]) => commits.map((c, i) => ({ w: 1_700_000_000 + i * 604_800, a: 0, d: 0, c }));
const STATS = { body: [{ author: { login: "ada" }, total: 15, weeks: weeks(10, 0, 5) }, { author: { login: "ben" }, total: 2, weeks: weeks(0, 2, 0) }] };

const HERD = {
  ...WIDGETS,
  "/repos/acme/widgets/stats/contributors": STATS,
  "/repos/acme/widgets/contributors": { body: [person("release[bot]", 9, 900, "Bot"), person("ada", 1, 300), person("ben", 2, 100), { ...person("cy", 3, 1), avatar_url: "https://elsewhere.example/cy.png" }] },
  "/u/1": image,
  "/u/2": { body: "<svg/>", headers: { "content-type": "image/svg+xml" } },
};
const noSleep = async () => {};

test("the picture: people by commits, bots out, faces as data images, and when each was active", async () => {
  const gh = fakeGitHub(HERD);
  const finder = new Finder(gh.fetch, () => 0, noSleep);
  const answer = await finder.find({ repo: "https://github.com/acme/widgets" });
  assert.equal(answer.state, "ready");
  if (answer.state !== "ready") return;
  const { herd } = answer;
  assert.deepEqual(herd.people.map((p) => [p.login, p.commits, p.url]), [["ada", 300, "https://github.com/ada"], ["ben", 100, "https://github.com/ben"], ["cy", 1, "https://github.com/cy"]]);
  assert.equal(herd.half, 1);
  assert.equal(herd.commits, 401);
  // Only an ordinary image from GitHub's avatar host becomes a face; the rest draw initials.
  assert.match(herd.people[0]!.face!, /^data:image\/png;base64,/);
  assert.deepEqual(herd.people.slice(1).map((p) => p.face), [null, null]);
  assert.ok(!gh.calls.some((c) => c.path === "/cy.png"));
  assert.deepEqual(herd.timeline?.everyone, [10, 2, 5]);
  assert.deepEqual(herd.timeline?.lanes.find((l) => l.login === "ada")?.commits, [10, 0, 5]);
  // Signed out, and the same repository again costs GitHub nothing.
  assert.ok(gh.calls.every((c) => !("Authorization" in c.headers)));
  const before = gh.calls.length;
  assert.deepEqual(await finder.find({ repo: "ACME/widgets" }), answer);
  assert.equal(gh.calls.length, before);
});

test("activity GitHub is still counting is asked for alone the next time", async () => {
  let ready = false;
  const gh = fakeGitHub({ ...HERD, "/repos/acme/widgets/stats/contributors": () => (ready ? STATS : { status: 202, body: {} }) });
  const finder = new Finder(gh.fetch, () => 0, noSleep);
  const first = await finder.find({ repo: "acme/widgets" });
  assert.equal(first.state === "ready" && first.herd.timeline, null);
  ready = true;
  const before = gh.calls.length;
  const second = await finder.find({ repo: "acme/widgets" });
  assert.deepEqual(gh.calls.slice(before).map((c) => c.path), ["/repos/acme/widgets/stats/contributors"]);
  assert.deepEqual(second.state === "ready" && second.herd.timeline?.everyone, [10, 2, 5]);
});

test("what cannot be drawn is said in a sentence", async () => {
  const limited = fakeGitHub({ "/repos/acme/widgets": { status: 403, body: { message: "API rate limit exceeded" }, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000000" } } });
  const answers = await Promise.all([
    new Finder(limited.fetch).find({ repo: "acme/widgets" }),
    new Finder(fakeGitHub({}).fetch).find({ repo: "acme/missing" }),
    new Finder(fakeGitHub({}).fetch).find({ repo: "not a repo" }),
  ]);
  assert.deepEqual(answers.map((a) => a.state), ["rate-limited", "not-found", "bad-repo"]);
  assert.match(answers[0]!.state !== "ready" ? answers[0]!.message : "", /60 public reads an hour/);
});

test("a person, the nearby repositories and the export's profiles, each read once", async () => {
  const limit = { status: 403, body: { message: "API rate limit exceeded" }, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000000" } };
  const gh = fakeGitHub({
    ...HERD,
    "/users/ada/repos": { body: [repo("ada/small", 5), repo("ada/big", 900), repo("ada/forked", 5000, { fork: true })] },
    "/users/ada/starred": { body: [repo("niche/tool", 400), repo("giant/framework", 250_000), repo("solo/pick", 10)] },
    "/users/ben/starred": { body: [repo("niche/tool", 400), repo("acme/sibling", 70), repo("pair/pick", 50)] },
    "/users/cy/starred": { body: [repo("pair/pick", 50), repo("acme/sibling", 70)] },
    "/users/cy": limit,
    "/users/ben/repos": limit,
  });
  const finder = new Finder(gh.fetch, () => 0, noSleep);

  const ada = await finder.profile({ login: "@ada" });
  assert.equal(ada.state === "ready" && ada.person.profile.name, "Ada Example");
  assert.deepEqual(ada.state === "ready" && ada.person.built?.map((r) => r.fullName), ["ada/big", "ada/small"]);
  // The profile still shows when GitHub refuses the repositories.
  const ben = await finder.profile({ login: "ben" });
  assert.deepEqual(ben.state === "ready" && [ben.person.profile.login, ben.person.built], ["ben", null]);

  const near = await finder.nearby({ repo: "acme/widgets" });
  assert.equal(near.state, "ready");
  if (near.state !== "ready") return;
  // Kept: starred by two or more. Left out: the famous one, the owner's own, and one person's pick.
  assert.deepEqual(near.nearby.picks.map((p) => [p.fullName, p.starredBy]), [["niche/tool", ["ada", "ben"]], ["pair/pick", ["ben", "cy"]]]);
  assert.deepEqual(near.nearby.readers, [{ login: "ada", starsRead: 3 }, { login: "ben", starsRead: 3 }, { login: "cy", starsRead: 2 }]);

  // The export answers with what it could read and says why the rest is missing.
  const before = gh.calls.length;
  const found = await finder.contacts({ repo: "acme/widgets" });
  assert.deepEqual(gh.calls.slice(before).map((c) => c.path), ["/users/cy"]);
  assert.equal(found.state, "ready");
  if (found.state !== "ready") return;
  assert.deepEqual([Object.keys(found.found.profiles), found.found.missing], [["ada", "ben"], 1]);
  assert.match(found.found.message ?? "", /60 public reads an hour/);

  const again = gh.calls.length;
  await finder.nearby({ repo: "acme/widgets" });
  await finder.profile({ login: "ada" });
  assert.equal(gh.calls.length, again);
});

test("with the person's GitHub sign-in the reads carry it, to GitHub's API only; a refused one reads on signed out", async () => {
  const gh = fakeGitHub(HERD);
  let refused = 0;
  const signedIn = { token: async () => "tok", refused: () => { refused++; } };
  const found = await new Finder(gh.fetch, () => 0, noSleep, signedIn).contacts({ repo: "acme/widgets" });
  assert.equal(found.state === "ready" && found.found.signedIn, true);
  const faces = gh.calls.filter((c) => c.path.startsWith("/u/"));
  assert.ok(faces.length > 0 && faces.every((c) => !("Authorization" in c.headers)));
  assert.ok(gh.calls.filter((c) => !c.path.startsWith("/u/")).every((c) => c.headers["Authorization"] === "Bearer tok"));

  // GitHub refuses the token: the same read goes again without it, and the page still gets its picture.
  const open = fakeGitHub(HERD);
  const picky: Fetch = async (input, init) =>
    (init?.headers as Record<string, string> | undefined)?.["Authorization"] ? new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }) : open.fetch(input, init);
  const answer = await new Finder(picky, () => 0, noSleep, signedIn).find({ repo: "acme/widgets" });
  assert.equal(answer.state, "ready");
  assert.equal(refused, 1);

  // Bonsai has no sign-in to give (not allowed, or nothing connected): signed out, asked once a minute.
  let asked = 0;
  const none = signIn({ resolve: async () => { asked++; throw new Error("No credential is resolvable"); } } as never, () => 0);
  assert.deepEqual([await none.token(), await none.token(), await signIn(undefined).token(), asked], [null, null, null, 1]);
  assert.equal(await signIn({ resolve: async () => ({ accessToken: "tok" }) } as never).token(), "tok");
});
