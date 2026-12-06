import { describe, expect, it } from "vitest";
import { extractChannelId, parseFeed, parseRef } from "../src/youtube";
import { atomFeed, CHANNEL_ID } from "./helpers";

describe("parseRef", () => {
  it.each([
    [CHANNEL_ID, { kind: "id", id: CHANNEL_ID }],
    ["@MrBeast", { kind: "page", url: "https://www.youtube.com/@MrBeast" }],
    ["https://www.youtube.com/@mkbhd", { kind: "page", url: "https://www.youtube.com/@mkbhd" }],
    ["youtube.com/@mkbhd/videos", { kind: "page", url: "https://www.youtube.com/@mkbhd" }],
    ["https://m.youtube.com/@mkbhd?si=abc", { kind: "page", url: "https://www.youtube.com/@mkbhd" }],
    [`https://www.youtube.com/channel/${CHANNEL_ID}/videos`, { kind: "id", id: CHANNEL_ID }],
    ["https://www.youtube.com/c/LinusTechTips", { kind: "page", url: "https://www.youtube.com/c/LinusTechTips" }],
    ["https://www.youtube.com/user/PewDiePie", { kind: "page", url: "https://www.youtube.com/user/PewDiePie" }],
    ["https://youtu.be/dQw4w9WgXcQ?si=x", { kind: "video", id: "dQw4w9WgXcQ" }],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", { kind: "video", id: "dQw4w9WgXcQ" }],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", { kind: "video", id: "dQw4w9WgXcQ" }],
    ["<https://youtube.com/@mkbhd>.", { kind: "page", url: "https://www.youtube.com/@mkbhd" }],
  ])("%s", (input, expected) => {
    expect(parseRef(input)).toEqual(expected);
  });

  it.each(["hello", "MrBeast", "https://example.com/@x", "https://www.youtube.com/", "https://www.youtube.com/feed/subscriptions", ""])(
    "rejects %s",
    (input) => expect(parseRef(input)).toBeNull(),
  );
});

describe("extractChannelId", () => {
  it("prefers the canonical link over other channel IDs on the page", () => {
    const html = `"channelId":"UCother0000000000000000a" <link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL_ID}">`;
    expect(extractChannelId(html)).toBe(CHANNEL_ID);
  });
  it("returns null when nothing is found", () => expect(extractChannelId("<html></html>")).toBeNull());
});

describe("parseFeed", () => {
  it("reads entries, titles with entities and dates", () => {
    const published = new Date("2026-12-01T10:00:00Z");
    const feed = parseFeed(atomFeed(CHANNEL_ID, "Tom &amp; Jerry", [{ id: "aaaaaaaaaaa", title: "Cats &amp; dogs &#39;24", published }]));
    expect(feed.channelTitle).toBe("Tom & Jerry");
    expect(feed.entries).toEqual([
      { videoId: "aaaaaaaaaaa", channelId: CHANNEL_ID, title: "Cats & dogs '24", published: published.getTime() / 1000 },
    ]);
  });
  it("ignores deleted-entry notices", () => {
    const xml = `<feed xmlns:at="http://purl.org/atompub/tombstones/1.0"><at:deleted-entry ref="yt:video:aaaaaaaaaaa" when="2026-12-01T10:00:00+00:00"/></feed>`;
    expect(parseFeed(xml).entries).toEqual([]);
  });
});
