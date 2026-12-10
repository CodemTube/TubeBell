import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCsv, parseSubscriptionsCsv, parseTakeoutFile } from "../src/takeout";
import { atomFeed, CHANNEL_ID, channelPage, OTHER_CHANNEL_ID, setup } from "./helpers";

const NOW = new Date("2026-12-07T08:00:00Z");
const enc = new TextEncoder();

/** A minimal zip writer (deflate or stored), like the one Google Takeout produces. */
function makeZip(files: { name: string; text: string; store?: boolean }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const raw = Buffer.from(f.text);
    const data = f.store ? raw : deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(f.store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(f.store ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const ID_A = "UCaaaaaaaaaaaaaaaaaaaaaa";
const ID_B = "UCbbbbbbbbbbbbbbbbbbbbbb";
const CSV = `Channel Id,Channel Url,Channel Title\r
${ID_A},http://www.youtube.com/channel/${ID_A},Alpha\r
${ID_B},http://www.youtube.com/channel/${ID_B},"Beta, ""the"" channel"\r
`;

describe("takeout parsing", () => {
  it("parses quoted CSV fields", () => {
    expect(parseCsv('a,"b,c","d ""e"""\n1,2,3')).toEqual([
      ["a", "b,c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });

  it("reads subscriptions.csv, whatever language the header is in", () => {
    expect(parseSubscriptionsCsv(CSV)).toEqual([
      { channelId: ID_A, title: "Alpha" },
      { channelId: ID_B, title: 'Beta, "the" channel' },
    ]);
    const russian = `﻿Идентификатор канала,URL канала,Название канала\n${ID_A},http://www.youtube.com/channel/${ID_A},Альфа\n${ID_A},x,dupe\n`;
    expect(parseSubscriptionsCsv(russian)).toEqual([{ channelId: ID_A, title: "Альфа" }]);
  });

  it("finds the subscriptions list inside a Takeout zip, even next to other CSVs", async () => {
    const zip = makeZip([
      { name: "Takeout/YouTube and YouTube Music/channels/channel.csv", text: `Channel ID,Title\n${OTHER_CHANNEL_ID},Me\n` },
      { name: "Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv", text: CSV },
      { name: "Takeout/archive_browser.html", text: "<html></html>", store: true },
    ]);
    expect((await parseTakeoutFile("takeout-2026.zip", zip))?.map((c) => c.channelId)).toEqual([ID_A, ID_B]);
  });

  it("falls back to the CSV with the most channels when file names are translated", async () => {
    const zip = makeZip([
      { name: "Takeout/YouTube/kanal/kanal.csv", text: `${OTHER_CHANNEL_ID},Me\n` },
      { name: "Takeout/YouTube/foo/foo.csv", text: CSV, store: true },
    ]);
    expect(await parseTakeoutFile("t.zip", zip)).toHaveLength(2);
  });

  it("rejects files that are not a zip or csv", async () => {
    expect(await parseTakeoutFile("photo.jpg", enc.encode("\xff\xd8"))).toBeNull();
    expect(await parseTakeoutFile("broken.zip", enc.encode("PK not really"))).toBeNull();
  });
});

describe("takeout import in the bot", () => {
  let h: ReturnType<typeof setup>;
  const lastText = () => h.net.sent("sendMessage").at(-1)?.body.text as string;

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

  it("imports a Takeout zip without any API key", async () => {
    await h.sendText(`https://www.youtube.com/channel/${CHANNEL_ID}`);
    const csv = CSV + `${CHANNEL_ID},http://www.youtube.com/channel/${CHANNEL_ID},Creator\n`;
    await h.sendDocument("takeout-20261207.zip", makeZip([{ name: "Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv", text: csv }]));
    expect(h.net.sent("getFile")).toHaveLength(1);
    expect(lastText()).toContain("Imported <b>2</b> channels (1 you already had)");
    expect(h.d1.rows("SELECT channel_id FROM subscriptions ORDER BY channel_id").map((r) => r.channel_id)).toEqual([ID_A, ID_B, CHANNEL_ID].sort());

    // the cron job then subscribes the new channels at the hub
    h.net.clear();
    await h.cron();
    expect(h.net.hub.map((p) => p.get("hub.topic"))).toEqual(expect.arrayContaining([expect.stringContaining(ID_A), expect.stringContaining(ID_B)]));
  });

  it("accepts the bare subscriptions.csv", async () => {
    await h.sendDocument("subscriptions.csv", enc.encode(CSV));
    expect(lastText()).toContain("Imported <b>2</b> channels");
  });

  it("explains wrong, empty and oversized files", async () => {
    await h.sendDocument("cat.jpg", enc.encode("x"));
    expect(lastText()).toContain("Send me the .zip from Google Takeout");
    expect(h.net.sent("getFile")).toHaveLength(0);

    await h.sendDocument("subscriptions.csv", enc.encode("Channel Id,Channel Url,Channel Title\n"));
    expect(lastText()).toContain("couldn't find a subscriptions list");

    await h.sendDocument("takeout.zip", new Uint8Array(3 * 1024 * 1024));
    expect(lastText()).toContain("too big");
  });

  it("ignores files in groups unless the caption says /import", async () => {
    await h.sendDocument("subscriptions.csv", enc.encode(CSV), -500, "supergroup");
    expect(h.net.sent("sendMessage")).toHaveLength(0);
    await h.sendDocument("subscriptions.csv", enc.encode(CSV), -500, "supergroup", "/import");
    expect(lastText()).toContain("Imported <b>2</b> channels");
  });

  it("/import without an API key explains the Takeout way", async () => {
    await h.sendText("/import");
    expect(lastText()).toContain("takeout.google.com");
    expect(lastText()).not.toContain("/import @YourName");
  });
});
