import { MAX_CHANNELS_PER_USER, MAX_KEYWORDS, REPO_URL } from "./config";
import type { Lang } from "./types";

const en = {
  welcome: `🔔 <b>Welcome to TubeBell!</b>

I'll message you the moment your favorite YouTube channels upload a new video.

<b>To start, just send me a channel</b> — its link or its name with @:
<code>@CodemTube</code>
<code>https://www.youtube.com/@CodemTube</code>

A video link works too: I'll add the channel that posted it.

/import — add all your YouTube subscriptions at once
/list — your channels
/keywords — only get videos about certain topics
/settings — Shorts and language
/help — how it works`,

  help: `🔔 <b>How TubeBell works</b>

• Send a channel link, its @name (like <code>@CodemTube</code>) or any video link to start tracking that channel.
• When the channel uploads, YouTube tells me right away and I forward it to you with the thumbnail, usually within a minute.
• Under each alert: 🎧 listen on YouTube Music, ⏰ get a reminder later, 🔕 mute the channel.
• You can track up to ${MAX_CHANNELS_PER_USER} channels. Add me to a group to share alerts with your team.

/import — add all your YouTube subscriptions at once
/list — see and remove channels
/keywords — only get videos whose title has certain words
/settings — turn Shorts alerts on or off, change language

TubeBell is free and open source: ${REPO_URL}`,

  askRef: "Send me a channel link or its @name, like @CodemTube 👇",
  unknown: "Send me a YouTube channel link or its @name (like @CodemTube) to start tracking it. /help",
  added: (title: string) => `✅ Added <b>${title}</b>. You'll get an alert as soon as it uploads.`,
  already: (title: string) => `👌 You're already tracking <b>${title}</b>.`,
  notFound: (ref: string) => `❌ I couldn't find a YouTube channel for <code>${ref}</code>. Send a channel link, its @name or a video link.`,
  limit: `You've reached the limit of ${MAX_CHANNELS_PER_USER} channels. Remove one with /list first.`,
  tooMany: (max: number) => `I took the first ${max} channels from your message. Send the rest in another message.`,
  error: "⚠️ Something went wrong. Please try again in a minute.",

  listEmpty: "You're not tracking any channels yet.\n\nSend me a channel link or its @name (like @CodemTube) to add one.",
  listHeader: (n: number) => `📺 <b>Your channels (${n}/${MAX_CHANNELS_PER_USER})</b>`,
  listFooter: "Tap a button to stop tracking a channel.",
  removed: (title: string) => `Removed ${title}`,

  settings: "⚙️ <b>Settings</b>",
  settingsKeywords: (list: string | null) =>
    list ? `🔎 Keyword filter: <b>${list}</b>\nChange it with /keywords` : "🔎 Keyword filter: off (you get every video)\nSet one with /keywords",
  shortsOn: "Shorts alerts: ✅ On",
  shortsOff: "Shorts alerts: ❌ Off",
  language: "🌐 Language: English",

  newVideo: (channel: string) => `🔔 <b>${channel}</b> uploaded a new video`,
  newShort: (channel: string) => `🔔 <b>${channel}</b> posted a new Short`,
  reminderHead: (channel: string) => `⏰ <b>Reminder</b> · ${channel}`,
  watch: "▶️ Watch",
  listen: "🎧 Listen",
  later: "⏰ Remind me later",
  mute: "🔕 Mute channel",
  unmute: "🔔 Undo mute",
  in1h: "In 1 hour",
  in3h: "In 3 hours",
  tomorrow: "Tomorrow",
  back: "← Back",
  reminderSet: (label: string) => `⏰ I'll remind you ${label.toLowerCase()}`,
  muted: (title: string) => `🔕 No more alerts from ${title}`,
  unmuted: (title: string) => `🔔 Alerts from ${title} are back on`,
  videoGone: "This video is too old for that now.",

  keywordsNone: `🔎 <b>Keyword filter is off</b>: you get every new video.

To only get videos whose title contains certain words, send them after the command:
<code>/keywords python, tutorial</code>

Up to ${MAX_KEYWORDS} words, separated by commas.`,
  keywordsShow: (list: string) => `🔎 <b>Keyword filter:</b> ${list}

You only get videos whose title contains one of these.
Change: <code>/keywords word1, word2</code>
Turn off: <code>/keywords off</code>`,
  keywordsSet: (list: string) => `✅ Keyword filter on: <b>${list}</b>\nTurn it off with <code>/keywords off</code>.`,
  keywordsCleared: "✅ Keyword filter is off. You'll get every new video.",

  importUsage: `📥 <b>Import your YouTube subscriptions</b>

Send /import with your own channel, for example:
<code>/import @YourName</code>

Your subscriptions must be public: on YouTube go to <b>Settings → Privacy</b> and turn off <b>Keep all my subscriptions private</b>. You can turn it back on after the import.`,
  importUnavailable: "📥 Import isn't available yet. Add channels one by one for now.",
  importPrivate: "🔒 That channel's subscriptions are private. On YouTube go to <b>Settings → Privacy</b>, turn off <b>Keep all my subscriptions private</b>, then try /import again.",
  importNone: "That channel has no public subscriptions to import.",
  importDone: (added: number, already: number) =>
    `✅ Imported <b>${added}</b> channel${added === 1 ? "" : "s"}${already ? ` (${already} you already had)` : ""}. Alerts for them start within about 15 minutes. See them with /list.`,
  importLimited: (skipped: number) => `⚠️ ${skipped} more didn't fit into your ${MAX_CHANNELS_PER_USER}-channel limit.`,
};

type Texts = typeof en;

const uz: Texts = {
  welcome: `🔔 <b>TubeBell'ga xush kelibsiz!</b>

Sevimli YouTube kanallaringiz yangi video joylashi bilan sizga xabar yuboraman.

<b>Boshlash uchun menga kanal yuboring</b> — havolasini yoki @ bilan nomini:
<code>@CodemTube</code>
<code>https://www.youtube.com/@CodemTube</code>

Video havolasi ham bo'ladi: uni joylagan kanalni qo'shaman.

/import — YouTube obunalaringizni birdaniga qo'shish
/list — kanallaringiz
/keywords — faqat kerakli mavzudagi videolar
/settings — Shorts va til
/help — qanday ishlaydi`,

  help: `🔔 <b>TubeBell qanday ishlaydi</b>

• Kanalni kuzatish uchun kanal havolasini, @ bilan nomini (masalan <code>@CodemTube</code>) yoki istalgan video havolasini yuboring.
• Kanal video joylashi bilan YouTube menga darhol xabar beradi, men uni rasmi bilan sizga yuboraman, odatda bir daqiqa ichida.
• Har bir xabar ostida: 🎧 YouTube Music'da tinglash, ⏰ keyinroq eslatish, 🔕 kanalni o'chirish.
• ${MAX_CHANNELS_PER_USER} tagacha kanal kuzatish mumkin. Xabarlarni jamoa bilan bo'lishish uchun meni guruhga qo'shing.

/import — YouTube obunalaringizni birdaniga qo'shish
/list — kanallarni ko'rish va o'chirish
/keywords — faqat nomida kerakli so'z bor videolar
/settings — Shorts xabarlarini yoqish/o'chirish, tilni o'zgartirish

TubeBell bepul va ochiq kodli: ${REPO_URL}`,

  askRef: "Kanal havolasini yoki nomini yuboring, masalan @CodemTube 👇",
  unknown: "Kuzatishni boshlash uchun YouTube kanal havolasini yoki nomini yuboring (masalan @CodemTube). /help",
  added: (title) => `✅ <b>${title}</b> qo'shildi. Yangi video chiqishi bilan xabar olasiz.`,
  already: (title) => `👌 <b>${title}</b> allaqachon kuzatilmoqda.`,
  notFound: (ref) => `❌ <code>${ref}</code> bo'yicha YouTube kanal topilmadi. Kanal havolasini, @ bilan nomini yoki video havolasini yuboring.`,
  limit: `${MAX_CHANNELS_PER_USER} ta kanal chegarasiga yetdingiz. Avval /list orqali bittasini o'chiring.`,
  tooMany: (max) => `Xabaringizdagi birinchi ${max} ta kanalni oldim. Qolganini boshqa xabarda yuboring.`,
  error: "⚠️ Nimadir xato ketdi. Bir daqiqadan keyin qayta urinib ko'ring.",

  listEmpty: "Hozircha hech qanday kanal kuzatilmayapti.\n\nQo'shish uchun kanal havolasini yoki nomini yuboring (masalan @CodemTube).",
  listHeader: (n) => `📺 <b>Kanallaringiz (${n}/${MAX_CHANNELS_PER_USER})</b>`,
  listFooter: "Kanalni kuzatishni to'xtatish uchun tugmani bosing.",
  removed: (title) => `${title} o'chirildi`,

  settings: "⚙️ <b>Sozlamalar</b>",
  settingsKeywords: (list) =>
    list ? `🔎 Kalit so'z filtri: <b>${list}</b>\nO'zgartirish: /keywords` : "🔎 Kalit so'z filtri: o'chirilgan (hamma videolar keladi)\nYoqish: /keywords",
  shortsOn: "Shorts xabarlari: ✅ Yoqilgan",
  shortsOff: "Shorts xabarlari: ❌ O'chirilgan",
  language: "🌐 Til: O'zbekcha",

  newVideo: (channel) => `🔔 <b>${channel}</b> yangi video joyladi`,
  newShort: (channel) => `🔔 <b>${channel}</b> yangi Short joyladi`,
  reminderHead: (channel) => `⏰ <b>Eslatma</b> · ${channel}`,
  watch: "▶️ Ko'rish",
  listen: "🎧 Tinglash",
  later: "⏰ Keyinroq eslatish",
  mute: "🔕 Kanalni o'chirish",
  unmute: "🔔 Qaytarish",
  in1h: "1 soatdan keyin",
  in3h: "3 soatdan keyin",
  tomorrow: "Ertaga",
  back: "← Orqaga",
  reminderSet: (label) => `⏰ ${label} eslataman`,
  muted: (title) => `🔕 ${title} kanalidan xabarlar o'chirildi`,
  unmuted: (title) => `🔔 ${title} kanalidan xabarlar qayta yoqildi`,
  videoGone: "Bu video uchun endi bu imkoniyat yo'q.",

  keywordsNone: `🔎 <b>Kalit so'z filtri o'chirilgan</b>: hamma yangi videolar keladi.

Faqat nomida kerakli so'zlar bor videolarni olish uchun so'zlarni buyruqdan keyin yozing:
<code>/keywords python, tutorial</code>

${MAX_KEYWORDS} tagacha so'z, vergul bilan ajrating.`,
  keywordsShow: (list) => `🔎 <b>Kalit so'z filtri:</b> ${list}

Faqat nomida shu so'zlardan biri bor videolar keladi.
O'zgartirish: <code>/keywords so'z1, so'z2</code>
O'chirish: <code>/keywords off</code>`,
  keywordsSet: (list) => `✅ Kalit so'z filtri yoqildi: <b>${list}</b>\nO'chirish: <code>/keywords off</code>`,
  keywordsCleared: "✅ Kalit so'z filtri o'chirildi. Hamma yangi videolar keladi.",

  importUsage: `📥 <b>YouTube obunalaringizni import qilish</b>

/import buyrug'ini o'z kanalingiz bilan yuboring, masalan:
<code>/import @SizningNomingiz</code>

Obunalaringiz ochiq bo'lishi kerak: YouTube'da <b>Sozlamalar → Maxfiylik</b> bo'limida <b>Barcha obunalarimni maxfiy saqlash</b> ni o'chiring. Importdan keyin qayta yoqishingiz mumkin.`,
  importUnavailable: "📥 Import hozircha ishlamayapti. Hozircha kanallarni bittalab qo'shing.",
  importPrivate: "🔒 Bu kanalning obunalari maxfiy. YouTube'da <b>Sozlamalar → Maxfiylik</b> bo'limida <b>Barcha obunalarimni maxfiy saqlash</b> ni o'chiring va /import ni qayta yuboring.",
  importNone: "Bu kanalda import qilinadigan ochiq obunalar yo'q.",
  importDone: (added, already) =>
    `✅ <b>${added}</b> ta kanal import qilindi${already ? ` (${already} tasi oldin ham bor edi)` : ""}. Ulardan xabarlar taxminan 15 daqiqa ichida kela boshlaydi. Ro'yxat: /list`,
  importLimited: (skipped) => `⚠️ Yana ${skipped} ta kanal ${MAX_CHANNELS_PER_USER} ta chegaraga sig'madi.`,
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
    { command: "import", description: "Import your YouTube subscriptions" },
    { command: "list", description: "Your channels" },
    { command: "keywords", description: "Only videos about certain topics" },
    { command: "settings", description: "Shorts and language" },
    { command: "help", description: "How it works" },
  ],
  uz: [
    { command: "start", description: "Botni ishga tushirish" },
    { command: "add", description: "YouTube kanalni kuzatish" },
    { command: "import", description: "YouTube obunalarini import qilish" },
    { command: "list", description: "Kanallaringiz" },
    { command: "keywords", description: "Faqat kerakli mavzudagi videolar" },
    { command: "settings", description: "Shorts va til" },
    { command: "help", description: "Qanday ishlaydi" },
  ],
};
