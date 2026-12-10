/**
 * Who builds a repository, and how much each person did.
 *
 * Three GitHub reads: the repository, its contributor list (commit counts), and its contributor
 * statistics (lines added and removed, weeks active, first and last commit). Then one profile read
 * for each of the top people. Contact details are only what a person put on their public profile;
 * nothing is taken from commit metadata.
 */
import { mapLimit, type GitHub } from "./github.ts";

export interface GhRepo {
  full_name: string;
  html_url: string;
  description: string | null;
  homepage?: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  created_at: string;
  pushed_at: string;
  fork?: boolean;
  archived?: boolean;
}

interface GhContributor {
  login: string;
  type?: string;
  contributions: number;
}

interface GhStats {
  author: { login: string } | null;
  total: number;
  weeks: { w: number; a: number; d: number; c: number }[];
}

export interface GhUser {
  login: string;
  html_url: string;
  type?: string;
  name?: string | null;
  email?: string | null;
  company?: string | null;
  location?: string | null;
  blog?: string | null;
  twitter_username?: string | null;
  bio?: string | null;
  followers?: number;
  following?: number;
  public_repos?: number;
  hireable?: boolean | null;
  created_at?: string;
}

export interface RepoFacts {
  fullName: string;
  url: string;
  description: string | null;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string;
}

export interface Profile {
  login: string;
  url: string;
  name: string | null;
  company: string | null;
  location: string | null;
  bio: string | null;
  website: string | null;
  twitter: string | null;
  /** Only an address the person chose to show on their GitHub profile. */
  email: string | null;
  followers: number | null;
  hireable: boolean;
}

export interface Builder {
  login: string;
  commits: number;
  /** This person's fraction of the commits by everyone GitHub lists. */
  share: number;
  additions: number | null;
  deletions: number | null;
  activeWeeks: number | null;
  firstCommit: string | null;
  lastCommit: string | null;
  profile: Profile | null;
}

export interface RepoPeople {
  repo: RepoFacts;
  /** People GitHub lists as contributors, bots left out. */
  contributors: number;
  /** True when the list stopped at GitHub's page limit, so there are more than `contributors`. */
  contributorsCapped: boolean;
  /** False when GitHub had not finished computing line and week statistics. */
  statsReady: boolean;
  builders: Builder[];
}

const MAX_LISTED = 500;

export const isBot = (person: { login: string; type?: string | undefined }) =>
  person.type === "Bot" || /\[bot\]$|-bot$/i.test(person.login);

export function repoFacts(r: GhRepo): RepoFacts {
  return {
    fullName: r.full_name,
    url: r.html_url,
    description: r.description,
    language: r.language,
    topics: r.topics ?? [],
    stars: r.stargazers_count,
    forks: r.forks_count,
    createdAt: r.created_at.slice(0, 10),
    pushedAt: r.pushed_at.slice(0, 10),
  };
}

const realEmail = (email: string | null | undefined): email is string =>
  !!email && email.includes("@") && !/noreply/i.test(email);

export function profileOf(u: GhUser): Profile {
  return {
    login: u.login,
    url: u.html_url,
    name: u.name ?? null,
    company: u.company ?? null,
    location: u.location ?? null,
    bio: u.bio ?? null,
    website: u.blog ? u.blog : null,
    twitter: u.twitter_username ?? null,
    email: realEmail(u.email) ? u.email : null,
    followers: u.followers ?? null,
    hireable: u.hireable === true,
  };
}

/** The repository's human contributors, most commits first, as GitHub lists them. */
export async function listContributors(gh: GitHub, fullName: string, max = MAX_LISTED): Promise<GhContributor[]> {
  return (await gh.pages<GhContributor>(`/repos/${fullName}/contributors`, max)).filter((c) => !isBot(c));
}

export async function repoPeople(gh: GitHub, fullName: string, limit: number): Promise<RepoPeople | null> {
  const repo = await gh.get<GhRepo>(`/repos/${fullName}`);
  if (!repo) return null;

  const [listed, stats] = await Promise.all([
    gh.pages<GhContributor>(`/repos/${repo.full_name}/contributors`, MAX_LISTED),
    gh.get<GhStats[]>(`/repos/${repo.full_name}/stats/contributors`, {}, 4),
  ]);
  const contributors = listed.filter((c) => !isBot(c));
  const totalCommits = contributors.reduce((sum, c) => sum + c.contributions, 0);

  const shape = new Map<string, Pick<Builder, "additions" | "deletions" | "activeWeeks" | "firstCommit" | "lastCommit">>();
  for (const s of Array.isArray(stats) ? stats : []) {
    const active = s.weeks.filter((w) => w.c > 0);
    const first = active[0];
    const last = active[active.length - 1];
    if (!s.author || !first || !last) continue;
    const additions = s.weeks.reduce((n, w) => n + w.a, 0);
    const deletions = s.weeks.reduce((n, w) => n + w.d, 0);
    shape.set(s.author.login, {
      // GitHub reports zero lines for every author of a very large repository; that is "unknown".
      additions: additions + deletions > 0 ? additions : null,
      deletions: additions + deletions > 0 ? deletions : null,
      activeWeeks: active.length,
      firstCommit: new Date(first.w * 1000).toISOString().slice(0, 10),
      lastCommit: new Date(last.w * 1000).toISOString().slice(0, 10),
    });
  }

  const top = contributors.slice(0, limit);
  const profiles = await mapLimit(top, 6, (c) => gh.get<GhUser>(`/users/${c.login}`));
  const builders = top.map((c, index): Builder => {
    const user = profiles[index];
    return {
      login: c.login,
      commits: c.contributions,
      share: totalCommits > 0 ? c.contributions / totalCommits : 0,
      additions: null,
      deletions: null,
      activeWeeks: null,
      firstCommit: null,
      lastCommit: null,
      ...shape.get(c.login),
      profile: user ? profileOf(user) : null,
    };
  });

  return {
    repo: repoFacts(repo),
    contributors: contributors.length,
    contributorsCapped: listed.length >= MAX_LISTED,
    statsReady: Array.isArray(stats),
    builders,
  };
}

export interface PersonView {
  profile: Profile;
  publicRepos: number | null;
  following: number | null;
  joined: string | null;
  /** What they built themselves (not forks), most starred first. */
  built: RepoFacts[];
}

export type PersonFacts = Omit<PersonView, "built">;

/** One person's public profile. One GitHub read. */
export async function personFacts(gh: GitHub, login: string): Promise<PersonFacts | null> {
  const user = await gh.get<GhUser>(`/users/${login}`);
  if (!user) return null;
  return {
    profile: profileOf(user),
    publicRepos: user.public_repos ?? null,
    following: user.following ?? null,
    joined: user.created_at ? user.created_at.slice(0, 10) : null,
  };
}

/** What a person built themselves (not forks), most starred first. One GitHub read. */
export async function builtBy(gh: GitHub, login: string, limit: number): Promise<RepoFacts[]> {
  const own = await gh.pages<GhRepo>(`/users/${login}/repos`, 100, { sort: "pushed", type: "owner" });
  return own
    .filter((r) => !r.fork)
    .sort((a, b) => b.stargazers_count - a.stargazers_count)
    .slice(0, limit)
    .map(repoFacts);
}

export async function person(gh: GitHub, login: string, repoLimit: number): Promise<PersonView | null> {
  const facts = await personFacts(gh, login);
  return facts ? { ...facts, built: await builtBy(gh, facts.profile.login, repoLimit) } : null;
}
