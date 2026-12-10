// Write the REAL Yakfinder page to one standalone HTML file you can open in a browser:
//   node scripts/render-preview.mjs <owner/repo | saved.json> <out.html> [people]
// With owner/repo it reads GitHub live, signed out, and saves what it read beside the page as
// <out>.json: the repository (3 to 5 of the hour's 60 reads), its nearby repositories (8), every
// drawn person's profile for the export (up to 36), and what the first [people] of them built
// (1 each, default 4). The page is bundled exactly as the tests bundle it; its endpoints answer
// from that one saved repository whatever is typed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { bundle } from "../test/page-harness.mjs";
import { Finder } from "../src/kay-app.ts";

const [source, out, people = "4"] = process.argv.slice(2);
if (!source || !out) {
  console.error("usage: node scripts/render-preview.mjs <owner/repo | saved.json> <out.html> [people]");
  process.exit(1);
}
const absent = { state: "failed", message: "This preview was saved without that." };
let saved;
if (existsSync(source)) {
  saved = JSON.parse(readFileSync(source, "utf8"));
  // A file saved before the page had people and nearby repositories holds only the picture.
  if (saved.state) saved = { herd: saved, nearby: absent, contacts: absent, people: {} };
} else {
  const finder = new Finder((input, init) => fetch(input, init));
  const repo = { repo: source };
  const herd = await finder.find(repo);
  const [nearby, contacts] = herd.state === "ready" ? [await finder.nearby(repo), await finder.contacts(repo)] : [absent, absent];
  saved = { herd, nearby, contacts, people: {} };
  for (const person of herd.state === "ready" ? herd.herd.people.slice(0, Number(people)) : []) {
    saved.people[person.login] = await finder.profile({ login: person.login });
  }
  writeFileSync(`${out}.json`, JSON.stringify(saved));
}
const code = await bundle();
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Yakfinder</title>
<style>html,body,#root{margin:0;height:100%;background:#fbf8f6}</style></head><body><div id="root"></div>
<script>
const saved = ${JSON.stringify(saved).replace(/</g, "\\u003c")};
window.__harness = { calls: [], opened: [], respond: async (endpoint, payload) => {
  if (endpoint !== "profile") return saved[endpoint];
  // Someone whose repositories were not saved still has the profile the export read.
  const facts = saved.contacts.found?.profiles[payload.login];
  return saved.people[payload.login] ?? (facts ? { state: "ready", person: { ...facts, built: null } } : ${JSON.stringify(absent)});
} };
</script>
<script>${code.replace(/<\/script/g, "<\\/script")}</script>
<script>
// #idle keeps the empty page; #dark applies dark theme tokens; #hover points at the third face;
// #person opens the first face; #near points at the first nearby repository.
if (location.hash.includes("dark")) {
  const dark = { "bg-base": "#17171c", "bg-surface": "#1f1f26", "bg-subtle": "rgba(255,255,255,.08)", "text-primary": "#f2f2f5", "text-secondary": "#b4b7c0", "text-muted": "#8b8f9a", border: "rgba(255,255,255,.12)", "border-strong": "rgba(255,255,255,.24)", "interactive-hover": "rgba(255,255,255,.06)" };
  for (const [name, value] of Object.entries(dark)) document.documentElement.style.setProperty("--kay-color-" + name, value);
  document.body.style.background = dark["bg-base"];
}
window.__harness.mount(document.getElementById("root")).then(() => {
  if (location.hash.includes("idle")) return;
  document.querySelector(".yf-chip")?.click();
  const over = (el) => el?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  setTimeout(() => {
    if (location.hash.includes("person")) document.querySelector("[data-login]")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    if (location.hash.includes("hover")) over(document.querySelectorAll("[data-login]")[2]);
    if (location.hash.includes("near")) { const card = document.querySelector("[data-repo]"); card?.scrollIntoView({ block: "center" }); over(card); }
  }, 300);
});
</script>
</body></html>`;
writeFileSync(out, html);
console.log(`wrote ${out} (${saved.herd.state})`);
