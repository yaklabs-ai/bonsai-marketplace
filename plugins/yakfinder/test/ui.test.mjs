import assert from "node:assert/strict";
import test from "node:test";

import { openPage } from "./page-harness.mjs";

const person = (login, commits, share) => ({ login, url: `https://github.com/${login}`, commits, share, face: null });
const lane = (login, commits) => ({ login, commits, additions: 900, deletions: 100, weeks: 2, first: "2024-01-07", last: "2026-11-22" });
const HERD = {
  repo: { fullName: "acme/widgets", url: "https://github.com/acme/widgets", description: "About acme/widgets", language: "TypeScript", stars: 1200 },
  people: [person("ada", 300, 0.6), person("ben", 150, 0.3), person("cy", 50, 0.1)],
  listed: 3, capped: false, commits: 500, half: 1,
  timeline: { from: "2024-01-07", to: "2026-11-29", everyone: [12, 0, 7], lanes: [lane("ada", [10, 0, 5]), lane("ben", [2, 0, 2])] },
};
const facts = (login, more = {}) => ({
  profile: { login, url: `https://github.com/${login}`, name: null, company: null, location: null, bio: null, website: null, twitter: null, email: null, followers: 10, hireable: false, ...more },
  publicRepos: 4, following: 5, joined: "2015-05-05",
});
const BEN = facts("ben", { name: "Ben Example", company: "Acme", email: "ben@example.com", bio: "=cmd, not a formula" });
const pick = (fullName, starredBy) => ({ fullName, url: `https://github.com/${fullName}`, description: `About ${fullName}`, language: "Go", stars: 4200, starredBy });
const ANSWERS = {
  herd: { state: "ready", herd: HERD },
  profile: { state: "ready", person: { ...BEN, built: [{ fullName: "ben/gadget", url: "https://github.com/ben/gadget", description: null, language: "Go", stars: 77 }] } },
  nearby: { state: "ready", nearby: { readers: [{ login: "ada", starsRead: 100 }, { login: "ben", starsRead: 100 }], minShared: 2, picks: [pick("niche/tool", ["ada", "ben"])] } },
  contacts: { state: "ready", found: { profiles: { ben: BEN }, missing: 2, message: "GitHub's reads are used up." } },
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a repository draws its people; a face opens that person; nearby repositories and the export follow", async () => {
  const page = await openPage(async (endpoint) => ANSWERS[endpoint]);
  assert.equal(page.calls.length, 0);
  await page.click("sveltejs/svelte");
  assert.deepEqual(plain(page.calls), [{ endpoint: "herd", payload: { repo: "sveltejs/svelte" } }, { endpoint: "nearby", payload: { repo: "acme/widgets" } }]);
  assert.deepEqual(page.q('[data-testid="bubbles"] [data-login]').map((g) => [g.getAttribute("data-login"), g.getAttribute("class").includes("yf-b-core")]), [["ada", true], ["ben", false], ["cy", false]]);
  assert.match(page.q('[data-testid="summary"]')[0].textContent, /ada made 60% of the commits/);
  assert.equal(page.q('[data-testid="builders"] .yf-row .yf-strip').length, 3);

  // A face opens the person beside the faces: profile, what they did here, what they built.
  await page.window.__harness.act(async () => { page.q('[data-login="ben"]')[0].dispatchEvent(new page.window.MouseEvent("click", { bubbles: true })); });
  await page.settle();
  assert.deepEqual(plain(page.calls.at(-1)), { endpoint: "profile", payload: { login: "ben" } });
  const panel = page.q('[data-testid="person"]')[0].textContent;
  for (const shown of ["Ben Example", "Acme", "ben@example.com", "150", "30%", "+900", "gadget"]) assert.ok(panel.includes(shown), shown);
  await page.click("@ben on GitHub");
  assert.deepEqual(plain(page.opened), [{ url: "https://github.com/ben", target: "external" }]);

  // A nearby repository shows who starred it, and clicking it looks that repository up here.
  const card = page.q('[data-testid="nearby"] [data-repo="niche/tool"]')[0];
  assert.equal(card.querySelectorAll(".yf-card-faces .yf-face").length, 2);

  // The export asks for everyone's profile, puts the table on the clipboard and says how many it got.
  await page.click("Copy people");
  await page.settle();
  assert.deepEqual(plain(page.calls.at(-1)), { endpoint: "contacts", payload: { repo: "acme/widgets" } });
  assert.match(page.q('[data-testid="summary"]')[0].textContent, /3 people, 1 with a profile, copied\. Paste into a spreadsheet\. GitHub's reads are used up\./);
  assert.match(await page.window.navigator.clipboard.readText(), /^rank\tlogin\tname\temail/);

  await page.window.__harness.act(async () => { card.querySelector(".yf-card-main").click(); });
  await page.settle();
  assert.deepEqual(plain(page.calls.filter((c) => c.endpoint === "herd").at(-1)), { endpoint: "herd", payload: { repo: "niche/tool" } });
  await page.close();
});

test("the people export: one row each, contact details where known, nothing a spreadsheet would run", async () => {
  const page = await openPage(async () => ANSWERS.herd);
  const text = page.window.__harness.peopleTable(HERD, { ben: BEN });
  const rows = text.trimEnd().split("\n").map((row) => row.split("\t"));
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1], ["1", "ada", "", "", "", "", "", "", "", "", "300", "60.0", "900", "100", "2", "2024-01-07", "2026-11-22", "https://github.com/ada", ""]);
  assert.deepEqual(rows[2], ["2", "ben", "Ben Example", "ben@example.com", "Acme", "", "", "", "10", "", "150", "30.0", "900", "100", "2", "2024-01-07", "2026-11-22", "https://github.com/ben", "'=cmd, not a formula"]);
  await page.close();
});

test("a refusal is shown as the sentence the endpoint sent", async () => {
  const page = await openPage(async () => ({ state: "not-found", message: "GitHub has no public repository called acme/missing." }));
  await page.click("sveltejs/svelte");
  assert.match(page.q('[data-testid="stage"]')[0].textContent, /GitHub has no public repository called acme\/missing\./);
  assert.equal(page.q('[data-testid="bubbles"]').length, 0);
  await page.close();
});
