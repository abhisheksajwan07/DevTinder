import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GitHubApiClient } from "../../../module/github/github.api.js";
import type { GitHubAuthAccount } from "../../../module/github/github.types.js";
import { encryptOAuthToken } from "../../../utils/tokenEncryption.js";
import { AppError } from "../../../utils/AppError.js";

const sampleUser = {
  id: 12345,
  login: "octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/12345",
  bio: "Building things",
  followers: 42,
  public_repos: 2,
};

const sampleRepos = [
  {
    id: 1,
    name: "original-public",
    description: "Public repo",
    language: "TypeScript",
    stargazers_count: 10,
    html_url: "https://github.com/octocat/original-public",
    updated_at: "2026-12-01T00:00:00Z",
    private: false,
    fork: false,
  },
  {
    id: 2,
    name: "forked-repo",
    description: "Fork",
    language: "JavaScript",
    stargazers_count: 99,
    html_url: "https://github.com/octocat/forked-repo",
    updated_at: "2026-12-01T00:00:00Z",
    private: false,
    fork: true,
  },
  {
    id: 3,
    name: "private-repo",
    description: "Private",
    language: "Go",
    stargazers_count: 5,
    html_url: "https://github.com/octocat/private-repo",
    updated_at: "2026-12-01T00:00:00Z",
    private: true,
    fork: false,
  },
];

function makeEncryptedWithWrongKey(): string {
  const otherKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", otherKey, iv);
  const encrypted = Buffer.concat([
    cipher.update("gho_old_token", "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function makeAccount(
  providerAccessToken: string | null,
  providerAccountId = "12345",
): GitHubAuthAccount {
  return {
    id: "acc-1",
    userId: "user-1",
    providerAccountId,
    providerAccessToken,
    providerRefreshToken: null,
    providerTokenExpiresAt: null,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("GitHubApiClient.syncAccountData", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the user's decrypted OAuth token when valid", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(sampleUser))
      .mockResolvedValueOnce(jsonResponse(sampleRepos));
    vi.stubGlobal("fetch", fetchMock);

    const client = new GitHubApiClient("fallback-token");
    const result = await client.syncAccountData(
      makeAccount(encryptOAuthToken("gho_valid_user_token")),
    );

    expect(result.source).toBe("user_token");
    expect(result.githubUser.login).toBe("octocat");
    expect(result.apiRepos).toHaveLength(1);
    expect(result.apiRepos[0]?.name).toBe("original-public");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.github.com/user",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer gho_valid_user_token",
        }),
      }),
    );
  });

  it("falls back to public API by providerAccountId without sending bad ciphertext when decryption fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(sampleUser))
      .mockResolvedValueOnce(jsonResponse(sampleRepos));
    vi.stubGlobal("fetch", fetchMock);

    const client = new GitHubApiClient("server-sync-token");
    const result = await client.syncAccountData(
      makeAccount(makeEncryptedWithWrongKey(), "12345"),
    );

    expect(result.source).toBe("public_api");
    expect(result.githubUser.login).toBe("octocat");
    expect(result.apiRepos).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.github.com/user/12345",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer server-sync-token",
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/users/octocat/repos?type=owner&sort=pushed&per_page=100",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer server-sync-token",
        }),
      }),
    );
  });

  it("falls back to public API without Authorization header when user token returns 401 and no fallback token is set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: "Bad credentials" }, 401))
      .mockResolvedValueOnce(jsonResponse({ message: "Bad credentials" }, 401))
      .mockResolvedValueOnce(jsonResponse(sampleUser))
      .mockResolvedValueOnce(jsonResponse(sampleRepos));
    vi.stubGlobal("fetch", fetchMock);

    const client = new GitHubApiClient(undefined);
    const result = await client.syncAccountData(
      makeAccount(encryptOAuthToken("gho_revoked_token"), "12345"),
    );

    expect(result.source).toBe("public_api");
    expect(result.apiRepos).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const publicProfileCallInit = fetchMock.mock.calls[2]?.[1] as {
      headers: Record<string, string>;
    };
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "https://api.github.com/user/12345",
      expect.anything(),
    );
    expect(publicProfileCallInit.headers.Authorization).toBeUndefined();
  });

  it("rethrows transient 500 errors instead of falling back", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: "Server error" }, 500))
      .mockResolvedValueOnce(jsonResponse(sampleRepos));
    vi.stubGlobal("fetch", fetchMock);

    const client = new GitHubApiClient("server-sync-token");

    await expect(
      client.syncAccountData(makeAccount(encryptOAuthToken("gho_valid_token"))),
    ).rejects.toMatchObject({
      code: "GITHUB_API_ERROR",
      statusCode: 502,
    });
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/user/12345"),
      expect.anything(),
    );
  });

  it("throws 401 when the fallback GITHUB_SYNC_TOKEN is rejected", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: "Bad credentials" }, 401));
    vi.stubGlobal("fetch", fetchMock);

    const client = new GitHubApiClient("bad-server-token");

    try {
      await client.syncAccountData(makeAccount(makeEncryptedWithWrongKey()));
      expect.unreachable("Expected syncAccountData to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).statusCode).toBe(401);
      expect((err as AppError).code).toBe("GITHUB_API_UNAUTHORIZED");
    }
  });
});
