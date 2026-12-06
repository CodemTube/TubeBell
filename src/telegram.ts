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
}
export interface TgMessage {
  message_id: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; message?: TgMessage; data?: string };
  my_chat_member?: { chat: TgChat; new_chat_member: { status: string } };
}
