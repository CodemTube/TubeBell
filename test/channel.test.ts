import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atomFeed, CHANNEL_ID, channelPage, setup } from "./helpers";

const NOW = new Date("2026-12-07T08:00:00Z");
const CHAN = -1009999; // a Telegram channel
const ADMIN_USER = 1001;

let h: ReturnType<typeof setup>;
const lastText = () => h.net.sent("sendMessage").at(-1)?.body.text as string;
const upload = (id: string, title: string) =>
  h.push(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", [{ id, title, published: new Date(NOW.getTime() - 60_000) }]));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  h = setup();
  h.net.pages.set("https://www.youtube.com/@creator", channelPage(CHANNEL_ID));
  h.net.feeds.set(CHANNEL_ID, atomFeed(CHANNEL_ID, "Creator", []));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const madeAdmin = (from = ADMIN_USER) =>
  h.sendUpdate({
    my_chat_member: {
      chat: { id: CHAN, type: "channel", title: "My <Channel>" },
      from: { id: from, language_code: "en" },
      new_chat_member: { status: "administrator" },
    },
  });

describe("Telegram channels", () => {
  it("tells the admin how to use the channel, if they have opened the bot", async () => {
    await madeAdmin(); // never opened the bot: nothing to send
    expect(h.net.sent("sendMessage")).toHaveLength(0);

    await h.sendText("/start", ADMIN_USER);
    await madeAdmin();
    const msg = h.net.sent("sendMessage").at(-1)!.body;
    expect(msg.chat_id).toBe(ADMIN_USER);
    expect(msg.text).toContain("admin in <b>My &lt;Channel&gt;</b>");
    expect(h.d1.rows("SELECT chat_type FROM users WHERE chat_id = ?", CHAN)).toEqual([{ chat_type: "channel" }]);
  });

  it("/add in the channel works, and the command and answer are deleted a minute later", async () => {
    h.net.tgReplies.set("sendMessage", [{ ok: true, result: { message_id: 555 } }]);
    await h.sendChannelPost("/add @creator");
    expect(lastText()).toContain("Added <b>Creator</b>");
    const cleanup = h.d1.rows<{ message_id: number }>("SELECT message_id FROM cleanup ORDER BY message_id");
    expect(cleanup.map((r) => r.message_id)).toEqual([1, 555]);

    h.net.clear();
    await h.cron();
    expect(h.net.sent("deleteMessage")).toHaveLength(0); // not yet

    vi.setSystemTime(new Date(NOW.getTime() + 61_000));
    await h.cron();
    expect(h.net.sent("deleteMessage").map((c) => c.body.message_id).sort()).toEqual([1, 555]);
    expect(h.d1.rows("SELECT * FROM cleanup")).toEqual([]);
  });

  it("posts new videos with link buttons only", async () => {
    await h.sendChannelPost("/add @creator");
    await upload("video000001", "Fresh upload");
    const post = h.net.sent("sendPhoto").at(-1)!.body;
    expect(post.chat_id).toBe(CHAN);
    expect(post.reply_markup.inline_keyboard).toHaveLength(1);
    expect(post.reply_markup.inline_keyboard[0].every((b: any) => b.url && !b.callback_data)).toBe(true);
  });

  it("ignores ordinary channel posts, even with YouTube links", async () => {
    await h.sendChannelPost("My new video is out! https://youtu.be/abcdefghijk");
    expect(h.net.sent()).toHaveLength(0);
    expect(h.d1.rows("SELECT * FROM cleanup")).toEqual([]);
  });

  it("/import points to the private chat", async () => {
    await h.sendChannelPost("/import");
    expect(lastText()).toContain("Import works in a private chat");
  });

  it("only channel admins can press setting buttons", async () => {
    await h.sendChannelPost("/settings");
    const press = (from: number) =>
      h.sendUpdate({
        callback_query: { id: "cb", from: { id: from }, data: "set:shorts", message: { message_id: 9, chat: { id: CHAN, type: "channel" } } },
      });

    h.net.tgReplies.set("getChatMember", [{ ok: true, result: { status: "member" } }]);
    await press(77);
    expect(h.net.sent("answerCallbackQuery").at(-1)!.body.text).toBe("Only this channel's admins can change that.");
    expect(h.d1.rows("SELECT include_shorts FROM users WHERE chat_id = ?", CHAN)).toEqual([{ include_shorts: 1 }]);

    h.net.tgReplies.set("getChatMember", [{ ok: true, result: { status: "administrator" } }]);
    await press(ADMIN_USER);
    expect(h.d1.rows("SELECT include_shorts FROM users WHERE chat_id = ?", CHAN)).toEqual([{ include_shorts: 0 }]);
  });
});

describe("/remove", () => {
  it("removes a channel by link or by title", async () => {
    await h.sendText("@creator");
    await h.sendText("/remove @creator");
    expect(lastText()).toContain("Removed Creator");
    expect(h.d1.rows("SELECT * FROM subscriptions")).toEqual([]);

    await h.sendText("@creator");
    await h.sendText("/remove creator");
    expect(h.d1.rows("SELECT * FROM subscriptions")).toEqual([]);

    await h.sendText("/remove @creator");
    expect(lastText()).toContain("isn't in your list");
  });

  it("without an argument shows the list with buttons", async () => {
    await h.sendText("@creator");
    await h.sendText("/remove");
    expect(h.net.sent("sendMessage").at(-1)!.body.reply_markup.inline_keyboard[0][0].callback_data).toBe(`rm:${CHANNEL_ID}`);
  });
});
