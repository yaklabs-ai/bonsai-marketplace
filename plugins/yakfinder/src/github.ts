/**
 * GitHub's REST API, read-only, over whatever `fetch` the caller hands in. In Bonsai that is
 * `api.network.fetch`, so every request is checked against the person's grant for api.github.com.
 * Only GET is reachable from this file.
 */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type GitHubFailure = "rate-limited" | "unauthorized" | "failed";

export class GitHubError extends Error {
  readonly kind: GitHubFailure;
  readonly status: number;
  /** When GitHub says requests are allowed again, for a rate limit. */
  readonly resetAt: Date | null;
  /** Whether the refused request carried a sign-in: the two have different hourly limits. */
  readonly signedIn: boolean;

  constructor(kind: GitHubFailure, status: number, message: string, resetAt: Date | null = null, signedIn = false) {
    super(message);
    this.name = "GitHubError";
    this.kind = kind;
    this.status = status;
    this.resetAt = resetAt;
    this.signedIn = signedIn;
  }
}

export interface GitHubOptions {
  readonly token?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  /**
   * Called when GitHub will not take the token (401, or a 403 that is not the rate limit). With it set, the request is sent again signed
   * out and the rest of this reader's requests stay signed out, instead of failing.
   */
  readonly onRefused?: (() => void) | undefined;
  /** Injected in tests so a "still computing" answer does not wait for real. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const API = "https://api.github.com";
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function messageOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body.message === "string") return body.message.slice(0, 300);
  } catch {
    /* not JSON */
  }
  return res.statusText || `HTTP ${res.status}`;
}

export class GitHub {
  requests = 0;
  /** The last `x-ratelimit-remaining` GitHub reported, or null before the first answer. */
  remaining: number | null = null;

  private readonly fetchFn: Fetch;
  private token: string | undefined;
  private readonly onRefused: (() => void) | undefined;
  private readonly signal: AbortSignal | undefined;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(fetchFn: Fetch, options: GitHubOptions = {}) {
    this.fetchFn = fetchFn;
    this.token = options.token;
    this.onRefused = options.onRefused;
    this.signal = options.signal;
    this.sleep = options.sleep ?? realSleep;
  }

  /** Whether requests carry a sign-in right now. */
  get signedIn(): boolean {
    return this.token !== undefined;
  }

  private send(url: string): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "bonsai-yakfinder",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    this.requests++;
    return this.fetchFn(url, { headers, ...(this.signal ? { signal: this.signal } : {}) });
  }

  /**
   * GET one path. Null means "nothing there": not found, an empty repository, or statistics GitHub
   * is still computing after `polls` tries (it answers 202 while it works).
   */
  async get<T>(path: string, params: Record<string, string | number> = {}, polls = 1): Promise<T | null> {
    const url = new URL(API + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));

    for (let attempt = 0; attempt < polls; attempt++) {
      const sent = this.token;
      let res = await this.send(url.toString());
      const limited = res.headers.get("x-ratelimit-remaining") === "0" || res.headers.get("retry-after") !== null;
      if ((res.status === 401 || (res.status === 403 && !limited)) && sent && this.onRefused) {
        // Public data needs no sign-in: read on without the one GitHub would not take. A 403 that
        // is not the rate limit is the same case (a token an organization does not accept).
        // Several reads can be in flight with the same token; each one sent with it retries.
        if (this.token === sent) {
          this.token = undefined;
          this.onRefused();
        }
        res = await this.send(url.toString());
      }
      const signedIn = this.signedIn;
      const remaining = res.headers.get("x-ratelimit-remaining");
      if (remaining !== null && remaining !== "") this.remaining = Number(remaining);

      if (res.status === 202) {
        if (attempt + 1 < polls) await this.sleep(2000 * (attempt + 1));
        continue;
      }
      if (res.status === 204 || res.status === 404 || res.status === 409 || res.status === 451) return null;
      if (res.status === 401) throw new GitHubError("unauthorized", 401, await messageOf(res));
      if (res.status === 403 || res.status === 429) {
        const reset = res.headers.get("x-ratelimit-reset");
        const retryAfter = res.headers.get("retry-after");
        if (remaining === "0" || retryAfter !== null) {
          const resetAt = retryAfter !== null ? new Date(Date.now() + Number(retryAfter) * 1000) : reset ? new Date(Number(reset) * 1000) : null;
          throw new GitHubError("rate-limited", res.status, await messageOf(res), resetAt, signedIn);
        }
        throw new GitHubError("failed", res.status, await messageOf(res));
      }
      if (!res.ok) throw new GitHubError("failed", res.status, await messageOf(res));
      return (await res.json()) as T;
    }
    return null;
  }

  /** Walk a list endpoint, 100 a page, until `max` items or the list ends. */
  async pages<T>(path: string, max: number, params: Record<string, string | number> = {}): Promise<T[]> {
    const out: T[] = [];
    const perPage = Math.min(100, max);
    for (let page = 1; out.length < max; page++) {
      const batch = await this.get<T[]>(path, { ...params, per_page: perPage, page });
      if (!batch || batch.length === 0) break;
      out.push(...batch);
      if (batch.length < perPage) break;
    }
    return out.slice(0, max);
  }
}

/** Run `work` over `items`, at most `width` at a time, keeping order. */
export async function mapLimit<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await work(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
  return out;
}

const NAME = "[A-Za-z0-9][A-Za-z0-9_.-]*";
const REPO = new RegExp(`^(${NAME})/(${NAME})$`);

/** `owner/repo` from what a person types or pastes: the pair, a github.com link, or `github://owner/repo`. */
export function parseRepo(input: string): string | null {
  const text = input.trim().replace(/^((https?:\/\/)?(www\.)?github\.com\/|github:\/\/|git@github\.com:)/i, "").replace(/\.git$/i, "");
  const [owner, repo] = text.split(/[/?#]/);
  if (!owner || !repo) return null;
  const pair = `${owner}/${repo}`;
  return REPO.test(pair) ? pair : null;
}

/** A GitHub login from `name`, `@name` or a profile link. */
export function parseLogin(input: string): string | null {
  const text = input.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0] ?? "";
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(text) ? text : null;
}
