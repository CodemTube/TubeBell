/**
 * Test harness: an in-memory SQLite database behind the D1 API, and a fake internet
 * (YouTube, the WebSub hub and Telegram) behind fetch().
 */
import Database from "better-sqlite3";
import { readdirSync, readFileSync } from "node:fs";
import { vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { hmacSha1Hex, webhookSecret, websubSecret } from "../src/util";

class Stmt {
  constructor(
    private db: Database.Database,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  private prepared() {
    return this.db.prepare(this.sql);
  }
  async first<T>(): Promise<T | null> {
    return (this.prepared().get(...this.params) as T) ?? null;
  }
  async all<T>() {
    const st = this.prepared();
    const results = st.reader ? (st.all(...this.params) as T[]) : (st.run(...this.params), []);
    return { results, success: true, meta: {} };
  }
  async run() {
    return this.runSync();
  }
  runSync() {
    const info = this.prepared().run(...this.params);
    return { results: [], success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
  }
}

export class FakeD1 {
  db = new Database(":memory:");
  constructor() {
    const dir = new URL("../migrations/", import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      this.db.exec(readFileSync(new URL(file, dir), "utf8"));
    }
  }
  prepare(sql: string) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts: Stmt[]) {
    return this.db.transaction(() => stmts.map((s) => s.runSync()))();
  }
  rows<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }
}

export const TOKEN = "123456:TEST-TOKEN";
export const ORIGIN = "https://tubebell.example.workers.dev";
export const CHANNEL_ID = "UCabcdefghijklmnopqrstuv"; // 24 chars
export const OTHER_CHANNEL_ID = "UCzyxwvutsrqponmlkjihgfe";

export interface TgCall {
  method: string;
  body: Record<string, any>;
}

export function atomFeed(channelId: string, title: string, videos: { id: string; title: string; published: Date }[]) {
  const entries = videos
    .map(
      (v) => `<entry>
    <id>yt:video:${v.id}</id>
    <yt:videoId>${v.id}</yt:videoId>
    <yt:channelId>${channelId}</yt:channelId>
    <title>${v.title}</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=${v.id}"/>
    <author><name>${title}</name><uri>https://www.youtube.com/channel/${channelId}</uri></author>
    <published>${v.published.toISOString()}</published>
    <updated>${v.published.toISOString()}</updated>
  </entry>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <title>${title}</title>
  <author><name>${title}</name><uri>https://www.youtube.com/channel/${channelId}</uri></author>
  ${entries}
</feed>`;
}

/** A scriptable fake internet. Tests edit `feeds`, `pages`, `shorts` etc. before acting. */
export class FakeNet {
  tg: TgCall[] = [];
  hub: URLSearchParams[] = [];
  /** channelId -> feed XML */
  feeds = new Map<string, string>();
  /** page URL -> HTML */
  pages = new Map<string, string>();
  /** video id -> channel page URL returned by oEmbed */
  oembed = new Map<string, string>();
  shorts = new Set<string>();
  /** channelId -> YouTube Data API subscriptions response */
  subscriptions = new Map<string, { status: number; body: unknown }>();
  /** Telegram responses by method, consumed in order; default is ok */
  tgReplies = new Map<string, Record<string, unknown>[]>();
  /** Telegram file path -> bytes served at api.telegram.org/file/bot<token>/<path> */
  files = new Map<string, Uint8Array>();
  requests = 0;

  handler = async (input: string | Request, init?: RequestInit): Promise<Response> => {
    this.requests++;
    const url = new URL(typeof input === "string" ? input : input.url);
    const body = init?.body;

    if (url.hostname === "api.telegram.org" && url.pathname.startsWith("/file/")) {
      const file = this.files.get(url.pathname.split("/").slice(3).join("/"));
      return file ? new Response(file) : new Response("not found", { status: 404 });
    }
    if (url.hostname === "api.telegram.org") {
      const method = url.pathname.split("/").pop()!;
      this.tg.push({ method, body: JSON.parse(String(body)) });
      const queued = this.tgReplies.get(method)?.shift();
      return Response.json(queued ?? { ok: true, result: { message_id: 1 } });
    }
    if (url.hostname === "pubsubhubbub.appspot.com") {
      this.hub.push(new URLSearchParams(String(body)));
      return new Response("", { status: 202 });
    }
    if (url.hostname === "www.googleapis.com") {
      const r = this.subscriptions.get(url.searchParams.get("channelId")!);
      return r ? Response.json(r.body, { status: r.status }) : Response.json({ error: { errors: [{ reason: "subscriberNotFound" }] } }, { status: 404 });
    }
    if (url.pathname === "/feeds/videos.xml") {
      const xml = this.feeds.get(url.searchParams.get("channel_id")!);
      return xml ? new Response(xml) : new Response("not found", { status: 404 });
    }
    if (url.pathname === "/oembed") {
      const v = new URL(url.searchParams.get("url")!).searchParams.get("v")!;
      const author = this.oembed.get(v);
      return author ? Response.json({ author_url: author }) : new Response("not found", { status: 404 });
    }
    if (url.pathname.startsWith("/shorts/")) {
      const id = url.pathname.split("/")[2];
      return this.shorts.has(id) ? new Response(null, { status: 200 }) : new Response(null, { status: 303 });
    }
    const page = this.pages.get(url.toString());
    if (page) return new Response(page);
    return new Response("not found", { status: 404 });
  };

  sent(method?: string) {
    return this.tg.filter((c) => !method || c.method === method);
  }
  clear() {
    this.tg = [];
    this.hub = [];
  }
}

export function channelPage(channelId: string) {
  return `<html><head><link rel="canonical" href="https://www.youtube.com/channel/${channelId}"></head><body>"externalId":"${channelId}"</body></html>`;
}

export function setup(extraEnv: Partial<Env> = {}) {
  const d1 = new FakeD1();
  const net = new FakeNet();
  vi.stubGlobal("fetch", vi.fn(net.handler));
  const env: Env = { DB: d1 as unknown as D1Database, TELEGRAM_BOT_TOKEN: TOKEN, ...extraEnv };
  d1.db.prepare("INSERT INTO meta (key, value) VALUES ('origin', ?)").run(ORIGIN);

  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
  const settle = async () => {
    while (pending.length) await pending.shift();
  };

  let updateId = 0;
  async function sendText(text: string, chatId = 1001, lang = "en", chatType = "private") {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/telegram`, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": await webhookSecret(env) },
        body: JSON.stringify({
          update_id: ++updateId,
          message: { message_id: updateId, chat: { id: chatId, type: chatType }, from: { id: chatId, language_code: lang }, text },
        }),
      }),
      env,
      ctx,
    );
    await settle();
    return res;
  }

  async function sendCallback(data: string, chatId = 1001) {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/telegram`, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": await webhookSecret(env) },
        body: JSON.stringify({
          update_id: ++updateId,
          callback_query: { id: "cb" + updateId, from: { id: chatId }, data, message: { message_id: 77, chat: { id: chatId, type: "private" } } },
        }),
      }),
      env,
      ctx,
    );
    await settle();
    return res;
  }

  async function sendUpdate(update: Record<string, unknown>) {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/telegram`, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": await webhookSecret(env) },
        body: JSON.stringify({ update_id: ++updateId, ...update }),
      }),
      env,
      ctx,
    );
    await settle();
    return res;
  }

  /** A file sent to the bot; the fake Telegram serves `bytes` for it. */
  async function sendDocument(fileName: string, bytes: Uint8Array, chatId = 1001, chatType = "private", caption?: string) {
    const path = `documents/file_${updateId + 1}`;
    net.files.set(path, bytes);
    net.tgReplies.set("getFile", [{ ok: true, result: { file_id: "f1", file_path: path } }]);
    return sendUpdate({
      message: {
        message_id: updateId + 1,
        chat: { id: chatId, type: chatType },
        from: { id: chatId, language_code: "en" },
        document: { file_id: "f1", file_name: fileName, file_size: bytes.length },
        ...(caption ? { caption } : {}),
      },
    });
  }

  /** An admin's post in a Telegram channel (no `from`). */
  async function sendChannelPost(text: string, chatId = -1009999) {
    return sendUpdate({ channel_post: { message_id: updateId + 1, chat: { id: chatId, type: "channel", title: "My Channel" }, text } });
  }

  async function push(channelId: string, xml: string, sign = true) {
    const body = new TextEncoder().encode(xml);
    const headers: Record<string, string> = { "Content-Type": "application/atom+xml" };
    if (sign) headers["X-Hub-Signature"] = "sha1=" + (await hmacSha1Hex(await websubSecret(env), body));
    const res = await worker.fetch(new Request(`${ORIGIN}/websub/${channelId}`, { method: "POST", headers, body }), env, ctx);
    await settle();
    return res;
  }

  async function cron() {
    await worker.scheduled!({ cron: "* * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await settle();
  }

  return { d1, net, env, ctx, sendText, sendCallback, sendUpdate, sendDocument, sendChannelPost, push, cron };
}
