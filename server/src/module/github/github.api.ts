import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { AppError } from "../../utils/AppError.js";
import { decryptOAuthToken } from "../../utils/tokenEncryption.js";
import type {
  GitHubApiRepo,
  GitHubApiUser,
  GitHubAuthAccount,
} from "./github.types.js";

export type GitHubSyncSource = "user_token" | "public_api";

export interface GitHubSyncData {
  githubUser: GitHubApiUser;
  apiRepos: GitHubApiRepo[];
  source: GitHubSyncSource;
}

export class GitHubApiClient {
  private readonly baseUrl = "https://api.github.com";

  constructor(private readonly fallbackSyncToken = env.GITHUB_SYNC_TOKEN) {}

  private buildHeaders(accessToken?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "DevTinder",
    };

    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    return headers;
  }

  private async fetchJson<T>(
    url: string,
    label: string,
    accessToken?: string,
  ): Promise<T> {
    const res = await fetch(url, {
      headers: this.buildHeaders(accessToken),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      if (
        res.status === 403 &&
        res.headers.get("x-ratelimit-remaining") === "0"
      ) {
        throw new AppError(
          `${label} rate limited (403). Configure GITHUB_SYNC_TOKEN for higher limits.`,
          502,
          "GITHUB_RATE_LIMIT",
        );
      }

      if (res.status === 401) {
        throw new AppError(
          `${label} request failed: 401`,
          401,
          "GITHUB_API_UNAUTHORIZED",
        );
      }

      if (res.status === 404) {
        throw new AppError(
          `${label} request failed: 404`,
          404,
          "GITHUB_USER_NOT_FOUND",
        );
      }

      throw new AppError(
        `${label} request failed: ${res.status}`,
        502,
        "GITHUB_API_ERROR",
      );
    }

    return res.json() as Promise<T>;
  }

  // decrypt the saved oauth token
  async getValidAccessToken(account: GitHubAuthAccount): Promise<string> {
    if (!account.providerAccessToken) {
      throw new AppError(
        "No GitHub access token found. Please reconnect your GitHub account.",
        401,
        "GITHUB_TOKEN_MISSING",
      );
    }

    return decryptOAuthToken(account.providerAccessToken);
  }

  async getProfile(accessToken: string): Promise<GitHubApiUser> {
    return this.fetchJson<GitHubApiUser>(
      `${this.baseUrl}/user`,
      "GitHub /user",
      accessToken,
    );
  }

  async getRepositories(accessToken: string): Promise<GitHubApiRepo[]> {
    const repos = await this.fetchJson<GitHubApiRepo[]>(
      `${this.baseUrl}/user/repos?type=public&sort=pushed&per_page=100`,
      "GitHub /user/repos",
      accessToken,
    );

    // Only public, original repositories strengthen a developer profile.
    return repos.filter((r) => !r.private && !r.fork);
  }

  async getPublicProfileById(githubUserId: string): Promise<GitHubApiUser> {
    return this.fetchJson<GitHubApiUser>(
      `${this.baseUrl}/user/${encodeURIComponent(githubUserId)}`,
      "GitHub public /user/{id}",
      this.fallbackSyncToken,
    );
  }

  async getPublicRepositoriesByUsername(
    username: string,
  ): Promise<GitHubApiRepo[]> {
    const repos = await this.fetchJson<GitHubApiRepo[]>(
      `${this.baseUrl}/users/${encodeURIComponent(username)}/repos?type=owner&sort=pushed&per_page=100`,
      "GitHub public /users/{username}/repos",
      this.fallbackSyncToken,
    );

    return repos.filter((r) => !r.private && !r.fork);
  }

  private async fetchPublicAccountData(
    account: GitHubAuthAccount,
  ): Promise<GitHubSyncData> {
    if (!account.providerAccountId) {
      throw new AppError(
        "Missing GitHub account ID.",
        400,
        "GITHUB_ACCOUNT_ID_MISSING",
      );
    }

    const githubUser = await this.getPublicProfileById(
      account.providerAccountId,
    );
    const apiRepos = await this.getPublicRepositoriesByUsername(
      githubUser.login,
    );

    return { githubUser, apiRepos, source: "public_api" };
  }

  // try the user's token first. if it's missing, can't decrypt (like after changing
  // the encryption key), or gets 401, fall back to public endpoints with their github id
  async syncAccountData(account: GitHubAuthAccount): Promise<GitHubSyncData> {
    try {
      const accessToken = await this.getValidAccessToken(account);
      const [githubUser, apiRepos] = await Promise.all([
        this.getProfile(accessToken),
        this.getRepositories(accessToken),
      ]);

      return { githubUser, apiRepos, source: "user_token" };
    } catch (err) {
      const shouldFallback =
        err instanceof AppError &&
        (err.code === "GITHUB_TOKEN_MISSING" ||
          err.code === "OAUTH_TOKEN_DECRYPT_FAILED" ||
          err.statusCode === 401);

      if (!shouldFallback) {
        throw err;
      }

      logger.warn(
        {
          userId: account.userId,
          reason: err.code ?? err.message,
          hasFallbackToken: Boolean(this.fallbackSyncToken),
        },
        "[GitHubApi] User token failed, falling back to public api",
      );

      return this.fetchPublicAccountData(account);
    }
  }
}

export const githubApiClient = new GitHubApiClient();
