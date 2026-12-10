/**
 * The picture the Yakfinder page draws: the people behind a repository, each with a face and a
 * commit count, and how their work spread over the repository's life.
 *
 * Three GitHub reads (the repository, its first page of contributors, its weekly statistics) and
 * one small image per face. No sign-in: these are public pages, read the way a browser would.
 * Faces travel to the page as `data:` images because Bonsai's window does not load remote images.
 */
import { GitHubError, mapLimit, parseRepo, type Fetch, type GitHub } from "./github.ts";
import { isBot, type GhRepo } from "./people.ts";

export interface HerdPerson {
  login: string;
  url: string;
  commits: number;
  /** This person's fraction of the commits by everyone listed. */
  share: number;
  /** A small `data:` image, or null when the face could not be read. */
  face: string | null;
}

export interface HerdLane {
  login: string;
  /** Commits in each slice of the repository's life, oldest first. */
  commits: number[];
  /** Lines added and removed, or null when GitHub did not count them (it skips very large repositories). */
  additions: number | null;
  deletions: number | null;
  /** Weeks with at least one commit, and the first and last of them as YYYY-MM-DD. */
  weeks: number;
  first: string;
  last: string;
}

export interface HerdTimeline {
  /** First and last day covered, YYYY-MM-DD. */
  from: string;
  to: string;
  everyone: number[];
  /** One lane for each person drawn that GitHub has weekly counts for. */
  lanes: HerdLane[];
}

export interface Herd {
  repo: { fullName: string; url: string; description: string | null; language: string | null; stars: number };
  /** The people drawn, most commits first. */
  people: HerdPerson[];
  /** Everyone GitHub listed on the first page, bots left out. */
  listed: number;
  /** True when the list stopped at GitHub's page limit, so there are more people than `listed`. */
  capped: boolean;
  commits: number;
  /** The fewest people who together made at least half of the listed commits. */
  half: number;
  /** Null when GitHub had not finished counting weekly activity. */
  timeline: HerdTimeline | null;
}

/** Something that could not be read, as a sentence the page shows. */
export interface Problem { state: "bad-repo" | "not-found" | "rate-limited" | "failed"; message: string }

export type HerdAnswer = { state: "ready"; herd: Herd } | Problem;

interface GhContributor {
  login: string;
  type?: string;
  html_url: string;
  avatar_url?: string;
  contributions: number;
}

interface GhStats {
  author: { login: string } | null;
  weeks: { w: number; a: number; d: number; c: number }[];
}

const PAGE = 100;
const DRAWN = 36;
const SLICES = 60;
/** The biggest circles are drawn large, so their faces are read larger; the rest stay small. */
const BIG_FACES = 4;
const BIG_FACE_PX = 240;
const FACE_PX = 80;
const FACE_MAX_BYTES = 150_000;
const FACE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** One face as a `data:` image. Only GitHub's avatar host is read, and only ordinary image types. */
export async function readFace(fetchFn: Fetch, avatarUrl: string | undefined, px: number, signal?: AbortSignal): Promise<string | null> {
  if (!avatarUrl) return null;
  try {
    const url = new URL(avatarUrl);
    if (url.protocol !== "https:" || url.hostname !== "avatars.githubusercontent.com") return null;
    url.searchParams.set("s", String(px));
    const res = await fetchFn(url.toString(), signal ? { signal } : {});
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!FACE_TYPES.has(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > FACE_MAX_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return null;
  }
}

const day = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

/** Fold GitHub's week-by-week counts into at most `SLICES` equal slices from the first commit on. */
export function timelineOf(stats: readonly GhStats[], lanes: readonly string[]): HerdTimeline | null {
  const weeks = stats[0]?.weeks ?? [];
  const total = weeks.map((_, i) => stats.reduce((sum, s) => sum + (s.weeks[i]?.c ?? 0), 0));
  const first = total.findIndex((c) => c > 0);
  if (first < 0) return null;
  const span = weeks.length - first;
  const per = Math.max(1, Math.ceil(span / SLICES));
  const fold = (counts: readonly number[]) => {
    const out: number[] = [];
    for (let i = first; i < weeks.length; i += per) {
      let sum = 0;
      for (let j = i; j < Math.min(i + per, weeks.length); j++) sum += counts[j] ?? 0;
      out.push(sum);
    }
    return out;
  };
  const byLogin = new Map(stats.filter((s) => s.author).map((s) => [s.author!.login.toLowerCase(), s]));
  return {
    from: day(weeks[first]!.w),
    to: day(weeks[weeks.length - 1]!.w + 6 * 86_400),
    everyone: fold(total),
    lanes: lanes.flatMap((login): HerdLane[] => {
      const stat = byLogin.get(login.toLowerCase());
      const active = stat?.weeks.filter((w) => w.c > 0) ?? [];
      if (!stat || active.length === 0) return [];
      const additions = stat.weeks.reduce((sum, w) => sum + (w.a ?? 0), 0);
      const deletions = stat.weeks.reduce((sum, w) => sum + (w.d ?? 0), 0);
      const counted = additions + deletions > 0;
      return [{
        login,
        commits: fold(stat.weeks.map((w) => w.c)),
        additions: counted ? additions : null,
        deletions: counted ? deletions : null,
        weeks: active.length,
        first: day(active[0]!.w),
        last: day(active[active.length - 1]!.w),
      }];
    }),
  };
}

/**
 * When the people named were active. Null while GitHub is still counting: it answers "not ready"
 * the first time a repository is asked about, so this asks twice, two seconds apart.
 */
export async function readTimeline(gh: GitHub, fullName: string, lanes: readonly string[]): Promise<HerdTimeline | null> {
  const stats = await gh.get<GhStats[]>(`/repos/${fullName}/stats/contributors`, {}, 2);
  return Array.isArray(stats) && stats.length > 0 ? timelineOf(stats, lanes) : null;
}

export async function herd(gh: GitHub, fetchFn: Fetch, fullName: string, signal?: AbortSignal): Promise<Herd | null> {
  const repo = await gh.get<GhRepo>(`/repos/${fullName}`);
  if (!repo) return null;
  const page = await gh.get<GhContributor[]>(`/repos/${repo.full_name}/contributors`, { per_page: PAGE });
  const humans = (page ?? []).filter((c) => !isBot(c) && c.contributions > 0);
  const commits = humans.reduce((sum, c) => sum + c.contributions, 0);
  const drawn = humans.slice(0, DRAWN);
  const [faces, timeline] = await Promise.all([
    mapLimit(drawn.map((c, i) => ({ c, i })), 8, ({ c, i }) => readFace(fetchFn, c.avatar_url, i < BIG_FACES ? BIG_FACE_PX : FACE_PX, signal)),
    // The timeline is extra: a refusal here still leaves the faces worth showing.
    readTimeline(gh, repo.full_name, drawn.map((c) => c.login)).catch((error: unknown) => {
      if (error instanceof GitHubError) return null;
      throw error;
    }),
  ]);

  let half = 0;
  for (let sum = 0; half < humans.length && sum * 2 < commits; half++) sum += humans[half]!.contributions;

  return {
    repo: { fullName: repo.full_name, url: repo.html_url, description: repo.description, language: repo.language, stars: repo.stargazers_count },
    people: drawn.map((c, i) => ({
      login: c.login,
      url: c.html_url,
      commits: c.contributions,
      share: commits > 0 ? c.contributions / commits : 0,
      face: faces[i] ?? null,
    })),
    listed: humans.length,
    capped: (page ?? []).length >= PAGE,
    commits,
    half,
    timeline,
  };
}

const clock = (at: Date) => at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** What the page's endpoint answers for whatever the person typed. Never throws for a GitHub refusal. */
export async function look(make: () => { gh: GitHub; fetchFn: Fetch }, input: unknown, signal?: AbortSignal): Promise<HerdAnswer> {
  const typed = typeof input === "object" && input !== null ? (input as { repo?: unknown }).repo : undefined;
  const fullName = typeof typed === "string" ? parseRepo(typed) : null;
  if (!fullName) return { state: "bad-repo", message: "Type a repository as owner/name, or paste its GitHub link." };
  const { gh, fetchFn } = make();
  try {
    const found = await herd(gh, fetchFn, fullName, signal);
    if (!found) return { state: "not-found", message: `GitHub has no public repository called ${fullName}.` };
    if (found.people.length === 0) return { state: "not-found", message: `GitHub lists no contributors for ${found.repo.fullName} yet.` };
    return { state: "ready", herd: found };
  } catch (error) {
    return problem(error);
  }
}

/** A GitHub refusal as a sentence. Anything the caller cancelled is thrown on. */
/** What lifts the signed-out limits, said wherever the page runs into one. */
export const CONNECT = "For 5,000 reads an hour and public emails, connect GitHub in Bonsai and allow Yakfinder to use it.";

export function problem(error: unknown): Problem {
  if (error instanceof GitHubError && error.kind === "rate-limited") {
    return {
      state: "rate-limited",
      message: error.signedIn
        ? `GitHub's reads for your account this hour are used up${error.resetAt ? ` until ${clock(error.resetAt)}` : ""}. What you already looked up still opens.`
        : `GitHub allows about 60 public reads an hour from one network, and they are used up${error.resetAt ? ` until ${clock(error.resetAt)}` : ""}. What you already looked up still opens. ${CONNECT}`,
    };
  }
  if (error instanceof Error && error.name === "AbortError") throw error;
  return { state: "failed", message: error instanceof GitHubError ? `GitHub answered ${error.status}: ${error.message}` : "GitHub could not be reached. Check your connection and try again." };
}
