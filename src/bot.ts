/** Telegram side: commands, adding and importing channels, the channel list, settings and alert buttons. */
import { isAdmin, statsText } from "./admin";
import { alertMarkup, parseKeywords } from "./alerts";
import { MAX_CHANNELS_PER_USER, MAX_KEYWORDS, MAX_REFS_PER_MESSAGE } from "./config";
import {
  countUserChannels,
  deleteUser,
  ensureUser,
  getChannel,
  insertChannel,
  recordError,
  setUserKeywords,
  setUserLang,
  setUserShorts,
  subscribe,
  unsubscribe,
  userChannels,
} from "./db";
import { editMessage, sendMessage, tg, type Markup, type TgMessage, type TgUpdate } from "./telegram";
import { langFromCode, t } from "./texts";
import type { Env, User } from "./types";
import { escapeHtml, now, truncate, type Net } from "./util";
import { requestSubscription } from "./websub";
import { channelUrl, fetchFeed, fetchSubscriptions, parseRef, resolveChannelId } from "./youtube";

export async function handleUpdate(env: Env, net: Net, update: TgUpdate): Promise<void> {
  if (update.message?.text) return handleMessage(env, net, update.message);
  if (update.callback_query) return handleCallback(env, net, update.callback_query);
  const member = update.my_chat_member;
  if (member && ["kicked", "left"].includes(member.new_chat_member.status)) await deleteUser(env.DB, member.chat.id);
}

async function reply(env: Env, net: Net, chatId: number, text: string, markup?: Markup) {
  await sendMessage(env, net, chatId, text, markup);
}

async function handleMessage(env: Env, net: Net, msg: TgMessage) {
  const chatId = msg.chat.id;
  const user = await ensureUser(env.DB, chatId, langFromCode(msg.from?.language_code));
  const tx = t(user.lang);
  const text = msg.text!.trim();

  if (text.startsWith("/")) {
    const [head, ...rest] = text.split(/\s+/);
    const command = head.slice(1).split("@")[0].toLowerCase();
    const arg = rest.join(" ").trim();
    switch (command) {
      case "start":
        return reply(env, net, chatId, tx.welcome);
      case "help":
        return reply(env, net, chatId, tx.help);
      case "add":
        if (!arg) return reply(env, net, chatId, tx.askRef);
        return addChannels(env, net, user, arg);
      case "import":
        return importSubscriptions(env, net, user, arg);
      case "list":
      case "remove": {
        const view = await listView(env, user);
        return reply(env, net, chatId, view.text, view.markup);
      }
      case "keywords":
        return keywordsCommand(env, net, user, arg);
      case "settings": {
        const view = settingsView(user);
        return reply(env, net, chatId, view.text, view.markup);
      }
      case "stats":
        if (isAdmin(env, chatId)) return reply(env, net, chatId, await statsText(env));
        if (!env.ADMIN_CHAT_ID && msg.chat.type === "private") {
          return reply(env, net, chatId, `No admin is set yet. Your chat ID is <code>${chatId}</code>: add it as the <code>ADMIN_CHAT_ID</code> secret and redeploy.`);
        }
        break;
    }
    if (msg.chat.type === "private") await reply(env, net, chatId, tx.unknown);
    return;
  }

  // Plain text: treat anything that looks like a channel as "add". Groups only send us commands.
  if (text.split(/\s+/).some((word) => parseRef(word))) return addChannels(env, net, user, text);
  if (msg.chat.type === "private") await reply(env, net, chatId, tx.unknown);
}

// --- adding channels ---

type AddResult =
  | { status: "added" | "already"; title: string }
  | { status: "notFound"; ref: string }
  | { status: "limit" };

async function addChannels(env: Env, net: Net, user: User, input: string) {
  const tx = t(user.lang);
  const words = input.split(/[\s,]+/).filter((w) => parseRef(w));
  if (words.length === 0) return reply(env, net, user.chat_id, tx.notFound(escapeHtml(truncate(input, 60))));

  const lines: string[] = [];
  for (const word of words.slice(0, MAX_REFS_PER_MESSAGE)) {
    let result: AddResult;
    try {
      result = await addOne(env, net, user, word);
    } catch (err) {
      await recordError(env.DB, "add", err);
      lines.push(tx.error);
      break;
    }
    if (result.status === "added") lines.push(tx.added(escapeHtml(result.title)));
    else if (result.status === "already") lines.push(tx.already(escapeHtml(result.title)));
    else if (result.status === "notFound") lines.push(tx.notFound(escapeHtml(truncate(result.ref, 60))));
    else {
      lines.push(tx.limit);
      break;
    }
  }
  if (words.length > MAX_REFS_PER_MESSAGE) lines.push(tx.tooMany(MAX_REFS_PER_MESSAGE));
  await reply(env, net, user.chat_id, lines.join("\n\n"));
}

async function addOne(env: Env, net: Net, user: User, word: string): Promise<AddResult> {
  if ((await countUserChannels(env.DB, user.chat_id)) >= MAX_CHANNELS_PER_USER) return { status: "limit" };

  const channelId = await resolveChannelId(net, parseRef(word)!);
  if (!channelId) return { status: "notFound", ref: word };

  const channel = await getChannel(env.DB, channelId);
  if (!channel) {
    const feed = await fetchFeed(net, channelId);
    if (!feed) return { status: "notFound", ref: word };
    await insertChannel(env.DB, channelId, feed.channelTitle || channelId, feed.entries);
    await subscribe(env.DB, user.chat_id, channelId);
    try {
      await requestSubscription(env, net, channelId, "subscribe");
    } catch (err) {
      console.warn("hub subscribe failed, cron will retry", channelId, err);
    }
    return { status: "added", title: feed.channelTitle || channelId };
  }

  const isNew = await subscribe(env.DB, user.chat_id, channelId);
  return { status: isNew ? "added" : "already", title: channel.title };
}

/**
 * /import @me — copy the user's public YouTube subscriptions.
 * New channels are stored without a hub request; the cron job subscribes them a few per minute,
 * and videos published before the import are never announced (see handleVideo).
 */
async function importSubscriptions(env: Env, net: Net, user: User, arg: string) {
  const tx = t(user.lang);
  if (!env.YOUTUBE_API_KEY) return reply(env, net, user.chat_id, tx.importUnavailable);
  const ref = arg ? parseRef(arg.split(/\s+/)[0]) : null;
  if (!ref) return reply(env, net, user.chat_id, tx.importUsage);

  try {
    const free = MAX_CHANNELS_PER_USER - (await countUserChannels(env.DB, user.chat_id));
    if (free <= 0) return reply(env, net, user.chat_id, tx.limit);

    const channelId = await resolveChannelId(net, ref);
    if (!channelId) return reply(env, net, user.chat_id, tx.notFound(escapeHtml(truncate(arg, 60))));

    const res = await fetchSubscriptions(net, env.YOUTUBE_API_KEY, channelId, MAX_CHANNELS_PER_USER);
    if (!res.ok) {
      if (res.reason === "private") return reply(env, net, user.chat_id, tx.importPrivate);
      if (res.reason === "notFound") return reply(env, net, user.chat_id, tx.importNone);
      return reply(env, net, user.chat_id, tx.error);
    }
    if (res.channels.length === 0) return reply(env, net, user.chat_id, tx.importNone);

    const mine = new Set((await userChannels(env.DB, user.chat_id)).map((c) => c.channel_id));
    const already = res.channels.filter((c) => mine.has(c.channelId));
    const fresh = res.channels.filter((c) => !mine.has(c.channelId));
    const toAdd = fresh.slice(0, free);
    const skipped = fresh.length - toAdd.length + Math.max(0, res.total - res.channels.length);

    const t0 = now();
    const stmts = toAdd.flatMap((c) => [
      env.DB.prepare("INSERT OR IGNORE INTO channels (channel_id, title, created_at) VALUES (?, ?, ?)").bind(c.channelId, c.title, t0),
      env.DB.prepare("INSERT OR IGNORE INTO subscriptions (chat_id, channel_id, created_at) VALUES (?, ?, ?)").bind(user.chat_id, c.channelId, t0),
    ]);
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));

    const lines = [tx.importDone(toAdd.length, already.length)];
    if (skipped > 0) lines.push(tx.importLimited(skipped));
    await reply(env, net, user.chat_id, lines.join("\n\n"));
  } catch (err) {
    await recordError(env.DB, "import", err);
    await reply(env, net, user.chat_id, tx.error);
  }
}

// --- keywords ---

export function cleanKeywords(input: string): string[] {
  const parts = input.includes(",") ? input.split(",") : input.split(/\s+/);
  const seen = new Set<string>();
  for (const p of parts) {
    const k = p.trim().toLowerCase().slice(0, 40);
    if (k) seen.add(k);
  }
  return [...seen].slice(0, MAX_KEYWORDS);
}

async function keywordsCommand(env: Env, net: Net, user: User, arg: string) {
  const tx = t(user.lang);
  const current = parseKeywords(user.keywords);
  if (!arg) {
    return reply(env, net, user.chat_id, current.length ? tx.keywordsShow(escapeHtml(current.join(", "))) : tx.keywordsNone);
  }
  if (["off", "clear", "none", "stop", "o'chir", "ochir", "-"].includes(arg.toLowerCase())) {
    await setUserKeywords(env.DB, user.chat_id, "");
    return reply(env, net, user.chat_id, tx.keywordsCleared);
  }
  const words = cleanKeywords(arg);
  await setUserKeywords(env.DB, user.chat_id, words.join(", "));
  await reply(env, net, user.chat_id, tx.keywordsSet(escapeHtml(words.join(", "))));
}

// --- views ---

async function listView(env: Env, user: User): Promise<{ text: string; markup?: Markup }> {
  const tx = t(user.lang);
  const channels = await userChannels(env.DB, user.chat_id);
  if (channels.length === 0) return { text: tx.listEmpty };
  const lines = channels.map((c, i) => `${i + 1}. <a href="${channelUrl(c.channel_id)}">${escapeHtml(c.title)}</a>`);
  return {
    text: `${tx.listHeader(channels.length)}\n\n${lines.join("\n")}\n\n${tx.listFooter}`,
    markup: { inline_keyboard: channels.map((c) => [{ text: `✖️ ${truncate(c.title, 40)}`, callback_data: `rm:${c.channel_id}` }]) },
  };
}

function settingsView(user: User): { text: string; markup: Markup } {
  const tx = t(user.lang);
  const keywords = parseKeywords(user.keywords);
  return {
    text: `${tx.settings}\n\n${tx.settingsKeywords(keywords.length ? escapeHtml(keywords.join(", ")) : null)}`,
    markup: {
      inline_keyboard: [
        [{ text: user.include_shorts ? tx.shortsOn : tx.shortsOff, callback_data: "set:shorts" }],
        [{ text: tx.language, callback_data: "set:lang" }],
      ],
    },
  };
}

// --- buttons ---

const REMIND_HOURS = new Set([1, 3, 24]);

async function handleCallback(env: Env, net: Net, query: NonNullable<TgUpdate["callback_query"]>) {
  const msg = query.message;
  const data = query.data ?? "";
  if (!msg) return void (await tg(env, net, "answerCallbackQuery", { callback_query_id: query.id }));

  let user = await ensureUser(env.DB, msg.chat.id, langFromCode(query.from.language_code));
  const tx = t(user.lang);
  let notice = "";
  const [action, id, extra] = data.split(":");

  const setButtons = (markup: Markup) =>
    tg(env, net, "editMessageReplyMarkup", { chat_id: user.chat_id, message_id: msg.message_id, reply_markup: markup });

  if (action === "rm") {
    const channel = await getChannel(env.DB, id);
    await unsubscribe(env.DB, user.chat_id, id);
    if (channel) notice = tx.removed(truncate(channel.title, 150));
    const view = await listView(env, user);
    await editMessage(env, net, user.chat_id, msg.message_id, view.text, view.markup);
  } else if (data === "set:shorts" || data === "set:lang") {
    if (data === "set:shorts") await setUserShorts(env.DB, user.chat_id, !user.include_shorts);
    else await setUserLang(env.DB, user.chat_id, user.lang === "en" ? "uz" : "en");
    user = await ensureUser(env.DB, user.chat_id, user.lang);
    const view = settingsView(user);
    await editMessage(env, net, user.chat_id, msg.message_id, view.text, view.markup);
  } else if (["rl", "rd", "bk", "mu", "um"].includes(action)) {
    const video = await env.DB.prepare("SELECT v.video_id, v.channel_id, v.is_short, c.title FROM videos v JOIN channels c ON c.channel_id = v.channel_id WHERE v.video_id = ?")
      .bind(id)
      .first<{ video_id: string; channel_id: string; is_short: number | null; title: string }>();
    if (!video) {
      notice = tx.videoGone;
    } else {
      const short = video.is_short === 1;
      if (action === "rl") {
        await setButtons(alertMarkup(user.lang, id, short, "picker"));
      } else if (action === "bk") {
        await setButtons(alertMarkup(user.lang, id, short));
      } else if (action === "rd") {
        const hours = Number(extra);
        if (REMIND_HOURS.has(hours)) {
          await env.DB.prepare(
            `INSERT INTO outbox (chat_id, video_id, created_at, next_try, kind) VALUES (?, ?, ?, ?, 'reminder')
             ON CONFLICT(chat_id, video_id) DO UPDATE SET next_try = excluded.next_try, kind = 'reminder', attempts = 0`,
          )
            .bind(user.chat_id, id, now(), now() + hours * 3600)
            .run();
          notice = tx.reminderSet(hours === 1 ? tx.in1h : hours === 3 ? tx.in3h : tx.tomorrow);
        }
        await setButtons(alertMarkup(user.lang, id, short));
      } else if (action === "mu") {
        await unsubscribe(env.DB, user.chat_id, video.channel_id);
        notice = tx.muted(truncate(video.title, 120));
        await setButtons(alertMarkup(user.lang, id, short, "muted"));
      } else if (action === "um") {
        if ((await countUserChannels(env.DB, user.chat_id)) >= MAX_CHANNELS_PER_USER) {
          notice = tx.limit;
        } else {
          await subscribe(env.DB, user.chat_id, video.channel_id);
          notice = tx.unmuted(truncate(video.title, 120));
          await setButtons(alertMarkup(user.lang, id, short));
        }
      }
    }
  }
  await tg(env, net, "answerCallbackQuery", { callback_query_id: query.id, ...(notice ? { text: truncate(notice, 190) } : {}) });
}
