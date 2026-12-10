/** Telegram side: commands, adding and importing channels, the channel list, settings and alert buttons. */
import { isAdmin, statsText } from "./admin";
import { alertMarkup, parseKeywords } from "./alerts";
import { CHANNEL_CLEANUP_AFTER, MAX_CHANNELS_PER_USER, MAX_KEYWORDS, MAX_REFS_PER_MESSAGE } from "./config";
import {
  countUserChannels,
  deleteUser,
  ensureUser,
  getChannel,
  getUser,
  insertChannel,
  recordError,
  scheduleDelete,
  setUserKeywords,
  setUserLang,
  setUserShorts,
  subscribe,
  unsubscribe,
  userChannels,
} from "./db";
import { MAX_TAKEOUT_BYTES, parseTakeoutFile, type ImportedChannel } from "./takeout";
import { downloadFile, editMessage, sendMessage, tg, type Markup, type TgMessage, type TgUpdate } from "./telegram";
import { langFromCode, t } from "./texts";
import type { Env, User } from "./types";
import { escapeHtml, now, truncate, type Net } from "./util";
import { requestSubscription } from "./websub";
import { channelUrl, fetchFeed, fetchSubscriptions, parseRef, resolveChannelId } from "./youtube";

export async function handleUpdate(env: Env, net: Net, update: TgUpdate): Promise<void> {
  if (update.message?.document) return handleDocument(env, net, update.message);
  if (update.message?.text) return handleMessage(env, net, update.message);
  if (update.channel_post?.text) return handleMessage(env, net, update.channel_post);
  if (update.callback_query) return handleCallback(env, net, update.callback_query);
  const member = update.my_chat_member;
  if (!member) return;
  const status = member.new_chat_member.status;
  if (["kicked", "left"].includes(status)) await deleteUser(env.DB, member.chat.id);
  else if (member.chat.type === "channel" && status === "administrator") await channelConnected(env, net, member);
}

/**
 * Answer in the chat. In a Telegram channel every message is public, so the bot's answer is
 * deleted a minute later (the admin's command too, see handleMessage).
 */
async function reply(env: Env, net: Net, user: User, text: string, markup?: Markup) {
  const sent = await sendMessage(env, net, user.chat_id, text, markup);
  const messageId = (sent.result as { message_id?: number } | undefined)?.message_id;
  if (user.chat_type === "channel" && sent.ok && messageId) await scheduleDelete(env.DB, user.chat_id, messageId, CHANNEL_CLEANUP_AFTER);
}

async function handleMessage(env: Env, net: Net, msg: TgMessage) {
  const chatId = msg.chat.id;
  const isPrivate = msg.chat.type === "private";
  const isChannel = msg.chat.type === "channel";
  const user = await ensureUser(env.DB, chatId, langFromCode(msg.from?.language_code), msg.chat.type);
  const tx = t(user.lang);
  const text = msg.text!.trim();

  // Groups and channels: only commands. Ordinary posts with a YouTube link are none of our business.
  if (!text.startsWith("/")) {
    if (!isPrivate) return;
    if (text.split(/\s+/).some((word) => parseRef(word))) return addChannels(env, net, user, text);
    return reply(env, net, user, tx.unknown);
  }

  const [head, ...rest] = text.split(/\s+/);
  const [name, mention] = head.slice(1).split("@");
  const command = name.toLowerCase();
  const arg = rest.join(" ").trim();
  const known = ["start", "help", "add", "import", "list", "remove", "keywords", "settings", "stats"];
  // In a channel, a command for us is removed together with our answer.
  if (isChannel && known.includes(command) && (!mention || /tubebell/i.test(mention))) {
    await scheduleDelete(env.DB, chatId, msg.message_id, CHANNEL_CLEANUP_AFTER);
  }

  switch (command) {
    case "start":
    case "help":
      return reply(env, net, user, isChannel ? tx.channelHelp : command === "start" ? tx.welcome : tx.help);
    case "add":
      if (!arg) return reply(env, net, user, tx.askRef);
      return addChannels(env, net, user, arg);
    case "import":
      if (isChannel) return reply(env, net, user, tx.importInChannel);
      return importSubscriptions(env, net, user, arg);
    case "list": {
      const view = await listView(env, user);
      return reply(env, net, user, view.text, view.markup);
    }
    case "remove": {
      if (arg) return removeChannel(env, net, user, arg);
      const view = await listView(env, user);
      return reply(env, net, user, view.text, view.markup);
    }
    case "keywords":
      return keywordsCommand(env, net, user, arg);
    case "settings": {
      const view = settingsView(user);
      return reply(env, net, user, view.text, view.markup);
    }
    case "stats":
      if (isAdmin(env, chatId)) return reply(env, net, user, await statsText(env));
      if (!env.ADMIN_CHAT_ID && isPrivate) {
        return reply(env, net, user, `No admin is set yet. Your chat ID is <code>${chatId}</code>: add it as the <code>ADMIN_CHAT_ID</code> secret and redeploy.`);
      }
      break;
  }
  if (isPrivate) await reply(env, net, user, tx.unknown);
}

/** The bot was made an admin of a Telegram channel: tell whoever did it how to use it there. */
async function channelConnected(env: Env, net: Net, member: NonNullable<TgUpdate["my_chat_member"]>) {
  const lang = langFromCode(member.from?.language_code);
  await ensureUser(env.DB, member.chat.id, lang, "channel");
  const admin = member.from ? await getUser(env.DB, member.from.id) : null;
  if (!admin) return; // they never opened the bot, so we can't write to them
  const title = escapeHtml(truncate(member.chat.title ?? member.chat.username ?? "your channel", 80));
  await sendMessage(env, net, admin.chat_id, t(admin.lang).channelConnected(title));
}

async function removeChannel(env: Env, net: Net, user: User, arg: string) {
  const tx = t(user.lang);
  const ref = parseRef(arg.split(/\s+/)[0]);
  const mine = await userChannels(env.DB, user.chat_id);
  // Match by title first (no request needed), then resolve the link like /add does.
  const byTitle = mine.find((c) => c.title.toLowerCase() === arg.toLowerCase());
  const channelId = byTitle?.channel_id ?? (ref ? await resolveChannelId(net, ref) : null);
  const channel = mine.find((c) => c.channel_id === channelId);
  if (!channel) return reply(env, net, user, tx.notTracked(escapeHtml(truncate(arg, 60))));
  await unsubscribe(env.DB, user.chat_id, channel.channel_id);
  await reply(env, net, user, `✖️ ${escapeHtml(tx.removed(channel.title))}`);
}

/** A file in a private chat: a Google Takeout export (or its subscriptions.csv) to import. */
async function handleDocument(env: Env, net: Net, msg: TgMessage) {
  const doc = msg.document!;
  const caption = (msg.caption ?? "").trim().toLowerCase();
  if (msg.chat.type !== "private" && !caption.startsWith("/import")) return;
  const user = await ensureUser(env.DB, msg.chat.id, langFromCode(msg.from?.language_code), msg.chat.type);
  const tx = t(user.lang);
  const name = doc.file_name ?? "";

  if (!/\.(zip|csv|txt)$/i.test(name)) return reply(env, net, user, tx.takeoutWrongFile);
  if ((doc.file_size ?? 0) > MAX_TAKEOUT_BYTES) return reply(env, net, user, tx.takeoutTooBig);
  try {
    const bytes = await downloadFile(env, net, doc.file_id);
    if (!bytes) return reply(env, net, user, tx.error);
    if (bytes.length > MAX_TAKEOUT_BYTES) return reply(env, net, user, tx.takeoutTooBig);
    const channels = await parseTakeoutFile(name, bytes);
    if (!channels || channels.length === 0) return reply(env, net, user, tx.takeoutNotFound);
    await reply(env, net, user, await storeImported(env, user, channels, 0));
  } catch (err) {
    await recordError(env.DB, "takeout", err);
    await reply(env, net, user, tx.takeoutNotFound);
  }
}

// --- adding channels ---

type AddResult =
  | { status: "added" | "already"; title: string }
  | { status: "notFound"; ref: string }
  | { status: "limit" };

async function addChannels(env: Env, net: Net, user: User, input: string) {
  const tx = t(user.lang);
  const words = input.split(/[\s,]+/).filter((w) => parseRef(w));
  if (words.length === 0) return reply(env, net, user, tx.notFound(escapeHtml(truncate(input, 60))));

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
  await reply(env, net, user, lines.join("\n\n"));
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

/** /import @me — copy the user's public YouTube subscriptions (needs a YouTube API key). */
async function importSubscriptions(env: Env, net: Net, user: User, arg: string) {
  const tx = t(user.lang);
  // Without an API key only the Takeout way works, and it needs no key at all.
  if (!env.YOUTUBE_API_KEY) return reply(env, net, user, tx.takeoutHowTo);
  const ref = arg ? parseRef(arg.split(/\s+/)[0]) : null;
  if (!ref) return reply(env, net, user, `${tx.takeoutHowTo}\n\n${tx.importByName}`);

  try {
    if ((await countUserChannels(env.DB, user.chat_id)) >= MAX_CHANNELS_PER_USER) return reply(env, net, user, tx.limit);

    const channelId = await resolveChannelId(net, ref);
    if (!channelId) return reply(env, net, user, tx.notFound(escapeHtml(truncate(arg, 60))));

    const res = await fetchSubscriptions(net, env.YOUTUBE_API_KEY, channelId, MAX_CHANNELS_PER_USER);
    if (!res.ok) {
      if (res.reason === "private") return reply(env, net, user, tx.importPrivate);
      if (res.reason === "notFound") return reply(env, net, user, tx.importNone);
      return reply(env, net, user, tx.error);
    }
    if (res.channels.length === 0) return reply(env, net, user, tx.importNone);
    await reply(env, net, user, await storeImported(env, user, res.channels, Math.max(0, res.total - res.channels.length)));
  } catch (err) {
    await recordError(env.DB, "import", err);
    await reply(env, net, user, tx.error);
  }
}

/**
 * Add imported channels in bulk and return the summary for the user. New channels are stored without a
 * hub request (the cron job subscribes them a few per minute) and their existing videos are never announced.
 */
async function storeImported(env: Env, user: User, channels: ImportedChannel[], notFetched: number): Promise<string> {
  const tx = t(user.lang);
  const free = MAX_CHANNELS_PER_USER - (await countUserChannels(env.DB, user.chat_id));
  if (free <= 0) return tx.limit;

  const mine = new Set((await userChannels(env.DB, user.chat_id)).map((c) => c.channel_id));
  const already = channels.filter((c) => mine.has(c.channelId));
  const fresh = channels.filter((c) => !mine.has(c.channelId));
  const toAdd = fresh.slice(0, free);
  const skipped = fresh.length - toAdd.length + notFetched;

  const t0 = now();
  const stmts = toAdd.flatMap((c) => [
    env.DB.prepare("INSERT OR IGNORE INTO channels (channel_id, title, created_at) VALUES (?, ?, ?)").bind(c.channelId, c.title, t0),
    env.DB.prepare("INSERT OR IGNORE INTO subscriptions (chat_id, channel_id, created_at) VALUES (?, ?, ?)").bind(user.chat_id, c.channelId, t0),
  ]);
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));

  const lines = [tx.importDone(toAdd.length, already.length)];
  if (skipped > 0) lines.push(tx.importLimited(skipped));
  return lines.join("\n\n");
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
    return reply(env, net, user, current.length ? tx.keywordsShow(escapeHtml(current.join(", "))) : tx.keywordsNone);
  }
  if (["off", "clear", "none", "stop", "o'chir", "ochir", "-"].includes(arg.toLowerCase())) {
    await setUserKeywords(env.DB, user.chat_id, "");
    return reply(env, net, user, tx.keywordsCleared);
  }
  const words = cleanKeywords(arg);
  await setUserKeywords(env.DB, user.chat_id, words.join(", "));
  await reply(env, net, user, tx.keywordsSet(escapeHtml(words.join(", "))));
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

  // In a channel anyone reading could press a button: only its admins may change anything.
  if (msg.chat.type === "channel") {
    const member = await tg<{ status?: string }>(env, net, "getChatMember", { chat_id: msg.chat.id, user_id: query.from.id });
    if (!["creator", "administrator"].includes(member.result?.status ?? "")) {
      return void (await tg(env, net, "answerCallbackQuery", { callback_query_id: query.id, text: tx.adminsOnly, show_alert: true }));
    }
  }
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
