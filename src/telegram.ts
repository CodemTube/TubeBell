import type { Env } from "./types";
import type { Net } from "./util";

export interface TgResult<T = unknown> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}
export interface Markup {
  inline_keyboard: InlineButton[][];
}

/** Call a Bot API method. API errors are returned, not thrown; network errors are thrown. */
export async function tg<T = unknown>(env: Env, net: Net, method: string, payload: Record<string, unknown>): Promise<TgResult<T>> {
  const res = await net.fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  try {
    return (await res.json()) as TgResult<T>;
  } catch {
    return { ok: false, error_code: res.status, description: `HTTP ${res.status}` };
  }
}

export function sendMessage(env: Env, net: Net, chatId: number, text: string, markup?: Markup) {
  return tg(env, net, "sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(markup ? { reply_markup: markup } : {}),
  });
}

export function editMessage(env: Env, net: Net, chatId: number, messageId: number, text: string, markup?: Markup) {
  return tg(env, net, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: markup ?? { inline_keyboard: [] },
  });
}

/** Download a file a user sent (Bot API limit: 20 MB). Returns null when it can't be fetched. */
export async function downloadFile(env: Env, net: Net, fileId: string): Promise<Uint8Array | null> {
  const info = await tg<{ file_path?: string }>(env, net, "getFile", { file_id: fileId });
  if (!info.ok || !info.result?.file_path) return null;
  const res = await net.fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${info.result.file_path}`);
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer());
}

/** The chat is gone for good: the user blocked the bot, deleted the account or removed it from the group. */
export function isGone(r: TgResult): boolean {
  if (r.error_code === 403) return true;
  return r.error_code === 400 && /chat not found|user is deactivated|group chat was upgraded/i.test(r.description ?? "");
}

// --- minimal shapes of the updates we use ---

export interface TgUser {
  id: number;
  language_code?: string;
}
export interface TgChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
}
export interface TgDocument {
  file_id: string;
  file_name?: string;
  file_size?: number;
}
export interface TgMessage {
  message_id: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
  caption?: string;
  document?: TgDocument;
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  /** A post in a Telegram channel where the bot is an admin (channels have no `from`). */
  channel_post?: TgMessage;
  callback_query?: { id: string; from: TgUser; message?: TgMessage; data?: string };
  my_chat_member?: { chat: TgChat; from?: TgUser; new_chat_member: { status: string } };
}
