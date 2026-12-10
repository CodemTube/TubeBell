/** Tunable limits. Times are in seconds. */

/** The Workers free plan allows 50 outgoing requests per invocation; keep a safety margin. */
export const SUBREQUEST_BUDGET = 45;

/** Channels one chat can track. */
export const MAX_CHANNELS_PER_USER = 50;

/** Words in one keyword filter. */
export const MAX_KEYWORDS = 10;

/** Channel references accepted in one message. */
export const MAX_REFS_PER_MESSAGE = 5;

/** In a Telegram channel, the admin's command and the bot's reply are deleted after this long. */
export const CHANNEL_CLEANUP_AFTER = 60;
/** Messages deleted per cron run. */
export const CLEANUP_PER_RUN = 10;

/** Videos older than this are never announced (protects against re-pushed old videos). */
export const MAX_VIDEO_AGE = 2 * 24 * 3600;

/** Allowed clock difference between YouTube and us when checking "published after the channel was added". */
export const CLOCK_SLACK = 10 * 60;

/** Requested lifetime of a YouTube push subscription; renewed before it runs out. */
export const LEASE_SECONDS = 10 * 24 * 3600;
export const RENEW_BEFORE = 2 * 24 * 3600;
export const RESUBSCRIBE_COOLDOWN = 3600;
/** Channels (re)subscribed per cron run; imports rely on this to subscribe new channels. */
export const RENEW_PER_RUN = 10;

/** Backup RSS check: how often each channel is re-read, and how many per cron run. */
export const POLL_INTERVAL = 30 * 60;
export const POLL_PER_RUN = 4;

/** Alerts sent per drain, and how often a failed alert is retried. */
export const OUTBOX_BATCH = 20;
export const OUTBOX_MAX_ATTEMPTS = 5;

/** How long seen videos are remembered. */
export const VIDEO_RETENTION = 30 * 24 * 3600;

/** Monitoring: how often the cron job checks health, and how often the same problem is reported. */
export const HEALTH_CHECK_INTERVAL = 10 * 60;
export const ADMIN_ALERT_COOLDOWN = 3 * 3600;
/** /health reports failure when the cron job has not run for this long. */
export const CRON_STALE_AFTER = 10 * 60;

export const HUB_URL = "https://pubsubhubbub.appspot.com/subscribe";
export const REPO_URL = "https://github.com/CodemTube/tubebell";
