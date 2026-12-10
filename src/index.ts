import { health } from "./admin";
import { handleUpdate } from "./bot";
import { SUBREQUEST_BUDGET } from "./config";
import { runCron } from "./cron";
import { recordError, setMeta } from "./db";
import { tg, type TgUpdate } from "./telegram";
import { commands } from "./texts";
import type { Env } from "./types";
import { Net, safeEqual, setupKey, webhookSecret } from "./util";
import { handleNotification, handleVerification } from "./websub";

const WEBSUB_PATH = /^\/websub\/(UC[\w-]{22})$/;

/** Called once by the deploy workflow: remembers our public URL and connects the Telegram webhook. */
async function setup(env: Env, request: Request): Promise<Response> {
  const auth = request.headers.get("Authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${await setupKey(env)}`)) return new Response("forbidden", { status: 403 });

  const origin = new URL(request.url).origin;
  await setMeta(env.DB, "origin", origin);
  const net = new Net(SUBREQUEST_BUDGET);
  const webhook = await tg(env, net, "setWebhook", {
    url: `${origin}/telegram`,
    secret_token: await webhookSecret(env),
    allowed_updates: ["message", "channel_post", "callback_query", "my_chat_member"],
    max_connections: 20,
  });
  const cmdEn = await tg(env, net, "setMyCommands", { commands: commands.en });
  const cmdUz = await tg(env, net, "setMyCommands", { commands: commands.uz, language_code: "uz" });
  const ok = webhook.ok && cmdEn.ok && cmdUz.ok;
  return Response.json({ ok, origin, webhook, commands: [cmdEn.ok, cmdUz.ok] }, { status: ok ? 200 : 500 });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/telegram" && request.method === "POST") {
      const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
      if (!safeEqual(secret, await webhookSecret(env))) return new Response("forbidden", { status: 403 });
      const update = (await request.json()) as TgUpdate;
      try {
        await handleUpdate(env, new Net(SUBREQUEST_BUDGET), update);
      } catch (err) {
        await recordError(env.DB, "update", err); // still 200, so Telegram does not resend forever
      }
      return new Response("ok");
    }

    const websub = url.pathname.match(WEBSUB_PATH);
    if (websub) {
      if (request.method === "GET") return handleVerification(env, websub[1], url);
      if (request.method === "POST") return handleNotification(env, new Net(SUBREQUEST_BUDGET), websub[1], request, ctx);
    }

    if (url.pathname === "/setup" && request.method === "POST") return setup(env, request);

    if (url.pathname === "/health") {
      const status = await health(env);
      return Response.json(status, { status: status.ok ? 200 : 503 });
    }

    if (url.pathname === "/") {
      return new Response("TubeBell is running. Open https://t.me/TubeBellBot\nSource: https://github.com/CodemTube/tubebell\n");
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runCron(env, new Net(SUBREQUEST_BUDGET)));
  },
} satisfies ExportedHandler<Env>;
