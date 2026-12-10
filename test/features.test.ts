import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { matchesKeywords } from "../src/alerts";
import { cleanKeywords } from "../src/bot";
import { atomFeed, CHANNEL_ID, channelPage, ORIGIN, OTHER_CHANNEL_ID, setup } from "./helpers";

const NOW = new Date("2026-12-07T08:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const ADMIN = 4242;

let h: ReturnType<typeof setup>;

function init(extraEnv = {}) {
  h = setup(extraEnv);
  h.net.pages.set("https://www.youtube.com/@creator", channelPage(CHANNEL_ID));
  h.net.pages.set("https://www.youtube.com/@me", channelPage("UCmemememememememememe00"));
  h.net.feeds.set(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", []));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  init({ ADMIN_CHAT_ID: String(ADMIN), YOUTUBE_API_KEY: "test-key" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lastText = () => h.net.sent("sendMessage").at(-1)?.body.text as string;
const upload = (id: string, title: string, channel = CHANNEL_ID) =>
  h.push(channel, atomFeed(channel, "Creator", [{ id, title, published: minutesAgo(1) }]));

describe("alert buttons", () => {
  it("offers Watch, Listen, Remind me later and Mute", async () => {
    await h.sendText("@creator");
    await upload("video000001", "Hello");
    const kb = h.net.sent("sendPhoto")[0].body.reply_markup.inline_keyboard;
    expect(kb[0].map((b: any) => b.text)).toEqual(["▶️ Watch", "🎧 Listen"]);
    expect(kb[0][1].url).toBe("https://music.youtube.com/watch?v=video000001");
    expect(kb[1].map((b: any) => b.callback_data)).toEqual(["rl:video000001", "mu:video000001"]);
  });

  it("Shorts get no Listen button", async () => {
    await h.sendText("@creator");
    h.net.shorts.add("short000001");
    await upload("short000001", "Quick");
    expect(h.net.sent("sendPhoto")[0].body.reply_markup.inline_keyboard[0]).toHaveLength(1);
  });

  it("remind me later: picker, then a reminder arrives at the chosen time", async () => {
    await h.sendText("@creator");
    await upload("video000002", "Long talk");

    await h.sendCallback("rl:video000002");
    const picker = h.net.sent("editMessageReplyMarkup").at(-1)!.body.reply_markup.inline_keyboard;
    expect(picker[1].map((b: any) => b.callback_data)).toEqual(["rd:video000002:1", "rd:video000002:3", "rd:video000002:24"]);

    await h.sendCallback("rd:video000002:3");
    expect(h.net.sent("answerCallbackQuery").at(-1)!.body.text).toBe("⏰ I'll remind you in 3 hours");
    expect(h.d1.rows("SELECT kind, next_try FROM outbox")).toEqual([{ kind: "reminder", next_try: NOW.getTime() / 1000 + 3 * 3600 }]);

    h.net.clear();
    await h.cron();
    expect(h.net.sent("sendPhoto")).toHaveLength(0); // not yet

    vi.setSystemTime(new Date(NOW.getTime() + 3 * 3600_000 + 1000));
    await h.cron();
    const reminder = h.net.sent("sendPhoto")[0].body;
    expect(reminder.caption).toContain("⏰ <b>Reminder</b> · Creator");
    expect(reminder.reply_markup.inline_keyboard).toHaveLength(1); // just Watch / Listen
    expect(h.d1.rows("SELECT * FROM outbox")).toEqual([]);
  });

  it("mute stops alerts from the channel and undo brings them back", async () => {
    await h.sendText("@creator");
    await upload("video000003", "One");
    await h.sendCallback("mu:video000003");
    expect(h.d1.rows("SELECT * FROM subscriptions")).toEqual([]);
    expect(h.net.sent("answerCallbackQuery").at(-1)!.body.text).toBe("🔕 No more alerts from Creator");
    expect(h.net.sent("editMessageReplyMarkup").at(-1)!.body.reply_markup.inline_keyboard[1][1].callback_data).toBe("um:video000003");

    h.net.clear();
    await upload("video000004", "Two");
    expect(h.net.sent("sendPhoto")).toHaveLength(0);

    await h.cron(); // channel is empty now, but kept for the grace period
    await h.sendCallback("um:video000003");
    expect(h.d1.rows("SELECT chat_id FROM subscriptions")).toEqual([{ chat_id: 1001 }]);
    await upload("video000005", "Three");
    expect(h.net.sent("sendPhoto")).toHaveLength(1);
  });
});

describe("keywords", () => {
  it("parses and matches", () => {
    expect(cleanKeywords("Python, FastAPI ,python")).toEqual(["python", "fastapi"]);
    expect(cleanKeywords("python tutorial")).toEqual(["python", "tutorial"]);
    expect(matchesKeywords("Learn PYTHON fast", "python, go")).toBe(true);
    expect(matchesKeywords("Cooking show", "python, go")).toBe(false);
    expect(matchesKeywords("anything", "")).toBe(true);
  });

  it("only matching videos reach a user with a filter", async () => {
    await h.sendText("@creator", 1);
    await h.sendText("@creator", 2);
    await h.sendText("/keywords python, tutorial", 2);
    expect(lastText()).toContain("python, tutorial");

    h.net.clear();
    await upload("video000006", "My morning vlog");
    expect(h.net.sent("sendPhoto").map((p) => p.body.chat_id)).toEqual([1]);

    h.net.clear();
    await upload("video000007", "Python Tutorial #3");
    expect(h.net.sent("sendPhoto").map((p) => p.body.chat_id).sort()).toEqual([1, 2]);

    await h.sendText("/keywords off", 2);
    expect(h.d1.rows("SELECT keywords FROM users WHERE chat_id = 2")).toEqual([{ keywords: "" }]);
  });

  it("/keywords alone explains, /settings shows the filter", async () => {
    await h.sendText("/keywords");
    expect(lastText()).toContain("Keyword filter is off");
    await h.sendText("/keywords ai");
    await h.sendText("/settings");
    expect(lastText()).toContain("Keyword filter: <b>ai</b>");
  });
});

describe("import", () => {
  const page = (ids: string[], total = ids.length) => ({
    status: 200,
    body: {
      pageInfo: { totalResults: total },
      items: ids.map((id, i) => ({ snippet: { title: `Channel ${i}`, resourceId: { kind: "youtube#channel", channelId: id } } })),
    },
  });
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `UC${String(i).padStart(22, "0")}`);

  it("imports public subscriptions and lets the cron job subscribe them gradually", async () => {
    await h.sendText("@creator");
    h.net.subscriptions.set("UCmemememememememememe00", page([CHANNEL_ID, ...ids(3)]));
    h.net.clear();
    await h.sendText("/import @me");
    expect(lastText()).toContain("Imported <b>3</b> channels (1 you already had)");
    expect(h.d1.rows("SELECT COUNT(*) AS n FROM subscriptions")).toEqual([{ n: 4 }]);
    expect(h.net.hub).toHaveLength(0);

    await h.cron();
    expect(h.net.hub.map((p) => p.get("hub.mode"))).toEqual(["subscribe", "subscribe", "subscribe"]);
  });

  it("respects the channel limit", async () => {
    h.net.subscriptions.set("UCmemememememememememe00", page(ids(50), 120));
    await h.sendText("@creator");
    await h.sendText("/import @me");
    expect(lastText()).toContain("Imported <b>49</b> channels");
    expect(lastText()).toContain("71 more didn't fit");
    expect(h.d1.rows("SELECT COUNT(*) AS n FROM subscriptions")).toEqual([{ n: 50 }]);
  });

  it("explains private subscriptions, usage and a missing API key", async () => {
    h.net.subscriptions.set("UCmemememememememememe00", { status: 403, body: { error: { errors: [{ reason: "subscriptionForbidden" }] } } });
    await h.sendText("/import @me");
    expect(lastText()).toContain("subscriptions are private");
    await h.sendText("/import");
    expect(lastText()).toContain("Import your YouTube subscriptions");

    init({});
    await h.sendText("/import @me");
    expect(lastText()).toContain("takeout.google.com"); // without an API key, Takeout is the way
  });

  it("videos published before the import are never announced", async () => {
    h.net.subscriptions.set("UCmemememememememememe00", page([OTHER_CHANNEL_ID]));
    await h.sendText("/import @me");
    h.net.clear();
    await h.push(OTHER_CHANNEL_ID, atomFeed(OTHER_CHANNEL_ID, "Other", [{ id: "oldbefore01", title: "x", published: minutesAgo(120) }]));
    expect(h.net.sent("sendPhoto")).toHaveLength(0);
    await h.push(OTHER_CHANNEL_ID, atomFeed(OTHER_CHANNEL_ID, "Other", [{ id: "newafter001", title: "x", published: new Date(NOW.getTime() + 60_000) }]));
    expect(h.net.sent("sendPhoto")).toHaveLength(1);
  });
});

describe("admin", () => {
  it("/stats only for the admin", async () => {
    await h.sendText("@creator", 1);
    await upload("video000008", "Hi");
    await h.sendText("/stats", 1);
    expect(lastText()).toContain("Send me a YouTube channel"); // not the admin
    await h.sendText("/stats", ADMIN);
    const stats = lastText();
    expect(stats).toContain("Users: <b>2</b>");
    expect(stats).toContain("Alerts sent: today <b>1</b>");
    expect(stats).toContain("1. Creator — 1");
  });

  it("without an admin, /stats tells you your chat ID", async () => {
    init({});
    await h.sendText("/stats", 555);
    expect(lastText()).toContain("<code>555</code>");
  });

  it("/health fails until the cron job has run", async () => {
    const before = await worker.fetch(new Request(`${ORIGIN}/health`), h.env, h.ctx);
    expect(before.status).toBe(503);
    await h.cron();
    const after = await worker.fetch(new Request(`${ORIGIN}/health`), h.env, h.ctx);
    expect(after.status).toBe(200);
  });

  it("monitoring messages the admin about channels without push, once per cooldown", async () => {
    await h.sendText("@creator");
    h.d1.db.prepare("UPDATE channels SET created_at = ?, lease_expires = 0, subscribe_requested = ?").run(NOW.getTime() / 1000 - 3 * 3600, NOW.getTime() / 1000);
    h.net.clear();
    await h.cron();
    const alerts = h.net.sent("sendMessage").filter((m) => m.body.chat_id === ADMIN);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].body.text).toContain("no active YouTube push subscription");

    vi.setSystemTime(new Date(NOW.getTime() + 20 * 60_000));
    h.net.clear();
    await h.cron();
    expect(h.net.sent("sendMessage").filter((m) => m.body.chat_id === ADMIN)).toHaveLength(0);
  });

  it("errors are logged and shown in /stats", async () => {
    h.net.tgReplies.set("sendMessage", []);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.url;
        if (url.includes("/@broken")) throw new Error("network down");
        return h.net.handler(input, init);
      }),
    );
    await h.sendText("@broken");
    expect(lastText()).toContain("Something went wrong");
    await h.sendText("/stats", ADMIN);
    expect(lastText()).toContain("Errors in 24 h: 1");
    expect(lastText()).toContain("network down");
  });
});
