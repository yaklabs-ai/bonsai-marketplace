/**
 * What a repository's core contributors star, together.
 *
 * Take the people with the most commits, read what each of them starred, and keep the
 * repositories several of them starred. A star ceiling drops the projects everyone already knows,
 * and the repository's own owner is left out (a team stars its own work), so what is left is what
 * this group in particular pays attention to elsewhere.
 */
import { mapLimit, type GitHub } from "./github.ts";
import { listContributors, repoFacts, type GhRepo, type RepoFacts } from "./people.ts";

export interface TasteOptions {
  /** How many top contributors count as the core. */
  insiders: number;
  /** How many of each person's most recent stars to read. */
  starsPerPerson: number;
  /** Leave out repositories with more stars than this. */
  maxStars: number;
  /** How many repositories to return. */
  limit: number;
}

export interface TastePick extends RepoFacts {
  /** The core contributors who starred it. */
  starredBy: string[];
}

export interface Taste {
  repo: RepoFacts;
  insiders: { login: string; commits: number; starsRead: number }[];
  /** A pick was starred by at least this many of the insiders. */
  minShared: number;
  picks: TastePick[];
}

/** A person's most recent stars, newest first. One GitHub read for each hundred. */
export async function starsOf(gh: GitHub, login: string, max: number): Promise<RepoFacts[]> {
  return (await gh.pages<GhRepo>(`/users/${login}/starred`, max)).map(repoFacts);
}

/**
 * The repositories several of `logins` starred. `starred[i]` is what `logins[i]` starred.
 * Three people must agree, or two when that leaves too little to read.
 */
export function shared(
  fullName: string,
  logins: readonly string[],
  starred: readonly (readonly RepoFacts[])[],
  options: Pick<TasteOptions, "maxStars" | "limit">,
): { minShared: number; picks: TastePick[] } {
  const ownWork = `${fullName.split("/")[0]}/`.toLowerCase();
  const cloud = new Map<string, TastePick>();
  starred.forEach((repos, index) => {
    const login = logins[index] as string;
    for (const r of repos) {
      if (r.fullName.toLowerCase().startsWith(ownWork) || r.stars > options.maxStars) continue;
      const pick = cloud.get(r.fullName) ?? { ...r, starredBy: [] };
      if (!pick.starredBy.includes(login)) pick.starredBy.push(login);
      cloud.set(r.fullName, pick);
    }
  });

  const ranked = [...cloud.values()].sort((a, b) => b.starredBy.length - a.starredBy.length || b.stars - a.stars);
  let minShared = 3;
  let picks = ranked.filter((p) => p.starredBy.length >= minShared);
  if (picks.length < Math.min(10, options.limit)) {
    minShared = 2;
    picks = ranked.filter((p) => p.starredBy.length >= minShared);
  }
  return { minShared, picks: picks.slice(0, options.limit) };
}

export async function taste(gh: GitHub, fullName: string, options: TasteOptions): Promise<Taste | null> {
  const repo = await gh.get<GhRepo>(`/repos/${fullName}`);
  if (!repo) return null;
  // The first page is the top 100 by commits, which is all the core can be.
  const core = (await listContributors(gh, repo.full_name, 100)).slice(0, options.insiders);
  const starred = await mapLimit(core, 4, (c) => starsOf(gh, c.login, options.starsPerPerson));
  return {
    repo: repoFacts(repo),
    insiders: core.map((c, index) => ({ login: c.login, commits: c.contributions, starsRead: starred[index]?.length ?? 0 })),
    ...shared(repo.full_name, core.map((c) => c.login), starred, options),
  };
}
