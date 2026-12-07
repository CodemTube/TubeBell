import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { setupKey, webhookSecret, websubSecret } from "../src/util";
import { atomFeed, CHANNEL_ID, channelPage, ORIGIN, OTHER_CHANNEL_ID, setup } from "./helpers";

const NOW = new Date("2026-12-06T12:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const OLD = { id: "oldvideo001", title: "Old video", published: minutesAgo(60 * 24 * 7) };

let h: ReturnType<typeof setup>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  h = setup();
  h.net.pages.set("https://www.youtube.com/@creator", channelPage(CHANNEL_ID));
  h.net.feeds.set(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator <TV>", [OLD]));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lastText = () => h.net.sent("sendMessage").at(-1)?.body.text as string;

describe("telegram webhook", () => {
  it("rejects requests without the secret header", async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/telegram`, { method: "POST", body: "{}" }), h.env, h.ctx);
    expect(res.status).toBe(403);
  });

  it("/start greets in the user's language", async () => {
    await h.sendText("/start", 1001, "uz");
    expect(lastText()).toContain("xush kelibsiz");
    expect(h.d1.rows("SELECT lang FROM users")).toEqual([{ lang: "uz" }]);
  });

  it("adds a channel from a @handle, stores existing videos as seen and subscribes to push updates", async () => {
    await h.sendText("@creator");
    expect(lastText()).toBe("✅ Added <b>Creator &lt;TV&gt;</b>. You'll get an alert as soon as it uploads.");
    expect(h.d1.rows("SELECT channel_id, title FROM channels")).toEqual([{ channel_id: CHANNEL_ID, title: "Creator <TV>" }]);
    expect(h.d1.rows("SELECT video_id, notified FROM videos")).toEqual([{ video_id: OLD.id, notified: 0 }]);
    expect(h.net.hub).toHaveLength(1);
    expect(h.net.hub[0].get("hub.callback")).toBe(`${ORIGIN}/websub/${CHANNEL_ID}`);
    expect(h.net.hub[0].get("hub.mode")).toBe("subscribe");
    expect(h.net.hub[0].get("hub.secret")).toBe(await websubSecret(h.env));
  });

  it("adds a channel from a video link via oEmbed", async () => {
    h.net.oembed.set("vvvvvvvvvvv", "https://www.youtube.com/@creator");
    await h.sendText("https://youtu.be/vvvvvvvvvvv");
    expect(lastText()).toContain("Added");
    expect(h.d1.rows("SELECT chat_id, channel_id FROM subscriptions")).toEqual([{ chat_id: 1001, channel_id: CHANNEL_ID }]);
  });

  it("second user joins an existing channel without a new hub request", async () => {
    await h.sendText("@creator", 1);
    h.net.clear();
    await h.sendText(`/add https://www.youtube.com/channel/${CHANNEL_ID}`, 2);
    expect(lastText()).toContain("Added");
    expect(h.net.hub).toHaveLength(0);
    await h.sendText("@creator", 2);
    expect(lastText()).toContain("already tracking");
  });

  it("reports unknown channels", async () => {
    await h.sendText("@nobody");
    expect(lastText()).toContain("couldn't find");
    expect(h.d1.rows("SELECT * FROM channels")).toEqual([]);
  });

  it("answers plain chatter with a hint", async () => {
    await h.sendText("hello there");
    expect(lastText()).toContain("Send me a YouTube channel");
  });

  it("/list shows channels and a button removes one", async () => {
    await h.sendText("@creator");
    await h.sendText("/list");
    const list = h.net.sent("sendMessage").at(-1)!.body;
    expect(list.text).toContain("Your channels (1/50)");
    expect(list.reply_markup.inline_keyboard[0][0].callback_data).toBe(`rm:${CHANNEL_ID}`);

    await h.sendCallback(`rm:${CHANNEL_ID}`);
    expect(h.d1.rows("SELECT * FROM subscriptions")).toEqual([]);
    expect(h.net.sent("editMessageText").at(-1)!.body.text).toContain("not tracking any channels");
    expect(h.net.sent("answerCallbackQuery").at(-1)!.body.text).toBe("Removed Creator <TV>");
  });

  it("settings toggle Shorts and language", async () => {
    await h.sendText("/settings");
    await h.sendCallback("set:shorts");
    await h.sendCallback("set:lang");
    expect(h.d1.rows("SELECT include_shorts, lang FROM users")).toEqual([{ include_shorts: 0, lang: "uz" }]);
    const kb = h.net.sent("editMessageText").at(-1)!.body.reply_markup.inline_keyboard;
    expect(kb[0][0].text).toBe("Shorts xabarlari: ❌ O'chirilgan");
  });

  it("forgets a chat that blocks the bot", async () => {
    await h.sendText("@creator");
    await worker.fetch(
      new Request(`${ORIGIN}/telegram`, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": await webhookSecret(h.env) },
        body: JSON.stringify({ update_id: 99, my_chat_member: { chat: { id: 1001, type: "private" }, new_chat_member: { status: "kicked" } } }),
      }),
      h.env,
      h.ctx,
    );
    expect(h.d1.rows("SELECT * FROM users")).toEqual([]);
    expect(h.d1.rows("SELECT * FROM subscriptions")).toEqual([]);
  });
});

describe("websub", () => {
  const topic = (id: string) => `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${id}`;
  const verify = (id: string, mode: string) =>
    worker.fetch(
      new Request(`${ORIGIN}/websub/${id}?hub.mode=${mode}&hub.topic=${encodeURIComponent(topic(id))}&hub.challenge=xyz&hub.lease_seconds=432000`),
      h.env,
      h.ctx,
    );

  it("confirms subscriptions only for tracked channels and records the lease", async () => {
    expect((await verify(CHANNEL_ID, "subscribe")).status).toBe(404);
    await h.sendText("@creator");
    const res = await verify(CHANNEL_ID, "subscribe");
    expect(await res.text()).toBe("xyz");
    expect(h.d1.rows("SELECT lease_expires FROM channels")).toEqual([{ lease_expires: NOW.getTime() / 1000 + 432000 }]);
    expect((await verify(CHANNEL_ID, "unsubscribe")).status).toBe(404);
    expect(await (await verify(OTHER_CHANNEL_ID, "unsubscribe")).text()).toBe("xyz");
  });

  it("sends a new upload once to every subscriber, with thumbnail and button", async () => {
    await h.sendText("@creator", 1);
    await h.sendText("@creator", 2);
    h.net.clear();
    const fresh = { id: "newvideo001", title: "Big & new", published: minutesAgo(1) };
    const xml = atomFeed(CHANNEL_ID, "Creator <TV>", [fresh]);

    await h.push(CHANNEL_ID, xml);
    const photos = h.net.sent("sendPhoto");
    expect(photos.map((p) => p.body.chat_id).sort()).toEqual([1, 2]);
    expect(photos[0].body.photo).toBe("https://i.ytimg.com/vi/newvideo001/hqdefault.jpg");
    expect(photos[0].body.caption).toBe(
      '🔔 <b>Creator &lt;TV&gt;</b> uploaded a new video\n\n<a href="https://youtu.be/newvideo001">Big &amp; new</a>',
    );
    expect(photos[0].body.reply_markup.inline_keyboard[0][0].url).toBe("https://youtu.be/newvideo001");
    expect(h.d1.rows("SELECT * FROM outbox")).toEqual([]);

    h.net.clear();
    await h.push(CHANNEL_ID, xml); // the hub also pushes title edits etc.
    expect(h.net.sent("sendPhoto")).toHaveLength(0);
  });

  it("ignores unsigned pushes, old videos and channels nobody tracks", async () => {
    await h.sendText("@creator");
    h.net.clear();
    await h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "unsigned001", title: "x", published: minutesAgo(1) }]), false);
    await h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "ancient0001", title: "x", published: minutesAgo(60 * 24 * 5) }]));
    await h.push(OTHER_CHANNEL_ID, atomFeed(OTHER_CHANNEL_ID, "Other", [{ id: "otherchan01", title: "x", published: minutesAgo(1) }]));
    expect(h.net.sent("sendPhoto")).toHaveLength(0);
  });

  it("labels Shorts and skips users who turned Shorts off", async () => {
    await h.sendText("@creator", 1);
    await h.sendText("@creator", 2);
    await h.sendCallback("set:shorts", 2);
    h.net.clear();
    h.net.shorts.add("shortvid001");
    await h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "shortvid001", title: "Quick one", published: minutesAgo(1) }]));
    const photos = h.net.sent("sendPhoto");
    expect(photos.map((p) => p.body.chat_id)).toEqual([1]);
    expect(photos[0].body.caption).toContain("posted a new Short");
    expect(photos[0].body.caption).toContain("https://youtube.com/shorts/shortvid001");
  });

  it("falls back to text when the thumbnail is not ready, and drops users who blocked the bot", async () => {
    await h.sendText("@creator", 1);
    await h.sendText("@creator", 2);
    h.net.clear();
    h.net.tgReplies.set("sendPhoto", [
      { ok: false, error_code: 400, description: "Bad Request: wrong file identifier/HTTP URL specified" },
      { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" },
    ]);
    await h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "newvideo002", title: "Hi", published: minutesAgo(1) }]));
    expect(h.net.sent("sendMessage").map((m) => m.body.chat_id)).toEqual([1]);
    expect(h.d1.rows("SELECT chat_id FROM users")).toEqual([{ chat_id: 1 }]);
  });

  it("retries later when Telegram rate-limits", async () => {
    await h.sendText("@creator");
    h.net.clear();
    h.net.tgReplies.set("sendPhoto", [{ ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 120 } }]);
    await h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "newvideo003", title: "Hi", published: minutesAgo(1) }]));
    expect(h.d1.rows("SELECT attempts, next_try FROM outbox")).toEqual([{ attempts: 1, next_try: NOW.getTime() / 1000 + 120 }]);

    vi.setSystemTime(new Date(NOW.getTime() + 121_000));
    h.net.clear();
    await h.cron();
    expect(h.net.sent("sendPhoto")).toHaveLength(1);
    expect(h.d1.rows("SELECT * FROM outbox")).toEqual([]);
  });
});

describe("cron", () => {
  it("renews expiring push subscriptions, catches missed uploads via RSS and drops unused channels", async () => {
    await h.sendText("@creator", 1);
    h.d1.db.prepare("UPDATE channels SET subscribe_requested = 0").run();
    vi.setSystemTime(new Date(NOW.getTime() + 31 * 60_000));
    h.net.feeds.set(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id: "missed00001", title: "Missed", published: minutesAgo(-25) }, OLD]));
    h.net.clear();

    await h.cron();
    expect(h.net.hub.map((p) => p.get("hub.mode"))).toEqual(["subscribe"]);
    expect(h.net.sent("sendPhoto").map((p) => p.body.caption)).toEqual([expect.stringContaining("Missed")]);

    await h.sendCallback(`rm:${CHANNEL_ID}`, 1);
    h.d1.db.prepare("UPDATE channels SET lease_expires = ?").run(NOW.getTime() / 1000 + 86400 * 5);
    h.net.clear();
    await h.cron(); // marks the channel as empty, but keeps it for a day so "undo" still works
    expect(h.d1.rows("SELECT COUNT(*) AS n FROM channels")).toEqual([{ n: 1 }]);

    vi.setSystemTime(new Date(NOW.getTime() + 26 * 3600_000));
    await h.cron();
    expect(h.net.hub.map((p) => p.get("hub.mode"))).toEqual(["unsubscribe"]);
    expect(h.d1.rows("SELECT * FROM channels")).toEqual([]);
    expect(h.d1.rows("SELECT * FROM videos")).toEqual([]);
  });

  it("stays within the subrequest budget with many channels", async () => {
    for (let i = 0; i < 30; i++) {
      const id = `UC${String(i).padStart(22, "x")}`;
      h.d1.db.prepare("INSERT INTO channels (channel_id, title, created_at) VALUES (?, ?, 0)").run(id, `Ch ${i}`);
      h.d1.db.prepare("INSERT INTO users (chat_id, created_at) VALUES (?, 0)").run(i);
      h.d1.db.prepare("INSERT INTO subscriptions (chat_id, channel_id, created_at) VALUES (?, ?, 0)").run(i, id);
    }
    h.net.requests = 0;
    await h.cron();
    expect(h.net.requests).toBeLessThanOrEqual(45);
  });
});

describe("setup", () => {
  it("needs the setup key, then connects the webhook and commands", async () => {
    const bad = await worker.fetch(new Request("https://tubebell.new.workers.dev/setup", { method: "POST" }), h.env, h.ctx);
    expect(bad.status).toBe(403);

    const res = await worker.fetch(
      new Request("https://tubebell.new.workers.dev/setup", { method: "POST", headers: { Authorization: `Bearer ${await setupKey(h.env)}` } }),
      h.env,
      h.ctx,
    );
    expect(res.status).toBe(200);
    expect(h.d1.rows("SELECT value FROM meta WHERE key = 'origin'")).toEqual([{ value: "https://tubebell.new.workers.dev" }]);
    const webhook = h.net.sent("setWebhook")[0].body;
    expect(webhook.url).toBe("https://tubebell.new.workers.dev/telegram");
    expect(h.net.sent("setMyCommands")).toHaveLength(2);
  });
});
