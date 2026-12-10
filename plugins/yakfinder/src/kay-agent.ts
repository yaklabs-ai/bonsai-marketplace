/**
 * Yakfinder - kay.agent target. Three read-only tools over public GitHub data:
 *
 *   yakfinder_people - who builds a repository, how much each person did, how to reach them
 *   yakfinder_person - one person: profile and what they built
 *   yakfinder_taste  - what a repository's core contributors star, together
 *
 * Every request goes through `api.network.fetch`, so it runs only once the person has allowed
 * Yakfinder to reach api.github.com, and it carries the person's own GitHub sign-in
 * (`github.account`, a grant they approve) so GitHub's signed-in request limit applies. Only GET
 * is ever sent (see src/github.ts): nothing is starred, followed, written or messaged.
 */
import { textResult, toolExecute, z, type KayAgentPluginApi, type KayAgentToolContext } from "@bonsai/plugin-sdk/kay-agent";

import { GitHub, GitHubError, parseLogin, parseRepo } from "./github.ts";
import { person, repoPeople } from "./people.ts";
import { renderPeople, renderPerson, renderTaste } from "./render.ts";
import { taste } from "./taste.ts";

export const PeopleInput = z.object({
  repo: z.string().min(3).max(200),
  limit: z.number().int().min(1).max(30).optional(),
});

export const PersonInput = z.object({
  login: z.string().min(1).max(100),
  repos: z.number().int().min(0).max(30).optional(),
});

export const TasteInput = z.object({
  repo: z.string().min(3).max(200),
  insiders: z.number().int().min(2).max(30).optional(),
  starsPerPerson: z.number().int().min(100).max(1000).optional(),
  maxStars: z.number().int().min(100).optional(),
  limit: z.number().int().min(1).max(60).optional(),
});

type Result = ReturnType<typeof textResult<unknown>>;

function failure(text: string): Result {
  return { ...textResult(text, undefined), isError: true };
}

function clock(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** Turn what can go wrong into a sentence the agent can pass on. */
export function explain(error: unknown): Result {
  if (error instanceof GitHubError) {
    if (error.kind === "rate-limited") {
      return failure(`GitHub's request limit is used up for now${error.resetAt ? `; it resets at ${clock(error.resetAt)}` : ""}. Nothing was changed. Try again then, or ask for fewer people.`);
    }
    if (error.kind === "unauthorized") {
      return failure("GitHub did not accept the sign-in. Reconnect GitHub in Bonsai (service_connect for github.account), then ask again.");
    }
    return failure(`GitHub answered ${error.status}: ${error.message}`);
  }
  if (error instanceof Error && error.name === "KayAgentCapabilityError") {
    return failure("Yakfinder is not allowed to reach api.github.com yet. Open Apps & Skills, choose Yakfinder and press Allow, then ask again.");
  }
  if (error instanceof Error && error.name === "AbortError") throw error;
  return failure(`Yakfinder could not finish: ${error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)}`);
}

export default function activate(api: KayAgentPluginApi): void {
  const github = (ctx: KayAgentToolContext, signal: AbortSignal | undefined) =>
    new GitHub((input, init) => api.network.fetch(input, init), { token: ctx.credential?.accessToken, signal });

  api.implementTool(
    "people",
    toolExecute(PeopleInput, async (_id, input, signal, _onUpdate, ctx) => {
      const repo = parseRepo(input.repo);
      if (!repo) return failure(`"${input.repo.slice(0, 80)}" is not a GitHub repository. Pass owner/repo, for example facebook/react.`);
      try {
        const result = await repoPeople(github(ctx, signal), repo, input.limit ?? 12);
        return result ? textResult(renderPeople(result), result) : failure(`GitHub has no public repository ${repo}.`);
      } catch (error) {
        return explain(error);
      }
    }),
  );

  api.implementTool(
    "person",
    toolExecute(PersonInput, async (_id, input, signal, _onUpdate, ctx) => {
      const login = parseLogin(input.login);
      if (!login) return failure(`"${input.login.slice(0, 80)}" is not a GitHub username.`);
      try {
        const result = await person(github(ctx, signal), login, input.repos ?? 8);
        return result ? textResult(renderPerson(result), result) : failure(`GitHub has no user ${login}.`);
      } catch (error) {
        return explain(error);
      }
    }),
  );

  api.implementTool(
    "taste",
    toolExecute(TasteInput, async (_id, input, signal, _onUpdate, ctx) => {
      const repo = parseRepo(input.repo);
      if (!repo) return failure(`"${input.repo.slice(0, 80)}" is not a GitHub repository. Pass owner/repo, for example facebook/react.`);
      try {
        const result = await taste(github(ctx, signal), repo, {
          insiders: input.insiders ?? 12,
          starsPerPerson: input.starsPerPerson ?? 300,
          maxStars: input.maxStars ?? 40_000,
          limit: input.limit ?? 40,
        });
        return result ? textResult(renderTaste(result), result) : failure(`GitHub has no public repository ${repo}.`);
      } catch (error) {
        return explain(error);
      }
    }),
  );
}
