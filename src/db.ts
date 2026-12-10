import type { Channel, FeedEntry, Lang, User } from "./types";
import { now } from "./util";

export async function getUser(db: D1Database, chatId: number): Promise<User | null> {
  return db.prepare("SELECT * FROM users WHERE chat_id = ?").bind(chatId).first<User>();
}

/** Create the chat on first contact. `chatType` is recorded when known (callbacks don't pass it). */
export async function ensureUser(db: D1Database, chatId: number, lang: Lang, chatType?: string): Promise<User> {
  const res = await db
    .prepare("INSERT OR IGNORE INTO users (chat_id, lang, include_shorts, chat_type, created_at) VALUES (?, ?, 1, ?, ?)")
    .bind(chatId, lang, chatType ?? "private", now())
    .run();
  if (res.meta.changes === 1) await incStat(db, "new_users");
  else if (chatType) await db.prepare("UPDATE users SET chat_type = ? WHERE chat_id = ? AND chat_type != ?").bind(chatType, chatId, chatType).run();
  return (await getUser(db, chatId))!;
}

/** Delete a message later (setup chatter in a channel). */
export async function scheduleDelete(db: D1Database, chatId: number, messageId: number, after: number) {
  await db
    .prepare("INSERT OR IGNORE INTO cleanup (chat_id, message_id, delete_at) VALUES (?, ?, ?)")
    .bind(chatId, messageId, now() + after)
    .run();
}

export async function setUserKeywords(db: D1Database, chatId: number, keywords: string) {
  await db.prepare("UPDATE users SET keywords = ? WHERE chat_id = ?").bind(keywords, chatId).run();
}

export async function setUserLang(db: D1Database, chatId: number, lang: Lang) {
  await db.prepare("UPDATE users SET lang = ? WHERE chat_id = ?").bind(lang, chatId).run();
}

export async function setUserShorts(db: D1Database, chatId: number, on: boolean) {
  await db.prepare("UPDATE users SET include_shorts = ? WHERE chat_id = ?").bind(on ? 1 : 0, chatId).run();
}

/** Forget a chat completely (blocked the bot, left the group…). */
export async function deleteUser(db: D1Database, chatId: number) {
  await db.batch([
    db.prepare("DELETE FROM subscriptions WHERE chat_id = ?").bind(chatId),
    db.prepare("DELETE FROM outbox WHERE chat_id = ?").bind(chatId),
    db.prepare("DELETE FROM cleanup WHERE chat_id = ?").bind(chatId),
    db.prepare("DELETE FROM users WHERE chat_id = ?").bind(chatId),
  ]);
}

export async function getChannel(db: D1Database, channelId: string): Promise<Channel | null> {
  return db.prepare("SELECT * FROM channels WHERE channel_id = ?").bind(channelId).first<Channel>();
}

/** Store a new channel together with the videos it already has, so those are never announced. */
export async function insertChannel(db: D1Database, channelId: string, title: string, existing: FeedEntry[]) {
  const t = now();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO channels (channel_id, title, created_at) VALUES (?, ?, ?)").bind(channelId, title, t),
    ...existing.map((e) =>
      db
        .prepare("INSERT OR IGNORE INTO videos (video_id, channel_id, title, published, seen_at, notified) VALUES (?, ?, ?, ?, ?, 0)")
        .bind(e.videoId, channelId, e.title, e.published, t),
    ),
  ]);
}

export async function userChannels(db: D1Database, chatId: number): Promise<Channel[]> {
  const { results } = await db
    .prepare(
      `SELECT c.* FROM subscriptions s JOIN channels c ON c.channel_id = s.channel_id
       WHERE s.chat_id = ? ORDER BY s.created_at, c.title`,
    )
    .bind(chatId)
    .all<Channel>();
  return results;
}

export async function countUserChannels(db: D1Database, chatId: number): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM subscriptions WHERE chat_id = ?").bind(chatId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Returns true when the subscription is new. */
export async function subscribe(db: D1Database, chatId: number, channelId: string): Promise<boolean> {
  const res = await db
    .prepare("INSERT OR IGNORE INTO subscriptions (chat_id, channel_id, created_at) VALUES (?, ?, ?)")
    .bind(chatId, channelId, now())
    .run();
  return res.meta.changes === 1;
}

export async function unsubscribe(db: D1Database, chatId: number, channelId: string) {
  await db.prepare("DELETE FROM subscriptions WHERE chat_id = ? AND channel_id = ?").bind(chatId, channelId).run();
}

export async function hasSubscribers(db: D1Database, channelId: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS x FROM subscriptions WHERE channel_id = ? LIMIT 1").bind(channelId).first();
  return row !== null;
}

export async function getMeta(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setMeta(db: D1Database, key: string, value: string) {
  await db
    .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}

// --- stats and error log ---

export const today = (offsetDays = 0) => new Date(Date.now() - offsetDays * 86400_000).toISOString().slice(0, 10);

export async function incStat(db: D1Database, key: string, by = 1) {
  await db
    .prepare("INSERT INTO daily_stats (day, key, value) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET value = value + excluded.value")
    .bind(today(), key, by)
    .run();
}

export async function getStat(db: D1Database, key: string, offsetDays = 0): Promise<number> {
  const row = await db.prepare("SELECT value FROM daily_stats WHERE day = ? AND key = ?").bind(today(offsetDays), key).first<{ value: number }>();
  return row?.value ?? 0;
}

/** Log to the console and keep a short history for /stats and monitoring. Never throws. */
export async function recordError(db: D1Database, place: string, err: unknown) {
  console.error(place, err);
  try {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    await db.prepare("INSERT INTO errors (at, place, message) VALUES (?, ?, ?)").bind(now(), place, message.slice(0, 500)).run();
  } catch {
    // the database itself may be the problem
  }
}
