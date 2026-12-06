/** Telegram side: commands, adding channels, the channel list and settings. */
import { MAX_CHANNELS_PER_USER, MAX_REFS_PER_MESSAGE } from "./config";
import {
  countUserChannels,
  deleteUser,
  ensureUser,
  getChannel,
  insertChannel,
  setUserLang,
  setUserShorts,
  subscribe,
  unsubscribe,
  userChannels,
} from "./db";
import { editMessage, sendMessage, tg, type Markup, type TgMessage, type TgUpdate } from "./telegram";
import { langFromCode, t } from "./texts";
import type { Env, User } from "./types";
import { escapeHtml, truncate, type Net } from "./util";
import { requestSubscription } from "./websub";
import { channelUrl, fetchFeed, parseRef, resolveChannelId } from "./youtube";

export async function handleUpdate(env: Env, net: Net, update: TgUpdate): Promise<void> {
  if (update.message?.text) return handleMessage(env, net, update.message);
  if (update.callback_query) return handleCallback(env, net, update.callback_query);
  const member = update.my_chat_member;
  if (member && ["kicked", "left"].includes(member.new_chat_member.status)) await deleteUser(env.DB, member.chat.id);
}

async function handleMessage(env: Env, net: Net, msg: TgMessage) {
  const chatId = msg.chat.id;
  const user = await ensureUser(env.DB, chatId, langFromCode(msg.from?.language_code));
  const tx = t(user.lang);
  const text = msg.text!.trim();

  if (text.startsWith("/")) {
    const [head, ...rest] = text.split(/\s+/);
    const command = head.slice(1).split("@")[0].toLowerCase();
    const arg = rest.join(" ");
    switch (command) {
      case "start":
        return void (await sendMessage(env, net, chatId, tx.welcome));
      case "help":
        return void (await sendMessage(env, net, chatId, tx.help));
      case "add":
        if (!arg) return void (await sendMessage(env, net, chatId, tx.askRef));
        return addChannels(env, net, user, arg);
      case "list":
      case "remove": {
        const view = await listView(env, user);
        return void (await sendMessage(env, net, chatId, view.text, view.markup));
      }
      case "settings": {
        const view = settingsView(user);
        return void (await sendMessage(env, net, chatId, view.text, view.markup));
      }
      default:
        if (msg.chat.type === "private") await sendMessage(env, net, chatId, tx.unknown);
        return;
    }
  }

  // Plain text: treat anything that looks like a channel as "add". Groups only send us commands.
  if (text.split(/\s+/).some((word) => parseRef(word))) return addChannels(env, net, user, text);
  if (msg.chat.type === "private") await sendMessage(env, net, chatId, tx.unknown);
}

type AddResult =
  | { status: "added" | "already"; title: string }
  | { status: "notFound"; ref: string }
  | { status: "limit" };

async function addChannels(env: Env, net: Net, user: User, input: string) {
  const tx = t(user.lang);
  const words = input.split(/[\s,]+/).filter((w) => parseRef(w));
  if (words.length === 0) return void (await sendMessage(env, net, user.chat_id, tx.notFound(escapeHtml(truncate(input, 60)))));

  const lines: string[] = [];
  for (const word of words.slice(0, MAX_REFS_PER_MESSAGE)) {
    let result: AddResult;
    try {
      result = await addOne(env, net, user, word);
    } catch (err) {
      console.error("add failed", word, err);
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
  await sendMessage(env, net, user.chat_id, lines.join("\n\n"));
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
  return {
    text: tx.settings,
    markup: {
      inline_keyboard: [
        [{ text: user.include_shorts ? tx.shortsOn : tx.shortsOff, callback_data: "set:shorts" }],
        [{ text: tx.language, callback_data: "set:lang" }],
      ],
    },
  };
}

async function handleCallback(env: Env, net: Net, query: NonNullable<TgUpdate["callback_query"]>) {
  const msg = query.message;
  const data = query.data ?? "";
  if (!msg) return void (await tg(env, net, "answerCallbackQuery", { callback_query_id: query.id }));

  let user = await ensureUser(env.DB, msg.chat.id, langFromCode(query.from.language_code));
  let notice = "";

  if (data.startsWith("rm:")) {
    const channelId = data.slice(3);
    const channel = await getChannel(env.DB, channelId);
    await unsubscribe(env.DB, user.chat_id, channelId);
    if (channel) notice = t(user.lang).removed(truncate(channel.title, 150));
    const view = await listView(env, user);
    await editMessage(env, net, user.chat_id, msg.message_id, view.text, view.markup);
  } else if (data === "set:shorts" || data === "set:lang") {
    if (data === "set:shorts") await setUserShorts(env.DB, user.chat_id, !user.include_shorts);
    else await setUserLang(env.DB, user.chat_id, user.lang === "en" ? "uz" : "en");
    user = await ensureUser(env.DB, user.chat_id, user.lang);
    const view = settingsView(user);
    await editMessage(env, net, user.chat_id, msg.message_id, view.text, view.markup);
  }
  await tg(env, net, "answerCallbackQuery", { callback_query_id: query.id, ...(notice ? { text: notice } : {}) });
}
