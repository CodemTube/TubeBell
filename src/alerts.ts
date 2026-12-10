/**
 * New-video detection and alert delivery.
 *
 * A video becomes an alert at most once: inserting it into `videos` is the dedupe step, then one
 * `outbox` row per matching subscriber is queued and sent. Sending is retried and survives budget limits.
 * "Remind me later" reuses the same queue with kind = 'reminder' and a future send time.
 */
import { CLOCK_SLACK, MAX_VIDEO_AGE, OUTBOX_BATCH, OUTBOX_MAX_ATTEMPTS } from "./config";
import { deleteUser, getChannel, incStat } from "./db";
import { isGone, tg, type Markup, type TgResult } from "./telegram";
import { t } from "./texts";
import type { Env, FeedEntry, Lang } from "./types";
import { escapeHtml, now, type Net } from "./util";
import { isShort, listenUrl, thumbnailUrl, videoUrl } from "./youtube";

export type VideoOutcome = "queued" | "seen" | "ignored";

/** Keywords are stored as a comma-separated list; an empty list matches everything. */
export function parseKeywords(stored: string): string[] {
  return stored
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

export function matchesKeywords(title: string, stored: string): boolean {
  const words = parseKeywords(stored);
  if (words.length === 0) return true;
  const lower = title.toLowerCase();
  return words.some((w) => lower.includes(w));
}

/** Record a video from a push notification or the RSS feed, and queue alerts if it is a fresh upload. */
export async function handleVideo(env: Env, net: Net, entry: FeedEntry): Promise<VideoOutcome> {
  const channel = await getChannel(env.DB, entry.channelId);
  if (!channel) return "ignored";

  const t0 = now();
  const fresh = entry.published >= t0 - MAX_VIDEO_AGE && entry.published >= channel.created_at - CLOCK_SLACK;

  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO videos (video_id, channel_id, title, published, seen_at, notified) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(entry.videoId, entry.channelId, entry.title, entry.published, t0, fresh ? 1 : 0)
    .run();
  if (inserted.meta.changes !== 1 || !fresh) return "seen";

  let short = false;
  if (net.left > 1) {
    try {
      short = await isShort(net, entry.videoId);
    } catch (err) {
      console.warn("shorts check failed", entry.videoId, err);
    }
  }
  await env.DB.prepare("UPDATE videos SET is_short = ? WHERE video_id = ?").bind(short ? 1 : 0, entry.videoId).run();

  const { results } = await env.DB.prepare(
    `SELECT s.chat_id, u.include_shorts, u.keywords FROM subscriptions s
     JOIN users u ON u.chat_id = s.chat_id WHERE s.channel_id = ?`,
  )
    .bind(entry.channelId)
    .all<{ chat_id: number; include_shorts: number; keywords: string }>();
  const targets = results.filter((r) => (!short || r.include_shorts === 1) && matchesKeywords(entry.title, r.keywords));

  for (let i = 0; i < targets.length; i += 50) {
    await env.DB.batch(
      targets
        .slice(i, i + 50)
        .map((r) =>
          env.DB.prepare("INSERT OR IGNORE INTO outbox (chat_id, video_id, created_at) VALUES (?, ?, ?)").bind(r.chat_id, entry.videoId, t0),
        ),
    );
  }
  return "queued";
}

interface OutboxRow {
  id: number;
  chat_id: number;
  attempts: number;
  kind: "alert" | "reminder";
  video_id: string;
  title: string;
  is_short: number | null;
  channel_title: string;
  lang: Lang;
  chat_type: string;
}

type SendOutcome = { kind: "sent" } | { kind: "gone" } | { kind: "retry"; after: number };

function classify(r: TgResult): SendOutcome {
  if (r.ok) return { kind: "sent" };
  if (isGone(r)) return { kind: "gone" };
  return { kind: "retry", after: r.parameters?.retry_after ?? 60 };
}

/**
 * Buttons under an alert. `state` lets callbacks redraw it: the reminder picker, or "muted" with an undo button.
 * Callback data stays well under Telegram's 64-byte limit.
 */
export function alertMarkup(lang: Lang, videoId: string, short: boolean, state: "normal" | "picker" | "muted" | "links" = "normal"): Markup {
  const tx = t(lang);
  const url = videoUrl(videoId, short);
  const links = short ? [{ text: tx.watch, url }] : [{ text: tx.watch, url }, { text: tx.listen, url: listenUrl(videoId) }];
  if (state === "links") return { inline_keyboard: [links] };
  if (state === "picker") {
    return {
      inline_keyboard: [
        links,
        [
          { text: tx.in1h, callback_data: `rd:${videoId}:1` },
          { text: tx.in3h, callback_data: `rd:${videoId}:3` },
          { text: tx.tomorrow, callback_data: `rd:${videoId}:24` },
        ],
        [{ text: tx.back, callback_data: `bk:${videoId}` }],
      ],
    };
  }
  return {
    inline_keyboard: [
      links,
      [
        { text: tx.later, callback_data: `rl:${videoId}` },
        state === "muted" ? { text: tx.unmute, callback_data: `um:${videoId}` } : { text: tx.mute, callback_data: `mu:${videoId}` },
      ],
    ],
  };
}

export function alertContent(
  row: Pick<OutboxRow, "video_id" | "title" | "is_short" | "channel_title" | "lang"> & { kind?: OutboxRow["kind"]; chat_type?: string },
) {
  const tx = t(row.lang);
  const short = row.is_short === 1;
  const url = videoUrl(row.video_id, short);
  const channel = escapeHtml(row.channel_title);
  const head = row.kind === "reminder" ? tx.reminderHead(channel) : short ? tx.newShort(channel) : tx.newVideo(channel);
  return {
    url,
    caption: `${head}\n\n<a href="${url}">${escapeHtml(row.title)}</a>`,
    // Reminders and posts in a Telegram channel (where any reader could press a button) only get links.
    markup: alertMarkup(row.lang, row.video_id, short, row.kind === "reminder" || row.chat_type === "channel" ? "links" : "normal"),
  };
}

async function sendAlert(env: Env, net: Net, row: OutboxRow): Promise<SendOutcome> {
  const { caption, markup } = alertContent(row);
  const photo = await tg(env, net, "sendPhoto", {
    chat_id: row.chat_id,
    photo: thumbnailUrl(row.video_id),
    caption,
    parse_mode: "HTML",
    reply_markup: markup,
  });
  const outcome = classify(photo);
  // A brand-new video sometimes has no thumbnail yet: fall back to a text message.
  if (outcome.kind === "retry" && photo.error_code === 400 && net.left > 0) {
    return classify(
      await tg(env, net, "sendMessage", { chat_id: row.chat_id, text: caption, parse_mode: "HTML", reply_markup: markup }),
    );
  }
  return outcome;
}

/** Send queued alerts until the batch or the request budget runs out. Returns how many were sent. */
export async function drainOutbox(env: Env, net: Net, limit = OUTBOX_BATCH): Promise<number> {
  if (net.left < 2) return 0;
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.chat_id, o.attempts, o.kind, v.video_id, v.title, v.is_short, c.title AS channel_title, u.lang, u.chat_type
     FROM outbox o
     JOIN videos v ON v.video_id = o.video_id
     JOIN channels c ON c.channel_id = v.channel_id
     JOIN users u ON u.chat_id = o.chat_id
     WHERE o.next_try <= ? ORDER BY o.next_try, o.id LIMIT ?`,
  )
    .bind(now(), limit)
    .all<OutboxRow>();

  let sent = 0;
  for (const row of results) {
    if (net.left < 2) break; // a photo plus a possible text fallback
    let outcome: SendOutcome;
    try {
      outcome = await sendAlert(env, net, row);
    } catch (err) {
      console.warn("alert send failed", row.id, err);
      outcome = { kind: "retry", after: 60 };
    }
    if (outcome.kind === "sent") {
      sent++;
      await env.DB.prepare("DELETE FROM outbox WHERE id = ?").bind(row.id).run();
      await incStat(env.DB, row.kind === "reminder" ? "reminders_sent" : "alerts_sent");
    } else if (outcome.kind === "gone") {
      await deleteUser(env.DB, row.chat_id);
    } else if (row.attempts + 1 >= OUTBOX_MAX_ATTEMPTS) {
      await env.DB.prepare("DELETE FROM outbox WHERE id = ?").bind(row.id).run();
      await incStat(env.DB, "alerts_dropped");
    } else {
      const wait = Math.max(outcome.after, 60 * (row.attempts + 1));
      await env.DB.prepare("UPDATE outbox SET attempts = attempts + 1, next_try = ? WHERE id = ?")
        .bind(now() + wait, row.id)
        .run();
    }
  }
  return sent;
}
