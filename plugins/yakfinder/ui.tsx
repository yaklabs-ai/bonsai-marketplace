/**
 * Yakfinder - the page the rail opens: type a repository, see the people behind it.
 *
 * Layout, top to bottom:
 *   1. Header: the name and the repository box.
 *   2. The stage, a dark panel with a flashlight glow that follows the pointer. Each contributor
 *      is a face in a circle sized by commits, biggest in the middle. The fewest people who made
 *      half of the commits wear a yellow ring. Clicking a face opens that person beside the
 *      faces: public profile, what they did here, and what they built.
 *   3. The summary line and the people export, then one row per top builder with a strip showing
 *      when they were active across the repository's life.
 *   4. Nearby repositories: what the most active contributors starred in common. Pointing at one
 *      lights the faces that starred it; clicking it looks that repository up here.
 *
 * The page never reaches the network itself; it calls this plugin's endpoints, which send faces
 * as `data:` images. Imports only `react` and `@bonsai/plugin-ui-sdk`; plain CSS on Bonsai theme
 * tokens with light fallbacks.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, PointerEvent } from "react";
import { useBonsaiEndpointInvoker, useKayAppNavigation } from "@bonsai/plugin-ui-sdk";

interface Person { login: string; url: string; commits: number; share: number; face: string | null }
interface Lane { login: string; commits: number[]; additions: number | null; deletions: number | null; weeks: number; first: string; last: string }
interface Timeline { from: string; to: string; everyone: number[]; lanes: Lane[] }
interface Repo { fullName: string; url: string; description: string | null; language: string | null; stars: number }
interface Herd { repo: Repo; people: Person[]; listed: number; capped: boolean; commits: number; half: number; timeline: Timeline | null }
interface Problem { state: "bad-repo" | "not-found" | "rate-limited" | "failed"; message: string }
interface Profile {
  login: string; url: string; name: string | null; company: string | null; location: string | null; bio: string | null;
  website: string | null; twitter: string | null; email: string | null; followers: number | null; hireable: boolean;
}
interface Facts { profile: Profile; publicRepos: number | null; following: number | null; joined: string | null }
interface Detail extends Facts { built: Repo[] | null }
interface NearPick extends Repo { starredBy: string[] }
interface Nearby { readers: { login: string; starsRead: number }[]; minShared: number; picks: NearPick[] }
interface Found { profiles: Record<string, Facts>; missing: number; message: string | null; signedIn?: boolean }

type Loaded<T> = { kind: "loading" } | { kind: "ready"; value: T } | { kind: "problem"; message: string };
type Invoke = (endpoint: string, payload: unknown) => Promise<any>;

type View =
  | { kind: "idle" }
  | { kind: "looking"; repo: string }
  | { kind: "ready"; herd: Herd }
  | { kind: "problem"; message: string };

const EXAMPLES = ["sveltejs/svelte", "charmbracelet/bubbletea", "tailwindlabs/tailwindcss"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const n = (value: number) => value.toLocaleString("en-US");
const pct = (share: number) => (share >= 0.995 ? "100%" : share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
/** 37133 -> 37.1k, 1200000 -> 1.2M. */
const short = (value: number) => (value < 1000 ? String(value) : value < 999_950 ? `${(value / 1000).toFixed(value < 99_950 ? 1 : 0).replace(/\.0$/, "")}k` : `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`);
/** 2016-11-20 -> Nov 2016. */
const month = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1] ?? ""} ${day.slice(0, 4)}`.trim();

/** A link a stranger typed on their profile, kept only when it is an ordinary web address. */
function web(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

type Cell = string | number | boolean | null | undefined;

/**
 * Rows as tab-separated text, which a spreadsheet splits into columns when pasted (it leaves
 * comma-separated text in one column). A tab or line break inside a cell becomes a space. A text
 * cell that begins like a formula gets a leading apostrophe, because names and bios are written
 * by strangers and a spreadsheet would run them.
 */
export function table(rows: readonly (readonly Cell[])[]): string {
  const cell = (value: Cell) => {
    if (value === null || value === undefined) return "";
    const text = String(value).replace(/[\t\r\n]+/g, " ");
    return typeof value === "string" && /^[=+\-@]/.test(text) ? `'${text}` : text;
  };
  return `${rows.map((row) => row.map(cell).join("\t")).join("\n")}\n`;
}

/** One row for each person drawn: who they are, how to reach them, what they did here. */
export function peopleTable(herd: Herd, profiles: Record<string, Facts>): string {
  const lanes = new Map((herd.timeline?.lanes ?? []).map((lane) => [lane.login, lane]));
  const rows: Cell[][] = [["rank", "login", "name", "email", "company", "location", "website", "x", "followers", "hireable", "commits", "share_pct", "lines_added", "lines_removed", "active_weeks", "first_commit", "last_commit", "profile_url", "bio"]];
  herd.people.forEach((person, i) => {
    const profile = profiles[person.login]?.profile;
    const lane = lanes.get(person.login);
    rows.push([
      i + 1, person.login, profile?.name, profile?.email, profile?.company, profile?.location, profile?.website, profile?.twitter,
      profile?.followers, profile ? (profile.hireable ? "yes" : "") : null, person.commits, (person.share * 100).toFixed(1),
      lane?.additions, lane?.deletions, lane?.weeks, lane?.first, lane?.last, person.url, profile?.bio,
    ]);
  });
  return table(rows);
}

export function nearbyTable(picks: readonly NearPick[]): string {
  return table([
    ["repository", "stars", "language", "starred_by_count", "starred_by", "url", "description"],
    ...picks.map((pick): Cell[] => [pick.fullName, pick.stars, pick.language, pick.starredBy.length, pick.starredBy.join(" "), pick.url, pick.description]),
  ]);
}

/** Put the text on the clipboard. Bonsai's window has no file save, so this is the whole export. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

export interface Spot { x: number; y: number; r: number }

/**
 * Lay circles out as one tight cluster, biggest in the middle: each next circle walks a widening
 * spiral from the centre and stops at the first place it touches nothing. The spiral is stretched
 * sideways so the cluster comes out wider than tall, the shape of the panel it sits in.
 */
export function pack(radii: readonly number[], gap = 3, stretch = 1.7): Spot[] {
  const placed: Spot[] = [];
  for (const r of radii) {
    for (let step = 0; ; step++) {
      const angle = step * 0.31;
      const reach = step * 0.55;
      const x = Math.cos(angle) * reach * stretch;
      const y = Math.sin(angle) * reach;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + gap)) {
        placed.push({ x, y, r });
        break;
      }
    }
  }
  return placed;
}

const radiusOf = (commits: number, most: number) => 15 + 57 * Math.sqrt(commits / Math.max(1, most));

function hue(login: string): number {
  let h = 0;
  for (const ch of login) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

type Opener = (url: string) => void;
interface Nav { readonly openUrl?: (url: string, target?: "external") => unknown; readonly openExternal?: (url: string) => unknown }

function useOpener(): Opener | null {
  let nav: Nav | null = null;
  try { nav = useKayAppNavigation() as unknown as Nav; } catch { nav = null; }
  return useMemo(() => {
    if (!nav) return null;
    if (typeof nav.openUrl === "function") return (url: string) => { void nav!.openUrl!(url, "external"); };
    if (typeof nav.openExternal === "function") return (url: string) => { void nav!.openExternal!(url); };
    return null;
  }, [nav]);
}

function Face({ person, size }: { person: { login: string; face: string | null }; size: number }) {
  return person.face
    ? <img className="yf-face" src={person.face} alt="" width={size} height={size} />
    : <span className="yf-face yf-face-blank" style={{ width: size, height: size, background: `hsl(${hue(person.login)} 45% 42%)`, fontSize: Math.max(8, size * 0.4) }}>{person.login.slice(0, 2)}</span>;
}

interface BubblesProps { herd: Herd; lit: readonly string[] | null; picked: string | null; onActive: (login: string | null) => void; onPick: (login: string) => void }

function Bubbles({ herd, lit, picked, onActive, onPick }: BubblesProps) {
  const clip = useId();
  const spots = useMemo(() => {
    const most = herd.people[0]?.commits ?? 1;
    return pack(herd.people.map((p) => radiusOf(p.commits, most)));
  }, [herd]);
  const box = useMemo(() => {
    const pad = 14;
    const left = Math.min(...spots.map((s) => s.x - s.r)) - pad;
    const top = Math.min(...spots.map((s) => s.y - s.r)) - pad;
    const right = Math.max(...spots.map((s) => s.x + s.r)) + pad;
    const bottom = Math.max(...spots.map((s) => s.y + s.r)) + pad;
    return { left, top, width: right - left, height: bottom - top };
  }, [spots]);

  return (
    <svg className="yf-bubbles" viewBox={`${box.left} ${box.top} ${box.width} ${box.height}`} style={{ aspectRatio: `${box.width} / ${box.height}` }} role="group" aria-label={`Contributors to ${herd.repo.fullName}, sized by commits`} data-testid="bubbles">
      <defs>
        <clipPath id={clip} clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" /></clipPath>
      </defs>
      {herd.people.map((person, i) => {
        const spot = spots[i]!;
        const on = lit?.includes(person.login) ?? false;
        const cls = `yf-b${i < herd.half ? " yf-b-core" : ""}${on ? " yf-b-on" : ""}${lit && !on ? " yf-b-off" : ""}${picked === person.login ? " yf-b-picked" : ""}`;
        return (
          <g key={person.login} transform={`translate(${spot.x.toFixed(1)} ${spot.y.toFixed(1)})`}>
            <g
              className={cls}
              style={{ animationDelay: `${Math.min(i * 22, 700)}ms` }}
              role="button"
              tabIndex={0}
              aria-pressed={picked === person.login}
              aria-label={`${person.login}, ${n(person.commits)} commits, ${pct(person.share)}`}
              data-login={person.login}
              onPointerEnter={() => onActive(person.login)}
              onPointerLeave={() => onActive(null)}
              onFocus={() => onActive(person.login)}
              onBlur={() => onActive(null)}
              onClick={() => onPick(person.login)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(person.login); } }}
            >
              <circle r={spot.r} fill={`hsl(${hue(person.login)} 45% 42%)`} />
              {person.face
                ? <image href={person.face} x={-spot.r} y={-spot.r} width={spot.r * 2} height={spot.r * 2} clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid slice" />
                : <text className="yf-b-initials" textAnchor="middle" dominantBaseline="central" fontSize={spot.r * 0.8}>{person.login.slice(0, 2)}</text>}
              <circle className="yf-b-ring" r={spot.r} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function Strip({ commits, most, label }: { commits: readonly number[]; most: number; label: string }) {
  return (
    <div className="yf-strip" role="img" aria-label={label} style={{ gridTemplateColumns: `repeat(${commits.length}, 1fr)` }}>
      {commits.map((c, i) => <span key={i} style={c > 0 ? { opacity: 0.16 + 0.84 * Math.sqrt(c / Math.max(1, most)) } : undefined} className={c > 0 ? "on" : undefined} />)}
    </div>
  );
}

interface PanelProps { person: Person; lane: Lane | null; detail: Loaded<Detail> | undefined; repo: string; open: Opener | null; onClose: () => void; onExplore: (repo: string) => void }

/** One person, beside the faces: who they are, what they did in this repository, what they built. */
function PersonPanel({ person, lane, detail, repo, open, onClose, onExplore }: PanelProps) {
  const found = detail?.kind === "ready" ? detail.value : null;
  const profile = found?.profile ?? null;
  const site = web(profile?.website ?? null);
  const facts: [string, string, (() => void)?][] = [];
  if (profile?.company) facts.push(["Company", profile.company]);
  if (profile?.location) facts.push(["Location", profile.location]);
  if (profile?.email) facts.push(["Email", profile.email]);
  if (site) facts.push(["Website", site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), () => open?.(site)]);
  if (profile?.twitter) facts.push(["X", `@${profile.twitter}`, () => open?.(`https://x.com/${encodeURIComponent(profile.twitter!)}`)]);
  if (profile?.followers != null) facts.push(["Followers", n(profile.followers)]);
  if (found?.joined) facts.push(["On GitHub since", found.joined.slice(0, 4)]);

  return (
    <aside className="yf-person" data-testid="person" aria-label={`About ${person.login}`}>
      <button type="button" className="yf-x" aria-label="Close" onClick={onClose}>×</button>
      <div className="yf-person-in">
      <div className="yf-p-head">
        <Face person={person} size={52} />
        <div className="yf-p-names">
          <div className="yf-p-name">{profile?.name ?? person.login}</div>
          <button type="button" className="yf-p-link" onClick={() => open?.(person.url)}>@{person.login} on GitHub</button>
        </div>
      </div>

      {detail?.kind === "loading" || !detail ? <div className="yf-p-wait" role="status" aria-label="Reading their profile"><i /><i /><i /></div> : null}
      {detail?.kind === "problem" ? <p className="yf-p-problem" role="alert">{detail.message}</p> : null}
      {profile?.bio ? <p className="yf-p-bio">{profile.bio}</p> : null}
      {profile?.hireable ? <span className="yf-p-tag">Open to work</span> : null}
      {facts.length > 0 ? (
        <dl className="yf-p-facts">
          {facts.map(([label, value, go]) => (
            <div key={label}><dt>{label}</dt><dd>{go ? <button type="button" className="yf-p-link" onClick={go}>{value}</button> : value}</dd></div>
          ))}
        </dl>
      ) : null}

      <h3 className="yf-p-h">In {repo}</h3>
      <div className="yf-p-nums">
        <div><b>{n(person.commits)}</b><span>commits</span></div>
        <div><b>{pct(person.share)}</b><span>of the total</span></div>
        {lane ? <div><b>{n(lane.weeks)}</b><span>active weeks</span></div> : null}
        {lane?.additions != null && lane.deletions != null ? <div><b>+{short(lane.additions)} <em>−{short(lane.deletions)}</em></b><span>lines</span></div> : null}
      </div>
      {lane ? (
        <>
          <Strip commits={lane.commits} most={Math.max(1, ...lane.commits)} label={`${person.login}'s commits over time`} />
          <div className="yf-p-span"><span>{month(lane.first)}</span><span>{month(lane.last)}</span></div>
        </>
      ) : null}

      {found?.built && found.built.length > 0 ? (
        <>
          <h3 className="yf-p-h">Built</h3>
          <ul className="yf-p-built">
            {found.built.map((r) => (
              <li key={r.fullName}>
                <button type="button" onClick={() => onExplore(r.fullName)}>
                  <span className="yf-p-repo"><b>{r.fullName.toLowerCase().startsWith(`${person.login.toLowerCase()}/`) ? r.fullName.slice(person.login.length + 1) : r.fullName}</b><span>★ {short(r.stars)}</span></span>
                  {r.description ? <span className="yf-p-desc">{r.description}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      </div>
    </aside>
  );
}

/** `note` counts what was made; `detail` is a sentence about what is missing from it, if anything. */
interface Made { text: string; note: string; detail?: string }

/**
 * A button that makes a table and puts it on the clipboard. The page says "copied" only when the
 * clipboard took it; otherwise it keeps the text and offers Copy, which is a fresh press.
 */
function Export({ label, make }: { label: string; make: () => Promise<Made> }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "working" } | { kind: "done"; made: Made; copied: boolean }>({ kind: "idle" });
  const run = async () => {
    setState({ kind: "working" });
    try {
      const made = await make();
      setState({ kind: "done", made, copied: await copy(made.text) });
    } catch {
      setState({ kind: "idle" });
    }
  };
  return (
    <span className="yf-export">
      {state.kind === "done" ? (
        <span className="yf-export-note" role="status">
          {state.made.note}{state.copied ? ", copied. Paste into a spreadsheet." : " ready."}{state.made.detail ? ` ${state.made.detail}` : ""}
          {state.copied ? null : (
            <button type="button" className="yf-link" onClick={() => { const made = state.made; void copy(made.text).then((ok) => { if (ok) setState({ kind: "done", made, copied: true }); }); }}>Copy</button>
          )}
        </span>
      ) : null}
      <button type="button" className="yf-ghost" disabled={state.kind === "working"} onClick={() => void run()}>{state.kind === "working" ? "Reading profiles" : label}</button>
    </span>
  );
}

interface BuildersProps { herd: Herd; active: string | null; picked: string | null; onActive: (login: string | null) => void; onPick: (login: string) => void; onAgain: () => void }

function Builders({ herd, active, picked, onActive, onPick, onAgain }: BuildersProps) {
  const timeline = herd.timeline;
  const top = herd.people.slice(0, 8);
  const lanes = new Map((timeline?.lanes ?? []).map((lane) => [lane.login, lane.commits]));
  const most = Math.max(1, ...top.flatMap((person) => lanes.get(person.login) ?? []));
  return (
    <section className="yf-builders" data-testid="builders">
      <div className="yf-builders-head">
        <h2 className="yf-h2">Who was building, and when</h2>
        {timeline ? <div className="yf-years"><span>{timeline.from.slice(0, 4)}</span><span>{timeline.to.slice(0, 4)}</span></div> : null}
      </div>
      {timeline ? (
        <div className="yf-row yf-row-all">
          <span className="yf-who"><span className="yf-face yf-face-all" aria-hidden="true" /><span className="yf-login">Everyone</span></span>
          <Strip commits={timeline.everyone} most={Math.max(1, ...timeline.everyone)} label="Commits by everyone over time" />
          <span className="yf-count">{n(herd.commits)}</span>
        </div>
      ) : null}
      {top.map((person) => {
        const lane = lanes.get(person.login);
        return (
          <button
            key={person.login}
            type="button"
            className={`yf-row${active === person.login || picked === person.login ? " yf-row-on" : ""}`}
            aria-pressed={picked === person.login}
            onPointerEnter={() => onActive(person.login)}
            onPointerLeave={() => onActive(null)}
            onFocus={() => onActive(person.login)}
            onBlur={() => onActive(null)}
            onClick={() => onPick(person.login)}
          >
            <span className="yf-who"><Face person={person} size={24} /><span className="yf-login">{person.login}</span></span>
            {lane
              ? <Strip commits={lane} most={most} label={`${person.login}'s commits over time`} />
              : <span className="yf-share"><span style={{ width: `${Math.max(2, person.share * 100)}%` }} /></span>}
            <span className="yf-count">{n(person.commits)}</span>
          </button>
        );
      })}
      {timeline ? (
        <div className="yf-legend" aria-hidden="true">
          <span>Fewer</span>
          <span className="yf-strip yf-legend-strip"><span className="on" style={{ opacity: 0.2 }} /><span className="on" style={{ opacity: 0.45 }} /><span className="on" style={{ opacity: 0.7 }} /><span className="on" /></span>
          <span>More commits</span>
        </div>
      ) : (
        <p className="yf-note" data-testid="counting">
          GitHub is still counting this repository's week-by-week activity.{" "}
          <button type="button" className="yf-link" onClick={onAgain}>Look again</button>
        </p>
      )}
    </section>
  );
}

interface NearProps { herd: Herd; near: Loaded<Nearby>; active: string | null; onLit: (logins: readonly string[] | null) => void; open: Opener | null; onExplore: (repo: string) => void }

/** What the most active contributors starred in common: the repositories nearest this one. */
function NearbySection({ herd, near, active, onLit, open, onExplore }: NearProps) {
  const faces = useMemo(() => new Map(herd.people.map((p) => [p.login, p])), [herd]);
  const found = near.kind === "ready" ? near.value : null;
  // Pointing at a face marks what that person starred, when theirs were among the stars read.
  const reader = found && active && found.readers.some((r) => r.login === active) ? active : null;
  return (
    <section className="yf-near" data-testid="nearby">
      <div className="yf-near-head">
        <div>
          <h2 className="yf-h2">Nearby repositories</h2>
          {found ? <p className="yf-near-sub">Starred by {found.minShared} or more of the {found.readers.length} most active contributors</p> : null}
        </div>
        {found && found.picks.length > 0 ? (
          <Export label="Copy repositories" make={async () => ({ text: nearbyTable(found.picks), note: `${found.picks.length} repositories` })} />
        ) : null}
      </div>
      {near.kind === "loading" ? <div className="yf-cards" role="status" aria-label="Reading what the most active contributors star">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="yf-card yf-card-wait" />)}</div> : null}
      {near.kind === "problem" ? <p className="yf-note" role="alert">{near.message}</p> : null}
      {found && found.picks.length === 0 ? <p className="yf-note">{found.readers.length < 2 ? "One contributor, so there are no shared stars to compare." : "Their recent stars have no repository in common."}</p> : null}
      {found && found.picks.length > 0 ? (
        <div className="yf-cards">
          {found.picks.map((pick) => {
            const [owner, name] = pick.fullName.split("/");
            const cls = `yf-card${reader ? (pick.starredBy.includes(reader) ? " yf-card-on" : " yf-card-off") : ""}`;
            return (
              <article key={pick.fullName} className={cls} data-repo={pick.fullName} onPointerEnter={() => onLit(pick.starredBy)} onPointerLeave={() => onLit(null)}>
                <button type="button" className="yf-card-main" onClick={() => onExplore(pick.fullName)} onFocus={() => onLit(pick.starredBy)} onBlur={() => onLit(null)}>
                  <span className="yf-card-name"><span>{owner}/</span>{name}</span>
                  {pick.description ? <span className="yf-card-desc">{pick.description}</span> : null}
                </button>
                <div className="yf-card-foot">
                  <span className="yf-card-faces" aria-label={`Starred by ${pick.starredBy.join(", ")}`}>
                    {pick.starredBy.map((login) => <span key={login} title={`Starred by ${login}`}><Face person={faces.get(login) ?? { login, face: null }} size={22} /></span>)}
                  </span>
                  <span className="yf-card-meta">{pick.language ? <span>{pick.language}</span> : null}<span>★ {short(pick.stars)}</span></span>
                  <button type="button" className="yf-card-out" aria-label={`Open ${pick.fullName} on GitHub`} onClick={() => open?.(pick.url)}>↗</button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function headline(herd: Herd): string {
  const first = herd.people[0]!;
  if (herd.listed === 1) return `${first.login} built this alone`;
  if (herd.half === 1) return `${first.login} made ${pct(first.share)} of the commits`;
  return `${herd.half} people made half of the commits`;
}

const sentence = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function YakfinderApp() {
  const invoke = useBonsaiEndpointInvoker() as unknown as Invoke;
  // The host may hand a new function each render; effects call through this so they do not re-run for it.
  const call = useRef(invoke);
  call.current = invoke;
  const open = useOpener();
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<View>({ kind: "idle" });
  const [active, setActive] = useState<string | null>(null);
  const [cardLit, setCardLit] = useState<readonly string[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<string, Loaded<Detail>>>({});
  const [nearFor, setNearFor] = useState<{ repo: string; near: Loaded<Nearby> } | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const asked = useRef(0);
  const reading = useRef(new Set<string>());

  const find = useCallback(async (repo: string) => {
    const typed = repo.trim();
    if (!typed) return;
    const mine = ++asked.current;
    setActive(null);
    setCardLit(null);
    setPicked(null);
    setView({ kind: "looking", repo: typed });
    try {
      const answer = await call.current("herd", { repo: typed });
      if (mine !== asked.current) return;
      setView(answer.state === "ready" ? { kind: "ready", herd: answer.herd } : { kind: "problem", message: answer.message });
    } catch (error) {
      if (mine !== asked.current) return;
      setView({ kind: "problem", message: sentence(error) });
    }
  }, []);

  const explore = useCallback((repo: string) => {
    setDraft(repo);
    root.current?.scrollTo?.({ top: 0 });
    void find(repo);
  }, [find]);

  const pick = useCallback((login: string) => {
    // Hold the stage at the height it has now, so the panel opening does not move what is below.
    setHeld((was) => was ?? stage.current?.offsetHeight ?? null);
    setPicked((was) => (was === login ? null : login));
    if (reading.current.has(login)) return;
    reading.current.add(login);
    setDetails((all) => ({ ...all, [login]: { kind: "loading" } }));
    const settle = (detail: Loaded<Detail>) => {
      if (detail.kind === "problem") reading.current.delete(login);
      setDetails((all) => ({ ...all, [login]: detail }));
    };
    call.current("profile", { login }).then(
      (answer) => settle(answer.state === "ready" ? { kind: "ready", value: answer.person } : { kind: "problem", message: answer.message }),
      (error) => settle({ kind: "problem", message: sentence(error) }),
    );
  }, []);

  // GitHub counts weekly activity on first ask and answers "not ready"; ask again twice, quietly.
  const waiting = view.kind === "ready" && !view.herd.timeline ? view.herd.repo.fullName : null;
  const retries = useRef({ repo: "", left: 0 });
  useEffect(() => {
    if (!waiting) return;
    if (retries.current.repo !== waiting) retries.current = { repo: waiting, left: 2 };
    if (retries.current.left <= 0) return;
    const mine = asked.current;
    const timer = setTimeout(() => {
      retries.current.left--;
      void call.current("herd", { repo: waiting }).then((answer) => {
        if (mine === asked.current && answer.state === "ready") setView({ kind: "ready", herd: answer.herd });
      }, () => {});
    }, 4000);
    return () => clearTimeout(timer);
  }, [waiting, view]);

  // Once a repository is drawn, read what its most active contributors star.
  const drawn = view.kind === "ready" ? view.herd.repo.fullName : null;
  useEffect(() => {
    if (!drawn) return;
    let live = true;
    const settle = (found: Loaded<Nearby>) => { if (live) setNearFor({ repo: drawn, near: found }); };
    call.current("nearby", { repo: drawn }).then(
      (answer) => settle(answer.state === "ready" ? { kind: "ready", value: answer.nearby } : { kind: "problem", message: answer.message }),
      (error) => settle({ kind: "problem", message: sentence(error) }),
    );
    return () => { live = false; };
  }, [drawn]);

  useEffect(() => {
    if (!picked) { setHeld(null); return; }
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setPicked(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [picked]);

  const submit = (event: FormEvent) => { event.preventDefault(); void find(draft); };
  const glow = (event: PointerEvent<HTMLDivElement>) => {
    const el = stage.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--yf-x", `${event.clientX - rect.left}px`);
    el.style.setProperty("--yf-y", `${event.clientY - rect.top}px`);
  };

  const herd = view.kind === "ready" ? view.herd : null;
  const shown = herd ? herd.people.find((p) => p.login === active) ?? null : null;
  const chosen = herd ? herd.people.find((p) => p.login === picked) ?? null : null;
  const lit = active ? [active] : cardLit;
  const near: Loaded<Nearby> = nearFor && nearFor.repo === drawn ? nearFor.near : { kind: "loading" };

  const exportPeople = async (): Promise<Made> => {
    const h = herd!;
    const answer = await call.current("contacts", { repo: h.repo.fullName }).catch(() => null);
    const found: Found = answer?.state === "ready" ? answer.found : { profiles: {}, missing: h.people.length, message: null, signedIn: false };
    const emails = Object.values(found.profiles).filter((facts) => facts.profile.email).length;
    const read = h.people.length - found.missing;
    return {
      text: peopleTable(h, found.profiles),
      note: found.missing > 0 ? `${h.people.length} people, ${read} with a profile` : `${h.people.length} people, ${emails} with a public email`,
      // Signed out, GitHub shows nobody's email; say what would show them rather than a bare zero.
      ...(found.missing > 0
        ? { detail: found.message ?? "GitHub did not answer for the rest." }
        : found.signedIn ? {} : { detail: "GitHub shows emails only to signed-in readers: connect GitHub in Bonsai and allow Yakfinder to use it." }),
    };
  };

  return (
    <div className="yf-root" ref={root}>
      <style>{CSS}</style>
      <header className="yf-head">
        <h1 className="yf-title">Yakfinder</h1>
        <form className="yf-form" onSubmit={submit}>
          <input className="yf-input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="owner/repository or a GitHub link" aria-label="Repository" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <button className="yf-btn" type="submit" disabled={!draft.trim() || view.kind === "looking"}>Find</button>
        </form>
      </header>

      <div className={`yf-stage yf-stage-${view.kind}`} ref={stage} onPointerMove={glow} style={held && picked ? { minHeight: held } : undefined} data-testid="stage">
        {view.kind === "idle" ? (
          <div className="yf-idle">
            <div className="yf-beam" aria-hidden="true"><i /><i /><i /><i /><i /></div>
            <p className="yf-idle-title">Who builds it?</p>
            <div className="yf-examples">
              {EXAMPLES.map((repo) => <button key={repo} type="button" className="yf-chip" onClick={() => { setDraft(repo); void find(repo); }}>{repo}</button>)}
            </div>
          </div>
        ) : null}

        {view.kind === "looking" ? (
          <div className="yf-idle" role="status">
            <div className="yf-beam yf-beam-sweep" aria-hidden="true"><i /><i /><i /><i /><i /></div>
            <p className="yf-idle-title">Looking at {view.repo}</p>
          </div>
        ) : null}

        {view.kind === "problem" ? <div className="yf-idle"><p className="yf-problem" role="alert">{view.message}</p></div> : null}

        {herd ? (
          <>
            <div className="yf-stage-main">
              <Bubbles herd={herd} lit={lit} picked={picked} onActive={setActive} onPick={pick} />
              <div className="yf-caption" data-testid="caption" aria-live="polite">
                {shown
                  ? <><b>{shown.login}</b><span>{n(shown.commits)} commits</span><span>{pct(shown.share)} of the total</span></>
                  : <span>{herd.people.length < herd.listed || herd.capped ? `The ${herd.people.length} most active of ${herd.capped ? "100+" : n(herd.listed)} contributors` : `${n(herd.listed)} contributor${herd.listed === 1 ? "" : "s"}`}, sized by commits</span>}
              </div>
            </div>
            {chosen ? (
              <PersonPanel
                key={chosen.login}
                person={chosen}
                lane={herd.timeline?.lanes.find((lane) => lane.login === chosen.login) ?? null}
                detail={details[chosen.login]}
                repo={herd.repo.fullName}
                open={open}
                onClose={() => setPicked(null)}
                onExplore={explore}
              />
            ) : null}
          </>
        ) : null}
      </div>

      {herd ? (
        <>
          <section className="yf-summary" data-testid="summary">
            <div>
              <div className="yf-big">{headline(herd)}</div>
              <div className="yf-sub">
                <button type="button" className="yf-link yf-repo" onClick={() => open?.(herd.repo.url)}>{herd.repo.fullName}</button>
                {herd.repo.description ? <span className="yf-desc">{herd.repo.description}</span> : null}
              </div>
            </div>
            <div className="yf-side">
              <dl className="yf-facts">
                <div><dt>Contributors</dt><dd>{herd.capped ? "100+" : n(herd.listed)}</dd></div>
                <div><dt>Commits</dt><dd>{n(herd.commits)}</dd></div>
                <div><dt>Stars</dt><dd>{n(herd.repo.stars)}</dd></div>
              </dl>
              <Export key={herd.repo.fullName} label="Copy people" make={exportPeople} />
            </div>
          </section>
          <Builders herd={herd} active={active} picked={picked} onActive={setActive} onPick={pick} onAgain={() => void find(herd.repo.fullName)} />
          <NearbySection key={herd.repo.fullName} herd={herd} near={near} active={active} onLit={setCardLit} open={open} onExplore={explore} />
        </>
      ) : null}
    </div>
  );
}

const CSS = `
.yf-root { --yf-night: #1E2A38; --yf-deep: #131B26; --yf-gold: #F6C445; width: 100%; height: 100%; box-sizing: border-box; overflow-y: auto; padding: 36px 40px 56px; font: 13px/1.45 var(--kay-font-sans, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif); color: var(--kay-color-text-primary, #111118); background: var(--kay-color-bg-base, #fbf8f6); -webkit-font-smoothing: antialiased; font-feature-settings: "tnum" 1; }
.yf-root *, .yf-root *::before, .yf-root *::after { box-sizing: border-box; }
.yf-root > * { max-width: 960px; margin-left: auto; margin-right: auto; }

.yf-head { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 20px; }
.yf-title { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -.015em; }
.yf-form { display: flex; gap: 8px; flex: 1; max-width: 460px; }
.yf-input { flex: 1; min-width: 0; height: 34px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--kay-color-border-strong, rgba(17,17,24,.2)); background: var(--kay-color-bg-surface, #fff); color: inherit; font: inherit; }
.yf-btn { height: 34px; padding: 0 16px; border-radius: 9px; border: 0; background: var(--kay-color-text-primary, #111118); color: var(--kay-color-bg-base, #fff); font: inherit; font-weight: 600; cursor: pointer; }
.yf-btn:disabled { opacity: .45; cursor: default; }
.yf-input:focus-visible, .yf-btn:focus-visible, .yf-link:focus-visible, .yf-row:focus-visible, .yf-ghost:focus-visible, .yf-card-main:focus-visible, .yf-card-out:focus-visible { outline: 2px solid var(--kay-color-border-focus, #974231); outline-offset: 2px; }

.yf-stage { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 420px; padding: 18px 18px 0; border-radius: 22px; color: #fff; background: radial-gradient(900px 520px at 50% -10%, #2A3B50, transparent 70%), linear-gradient(180deg, var(--yf-night), var(--yf-deep)); }
.yf-stage::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(340px circle at var(--yf-x, 50%) var(--yf-y, 38%), rgba(246,196,69,.20), rgba(246,196,69,.05) 45%, transparent 70%); }
.yf-stage > * { position: relative; }
.yf-stage-idle, .yf-stage-looking, .yf-stage-problem { padding-bottom: 18px; }
.yf-stage-ready { flex-direction: row; align-items: stretch; gap: 16px; }
.yf-stage-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }

.yf-bubbles { display: block; width: 100%; max-height: 470px; overflow: visible; }
.yf-b { cursor: pointer; outline: none; transform-box: fill-box; transform-origin: center; animation: yf-pop .5s cubic-bezier(.2,.9,.3,1.25) backwards; transition: opacity .18s ease, transform .18s ease; }
.yf-b-on, .yf-b:focus-visible { transform: scale(1.08); }
.yf-b-ring { fill: none; stroke: rgba(255,255,255,.22); stroke-width: 1.5; transition: stroke .15s ease, stroke-width .15s ease; }
.yf-b-core .yf-b-ring { stroke: var(--yf-gold); stroke-width: 3.5; }
.yf-b-on .yf-b-ring, .yf-b:focus-visible .yf-b-ring { stroke: #fff; stroke-width: 4.5; }
.yf-b-picked .yf-b-ring { stroke: #fff; stroke-width: 4.5; }
.yf-b-off { opacity: .42; }
.yf-b-initials { fill: #fff; font-weight: 650; text-transform: uppercase; pointer-events: none; }
/* No end frame: a finished animation must not hold opacity, or the dimming on hover never shows. */
@keyframes yf-pop { from { opacity: 0; transform: scale(.2); } }

.yf-caption { display: flex; align-items: baseline; justify-content: center; gap: 14px; width: 100%; min-height: 44px; padding: 12px 0 14px; font-size: 13px; color: rgba(255,255,255,.82); }
.yf-caption b { color: var(--yf-gold); font-weight: 650; font-size: 14px; }

.yf-idle { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 24px; text-align: center; }
.yf-idle-title { margin: 0; font-size: 22px; font-weight: 650; letter-spacing: -.01em; }
.yf-problem { margin: 0; max-width: 460px; font-size: 14px; line-height: 1.5; color: rgba(255,255,255,.86); }
.yf-examples { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.yf-chip { height: 30px; padding: 0 13px; border-radius: 999px; border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.06); color: #fff; font: inherit; cursor: pointer; transition: background .12s ease, border-color .12s ease; }
.yf-chip:hover { background: rgba(246,196,69,.16); border-color: var(--yf-gold); }
.yf-chip:focus-visible { outline: 2px solid var(--yf-gold); outline-offset: 2px; }

.yf-beam { position: relative; display: flex; align-items: center; gap: 14px; height: 76px; padding: 0 28px; }
.yf-beam i { display: block; border-radius: 50%; background: rgba(255,255,255,.2); }
.yf-beam i:nth-child(1) { width: 22px; height: 22px; } .yf-beam i:nth-child(2) { width: 34px; height: 34px; } .yf-beam i:nth-child(3) { width: 56px; height: 56px; background: rgba(246,196,69,.9); } .yf-beam i:nth-child(4) { width: 30px; height: 30px; } .yf-beam i:nth-child(5) { width: 18px; height: 18px; }
.yf-beam-sweep i:nth-child(3) { background: rgba(255,255,255,.2); }
.yf-beam-sweep i { animation: yf-sweep 1.5s ease-in-out infinite; }
.yf-beam-sweep i:nth-child(2) { animation-delay: .15s; } .yf-beam-sweep i:nth-child(3) { animation-delay: .3s; } .yf-beam-sweep i:nth-child(4) { animation-delay: .45s; } .yf-beam-sweep i:nth-child(5) { animation-delay: .6s; }
@keyframes yf-sweep { 0%, 60%, 100% { background: rgba(255,255,255,.2); } 25% { background: rgba(246,196,69,.95); } }

.yf-summary { display: flex; align-items: flex-end; justify-content: space-between; gap: 28px; margin-top: 28px; }
.yf-big { font-size: 28px; line-height: 1.15; font-weight: 650; letter-spacing: -.02em; }
.yf-sub { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin-top: 8px; color: var(--kay-color-text-secondary, #4b5563); }
.yf-desc { min-width: 0; }
.yf-link { padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: var(--kay-color-text-primary, #111118); text-decoration: underline; text-decoration-color: var(--kay-color-border-strong, rgba(17,17,24,.3)); text-underline-offset: 3px; cursor: pointer; border-radius: 4px; }
.yf-side { display: flex; flex-direction: column; align-items: flex-end; gap: 14px; flex: none; max-width: 100%; }
.yf-facts { display: flex; gap: 26px; margin: 0; flex: none; }
.yf-facts dt { font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.yf-facts dd { margin: 2px 0 0; font-size: 20px; font-weight: 650; letter-spacing: -.01em; }

.yf-builders { margin-top: 34px; }
.yf-builders-head { display: grid; grid-template-columns: 180px minmax(0, 1fr) 64px; align-items: baseline; gap: 14px; margin-bottom: 8px; }
.yf-h2 { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: .02em; color: var(--kay-color-text-secondary, #4b5563); white-space: nowrap; }
.yf-years { display: flex; justify-content: space-between; font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.yf-row { display: grid; grid-template-columns: 180px minmax(0, 1fr) 64px; align-items: center; gap: 14px; width: calc(100% + 20px); margin: 0 -10px; padding: 7px 10px; border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.yf-row-all { cursor: default; }
button.yf-row:hover, .yf-row-on { background: var(--kay-color-interactive-hover, rgba(17,17,24,.05)); }
.yf-who { display: flex; align-items: center; gap: 10px; min-width: 0; }
.yf-login { font-weight: 550; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.yf-face { flex: none; display: grid; place-items: center; border-radius: 50%; object-fit: cover; color: #fff; font-size: 10px; font-weight: 650; text-transform: uppercase; }
/* Everyone: three small dots, not a face. */
.yf-face-all { width: 24px; height: 24px; border-radius: 0; background: radial-gradient(circle 5px at 8px 9px, currentColor 96%, transparent), radial-gradient(circle 4px at 17px 8px, currentColor 96%, transparent), radial-gradient(circle 4px at 13px 18px, currentColor 96%, transparent); color: var(--kay-color-text-secondary, #4b5563); }
.yf-count { text-align: right; color: var(--kay-color-text-secondary, #4b5563); }
.yf-strip { display: grid; gap: 2px; height: 18px; }
.yf-strip span { border-radius: 2px; background: var(--kay-color-bg-subtle, rgba(17,17,24,.06)); }
.yf-strip span.on { background: #D99A12; }
.yf-row-all .yf-strip span.on { background: var(--kay-color-text-primary, #111118); }
.yf-share { display: block; height: 8px; border-radius: 4px; background: var(--kay-color-bg-subtle, rgba(17,17,24,.06)); overflow: hidden; }
.yf-share span { display: block; height: 100%; border-radius: 4px; background: #D99A12; }
.yf-note { margin: 12px 0 0; color: var(--kay-color-text-muted, #6b7280); }
.yf-legend { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 10px; padding-right: 78px; font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.yf-legend-strip { grid-template-columns: repeat(4, 12px); height: 12px; }

.yf-person { position: relative; flex: none; width: 308px; margin-bottom: 18px; color: rgba(255,255,255,.92); animation: yf-slide .24s ease backwards; }
.yf-person-in { position: absolute; inset: 0; overflow-y: auto; padding: 18px; border-radius: 16px; border: 1px solid rgba(255,255,255,.14); background: rgb(17,24,35); scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.25) transparent; }
/* A fade at the bottom edge while there is more to scroll to. */
.yf-person-in::after { content: ""; display: block; position: sticky; bottom: -18px; height: 40px; margin: 0 -18px -18px; background: linear-gradient(rgba(17,24,35,0), rgb(17,24,35)); pointer-events: none; }
@keyframes yf-slide { from { opacity: 0; transform: translateX(14px); } }
.yf-x { position: absolute; z-index: 1; top: 10px; right: 10px; width: 26px; height: 26px; border: 0; border-radius: 8px; background: none; color: rgba(255,255,255,.7); font: inherit; font-size: 18px; line-height: 1; cursor: pointer; }
.yf-x:hover { background: rgba(255,255,255,.1); color: #fff; }
.yf-person button:focus-visible { outline: 2px solid var(--yf-gold); outline-offset: 2px; }
.yf-p-head { display: flex; align-items: center; gap: 12px; padding-right: 24px; }
.yf-p-head .yf-face { box-shadow: 0 0 0 2px rgba(255,255,255,.25); }
.yf-p-names { min-width: 0; }
.yf-p-name { font-size: 17px; font-weight: 650; letter-spacing: -.01em; color: #fff; overflow-wrap: anywhere; }
.yf-p-link { padding: 0; border: 0; background: none; font: inherit; color: var(--yf-gold); text-align: left; cursor: pointer; border-radius: 4px; overflow-wrap: anywhere; text-decoration: underline; text-decoration-color: rgba(246,196,69,.45); text-underline-offset: 3px; }
.yf-p-link:hover { text-decoration-color: var(--yf-gold); }
.yf-p-bio { margin: 14px 0 0; line-height: 1.5; white-space: pre-line; overflow-wrap: anywhere; }
.yf-p-tag { display: inline-block; margin-top: 10px; padding: 2px 9px; border-radius: 999px; background: rgba(246,196,69,.16); color: var(--yf-gold); font-size: 12px; font-weight: 600; }
.yf-p-problem { margin: 14px 0 0; color: rgba(255,255,255,.75); }
.yf-p-wait { display: grid; gap: 8px; margin-top: 16px; }
.yf-p-wait i { display: block; height: 10px; border-radius: 5px; background: rgba(255,255,255,.12); animation: yf-wait 1.2s ease-in-out infinite; }
.yf-p-wait i:nth-child(2) { width: 82%; animation-delay: .12s; } .yf-p-wait i:nth-child(3) { width: 58%; animation-delay: .24s; }
@keyframes yf-wait { 50% { opacity: .4; } }
.yf-p-facts { display: grid; gap: 6px; margin: 14px 0 0; }
.yf-p-facts > div { display: grid; grid-template-columns: 104px minmax(0, 1fr); gap: 10px; }
.yf-p-facts dt { color: rgba(255,255,255,.7); }
.yf-p-facts dd { margin: 0; overflow-wrap: anywhere; user-select: text; }
.yf-p-h { margin: 20px 0 10px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,.12); font-size: 12px; font-weight: 600; letter-spacing: .02em; color: rgba(255,255,255,.72); overflow-wrap: anywhere; }
.yf-p-nums { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 10px; margin-bottom: 12px; }
.yf-p-nums b { display: block; font-size: 18px; font-weight: 650; letter-spacing: -.01em; color: #fff; }
.yf-p-nums em { font-style: normal; color: rgba(255,255,255,.72); }
.yf-p-nums span { font-size: 12px; color: rgba(255,255,255,.72); }
.yf-person .yf-strip { height: 14px; gap: 1px; }
.yf-person .yf-strip span { background: rgba(255,255,255,.09); }
.yf-person .yf-strip span.on { background: var(--yf-gold); }
.yf-p-span { display: flex; justify-content: space-between; margin-top: 5px; font-size: 12px; color: rgba(255,255,255,.7); }
.yf-p-built { display: grid; gap: 2px; margin: 0 -8px; padding: 0; list-style: none; }
.yf-p-built button { display: grid; gap: 2px; width: 100%; padding: 7px 8px; border: 0; border-radius: 9px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.yf-p-built button:hover { background: rgba(255,255,255,.08); }
.yf-p-repo { display: flex; justify-content: space-between; gap: 10px; }
.yf-p-repo b { min-width: 0; font-weight: 600; color: #fff; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.yf-p-repo span { flex: none; color: rgba(255,255,255,.72); }
.yf-p-desc { font-size: 12px; color: rgba(255,255,255,.72); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.yf-export { display: inline-flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px 12px; max-width: 420px; }
.yf-export-note { display: inline-flex; flex-wrap: wrap; align-items: baseline; justify-content: flex-end; gap: 4px 8px; font-size: 12px; color: var(--kay-color-text-secondary, #4b5563); text-align: right; }
.yf-ghost { flex: none; height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--kay-color-border-strong, rgba(17,17,24,.2)); background: var(--kay-color-bg-surface, #fff); color: inherit; font: inherit; font-weight: 550; cursor: pointer; }
.yf-ghost:hover { background: var(--kay-color-interactive-hover, rgba(17,17,24,.05)); }
.yf-ghost:disabled { opacity: .55; cursor: default; }

.yf-near { margin-top: 40px; }
.yf-near-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.yf-near-sub { margin: 4px 0 0; font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.yf-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.yf-card { display: flex; flex-direction: column; gap: 12px; min-height: 118px; padding: 14px; border-radius: 14px; border: 1px solid var(--kay-color-border, rgba(17,17,24,.1)); background: var(--kay-color-bg-surface, #fff); transition: border-color .15s ease, opacity .15s ease, transform .15s ease, box-shadow .15s ease; }
.yf-card:hover, .yf-card-on { border-color: #D99A12; box-shadow: 0 6px 18px rgba(17,17,24,.08); transform: translateY(-2px); }
.yf-card-off { opacity: .45; }
.yf-card-wait { animation: yf-wait 1.2s ease-in-out infinite; background: var(--kay-color-bg-subtle, rgba(17,17,24,.05)); border-color: transparent; }
.yf-card-main { flex: 1; display: grid; align-content: start; gap: 5px; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.yf-card-name { font-size: 14px; font-weight: 650; letter-spacing: -.005em; overflow-wrap: anywhere; }
.yf-card-name span { font-weight: 450; color: var(--kay-color-text-muted, #6b7280); }
.yf-card-desc { color: var(--kay-color-text-secondary, #4b5563); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.yf-card-foot { display: flex; align-items: center; gap: 10px; }
.yf-card-faces { display: flex; padding-left: 5px; }
.yf-card-faces > span { display: flex; margin-left: -5px; }
.yf-card-faces .yf-face { box-shadow: 0 0 0 2px var(--kay-color-bg-surface, #fff); }
.yf-card-meta { flex: 1; min-width: 0; display: flex; justify-content: flex-end; gap: 10px; font-size: 12px; color: var(--kay-color-text-muted, #6b7280); white-space: nowrap; overflow: hidden; }
.yf-card-out { flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 7px; background: none; color: var(--kay-color-text-secondary, #4b5563); font: inherit; font-size: 14px; cursor: pointer; }
.yf-card-out:hover { background: var(--kay-color-interactive-hover, rgba(17,17,24,.06)); color: var(--kay-color-text-primary, #111118); }

@media (prefers-reduced-motion: reduce) { .yf-b, .yf-beam-sweep i, .yf-person, .yf-p-wait i, .yf-card-wait { animation: none; } .yf-b, .yf-b-ring, .yf-chip, .yf-card { transition: none; } .yf-card:hover, .yf-card-on { transform: none; } }
@media (max-width: 720px) { .yf-root { padding: 24px 16px 40px; } .yf-head, .yf-summary { flex-direction: column; align-items: stretch; } .yf-form { max-width: none; } .yf-builders-head, .yf-row { grid-template-columns: 120px minmax(0, 1fr) 52px; } .yf-h2 { grid-column: 1 / -1; } .yf-years { grid-column: 2; } .yf-stage { min-height: 300px; } .yf-strip { gap: 1px; } .yf-legend { padding-right: 66px; } .yf-stage-ready { flex-direction: column; gap: 0; } .yf-person { width: 100%; } .yf-person-in { position: static; overflow: visible; } .yf-person-in::after { display: none; } .yf-side { align-items: stretch; } .yf-export { justify-content: flex-start; max-width: none; } .yf-export-note { justify-content: flex-start; text-align: left; } .yf-near-head { flex-direction: column; align-items: stretch; } }
`;
