export interface Env {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string;
}

export type Lang = "en" | "uz";

export interface User {
  chat_id: number;
  lang: Lang;
  include_shorts: number;
  created_at: number;
}

export interface Channel {
  channel_id: string;
  title: string;
  created_at: number;
  lease_expires: number;
  subscribe_requested: number;
  last_polled: number;
}

export interface FeedEntry {
  videoId: string;
  channelId: string;
  title: string;
  /** Unix seconds */
  published: number;
}

export interface Feed {
  channelTitle: string;
  entries: FeedEntry[];
}
