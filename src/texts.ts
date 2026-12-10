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
• Have a Telegram channel? Make me an admin there and I'll post your new YouTube videos automatically.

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

  takeoutHowTo: `📥 <b>Import your YouTube subscriptions</b>

Works even if your subscriptions are private:
1. Open <a href="https://takeout.google.com/">takeout.google.com</a> and press <b>Deselect all</b>
2. Tick <b>YouTube and YouTube Music</b>, press <b>All YouTube data included</b> and leave only <b>subscriptions</b>
3. Press <b>Next step → Create export</b> and download the .zip when Google emails you
4. Send that .zip to me here (the subscriptions.csv inside it works too)`,
  importByName: "Or, if your subscriptions are public, just send <code>/import @YourName</code>.",
  takeoutWrongFile: "📎 Send me the .zip from Google Takeout or the subscriptions.csv inside it. /import shows how to get it.",
  takeoutTooBig: "📦 That file is too big for me (max 2 MB). In Google Takeout export only YouTube → <b>subscriptions</b>: that file is tiny. /import shows how.",
  takeoutNotFound: "🤔 I couldn't find a subscriptions list in that file. Send the Google Takeout .zip with YouTube → <b>subscriptions</b>, or the subscriptions.csv inside it.",
  importInChannel: "📥 Import works in a private chat with me. In a channel, add YouTube channels with /add.",
  importPrivate: "🔒 That channel's subscriptions are private. On YouTube go to <b>Settings → Privacy</b>, turn off <b>Keep all my subscriptions private</b>, then try /import again.",
  importNone: "That channel has no public subscriptions to import.",
  importDone: (added: number, already: number) =>
    `✅ Imported <b>${added}</b> channel${added === 1 ? "" : "s"}${already ? ` (${already} you already had)` : ""}. Alerts for them start within about 15 minutes. See them with /list.`,
  importLimited: (skipped: number) => `⚠️ ${skipped} more didn't fit into your ${MAX_CHANNELS_PER_USER}-channel limit.`,

  notTracked: (ref: string) => `🤔 <code>${ref}</code> isn't in your list. See your channels with /list.`,
  adminsOnly: "Only this channel's admins can change that.",
  channelHelp: `🔔 <b>TubeBell is connected to this channel</b>

I post new videos from the YouTube channels you add. Post a command here: it and my answer disappear after a minute, so readers only see the videos.

<code>/add @CodemTube</code> — post this channel's new videos here
<code>/list</code> — channels I post from
<code>/remove @CodemTube</code> — stop posting a channel
<code>/keywords</code>, <code>/settings</code> — filters and Shorts`,
  channelConnected: (title: string) => `✅ I'm now an admin in <b>${title}</b>.

To post your new YouTube videos there automatically, post this in the channel:
<code>/add @YourYouTubeChannel</code>

Your command and my answer are removed after a minute, so your subscribers only see the videos.`,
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
• Telegram kanalingiz bormi? Meni u yerga admin qiling, yangi YouTube videolaringizni o'zim joylayman.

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

  takeoutHowTo: `📥 <b>YouTube obunalaringizni import qilish</b>

Obunalaringiz maxfiy bo'lsa ham ishlaydi:
1. <a href="https://takeout.google.com/">takeout.google.com</a> saytini oching va hamma belgilarni olib tashlang
2. Faqat <b>YouTube and YouTube Music</b> ni belgilang, uning ichidagi ma'lumotlar ro'yxatidan faqat <b>subscriptions</b> (obunalar) ni qoldiring
3. Eksportni yarating; Google email yuborgach, .zip faylni yuklab oling
4. O'sha .zip faylni shu yerga menga yuboring (ichidagi subscriptions.csv ham bo'ladi)`,
  importByName: "Yoki obunalaringiz ochiq bo'lsa, shunchaki <code>/import @SizningNomingiz</code> yuboring.",
  takeoutWrongFile: "📎 Google Takeout'dan olingan .zip faylni yoki uning ichidagi subscriptions.csv ni yuboring. Qanday olish: /import",
  takeoutTooBig: "📦 Fayl juda katta (ko'pi bilan 2 MB). Google Takeout'da faqat YouTube → <b>subscriptions</b> ni eksport qiling, u juda kichik bo'ladi. Qanday qilish: /import",
  takeoutNotFound: "🤔 Bu faylda obunalar ro'yxati topilmadi. YouTube → <b>subscriptions</b> bilan olingan Takeout .zip faylini yoki ichidagi subscriptions.csv ni yuboring.",
  importInChannel: "📥 Import men bilan shaxsiy chatda ishlaydi. Kanalda YouTube kanallarni /add bilan qo'shing.",
  importPrivate: "🔒 Bu kanalning obunalari maxfiy. YouTube'da <b>Sozlamalar → Maxfiylik</b> bo'limida <b>Barcha obunalarimni maxfiy saqlash</b> ni o'chiring va /import ni qayta yuboring.",
  importNone: "Bu kanalda import qilinadigan ochiq obunalar yo'q.",
  importDone: (added, already) =>
    `✅ <b>${added}</b> ta kanal import qilindi${already ? ` (${already} tasi oldin ham bor edi)` : ""}. Ulardan xabarlar taxminan 15 daqiqa ichida kela boshlaydi. Ro'yxat: /list`,
  importLimited: (skipped) => `⚠️ Yana ${skipped} ta kanal ${MAX_CHANNELS_PER_USER} ta chegaraga sig'madi.`,

  notTracked: (ref) => `🤔 <code>${ref}</code> ro'yxatingizda yo'q. Kanallaringiz: /list`,
  adminsOnly: "Buni faqat kanal adminlari o'zgartira oladi.",
  channelHelp: `🔔 <b>TubeBell bu kanalga ulandi</b>

Siz qo'shgan YouTube kanallarning yangi videolarini shu yerga joylayman. Buyruqni kanalga yozing: u va mening javobim bir daqiqadan keyin o'chadi, obunachilar faqat videolarni ko'radi.

<code>/add @CodemTube</code> — shu kanalning yangi videolarini bu yerga joylash
<code>/list</code> — qaysi kanallardan joylayapman
<code>/remove @CodemTube</code> — kanalni to'xtatish
<code>/keywords</code>, <code>/settings</code> — filtrlar va Shorts`,
  channelConnected: (title) => `✅ Endi <b>${title}</b> kanalida adminman.

Yangi YouTube videolaringiz u yerga avtomatik chiqishi uchun kanalga shuni yozing:
<code>/add @SizningYouTubeKanalingiz</code>

Buyrug'ingiz va mening javobim bir daqiqadan keyin o'chiriladi, obunachilaringiz faqat videolarni ko'radi.`,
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
    { command: "remove", description: "Stop tracking a channel" },
    { command: "keywords", description: "Only videos about certain topics" },
    { command: "settings", description: "Shorts and language" },
    { command: "help", description: "How it works" },
  ],
  uz: [
    { command: "start", description: "Botni ishga tushirish" },
    { command: "add", description: "YouTube kanalni kuzatish" },
    { command: "import", description: "YouTube obunalarini import qilish" },
    { command: "list", description: "Kanallaringiz" },
    { command: "remove", description: "Kanalni kuzatishni to'xtatish" },
    { command: "keywords", description: "Faqat kerakli mavzudagi videolar" },
    { command: "settings", description: "Shorts va til" },
    { command: "help", description: "Qanday ishlaydi" },
  ],
};
