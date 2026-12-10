/**
 * Google Takeout import: read the YouTube subscriptions list from a Takeout .zip or its subscriptions.csv.
 * Works for private subscriptions too and needs no YouTube API key.
 */

const CHANNEL_ID_RE = /^UC[\w-]{22}$/;
const CHANNEL_ID_IN_TEXT = /UC[\w-]{22}/;

/** Biggest file we unpack: a subscriptions-only export is a few KB. */
export const MAX_TAKEOUT_BYTES = 2 * 1024 * 1024;

export interface ImportedChannel {
  channelId: string;
  title: string;
}

/** Split CSV text into rows of fields (RFC 4180: quoted fields may hold commas, quotes and newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Takeout's subscriptions.csv: "Channel Id,Channel Url,Channel Title" (headers are translated
 * into the account's language, so rows are recognised by their channel ID, not by the header).
 */
export function parseSubscriptionsCsv(text: string): ImportedChannel[] {
  const seen = new Map<string, string>();
  for (const fields of parseCsv(text)) {
    const cells = fields.map((f) => f.trim());
    let channelId = cells.find((c) => CHANNEL_ID_RE.test(c));
    if (!channelId) {
      const inUrl = cells.map((c) => c.match(/\/channel\/(UC[\w-]{22})/)).find(Boolean);
      channelId = inUrl?.[1];
    }
    if (!channelId || seen.has(channelId)) continue;
    const title = cells.find((c) => c && !CHANNEL_ID_IN_TEXT.test(c) && !/^https?:\/\//i.test(c)) ?? channelId;
    seen.set(channelId, title.slice(0, 200));
  }
  return [...seen].map(([channelId, title]) => ({ channelId, title }));
}

// --- zip ---

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function listZip(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory record: at the end, before an optional comment of up to 64 KB.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) return null;
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    entries.push({
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      localOffset: view.getUint32(p + 42, true),
      name: decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string | null> {
  if (entry.size > MAX_TAKEOUT_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const p = entry.localOffset;
  if (p + 30 > bytes.length || view.getUint32(p, true) !== 0x04034b50) return null;
  const start = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) return null;
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}

const SUBSCRIPTIONS_NAME = /subscri|obuna|подпис|abonn|suscrip|inscri|abone/i;

/**
 * Find the subscriptions list inside a Takeout zip. File names are translated too, so every CSV is a
 * candidate: a name that looks like "subscriptions" wins, otherwise the CSV with the most channels.
 */
export async function subscriptionsFromZip(bytes: Uint8Array): Promise<ImportedChannel[] | null> {
  const entries = listZip(bytes);
  if (!entries) return null;
  const csvs = entries.filter((e) => /\.csv$/i.test(e.name));
  csvs.sort((a, b) => Number(SUBSCRIPTIONS_NAME.test(b.name)) - Number(SUBSCRIPTIONS_NAME.test(a.name)));
  let best: ImportedChannel[] = [];
  for (const entry of csvs.slice(0, 10)) {
    const text = await readZipEntry(bytes, entry);
    if (!text) continue;
    const channels = parseSubscriptionsCsv(text);
    if (channels.length && SUBSCRIPTIONS_NAME.test(entry.name)) return channels;
    if (channels.length > best.length) best = channels;
  }
  return best;
}

/** Read an uploaded file: a Takeout .zip or the subscriptions .csv itself. */
export async function parseTakeoutFile(name: string, bytes: Uint8Array): Promise<ImportedChannel[] | null> {
  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) return subscriptionsFromZip(bytes);
  if (/\.(csv|txt)$/i.test(name) || !/\.\w+$/.test(name)) return parseSubscriptionsCsv(new TextDecoder().decode(bytes));
  return null;
}
