/**
 * Yakfinder's app half: the four endpoints the Yakfinder page calls. All read-only; they ask
 * GitHub's public API and avatar host, nothing else.
 *
 *   herd     - a repository: the picture to draw (see herd.ts)
 *   profile  - one person: public profile and what they built
 *   nearby   - a repository: what its most active contributors starred in common
 *   contacts - a repository: the public profile of everyone drawn, for the export
 *
 * A tool and an endpoint share one id space, so none of these is named like a chat tool.
 *
 * Reads are signed out unless the person connected GitHub in Bonsai and allowed Yakfinder to use
 * it (`signIn` below). Signed in, GitHub allows 5,000 reads an hour and shows the public email on
 * a profile; signed out it allows a network about 60 and shows no email. Either way every answer
 * is kept in memory for an hour and reused: a repository costs three to five reads, its nearby
 * repositories eight more, a person two, and an export one for each profile not already read.
 * The token goes to api.github.com in the request header and nowhere else: never to the avatar
 * host, the page or a log.
 */
import type { KayAppActivate, KayAppPluginApi } from "@bonsai/plugin-sdk/kay-app";

import { GitHub, mapLimit, parseLogin, parseRepo, type Fetch } from "./github.ts";
import { look, problem, readTimeline, type HerdAnswer, type Problem } from "./herd.ts";
import { builtBy, personFacts, type PersonFacts, type RepoFacts } from "./people.ts";
import { shared, starsOf, type TastePick } from "./taste.ts";

const KEEP_MS = 60 * 60 * 1000;
const KEEP_MAX = 24;
/** How many of the most active contributors have their stars read, and how many stars each. */
const READERS = 8;
const STARS_EACH = 100;
const STAR_CEILING = 40_000;
const NEARBY = 12;
const BUILT = 6;
/** How long one answer about the sign-in is reused, and how long a refused one is left alone. */
const ASK_AGAIN_MS = 60 * 1000;
const REFUSED_MS = 10 * 60 * 1000;

/** The person's GitHub sign-in, when Bonsai has one this plugin may use. */
export interface SignIn {
  /** The token to read with, or null to read signed out. */
  token(): Promise<string | null>;
  /** GitHub would not take the token: read signed out for a while. */
  refused(): void;
}

export interface PersonDetail extends PersonFacts {
  /** Null when the profile was read but GitHub refused the list of repositories. */
  built: RepoFacts[] | null;
}
export type PersonAnswer = { state: "ready"; person: PersonDetail } | Problem;

export interface Nearby {
  /** Whose stars were read, and how many of them. */
  readers: { login: string; starsRead: number }[];
  /** Every pick was starred by at least this many of the readers. */
  minShared: number;
  picks: TastePick[];
}
export type NearbyAnswer = { state: "ready"; nearby: Nearby } | Problem;

export interface Contacts {
  /** By login as drawn. A person GitHub would not answer for is absent. */
  profiles: Record<string, PersonFacts>;
  missing: number;
  /** Why some are missing, as a sentence. */
  message: string | null;
  /** Whether the profiles were read with a sign-in. Signed out, GitHub shows no email. */
  signedIn: boolean;
}
export type ContactsAnswer = { state: "ready"; found: Contacts } | Problem;

/** Remembers what `make` produced for an hour, and shares one read between simultaneous callers. */
class Kept<T> {
  private readonly max: number;
  private readonly now: () => number;
  private readonly map = new Map<string, { at: number; value: Promise<T> }>();

  constructor(max: number, now: () => number) {
    this.max = max;
    this.now = now;
  }

  get(key: string, make: () => Promise<T>): Promise<T> {
    const kept = this.map.get(key);
    if (kept && this.now() - kept.at < KEEP_MS) return kept.value;
    const value = make();
    this.map.delete(key);
    this.map.set(key, { at: this.now(), value });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
    // A refusal is not an answer: forget it so the next ask tries again.
    value.catch(() => { if (this.map.get(key)?.value === value) this.map.delete(key); });
    return value;
  }
}

const field = (input: unknown, name: string): string | null => {
  const value = typeof input === "object" && input !== null ? (input as Record<string, unknown>)[name] : undefined;
  return typeof value === "string" ? value : null;
};

/** Answers the page's questions, remembering each answer for an hour. */
export class Finder {
  private readonly fetchFn: Fetch;
  private readonly now: () => number;
  private readonly sleep: ((ms: number) => Promise<void>) | undefined;
  private readonly signIn: SignIn | undefined;
  private readonly kept = new Map<string, { at: number; answer: HerdAnswer }>();
  private readonly running = new Map<string, Promise<HerdAnswer>>();
  private readonly facts: Kept<PersonFacts | null>;
  private readonly built: Kept<RepoFacts[]>;
  private readonly stars: Kept<RepoFacts[]>;
  private readonly near: Kept<Nearby>;

  /** `sleep` is injected in tests so a "still counting" answer does not wait for real. */
  constructor(fetchFn: Fetch, now: () => number = Date.now, sleep?: (ms: number) => Promise<void>, signIn?: SignIn) {
    this.fetchFn = fetchFn;
    this.now = now;
    this.sleep = sleep;
    this.signIn = signIn;
    this.facts = new Kept(400, now);
    this.built = new Kept(200, now);
    this.stars = new Kept(200, now);
    this.near = new Kept(KEEP_MAX, now);
  }

  private async github(): Promise<GitHub> {
    const token = (await this.signIn?.token()) ?? null;
    return new GitHub(this.fetchFn, {
      ...(this.sleep ? { sleep: this.sleep } : {}),
      ...(token ? { token, onRefused: () => this.signIn?.refused() } : {}),
    });
  }

  find(input: unknown): Promise<HerdAnswer> {
    const key = parseRepo(field(input, "repo") ?? "")?.toLowerCase();
    // Nothing is read for a name that is not a repository.
    if (!key) return look(() => ({ gh: new GitHub(this.fetchFn), fetchFn: this.fetchFn }), input);

    const running = this.running.get(key);
    if (running) return running;
    const kept = this.kept.get(key);
    const fresh = kept && this.now() - kept.at < KEEP_MS ? kept.answer : null;
    if (fresh && (fresh.state !== "ready" || fresh.herd.timeline)) return Promise.resolve(fresh);

    const lookup = this.github()
      .then((gh) => (fresh?.state === "ready" ? this.finish(gh, fresh) : look(() => ({ gh, fetchFn: this.fetchFn }), input)))
      .then((answer) => {
        if (answer.state === "ready") {
          this.kept.delete(key);
          this.kept.set(key, { at: kept && fresh ? kept.at : this.now(), answer });
          while (this.kept.size > KEEP_MAX) this.kept.delete(this.kept.keys().next().value as string);
        }
        return answer;
      })
      .finally(() => this.running.delete(key));
    this.running.set(key, lookup);
    return lookup;
  }

  /** The faces are already known; ask only for the timeline GitHub had not finished counting. */
  private async finish(gh: GitHub, answer: HerdAnswer & { state: "ready" }): Promise<HerdAnswer> {
    try {
      const timeline = await readTimeline(gh, answer.herd.repo.fullName, answer.herd.people.map((p) => p.login));
      return timeline ? { state: "ready", herd: { ...answer.herd, timeline } } : answer;
    } catch {
      return answer;
    }
  }

  /** Kept apart by sign-in: a profile read signed out has no email, and one read signed in may. */
  private readProfile(gh: GitHub, login: string): Promise<PersonFacts | null> {
    return this.facts.get(`${gh.signedIn ? "in" : "out"}:${login.toLowerCase()}`, () => personFacts(gh, login));
  }

  async profile(input: unknown): Promise<PersonAnswer> {
    const login = parseLogin(field(input, "login") ?? "");
    if (!login) return { state: "not-found", message: "That is not a GitHub username." };
    try {
      const gh = await this.github();
      const facts = await this.readProfile(gh, login);
      if (!facts) return { state: "not-found", message: `GitHub has no person called ${login}.` };
      // The profile is worth showing even when the hour's reads run out before the repositories.
      const built = await this.built.get(login.toLowerCase(), () => builtBy(gh, facts.profile.login, BUILT)).catch((error: unknown) => {
        problem(error);
        return null;
      });
      return { state: "ready", person: { ...facts, built } };
    } catch (error) {
      return problem(error);
    }
  }

  async nearby(input: unknown): Promise<NearbyAnswer> {
    const answer = await this.find(input);
    if (answer.state !== "ready") return answer;
    const { repo, people } = answer.herd;
    try {
      const nearby = await this.near.get(repo.fullName.toLowerCase(), async () => {
        const gh = await this.github();
        const readers = people.slice(0, READERS).map((p) => p.login);
        const starred = await mapLimit(readers, 4, (login) => this.stars.get(login.toLowerCase(), () => starsOf(gh, login, STARS_EACH)));
        return {
          readers: readers.map((login, i) => ({ login, starsRead: starred[i]?.length ?? 0 })),
          ...shared(repo.fullName, readers, starred, { maxStars: STAR_CEILING, limit: NEARBY }),
        };
      });
      return { state: "ready", nearby };
    } catch (error) {
      return problem(error);
    }
  }

  /** Never refuses for GitHub's limit: it answers with the profiles it could read and says how many are missing. */
  async contacts(input: unknown): Promise<ContactsAnswer> {
    const answer = await this.find(input);
    if (answer.state !== "ready") return answer;
    const gh = await this.github();
    const profiles: Record<string, PersonFacts> = {};
    const stopped: Problem[] = [];
    await mapLimit(answer.herd.people, 6, async (p) => {
      if (stopped.length > 0) return;
      try {
        const facts = await this.readProfile(gh, p.login);
        if (facts) profiles[p.login] = facts;
      } catch (error) {
        stopped.push(problem(error));
      }
    });
    const missing = answer.herd.people.length - Object.keys(profiles).length;
    return { state: "ready", found: { profiles, missing, message: missing > 0 ? stopped[0]?.message ?? null : null, signedIn: gh.signedIn } };
  }
}

/**
 * Asks Bonsai for the person's GitHub sign-in. `auth` is absent until the person allows Yakfinder
 * to use their GitHub connection, and asking fails while none is connected or it needs signing in
 * again; each of those means "read signed out", so none is an error here.
 */
export function signIn(auth: KayAppPluginApi["auth"], now: () => number = Date.now): SignIn {
  let kept: { until: number; token: Promise<string | null> } | null = null;
  return {
    token() {
      if (!auth) return Promise.resolve(null);
      if (kept && now() < kept.until) return kept.token;
      const token = auth.resolve({ serviceId: "github.account", purpose: "service-default" }).then((found) => found.accessToken || null, () => null);
      kept = { until: now() + ASK_AGAIN_MS, token };
      return token;
    },
    refused() {
      kept = { until: now() + REFUSED_MS, token: Promise.resolve(null) };
    },
  };
}

export const activate: KayAppActivate = (api: KayAppPluginApi) => {
  const finder = new Finder((input, init) => fetch(input, init), Date.now, undefined, signIn(api.auth));
  api.endpoints.register("herd", (payload: unknown) => finder.find(payload));
  api.endpoints.register("profile", (payload: unknown) => finder.profile(payload));
  api.endpoints.register("nearby", (payload: unknown) => finder.nearby(payload));
  api.endpoints.register("contacts", (payload: unknown) => finder.contacts(payload));
};

export default activate;
