import type { Env } from "./types";

export const now = (): number => Math.floor(Date.now() / 1000);

/** Raised when an invocation has used up its outgoing-request allowance. */
export class BudgetError extends Error {
  constructor() {
    super("subrequest budget exhausted");
  }
}

/** fetch() with a counter, so one invocation never goes over the platform's subrequest limit. */
export class Net {
  used = 0;
  constructor(readonly limit: number) {}

  get left(): number {
    return this.limit - this.used;
  }

  fetch(input: string | Request, init?: RequestInit): Promise<Response> {
    if (this.used >= this.limit) throw new BudgetError();
    this.used++;
    return fetch(input, init);
  }
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

export async function hmacSha1Hex(secret: string, body: ArrayBuffer | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  return toHex(await crypto.subtle.sign("HMAC", key, body));
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Every secret the bot needs is derived from the bot token, so the only secret to configure is the token.
 * The deploy workflow derives the setup key the same way (sha256 of "setup:" + token).
 */
export const webhookSecret = (env: Env) => sha256Hex("webhook:" + env.TELEGRAM_BOT_TOKEN);
export const websubSecret = (env: Env) => sha256Hex("websub:" + env.TELEGRAM_BOT_TOKEN);
export const setupKey = (env: Env) => sha256Hex("setup:" + env.TELEGRAM_BOT_TOKEN);
