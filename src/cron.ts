/** Runs every minute: send queued alerts, keep push subscriptions alive, backup RSS check, cleanup. */
import { monitor } from "./admin";
import { drainOutbox, handleVideo } from "./alerts";
import { CLEANUP_PER_RUN, POLL_INTERVAL, POLL_PER_RUN, RENEW_BEFORE, RENEW_PER_RUN, RESUBSCRIBE_COOLDOWN, VIDEO_RETENTION } from "./config";
import { getMeta, recordError, setMeta } from "./db";
import type { Channel, Env } from "./types";
import { BudgetError, now, type Net } from "./util";
import { tg } from "./telegram";
import { requestSubscription } from "./websub";
import { fetchFeed } from "./youtube";

const hasSubscribers = (table: string) => `EXISTS (SELECT 1 FROM subscriptions s WHERE s.channel_id = ${table}.channel_id)`;
const HAS_SUBSCRIBERS = hasSubscribers("c");

/** (Re)subscribe channels whose push subscription is missing or about to expire. */
export async function renewLeases(env: Env, net: Net, max = RENEW_PER_RUN) {
  const t0 = now();
  const { results } = await env.DB.prepare(
    `SELECT c.channel_id FROM channels c
     WHERE ${HAS_SUBSCRIBERS} AND c.lease_expires < ? AND c.subscribe_requested < ?
     ORDER BY c.lease_expires LIMIT ?`,
  )
    .bind(t0 + RENEW_BEFORE, t0 - RESUBSCRIBE_COOLDOWN, max)
    .all<Pick<Channel, "channel_id">>();
  for (const { channel_id } of results) {
    if (net.left < 1) return;
    await requestSubscription(env, net, channel_id, "subscribe");
  }
}

/** Grace period before a channel without followers is dropped (keeps "undo mute" working). */
export const EMPTY_GRACE = 24 * 3600;

/** Drop channels nobody has tracked for a day. */
export async function cleanupChannels(env: Env, net: Net, max = 3) {
  const t0 = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE channels SET empty_since = ? WHERE empty_since = 0 AND NOT ${hasSubscribers("channels")}`).bind(t0),
    env.DB.prepare(`UPDATE channels SET empty_since = 0 WHERE empty_since > 0 AND ${hasSubscribers("channels")}`),
  ]);
  const { results } = await env.DB.prepare(
    `SELECT c.channel_id, c.lease_expires FROM channels c WHERE c.empty_since > 0 AND c.empty_since < ? AND NOT ${HAS_SUBSCRIBERS} LIMIT ?`,
  )
    .bind(t0 - EMPTY_GRACE, max)
    .all<Pick<Channel, "channel_id" | "lease_expires">>();
  for (const { channel_id, lease_expires } of results) {
    if (lease_expires > t0) {
      if (net.left < 1) return;
      await requestSubscription(env, net, channel_id, "unsubscribe");
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM outbox WHERE video_id IN (SELECT video_id FROM videos WHERE channel_id = ?)").bind(channel_id),
      env.DB.prepare("DELETE FROM videos WHERE channel_id = ?").bind(channel_id),
      env.DB.prepare("DELETE FROM channels WHERE channel_id = ?").bind(channel_id),
    ]);
  }
}

/** Backup for missed push notifications: re-read a few RSS feeds each run, oldest first. */
export async function pollFeeds(env: Env, net: Net, max = POLL_PER_RUN) {
  const t0 = now();
  const { results } = await env.DB.prepare(
    `SELECT c.channel_id FROM channels c
     WHERE ${HAS_SUBSCRIBERS} AND c.last_polled < ? ORDER BY c.last_polled LIMIT ?`,
  )
    .bind(t0 - POLL_INTERVAL, max)
    .all<Pick<Channel, "channel_id">>();
  for (const { channel_id } of results) {
    if (net.left < 3) return;
    await env.DB.prepare("UPDATE channels SET last_polled = ? WHERE channel_id = ?").bind(t0, channel_id).run();
    try {
      const feed = await fetchFeed(net, channel_id);
      for (const entry of feed?.entries ?? []) await handleVideo(env, net, entry);
    } catch (err) {
      if (err instanceof BudgetError) return;
      console.warn("poll failed", channel_id, err);
    }
  }
}

/** Delete setup chatter in Telegram channels once its minute is up. */
export async function deleteDueMessages(env: Env, net: Net, max = CLEANUP_PER_RUN) {
  const { results } = await env.DB.prepare("SELECT chat_id, message_id FROM cleanup WHERE delete_at <= ? ORDER BY delete_at LIMIT ?")
    .bind(now(), max)
    .all<{ chat_id: number; message_id: number }>();
  for (const { chat_id, message_id } of results) {
    if (net.left < 1) return;
    // Already deleted by hand, or older than Telegram allows: either way there is nothing left to do.
    await tg(env, net, "deleteMessage", { chat_id, message_id });
    await env.DB.prepare("DELETE FROM cleanup WHERE chat_id = ? AND message_id = ?").bind(chat_id, message_id).run();
  }
}

/** Once a day: forget old videos and orphaned alerts. */
export async function dailyCleanup(env: Env) {
  const t0 = now();
  const last = Number((await getMeta(env.DB, "last_cleanup")) ?? 0);
  if (t0 - last < 24 * 3600) return;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM videos WHERE seen_at < ?").bind(t0 - VIDEO_RETENTION),
    env.DB.prepare("DELETE FROM errors WHERE at < ?").bind(t0 - 7 * 24 * 3600),
    env.DB.prepare("DELETE FROM daily_stats WHERE day < ?").bind(new Date((t0 - 90 * 86400) * 1000).toISOString().slice(0, 10)),
    env.DB.prepare(
      `DELETE FROM outbox WHERE created_at < ?
       OR video_id NOT IN (SELECT video_id FROM videos) OR chat_id NOT IN (SELECT chat_id FROM users)`,
    ).bind(t0 - 2 * 24 * 3600),
  ]);
  await setMeta(env.DB, "last_cleanup", String(t0));
}

export async function runCron(env: Env, net: Net) {
  await setMeta(env.DB, "last_cron", String(now()));
  const steps: [string, () => Promise<unknown>][] = [
    ["outbox", () => drainOutbox(env, net)],
    ["renew", () => renewLeases(env, net)],
    ["cleanup", () => cleanupChannels(env, net)],
    ["poll", () => pollFeeds(env, net)],
    ["tidy", () => deleteDueMessages(env, net)],
    ["outbox2", () => drainOutbox(env, net)],
    ["daily", () => dailyCleanup(env)],
    ["monitor", () => monitor(env, net)],
  ];
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (err) {
      if (!(err instanceof BudgetError)) await recordError(env.DB, `cron:${name}`, err);
    }
  }
}
