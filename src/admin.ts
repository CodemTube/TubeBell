/** Owner tools: /stats, the /health endpoint and the monitoring that messages the admin when something breaks. */
import { ADMIN_ALERT_COOLDOWN, CRON_STALE_AFTER, HEALTH_CHECK_INTERVAL } from "./config";
import { getMeta, getStat, recordError, setMeta } from "./db";
import { sendMessage, tg } from "./telegram";
import type { Env } from "./types";
import { escapeHtml, now, truncate, type Net } from "./util";

export function isAdmin(env: Env, chatId: number): boolean {
  return !!env.ADMIN_CHAT_ID && env.ADMIN_CHAT_ID.trim() === String(chatId);
}

async function count(db: D1Database, sql: string, ...params: unknown[]): Promise<number> {
  const row = await db.prepare(sql).bind(...params).first<{ n: number }>();
  return row?.n ?? 0;
}

function ago(seconds: number): string {
  if (seconds < 90) return `${seconds}s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

export async function statsText(env: Env): Promise<string> {
  const db = env.DB;
  const t0 = now();
  const users = await count(db, "SELECT COUNT(*) AS n FROM users");
  const channels = await count(db, "SELECT COUNT(*) AS n FROM channels");
  const subs = await count(db, "SELECT COUNT(*) AS n FROM subscriptions");
  const live = await count(db, "SELECT COUNT(*) AS n FROM channels WHERE lease_expires > ?", t0);
  const withKeywords = await count(db, "SELECT COUNT(*) AS n FROM users WHERE keywords != ''");
  const pending = await count(db, "SELECT COUNT(*) AS n FROM outbox WHERE kind = 'alert'");
  const reminders = await count(db, "SELECT COUNT(*) AS n FROM outbox WHERE kind = 'reminder'");
  const errors24 = await count(db, "SELECT COUNT(*) AS n FROM errors WHERE at > ?", t0 - 86400);
  const lastError = await db.prepare("SELECT at, place, message FROM errors ORDER BY id DESC LIMIT 1").first<{ at: number; place: string; message: string }>();
  const lastCron = Number((await getMeta(db, "last_cron")) ?? 0);

  let newWeek = 0;
  let alertsWeek = 0;
  for (let d = 0; d < 7; d++) {
    newWeek += await getStat(db, "new_users", d);
    alertsWeek += await getStat(db, "alerts_sent", d);
  }

  const { results: top } = await db
    .prepare(
      `SELECT c.title, COUNT(*) AS n FROM subscriptions s JOIN channels c ON c.channel_id = s.channel_id
       GROUP BY s.channel_id ORDER BY n DESC, c.title LIMIT 5`,
    )
    .all<{ title: string; n: number }>();

  const lines = [
    "📊 <b>TubeBell stats</b>",
    "",
    `👥 Users: <b>${users}</b> (today +${await getStat(db, "new_users")}, 7 days +${newWeek})`,
    `🔎 Using keyword filter: ${withKeywords}`,
    `📺 Channels: <b>${channels}</b> · follows: ${subs}`,
    `📡 Push subscriptions active: ${live}/${channels}`,
    "",
    `🔔 Alerts sent: today <b>${await getStat(db, "alerts_sent")}</b> · yesterday ${await getStat(db, "alerts_sent", 1)} · 7 days ${alertsWeek}`,
    `⏰ Reminders: sent today ${await getStat(db, "reminders_sent")} · waiting ${reminders}`,
    `📤 Alerts waiting in queue: ${pending}`,
    "",
    `⚙️ Last cron run: ${lastCron ? ago(t0 - lastCron) : "never"}`,
    `⚠️ Errors in 24 h: ${errors24}`,
  ];
  if (lastError) lines.push(`Last error (${ago(t0 - lastError.at)}, ${escapeHtml(lastError.place)}): <code>${escapeHtml(truncate(lastError.message, 200))}</code>`);
  if (top.length) {
    lines.push("", "🏆 <b>Most followed</b>");
    top.forEach((c, i) => lines.push(`${i + 1}. ${escapeHtml(truncate(c.title, 40))} — ${c.n}`));
  }
  return lines.join("\n");
}

/** Small public status for uptime checks. Not secret: counts only. */
export async function health(env: Env): Promise<{ ok: boolean; cronAgeSec: number | null; queueDelaySec: number }> {
  const t0 = now();
  const lastCron = Number((await getMeta(env.DB, "last_cron")) ?? 0);
  const oldest = await env.DB.prepare("SELECT MIN(next_try) AS t FROM outbox WHERE next_try <= ?").bind(t0).first<{ t: number | null }>();
  const cronAgeSec = lastCron ? t0 - lastCron : null;
  const queueDelaySec = oldest?.t ? t0 - oldest.t : 0;
  return { ok: cronAgeSec !== null && cronAgeSec < CRON_STALE_AFTER, cronAgeSec, queueDelaySec };
}

/** Find problems worth waking the admin for. Each returns a stable key so it is not repeated too often. */
export async function findProblems(env: Env, net: Net): Promise<{ key: string; text: string }[]> {
  const db = env.DB;
  const t0 = now();
  const problems: { key: string; text: string }[] = [];

  const noPush = await count(
    db,
    `SELECT COUNT(*) AS n FROM channels c WHERE c.lease_expires < ? AND c.created_at < ?
     AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.channel_id = c.channel_id)`,
    t0,
    t0 - 2 * 3600,
  );
  if (noPush > 0) {
    problems.push({ key: "push", text: `📡 ${noPush} channel(s) have no active YouTube push subscription for 2+ hours. Alerts for them rely on the slower RSS backup.` });
  }

  const { queueDelaySec } = await health(env);
  if (queueDelaySec > 15 * 60) {
    problems.push({ key: "queue", text: `📤 Alerts are delayed: the oldest one has been waiting ${Math.round(queueDelaySec / 60)} min.` });
  }

  const recent = await count(db, "SELECT COUNT(*) AS n FROM errors WHERE at > ?", t0 - HEALTH_CHECK_INTERVAL);
  if (recent >= 3) {
    const last = await db.prepare("SELECT place, message FROM errors ORDER BY id DESC LIMIT 1").first<{ place: string; message: string }>();
    problems.push({
      key: "errors",
      text: `⚠️ ${recent} errors in the last ${HEALTH_CHECK_INTERVAL / 60} min. Latest (${escapeHtml(last?.place ?? "?")}): <code>${escapeHtml(truncate(last?.message ?? "", 200))}</code>`,
    });
  }

  if (net.left > 2) {
    const info = await tg<{ last_error_date?: number; last_error_message?: string; pending_update_count?: number }>(env, net, "getWebhookInfo", {});
    const r = info.result;
    if (r?.last_error_date && t0 - r.last_error_date < HEALTH_CHECK_INTERVAL) {
      problems.push({ key: "webhook", text: `🤖 Telegram can't deliver updates to the bot: <code>${escapeHtml(r.last_error_message ?? "unknown")}</code> (${r.pending_update_count ?? 0} waiting).` });
    }
  }
  return problems;
}

/** Called by the cron job: every few minutes, message the admin about new problems. */
export async function monitor(env: Env, net: Net) {
  if (!env.ADMIN_CHAT_ID) return;
  const t0 = now();
  const last = Number((await getMeta(env.DB, "last_health")) ?? 0);
  if (t0 - last < HEALTH_CHECK_INTERVAL) return;
  await setMeta(env.DB, "last_health", String(t0));

  const fresh: string[] = [];
  for (const p of await findProblems(env, net)) {
    const lastSent = Number((await getMeta(env.DB, `alerted:${p.key}`)) ?? 0);
    if (t0 - lastSent < ADMIN_ALERT_COOLDOWN) continue;
    await setMeta(env.DB, `alerted:${p.key}`, String(t0));
    fresh.push(p.text);
  }
  if (fresh.length === 0 || net.left < 1) return;
  const res = await sendMessage(env, net, Number(env.ADMIN_CHAT_ID), `🚨 <b>TubeBell needs attention</b>\n\n${fresh.join("\n\n")}\n\nDetails: /stats`);
  if (!res.ok) await recordError(env.DB, "monitor", res.description);
}
