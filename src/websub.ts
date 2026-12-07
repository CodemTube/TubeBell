/**
 * YouTube push notifications via WebSub (PubSubHubbub).
 * The hub calls GET /websub/<channelId> to confirm a (un)subscription and POST /websub/<channelId> with new videos.
 */
import { drainOutbox, handleVideo } from "./alerts";
import { HUB_URL, LEASE_SECONDS } from "./config";
import { getChannel, getMeta, hasSubscribers, recordError } from "./db";
import type { Env } from "./types";
import { BudgetError, hmacSha1Hex, now, safeEqual, websubSecret, type Net } from "./util";
import { parseFeed } from "./youtube";

export const topicUrl = (channelId: string) => `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;

/** Ask the hub to start (or stop) pushing a channel's uploads to us. Returns true if the hub accepted. */
export async function requestSubscription(env: Env, net: Net, channelId: string, mode: "subscribe" | "unsubscribe"): Promise<boolean> {
  const origin = await getMeta(env.DB, "origin");
  if (!origin) return false; // /setup has not run yet; the cron job will retry
  const form = new URLSearchParams({
    "hub.callback": `${origin}/websub/${channelId}`,
    "hub.topic": topicUrl(channelId),
    "hub.verify": "async",
    "hub.mode": mode,
    "hub.lease_seconds": String(LEASE_SECONDS),
  });
  if (mode === "subscribe") {
    form.set("hub.secret", await websubSecret(env));
    await env.DB.prepare("UPDATE channels SET subscribe_requested = ? WHERE channel_id = ?").bind(now(), channelId).run();
  }
  const res = await net.fetch(HUB_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (res.status !== 202 && res.status !== 204) {
    console.warn("hub refused", mode, channelId, res.status, await res.text());
    return false;
  }
  return true;
}

/** GET from the hub: confirm only subscriptions we actually want. */
export async function handleVerification(env: Env, channelId: string, url: URL): Promise<Response> {
  const mode = url.searchParams.get("hub.mode");
  const topic = url.searchParams.get("hub.topic");
  const challenge = url.searchParams.get("hub.challenge");
  if (!challenge || topic !== topicUrl(channelId)) return new Response("not found", { status: 404 });

  const wanted = (await getChannel(env.DB, channelId)) !== null && (await hasSubscribers(env.DB, channelId));

  if (mode === "subscribe" && wanted) {
    const lease = Number(url.searchParams.get("hub.lease_seconds")) || LEASE_SECONDS;
    await env.DB.prepare("UPDATE channels SET lease_expires = ? WHERE channel_id = ?").bind(now() + lease, channelId).run();
    return new Response(challenge);
  }
  if (mode === "unsubscribe" && !wanted) return new Response(challenge);
  return new Response("not found", { status: 404 });
}

/** POST from the hub: a channel published or updated a video. */
export async function handleNotification(
  env: Env,
  net: Net,
  channelId: string,
  request: Request,
  ctx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const body = await request.arrayBuffer();
  const signature = request.headers.get("X-Hub-Signature") ?? "";
  const expected = "sha1=" + (await hmacSha1Hex(await websubSecret(env), body));
  // Per the spec, a bad signature is acknowledged but ignored.
  if (!safeEqual(signature.toLowerCase(), expected)) return new Response("ok");

  const feed = parseFeed(new TextDecoder().decode(body));
  const entries = feed.entries.filter((e) => e.channelId === channelId);
  if (entries.length === 0) return new Response("ok"); // e.g. a deleted-video notice

  ctx.waitUntil(
    (async () => {
      try {
        let queued = false;
        for (const entry of entries) queued = (await handleVideo(env, net, entry)) === "queued" || queued;
        if (queued) await drainOutbox(env, net);
      } catch (err) {
        if (!(err instanceof BudgetError)) await recordError(env.DB, "websub", err);
      }
    })(),
  );
  return new Response("ok");
}
