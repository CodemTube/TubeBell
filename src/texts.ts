import { MAX_CHANNELS_PER_USER, REPO_URL } from "./config";
import type { Lang } from "./types";

const en = {
  welcome: `🔔 <b>Welcome to TubeBell!</b>

I'll message you the moment your favorite YouTube channels upload a new video.

<b>To start, just send me a channel</b> — a link or @handle:
<code>@MrBeast</code>
<code>https://www.youtube.com/@mkbhd</code>

A video link works too: I'll add the channel that posted it.

/list — your channels
/settings — Shorts and language
/help — how it works`,

  help: `🔔 <b>How TubeBell works</b>

• Send a channel link, @handle or any video link to start tracking that channel.
• When the channel uploads, YouTube tells me right away and I forward it to you with the thumbnail, usually within a minute.
• You can track up to ${MAX_CHANNELS_PER_USER} channels. Add me to a group to share alerts with your team.

/list — see and remove channels
/settings — turn Shorts alerts on or off, change language

TubeBell is free and open source: ${REPO_URL}`,

  askRef: "Send me a channel link or @handle 👇",
  unknown: "Send me a YouTube channel link or @handle to start tracking it. /help",
  added: (title: string) => `✅ Added <b>${title}</b>. You'll get an alert as soon as it uploads.`,
  already: (title: string) => `👌 You're already tracking <b>${title}</b>.`,
  notFound: (ref: string) => `❌ I couldn't find a YouTube channel for <code>${ref}</code>. Send a channel link, @handle or a video link.`,
  limit: `You've reached the limit of ${MAX_CHANNELS_PER_USER} channels. Remove one with /list first.`,
  tooMany: (max: number) => `I took the first ${max} channels from your message. Send the rest in another message.`,
  error: "⚠️ Something went wrong. Please try again in a minute.",

  listEmpty: "You're not tracking any channels yet.\n\nSend me a channel link or @handle to add one.",
  listHeader: (n: number) => `📺 <b>Your channels (${n}/${MAX_CHANNELS_PER_USER})</b>`,
  listFooter: "Tap a button to stop tracking a channel.",
  removed: (title: string) => `Removed ${title}`,

  settings: "⚙️ <b>Settings</b>",
  shortsOn: "Shorts alerts: ✅ On",
  shortsOff: "Shorts alerts: ❌ Off",
  language: "🌐 Language: English",

  newVideo: (channel: string) => `🔔 <b>${channel}</b> uploaded a new video`,
  newShort: (channel: string) => `🔔 <b>${channel}</b> posted a new Short`,
  watch: "▶️ Watch on YouTube",
};

type Texts = typeof en;

const uz: Texts = {
  welcome: `🔔 <b>TubeBell'ga xush kelibsiz!</b>

Sevimli YouTube kanallaringiz yangi video joylashi bilan sizga xabar yuboraman.

<b>Boshlash uchun menga kanal yuboring</b> — havola yoki @handle:
<code>@MrBeast</code>
<code>https://www.youtube.com/@mkbhd</code>

Video havolasi ham bo'ladi: uni joylagan kanalni qo'shaman.

/list — kanallaringiz
/settings — Shorts va til
/help — qanday ishlaydi`,

  help: `🔔 <b>TubeBell qanday ishlaydi</b>

• Kanalni kuzatish uchun kanal havolasi, @handle yoki istalgan video havolasini yuboring.
• Kanal video joylashi bilan YouTube menga darhol xabar beradi, men uni rasmi bilan sizga yuboraman, odatda bir daqiqa ichida.
• ${MAX_CHANNELS_PER_USER} tagacha kanal kuzatish mumkin. Xabarlarni jamoa bilan bo'lishish uchun meni guruhga qo'shing.

/list — kanallarni ko'rish va o'chirish
/settings — Shorts xabarlarini yoqish/o'chirish, tilni o'zgartirish

TubeBell bepul va ochiq kodli: ${REPO_URL}`,

  askRef: "Kanal havolasi yoki @handle yuboring 👇",
  unknown: "Kuzatishni boshlash uchun YouTube kanal havolasi yoki @handle yuboring. /help",
  added: (title) => `✅ <b>${title}</b> qo'shildi. Yangi video chiqishi bilan xabar olasiz.`,
  already: (title) => `👌 <b>${title}</b> allaqachon kuzatilmoqda.`,
  notFound: (ref) => `❌ <code>${ref}</code> bo'yicha YouTube kanal topilmadi. Kanal havolasi, @handle yoki video havolasini yuboring.`,
  limit: `${MAX_CHANNELS_PER_USER} ta kanal chegarasiga yetdingiz. Avval /list orqali bittasini o'chiring.`,
  tooMany: (max) => `Xabaringizdagi birinchi ${max} ta kanalni oldim. Qolganini boshqa xabarda yuboring.`,
  error: "⚠️ Nimadir xato ketdi. Bir daqiqadan keyin qayta urinib ko'ring.",

  listEmpty: "Hozircha hech qanday kanal kuzatilmayapti.\n\nQo'shish uchun kanal havolasi yoki @handle yuboring.",
  listHeader: (n) => `📺 <b>Kanallaringiz (${n}/${MAX_CHANNELS_PER_USER})</b>`,
  listFooter: "Kanalni kuzatishni to'xtatish uchun tugmani bosing.",
  removed: (title) => `${title} o'chirildi`,

  settings: "⚙️ <b>Sozlamalar</b>",
  shortsOn: "Shorts xabarlari: ✅ Yoqilgan",
  shortsOff: "Shorts xabarlari: ❌ O'chirilgan",
  language: "🌐 Til: O'zbekcha",

  newVideo: (channel) => `🔔 <b>${channel}</b> yangi video joyladi`,
  newShort: (channel) => `🔔 <b>${channel}</b> yangi Short joyladi`,
  watch: "▶️ YouTube'da ko'rish",
};

export const texts: Record<Lang, Texts> = { en, uz };

export const t = (lang: Lang): Texts => texts[lang] ?? en;

export function langFromCode(code?: string): Lang {
  return code?.toLowerCase().startsWith("uz") ? "uz" : "en";
}

export const commands: Record<Lang, { command: string; description: string }[]> = {
  en: [
    { command: "start", description: "Start the bot" },
    { command: "add", description: "Track a YouTube channel" },
    { command: "list", description: "Your channels" },
    { command: "settings", description: "Shorts and language" },
    { command: "help", description: "How it works" },
  ],
  uz: [
    { command: "start", description: "Botni ishga tushirish" },
    { command: "add", description: "YouTube kanalni kuzatish" },
    { command: "list", description: "Kanallaringiz" },
    { command: "settings", description: "Shorts va til" },
    { command: "help", description: "Qanday ishlaydi" },
  ],
};
