// Shared helpers: API calls, avatars, formatting, toasts, modals.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export const token = {
  get: () => localStorage.getItem('kiddag_token'),
  set: (t) => localStorage.setItem('kiddag_token', t),
  clear: () => localStorage.removeItem('kiddag_token'),
};

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.get()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

export async function uploadFile(file, name, { private: priv = false } = {}) {
  const fd = new FormData();
  fd.append('file', file, name || file.name || 'upload');
  const res = await fetch(`/api/upload${priv ? '?private=1' : ''}`, { method: 'POST', headers: { Authorization: `Bearer ${token.get()}` }, body: fd });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

export const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener" style="color:#ffc7a6">$1</a>');
}

const palettes = [
  ['#ff4f6d', '#ff9a3c'], ['#7b5cff', '#ff5fa2'], ['#00b4a0', '#4f8bff'], ['#ff7a45', '#ffcf5a'],
  ['#c94bff', '#4fa3ff'], ['#ff5d8f', '#ffb199'], ['#2bb673', '#b6e35b'], ['#5b6cff', '#5be0ff'],
];
export function gradientFor(seed = '') {
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = palettes[h % palettes.length];
  return `linear-gradient(135deg, ${a}, ${b})`;
}
export const initials = (name = '?') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();

/** Avatar for a user or conversation: { name, photo|avatar, online } */
export function avatar(entity = {}, size = 44, { dot = false } = {}) {
  const photo = entity.photo || entity.avatar;
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;` +
    (photo ? `background-image:url('${esc(photo)}')` : `background:${gradientFor(entity.name)}`);
  return `<div class="av" style="${style}">${photo ? '' : esc(initials(entity.name))}${dot && entity.online ? '<span class="dot"></span>' : ''}</div>`;
}

const pad = (n) => String(n).padStart(2, '0');
export const clock = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => a.toDateString() === b.toDateString();
export function dayLabel(ts) {
  const d = new Date(ts), now = new Date(), y = new Date(now - 864e5);
  if (sameDay(d, now)) return 'Today';
  if (sameDay(d, y)) return 'Yesterday';
  if (now - d < 6 * 864e5) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export function listTime(ts) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  if (sameDay(d, now)) return clock(ts);
  const l = dayLabel(ts);
  if (l === 'Yesterday') return l;
  if (now - d < 6 * 864e5) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
export function lastSeen(u) {
  if (u.online) return 'online';
  if (!u.lastSeen) return 'offline';
  const l = dayLabel(u.lastSeen);
  return `last seen ${l === 'Today' ? 'today' : l === 'Yesterday' ? 'yesterday' : l} at ${clock(u.lastSeen)}`;
}
export const fmtDur = (s = 0) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };

export function toast(title, sub = '', { error = false, onClick, html } = {}) {
  const el = document.createElement('div');
  el.className = `toast${error ? ' err' : ''}`;
  el.innerHTML = `${html || ''}<div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  el.onclick = () => { onClick?.(); el.remove(); };
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

// Accessible modal dialog: labelled, focus moves in, Tab is trapped, Esc closes, focus returns to the opener.
let lastFocus = null;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])';
export function openModal(html, onMount) {
  const m = $('#modal'), card = $('#modal-card');
  if (m.classList.contains('hidden')) lastFocus = document.activeElement;
  card.innerHTML = html;
  const h = card.querySelector('h3');
  if (h) { h.id = 'modal-title'; card.setAttribute('aria-labelledby', 'modal-title'); } else card.removeAttribute('aria-labelledby');
  m.classList.remove('hidden');
  onMount?.(card);
  setTimeout(() => (card.querySelector('[autofocus]') || card.querySelector('input:not([type=file]):not([type=checkbox]), textarea, select') || card.querySelector(FOCUSABLE))?.focus(), 30);
}
export function closeModal() {
  if ($('#modal').classList.contains('hidden')) return;
  $('#modal').classList.add('hidden');
  lastFocus?.focus?.();
}
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
$('#modal').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); closeModal(); return; }
  if (e.key !== 'Tab') return;
  const f = [...$('#modal-card').querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
  else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
});

/** Simple ringtone / blip sounds via WebAudio (no assets needed). */
let actx;
const ac = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
export function blip() {
  try {
    const c = ac(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 880; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.08, c.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.18);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.2);
  } catch {}
}
export function ringtone() {
  let stop = false;
  const ring = () => {
    if (stop) return;
    try {
      const c = ac();
      [0, 0.25].forEach((t) => {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = t ? 660 : 880;
        g.gain.setValueAtTime(0.06, c.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t + 0.22);
        o.connect(g).connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.24);
      });
    } catch {}
    setTimeout(ring, 1600);
  };
  ring();
  return () => (stop = true);
}

/* ---------- language helpers ---------- */
export function guessLang(text = '') {
  const tests = [
    [/[\u0A00-\u0A7F]/, 'pa'], [/[\u0900-\u097F]/, 'hi'], [/[\u0980-\u09FF]/, 'bn'], [/[\u0A80-\u0AFF]/, 'gu'],
    [/[\u0B80-\u0BFF]/, 'ta'], [/[\u0C00-\u0C7F]/, 'te'], [/[\u0C80-\u0CFF]/, 'kn'], [/[\u0D00-\u0D7F]/, 'ml'],
    [/[\u0600-\u06FF]/, 'ar'], [/[\u0400-\u04FF]/, 'ru'], [/[\u3040-\u30FF]/, 'ja'], [/[\uAC00-\uD7AF]/, 'ko'], [/[\u4E00-\u9FFF]/, 'zh'],
  ];
  for (const [re, code] of tests) if (re.test(text)) return code;
  return null;
}

/* ---------- speaker: text-to-speech with the browser's built-in voices ---------- */
const REGION = { en: 'en-IN', hi: 'hi-IN', pa: 'pa-IN', ur: 'ur-PK', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', zh: 'zh-CN', pt: 'pt-BR' };
let speakingId = null;
export const isSpeaking = (id) => speakingId === id && speechSynthesis.speaking;
export function speak(text, lang = 'en', { id = null, onend } = {}) {
  if (!('speechSynthesis' in window)) { toast('Read aloud is not supported in this browser', '', { error: true }); return; }
  speechSynthesis.cancel();
  const clean = String(text).replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/https?:\/\/\S+/g, 'link').trim();
  if (!clean) { onend?.(); return; }
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = REGION[lang] || lang;
  const voices = speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.lang === u.lang) || voices.find((v) => v.lang.toLowerCase().startsWith(lang)) || null;
  if (!u.voice && lang !== 'en' && voices.length) toast('No voice installed for this language', 'Your device will try its default voice');
  u.rate = 1.02;
  speakingId = id;
  u.onend = u.onerror = () => { if (speakingId === id) speakingId = null; onend?.(); };
  speechSynthesis.speak(u);
}
export function stopSpeaking() { if ('speechSynthesis' in window) speechSynthesis.cancel(); speakingId = null; }
if ('speechSynthesis' in window) speechSynthesis.getVoices();
