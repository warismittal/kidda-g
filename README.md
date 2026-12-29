<p align="center"><img src="public/img/logo.svg" height="72" alt="Kidda-G" /></p>

# Kidda-G: swipe, match, say kidda 👋

Kidda-G combines swipe matching with a full real-time messenger. You swipe to match. A match opens a private chat. From there you can text, send voice notes and photos, react, reply, make voice or video calls, and create group chats with your matches. It also has 24-hour **Status** updates, a **Reels** feed, **Communities**, **Contacts** (log in and add people by phone, username or email), and **Kidda AI**, a built-in chatbot coach.

**Stack:** Node.js · Express · Socket.io · SQLite (better-sqlite3) · WebRTC · vanilla JS (ES modules). The frontend needs no build step.

## ▶️ Run it (one command)

```bash
cd ~/Downloads/kidda-g
./run.sh            # or double-click start.command in Finder, or: npm run go
```

It installs what's missing, creates `.env`, picks a free port and opens the browser.
Log in as `aarav@kiddag.dev` / `kidda123`; for a second user use an Incognito window with `diya@kiddag.dev` / `kidda123`.
`./run.sh --fresh` resets local chats back to the demo data (old data is moved to `.old-data/`).
For real AI answers, put a Gemini key or the Ollama settings into `.env` (see `.env.example`).

## Deploy:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/warismittal/kidda-g)

Push this folder to GitHub, then click the button. Full steps, free-plan limits and other hosts are in **[DEPLOY.md](DEPLOY.md)**.

## Quick Start

```bash
npm install
npm run seed     # demo users, chats, groups, statuses, reels, communities
npm start        # → http://localhost:3000

# optional: turn on the real AI (otherwise Kidda AI runs offline)
ANTHROPIC_API_KEY=sk-ant-... npm start
```
Run `npm run seed` while the server is **stopped** (or restart the server afterwards).

Log in with a demo account (password `kidda123`): `aarav@kiddag.dev`, `diya@kiddag.dev`, `kabir@kiddag.dev`, `meera@kiddag.dev`.
You can also log in with a username (`@aarav`) or a phone number (`+91 98765 00000`; Diya is `…01`, Kabir `…02`, Meera `…03`).
To see the real-time features, open a **second browser or an incognito window** as another user. Aarav and Diya are already matched and share a group.

## Features

**Dating**
- Sign up with age (18+), gender and who you want to see. You can also log in to an existing account. Auth uses JWT and bcrypt.
- Swipe deck with drag gestures and LIKE / NOPE / SUPER stamps. You can also use the buttons or the ← → ↑ keys.
- A mutual like opens an "It's a match!" screen, creates a chat, and notifies both people live.
- Super likes put you at the top of the other person's deck and notify them.
- Shared interests are highlighted on each card.
- Profile editor with photo upload, bio, city and interest chips. A live card preview shows how others see you.
- Unmatch deletes the chat for both people.

**Chat (WhatsApp-style)**
- Real-time 1:1 and group messaging over Socket.io.
- Read receipts: ✓ sent, ✓✓ delivered, blue ✓✓ read. In groups, a message counts as read once everyone has read it.
- Typing indicator and "recording audio…" indicator.
- Online status and "last seen".
- 🎤 Voice notes recorded in the browser, with a live level meter. The player shows a waveform, lets you seek, and plays at 1× / 1.5× / 2×.
- 📷 Photos with captions and a lightbox, plus files, videos and audio files (up to 25 MB). You can paste images straight into the chat.
- Reply-to-message with a jump to the original, emoji reactions, and delete for everyone.
- Emoji picker, unread badges, toasts for chats you don't have open, an unread count in the tab title, and a notification blip.
- Infinite scroll for older messages, plus per-chat drafts.

**Groups**
- Create a group from your matches, with a name and description.
- Admins can rename the group, add or remove members, and promote other admins. Anyone can leave.
- System messages record events such as "X added Y" and "X left".

**Calls**
- 1:1 voice and video calls over WebRTC, with Socket.io handling signalling.
- Incoming-call banner with a ringtone. During a call you can mute, turn the camera off, and see a call timer.
- Calls are logged in the chat, for example "📞 Voice call · 2:31" or "Missed video call".

**Status (24-hour stories)**
- Post text statuses on coloured backgrounds, or photo and video statuses with a caption. Each one disappears after 24 hours.
- Full-screen viewer with segmented progress bars and auto-advance. Tap left or right to move, hold to pause, and use the ← → keys.
- Each avatar has a ring split into segments, one per status: grey once you've seen it, orange while it's new. Updates are sorted into Recent and Viewed.
- "Seen by" list and a live view count on your own statuses.
- Replying to someone's status sends the reply to your 1:1 chat with them, quoting the status.
- Only people you share a 1:1 chat with (matches and contacts) can see your status.

**Reels**
- Full-screen vertical feed with snap scrolling. The reel on screen plays automatically and the rest pause. It loads more as you scroll.
- Tap to pause, **double-tap to like** (with a heart animation), toggle sound, and use the ↑ ↓ keys.
- Like counts, view counts, and a comments drawer.
- **Share to chat**: a shared reel shows up in the chat as a playable card that opens the reel.
- Upload a video or photo as a reel. Photo reels get a slow zoom ("Ken Burns") effect.

**Communities**
- A community groups several chats under one roof and has an **📢 Announcements** channel where only admins can post. Members can read it but get a "Only admins can send messages" bar instead of a message box.
- Explore public communities, join or leave them, and join the groups inside. The community name appears on its chats.
- Admins can create communities, edit them, and add groups. A new community automatically gets an Announcements channel and a General group.

**Contacts**
- Every user gets a **username**, and can add an optional **phone number**. You can log in with an email, phone number or username.
- Search for people by @username, phone number (full or last digits) or email.
- Add a contact with a nickname. This opens a chat straight away, so no match is needed.
- **Invite link and QR code**: `yoursite/#add/<username>` opens an "Add contact" card. A new user who opens the link signs up and then sees the card.
- The contacts list shows match and contact badges, plus online status and "about" text. You can edit nicknames or remove a contact.

**Kidda AI ✨**
- A chatbot pinned to the top of every user's chat list (and on its own rail button). It works as a dating coach: icebreakers, bio writing, first-date ideas, how to reply, and app help. It has a typing indicator and read ticks, and it knows your profile and the recent chat history.
- **✨ Icebreakers** button in 1:1 chats suggests 3 messages based on both people's profiles and the conversation so far. Tap one to put it in your message box.
- **✨ Write it with AI** on the profile page drafts a bio.
- It works with **Anthropic Claude** or **any OpenAI-compatible API** (OpenAI, Groq, OpenRouter, Gemini's OpenAI endpoint, or a local Ollama). Without an API key it runs an offline helper, so the demo still works.

**🌐 Translation**
- Every text message and caption has a 🌐 button that translates it into your language, with "Show original" to switch back.
- Set **your language** on the profile page (23 languages, including Hindi, Punjabi, Urdu, Bengali, Tamil, Telugu, Marathi, Gujarati, Spanish and Arabic).
- **Auto-translate per chat** (the 🌐 button in the chat header) shows the other person's messages in your language as they arrive.
- Translations are cached in the database, so each message is only translated once per language.
- With an AI key, translation uses the AI, which detects the source language and keeps slang and Hinglish. Without one, it falls back to the free **MyMemory** API (no key needed, roughly 5,000 characters a day per IP, and it guesses the source language from the script).

**🔊 Speaker**
- A **read-aloud** button on every message uses your device's built-in voices, picks a voice for the message's language, and reads the translation if one is showing.
- **Read new messages aloud**, a per-chat setting, speaks incoming messages while that chat is open, translated first if auto-translate is on.
- The **🔈/🔊 speaker button during calls** switches call audio between your speakers, headphones and earbuds. This works in Chrome and Edge; Safari and iOS use the system audio picker instead.

**① View once (one-time media)**
- Send photos, videos or voice notes as **view once**: toggle "1" in the photo/video preview, or the "1" in the voice-note recorder.
- Each recipient can open it **one time only**. It opens in a full-screen viewer that has no download controls and blocks right-click. The caption is hidden until it's opened.
- The sender sees "Not opened yet" change to "Opened" live (in groups, "Opened by n of m"). For privacy, the sender can't open it either.
- On the server, view-once files live in `private-uploads/`, which is **never served publicly**. Opening one creates a short-lived link that expires after 5 minutes or as soon as the viewer is closed. Once everyone has opened it, the file is **deleted from the server**.
- As with WhatsApp, a web app can't stop someone taking a screenshot.

**😊 Emoji, GIFs & stickers**
- One panel holds all of these (the ☺ button). **All 1,906 emojis** come with categories, search ("heart", "pizza"…), skin tones and recently used. React to messages with any emoji using the ＋ button in the reaction bar.
- **GIFs:** an 8-piece animated *Kidda-G originals* pack works offline. Set `GIPHY_API_KEY` or `TENOR_API_KEY` to search millions more. You can also upload your own GIF.
- **Stickers:** 12 built-in stickers in 3 packs (duck with roses, cat hugs, the squad). The **sticker maker** turns any photo into a sticker: rounded, circle, heart or full shape, with a bubbly caption. Saved stickers go to *My stickers*.

**📍 Location**
- Share a **pin** of your current spot, or your **live location** for 15 minutes, 1 hour or 8 hours. It updates every 15 seconds while the tab is open, and you can stop sharing any time. Useful for first dates.
- Each location shows an OpenStreetMap preview, a nearby address and an "Open in Maps" link. No API key is needed.

**🎙 Voice recorder**
- **Tap the mic** to record hands-free, then pause or resume, stop to **preview before sending**, and toggle view-once. Or **hold and release** to send straight away; while holding, slide ◀ to cancel or ▲ to lock.
- **Live transcripts:** voice notes get a text transcript as you speak (in Chrome, Edge and Safari), and Kidda AI can answer spoken questions from it.
- **Voice intro** on your profile (up to 30 seconds) plays from your Discover card. **Voice statuses** are 24-hour audio statuses.
- The attach menu (📎) also has the voice recorder, camera, documents, location, the sticker maker and GIFs.

**🔒 Screenshot shield**
- Private content is hidden **the instant a screenshot shortcut starts**: ⌘⇧3/4/5 on Mac, and Win+Shift+S or PrintScreen on Windows. PrintScreen also wipes the clipboard.
- Chats, view-once media, statuses and reels **blur whenever Kidda-G loses focus**, for example when a snipping tool, screen-recording picker or app switcher takes over.
- **The other person is alerted**: "📸 Waris may have taken a screenshot" appears in the chat, or as a toast for statuses.
- **View-once media is watermarked** with the viewer's @username and the time.
- Right-click saving, dragging, long-press saving and downloading media are blocked, and **printing / print-to-PDF is disabled**.
- Limits: no website can fully stop screenshots. Phones don't let websites detect or block them, and anyone can photograph a screen. Only a native Android app can truly block screenshots.

**♿ Accessibility (for everyone)**
- Accessibility settings open with the ♿ button (also on the login screen) or **Alt + A**:
  - text size (up to 150%)
  - **high contrast**
  - **reduce motion** (also follows the OS setting and stops reels from autoplaying)
  - **easy-read font** (Atkinson Hyperlegible, designed for low vision)
  - **bigger buttons**
  - **screen-reader announcements**
  - read new messages aloud
  - voice-note **transcripts**, either always shown or on tap, for Deaf and hard-of-hearing users
- **Voice typing** (the 🗣 button) for anyone who finds typing hard.
- **Full keyboard use:**
  - **Alt + 1…8** switches sections and **Ctrl/⌘ + K** searches chats.
  - **M** jumps into the messages; **↑ / ↓** moves between them, and **Tab** reaches each message's actions.
  - **?** lists every shortcut.
  - Dialogs keep focus inside them, close with Esc, and return focus where you were.
- **Screen readers:**
  - The app uses proper landmarks and has a skip link.
  - Icon buttons have labels, and so do the read ticks ("Sent", "Delivered", "Read").
  - Each message is read out with its sender and time, photos have alt text, and new messages, matches and calls are announced.
- The colour contrast meets **WCAG 2.1 AA**: automated axe-core audits of login, Discover, chat and profile show 0 violations.

**Responsive design:** On phones, the layout switches to a bottom tab bar with a single-pane chat.

## Project structure

```
server/
  index.js   REST API + Socket.io events + call signalling
  db.js      SQLite schema (users, swipes, conversations, members, messages, reactions)
  translate.js    🌐 translation (AI or MyMemory) + cache
  once.js         ① view-once media: open-once tokens, private storage, auto-delete
  media.js        GIF search (GIPHY/Tenor/built-in), sticker packs + custom stickers, live location
  ai.js           Kidda AI bot, icebreakers, bio writer (Anthropic / OpenAI-compatible / offline)
  status.js       24h statuses, views, replies
  reels.js        reels feed, likes, comments
  communities.js  communities, announcements, community groups
  contacts.js     contacts, user search, invite links, QR
  seed.js         demo data (users, chats, statuses, reels, communities)
public/
  index.html
  css/style.css
  js/app.js  app state, discover, chat, groups, profile
  js/call.js WebRTC calls
  js/ui.js   helpers (API, avatars, time formatting, toasts, modals)
  js/status.js · js/reels.js · js/communities.js · js/contacts.js
  js/expressions.js  emoji / GIF / sticker panel + sticker maker
  js/location.js     location pins + live location
  js/recorder.js     shared voice recorder (pause/resume, live transcript)
  js/a11y.js         accessibility settings, announcements, keyboard shortcuts
  data/emoji.json    all emoji (npm run build:emoji regenerates it)
  img/stickers · img/gifs   built-in sticker packs and animated GIFs
public/img/  logo: logo.svg (lockup), logo-mark.svg (+ white/navy), wordmark.svg, app icons, favicon
brand/       make_logo.py — regenerates the logo SVGs (text turned into vector outlines, Bagel Fat One font)
private-uploads/  view-once media (never served statically, git-ignored)
demo/        demo reel videos + status image (make-reels.sh regenerates them with ffmpeg)
uploads/     user media (git-ignored)
```

## How it works

- **Rooms:** each socket joins `user:<id>` and `conv:<id>` for each of its chats. A message is emitted once to the conversation room.
- **Receipts:** each member row stores `last_delivered_id` and `last_read_id`. Clients send `message:delivered` or `message:read`, and senders work out the ticks from those pointers. This avoids keeping a status row for every message.
- **Calls:** the caller sends `call:invite`, the callee replies with `call:accept`, then the two exchange SDP offer/answer and ICE through `call:signal`. Media flows peer-to-peer.

### Socket events
| Client → server | Server → client |
|---|---|
| `message:send` `message:delivered` `message:read` `message:react` `message:delete` `typing` | `message:new` `message:updated` `receipt` `typing` `presence` |
| `call:invite` `call:accept` `call:reject` `call:end` `call:signal` | `call:incoming` `call:accepted` `call:signal` `call:ended` |
| | `match` `superlike` `conversation:new` `conversation:update` `conversation:removed` |
| | `status:new` `status:viewed` `community:update` |

## Config

| Env var | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `DATA_DIR` | project folder | Where the database, uploads and view-once media are stored. Point it at a persistent disk in production. |
| `SEED_ON_EMPTY` | `1` | Loads the demo data on first boot when the database is empty. Set `0` to start blank. |
| `JWT_SECRET` | dev secret | **set this in production** |
| `KEEPALIVE` | on (when `RENDER_EXTERNAL_URL` or `KEEPALIVE_URL` is set) | `off` stops the self-ping that keeps free Render awake |
| `DB_PATH` | `./kiddag.db` | |
| `ANTHROPIC_API_KEY` | – | Turns on Claude for Kidda AI |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | – / OpenAI | Any OpenAI-compatible provider. For Gemini, use base URL `https://generativelanguage.googleapis.com/v1beta/openai`; for Groq, `https://api.groq.com/openai/v1`. |
| `AI_MODEL` | `claude-haiku-5-5` / `gpt-4o-mini` | The model name for your provider |
| `GIPHY_API_KEY` / `TENOR_API_KEY` | – | GIF search. Free keys are at developers.giphy.com and the Google Cloud Console (Tenor). Without one, the built-in GIF pack is used. |
| `MYMEMORY_EMAIL` | – | Optional. Raises the free translation limit (MyMemory allows ~50,000 characters a day with an email). |
| `DEMO_AUTO_MATCH` | `1` | Demo profiles (`@kiddag.dev`) that aren't logged in like you back, so you can test matching alone. Set it to `0` to turn this off. |

## Notes

- The microphone and camera only work on `localhost` or over **HTTPS**. To test on your phone over Wi-Fi, use a tunnel such as `ngrok http 3000` or `cloudflared`.
- Calls use public Google STUN servers. Users behind strict NATs would also need a TURN server, such as coturn, added to `ICE` in `public/js/call.js`.
- Deploy to a host that supports WebSockets, such as Render, Railway or Fly.io (see DEPLOY.md). Vercel serverless functions can't keep Socket.io connections open.

## Ideas to extend
Push notifications, real SMS OTP for phone login (for example with Twilio Verify), location-based discovery (distance filter), message search, end-to-end encryption, group calls through an SFU (such as LiveKit or mediasoup), photo verification, and block/report.

## Brand

| | |
|---|---|
| Name | **Kidda-G** ("kidda" is Punjabi slang for "how's it going?") |
| Logo | A **winking speech bubble**: "kidda?" means "how's it going?", and the wink is the flirty part. It's flat vector, readable from 16 px up. Files: `logo.svg` (mark and wordmark), `logo-white.svg` (for dark backgrounds), `logo-mark.svg` / `-white` / `-navy`, and `wordmark.svg` (Bricolage Grotesque ExtraBold, with a sky-blue dash). |
| App icon | A white wink bubble on a sky-blue gradient: `icon-app.svg`, `icon-512.png`, `icon-192.png`, `icon-180.png`; `favicon.png` / `logo-mark.svg` for browser tabs |
| Stickers | 12 built-in stickers with captions (`img/stickers`) and 8 animated GIFs (`img/gifs`), made from the duck, the squad and the hugging-cats photos |
| Theme | Sky blue fading to white, with frosted-glass panels and a floating glass nav bar. Reels and call screens stay dark. |
| Colours | Sky `#7cc8ff → #b6e0ff → #e4f3ff → #ffffff` · Primary `#0d5fcc → #1a74e0` · Text `#0f2a44` · Playful accents: pink `#ff4f8b`, sunshine `#ffb21a`, mint `#20c997`, grape `#8b5cff`, orange `#ff8a3d` |
| Type | Bricolage Grotesque (headings), DM Sans (UI), Atkinson Hyperlegible (easy-read mode) |

`brand/build_logo.py` regenerates the logo and app icons. `brand/build_brand.py` regenerates the stickers and GIFs (Python, Pillow, fontTools). Cutouts were made with `rembg`.
