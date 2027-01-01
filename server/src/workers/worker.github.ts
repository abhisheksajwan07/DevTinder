import { UnrecoverableError, Worker } from "bullmq";
import { bullMQConnection, redis } from "../config/redis.js";
import { logger } from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import {
  GITHUB_SYNC_QUEUE_NAME,
  type GitHubSyncJobData,
} from "../queues/github-sync.queue.js";
import {
  createEmbeddingJobId,
  embeddingQueue,
} from "../queues/embedding.queue.js";
import {
  githubApiClient,
  githubRepository,
} from "../module/github/github.dependencies.js";
import { getGitHubSyncCooldownKey } from "../module/github/github.service.js";

function isNonRetryableGitHubError(err: unknown): err is AppError {
  return (
    err instanceof AppError &&
    (err.statusCode === 401 ||
      err.statusCode === 404 ||
      err.code === "GITHUB_ACCOUNT_ID_MISSING")
  );
}

export const githubSyncWorker = new Worker<GitHubSyncJobData>(
  GITHUB_SYNC_QUEUE_NAME,
  async (job) => {
    const { profileId } = job.data;

    logger.info({ profileId }, "[GitHubWorker] Sync job received");

    const account = await githubRepository.findGitHubAccount(profileId);

    if (!account) {
      logger.warn(
        { profileId },
        "[GitHubWorker] No GitHub account found — skipping sync",
      );
      await embeddingQueue.add(
        "generate_embedding",
        { profileId },
        { jobId: createEmbeddingJobId(profileId) },
      );
      return;
    }

    let githubUser;
    let apiRepos;
    let source;

    try {
      ({ githubUser, apiRepos, source } =
        await githubApiClient.syncAccountData(account));
    } catch (err) {
      if (isNonRetryableGitHubError(err)) {
        throw new UnrecoverableError(err.message);
      }
      throw err;
    }

    await githubRepository.syncGitHubData(
      profileId,
      {
        githubId: githubUser.id.toString(),
        username: githubUser.login,
        avatarUrl: githubUser.avatar_url,
        bio: githubUser.bio,
        followers: githubUser.followers,
        publicRepos: githubUser.public_repos,
        lastSyncedAt: new Date(),
      },
      apiRepos.map((r) => ({
        githubRepoId: r.id,
        name: r.name,
        description:
          r.description?.trim() || `${r.name} repository on GitHub`,
        language: r.language,
        stars: r.stargazers_count,
        htmlUrl: r.html_url,
        repoUpdatedAt: new Date(r.updated_at),
      })),
    );

    await embeddingQueue.add(
      "generate_embedding",
      { profileId },
      { jobId: createEmbeddingJobId(profileId) },
    );

    logger.info(
      { profileId, repoCount: apiRepos.length, syncSource: source },
      "[GitHubWorker] Repositories synced — done",
    );
  },
  {
    connection: bullMQConnection,
    concurrency: 3,
  },
);

githubSyncWorker.on("failed", async (job, err) => {
  const maxAttempts = job?.opts.attempts ?? 1;
  const isFinalFailure =
    err instanceof UnrecoverableError ||
    (job ? job.attemptsMade >= maxAttempts : false);

  logger.error(
    {
      err,
      profileId: job?.data.profileId,
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      maxAttempts,
      isFinalFailure,
    },
    "[GitHubWorker] Job failed",
  );

  // clear the 6h cooldown on final failure so user can try again
  if (isFinalFailure && job?.data.profileId) {
    try {
      await redis.del(getGitHubSyncCooldownKey(job.data.profileId));
    } catch (redisErr) {
      logger.error(
        { err: redisErr, profileId: job.data.profileId },
        "[GitHubWorker] Failed to clear sync cooldown after job failure",
      );
    }
  }
});

githubSyncWorker.on("completed", (job) => {
  logger.info(
    { jobId: job.id, profileId: job.data.profileId },
    "[GitHubWorker] Job completed",
  );
});
