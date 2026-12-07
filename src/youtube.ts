/**
 * Talking to YouTube without an API key: public channel pages, oEmbed, the RSS feed and the Shorts URL.
 */
import type { Feed, FeedEntry } from "./types";
import { decodeXml, type Net } from "./util";

const CHANNEL_ID_RE = /^UC[\w-]{22}$/;
const VIDEO_ID = "[\\w-]{11}";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.8",
  Cookie: "CONSENT=YES+1; SOCS=CAI", // skip the EU consent page
};

export const feedUrl = (channelId: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
export const channelUrl = (channelId: string) => `https://www.youtube.com/channel/${channelId}`;
export const videoUrl = (videoId: string, short: boolean) =>
  short ? `https://youtube.com/shorts/${videoId}` : `https://youtu.be/${videoId}`;
export const listenUrl = (videoId: string) => `https://music.youtube.com/watch?v=${videoId}`;
export const thumbnailUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

export type ChannelRef =
  | { kind: "id"; id: string }
  | { kind: "page"; url: string }
  | { kind: "video"; id: string };

/** Understand whatever the user sent: @handle, channel/video URL or a UC… channel ID. */
export function parseRef(input: string): ChannelRef | null {
  const ref = input.trim().replace(/^<|[>.,;!)]+$/g, "");
  if (!ref) return null;
  if (CHANNEL_ID_RE.test(ref)) return { kind: "id", id: ref };
  if (/^@[^\s/?#@]{1,100}$/u.test(ref)) return { kind: "page", url: `https://www.youtube.com/${encodeURI(ref)}` };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(ref) ? ref : `https://${ref}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");

  if (host === "youtu.be") {
    const m = url.pathname.match(new RegExp(`^/(${VIDEO_ID})`));
    return m ? { kind: "video", id: m[1] } : null;
  }
  if (host !== "youtube.com") return null;

  const v = url.searchParams.get("v");
  if (url.pathname === "/watch" && v && new RegExp(`^${VIDEO_ID}$`).test(v)) return { kind: "video", id: v };

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const [first, second] = parts;

  if ((first === "shorts" || first === "live" || first === "embed") && second && new RegExp(`^${VIDEO_ID}$`).test(second)) {
    return { kind: "video", id: second };
  }
  if (first === "channel" && second && CHANNEL_ID_RE.test(second)) return { kind: "id", id: second };
  if ((first === "c" || first === "user") && second) return { kind: "page", url: `https://www.youtube.com/${first}/${second}` };
  if (first.startsWith("@") || decodeURIComponent(first).startsWith("@")) {
    return { kind: "page", url: `https://www.youtube.com/${first}` };
  }
  const reserved = ["watch", "feed", "results", "playlist", "shorts", "live", "embed", "channel", "c", "user", "redirect"];
  if (parts.length === 1 && !reserved.includes(first)) return { kind: "page", url: `https://www.youtube.com/${first}` };
  return null;
}

const ID_IN_PAGE = [
  /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
  /"externalId":"(UC[\w-]{22})"/,
  /"channelId":"(UC[\w-]{22})"/,
];

export function extractChannelId(html: string): string | null {
  for (const re of ID_IN_PAGE) {
    const m = html.match(re);
    if (m) return m[1];
  }
  return null;
}

async function channelIdFromPage(net: Net, url: string): Promise<string | null> {
  const res = await net.fetch(url, { headers: HEADERS });
  if (!res.ok) return null;
  return extractChannelId(await res.text());
}

/** Turn a reference into a channel ID. Returns null when it does not lead to a channel. */
export async function resolveChannelId(net: Net, ref: ChannelRef): Promise<string | null> {
  if (ref.kind === "id") return ref.id;
  if (ref.kind === "page") return channelIdFromPage(net, ref.url);

  const oembed = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ref.id}`)}`;
  const res = await net.fetch(oembed, { headers: HEADERS });
  if (!res.ok) return null;
  const data = (await res.json()) as { author_url?: string };
  if (!data.author_url) return null;
  const authorRef = parseRef(data.author_url);
  if (!authorRef || authorRef.kind === "video") return null;
  return resolveChannelId(net, authorRef);
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1].trim()) : null;
}

/** Parse a channel RSS feed or a WebSub push notification (both are Atom). */
export function parseFeed(xml: string): Feed {
  const entries: FeedEntry[] = [];
  const blocks = xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) ?? [];
  for (const block of blocks) {
    const videoId = tag(block, "yt:videoId");
    const channelId = tag(block, "yt:channelId");
    const published = Date.parse(tag(block, "published") ?? "");
    if (!videoId || !channelId || Number.isNaN(published)) continue;
    entries.push({ videoId, channelId, title: tag(block, "title") ?? "", published: Math.floor(published / 1000) });
  }
  const head = xml.split(/<entry[\s>]/)[0];
  const authorBlock = head.match(/<author>([\s\S]*?)<\/author>/);
  const channelTitle = (authorBlock && tag(authorBlock[1], "name")) || tag(head, "title") || "";
  return { channelTitle, entries };
}

/** Read a channel's RSS feed. Returns null when the channel does not exist. */
export async function fetchFeed(net: Net, channelId: string): Promise<Feed | null> {
  const res = await net.fetch(feedUrl(channelId), { headers: HEADERS });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`RSS ${channelId}: HTTP ${res.status}`);
  return parseFeed(await res.text());
}

/** Best-effort Shorts check: /shorts/<id> answers 200 for a Short and redirects for a normal video. */
export async function isShort(net: Net, videoId: string): Promise<boolean> {
  const res = await net.fetch(`https://www.youtube.com/shorts/${videoId}`, {
    method: "HEAD",
    headers: HEADERS,
    redirect: "manual",
  });
  return res.status === 200;
}

export type SubscriptionsResult =
  | { ok: true; channels: { channelId: string; title: string }[]; total: number }
  | { ok: false; reason: "private" | "notFound" | "error" };

/**
 * Public subscriptions of a channel via the YouTube Data API (1 quota unit per page of 50).
 * Only works when the channel owner has made their subscriptions public.
 */
export async function fetchSubscriptions(net: Net, apiKey: string, channelId: string, max: number): Promise<SubscriptionsResult> {
  const channels: { channelId: string; title: string }[] = [];
  let pageToken = "";
  let total = 0;
  for (let page = 0; page < 4 && channels.length < max; page++) {
    const url = new URL("https://www.googleapis.com/youtube/v3/subscriptions");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("channelId", channelId);
    url.searchParams.set("maxResults", "50");
    url.searchParams.set("order", "relevance");
    url.searchParams.set("key", apiKey);
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await net.fetch(url.toString());
    const data = (await res.json().catch(() => ({}))) as {
      items?: { snippet?: { title?: string; resourceId?: { channelId?: string } } }[];
      nextPageToken?: string;
      pageInfo?: { totalResults?: number };
      error?: { errors?: { reason?: string }[] };
    };
    if (!res.ok) {
      const reason = data.error?.errors?.[0]?.reason ?? "";
      if (reason === "subscriptionForbidden") return { ok: false, reason: "private" };
      if (res.status === 404 || reason === "subscriberNotFound") return { ok: false, reason: "notFound" };
      console.warn("subscriptions API", res.status, reason);
      return { ok: false, reason: "error" };
    }
    total = data.pageInfo?.totalResults ?? total;
    for (const item of data.items ?? []) {
      const id = item.snippet?.resourceId?.channelId;
      if (id && CHANNEL_ID_RE.test(id)) channels.push({ channelId: id, title: item.snippet?.title || id });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return { ok: true, channels: channels.slice(0, max), total: Math.max(total, channels.length) };
}
