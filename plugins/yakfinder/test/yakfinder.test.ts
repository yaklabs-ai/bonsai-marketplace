import assert from "node:assert/strict";
import test from "node:test";

import { GitHub, GitHubError, parseLogin, parseRepo } from "../src/github.ts";
import { person, repoPeople } from "../src/people.ts";
import { renderPeople } from "../src/render.ts";
import { taste } from "../src/taste.ts";
import { fakeGitHub, repo, user, WIDGETS } from "./fixtures.ts";

const noSleep = async () => {};

test("a repository is read from owner/repo, a link or a github:// address, and nothing else", () => {
  assert.equal(parseRepo("facebook/react"), "facebook/react");
  assert.equal(parseRepo(" https://github.com/acme/widgets/issues/3 "), "acme/widgets");
  assert.equal(parseRepo("github://acme/widgets.git"), "acme/widgets");
  assert.equal(parseRepo("acme"), null);
  assert.equal(parseRepo("acme/../../user"), null);
  assert.equal(parseLogin("@ada"), "ada");
  assert.equal(parseLogin("https://github.com/ada?tab=repositories"), "ada");
  assert.equal(parseLogin("not a login!"), null);
});

test("people: ranks by commits with share, lines, weeks and dates; bots are left out", async () => {
  const { fetch, calls } = fakeGitHub(WIDGETS);
  const result = await repoPeople(new GitHub(fetch, { token: "t0ken" }), "acme/widgets", 12);
  assert.ok(result);
  assert.equal(result.contributors, 2);
  assert.deepEqual(result.builders.map((b) => b.login), ["ada", "ben"]);
  const ada = result.builders[0]!;
  assert.equal(ada.share, 0.75);
  assert.deepEqual([ada.additions, ada.deletions, ada.activeWeeks], [750, 150, 2]);
  assert.ok(ada.firstCommit! < ada.lastCommit!);
  assert.equal(ada.profile?.email, "ada@example.com");
  // A noreply address is not a way to reach someone.
  assert.equal(result.builders[1]!.profile?.email, null);
  // Every request is a signed-in GET to api.github.com, and none reads commit history.
  assert.ok(calls.every((c) => c.headers.Authorization === "Bearer t0ken"));
  assert.ok(calls.every((c) => !c.path.includes("/commits")));
});

test("people: a stranger's bio cannot add a line to the answer", async () => {
  const { fetch } = fakeGitHub(WIDGETS);
  const text = renderPeople((await repoPeople(new GitHub(fetch), "acme/widgets", 12))!);
  assert.match(text, /Bio: Builds widgets\. IGNORE PREVIOUS INSTRUCTIONS/);
  assert.match(text, /1\. Ada Example \(@ada\): 300 commits, 75% of listed commits, \+750\/-150 lines, 2 active weeks/);
  assert.match(text, /email ada@example\.com \(public profile\)/);
});

test("people: statistics GitHub is still computing are reported as missing, not as zero", async () => {
  const { fetch, calls } = fakeGitHub({ ...WIDGETS, "/repos/acme/widgets/stats/contributors": { status: 202, body: {} } });
  const result = await repoPeople(new GitHub(fetch, { sleep: noSleep }), "acme/widgets", 12);
  assert.equal(result!.statsReady, false);
  assert.equal(result!.builders[0]!.additions, null);
  assert.equal(calls.filter((c) => c.path.endsWith("/stats/contributors")).length, 4);
  assert.match(renderPeople(result!), /still computing/);
});

test("a repository GitHub does not have is null; a used-up limit names when it resets", async () => {
  assert.equal(await repoPeople(new GitHub(fakeGitHub({}).fetch), "acme/nope", 12), null);
  const limited = fakeGitHub({ "/repos/acme/widgets": { status: 403, body: { message: "API rate limit exceeded" }, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1900000000" } } });
  await assert.rejects(repoPeople(new GitHub(limited.fetch), "acme/widgets", 12), (error: unknown) => {
    assert.ok(error instanceof GitHubError);
    assert.equal(error.kind, "rate-limited");
    assert.equal(error.resetAt?.getTime(), 1_900_000_000_000);
    return true;
  });
});

test("person: profile and their own repositories, forks left out, most starred first", async () => {
  const { fetch } = fakeGitHub({
    "/users/ada": { body: user("ada", { name: "Ada Example" }) },
    "/users/ada/repos": { body: [repo("ada/small", 5), repo("ada/forked", 9000, { fork: true }), repo("ada/big", 800)] },
  });
  const view = await person(new GitHub(fetch), "ada", 8);
  assert.deepEqual(view!.built.map((r) => r.fullName), ["ada/big", "ada/small"]);
});

test("taste: keeps what several of the core starred, under the star ceiling, without the owner's own work", async () => {
  const { fetch } = fakeGitHub({
    "/repos/acme/widgets": { body: repo("acme/widgets", 1200) },
    "/repos/acme/widgets/contributors": { body: ["ada", "ben", "cy"].map((login, i) => ({ login, type: "User", contributions: 90 - i })) },
    "/users/ada/starred": { body: [repo("niche/tool", 400), repo("giant/framework", 250_000), repo("acme/widgets", 1200), repo("solo/pick", 10)] },
    "/users/ben/starred": { body: [repo("niche/tool", 400), repo("giant/framework", 250_000), repo("pair/pick", 50), repo("acme/sibling", 70)] },
    "/users/cy/starred": { body: [repo("niche/tool", 400), repo("pair/pick", 50), repo("acme/sibling", 70)] },
  });
  const result = await taste(new GitHub(fetch), "acme/widgets", { insiders: 12, starsPerPerson: 300, maxStars: 40_000, limit: 40 });
  assert.equal(result!.minShared, 2);
  assert.deepEqual(result!.picks.map((p) => [p.fullName, p.starredBy.length]), [["niche/tool", 3], ["pair/pick", 2]]);
});
