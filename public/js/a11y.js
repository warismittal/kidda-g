// Accessibility: settings (text size, contrast, motion, easy-read font, big targets, transcripts, announcements),
// screen-reader announcements, automatic labels for icon buttons, keyboard access and shortcuts.
import { $, $$, esc, toast, openModal, closeModal } from './ui.js';

const KEY = 'kiddag_a11y';
const DEFAULTS = { scale: 1, contrast: false, motion: matchMedia('(prefers-reduced-motion: reduce)').matches, easyFont: false, bigTargets: false, announce: true, readAloudAll: false, transcribe: true, showTranscripts: false, captionsOnMedia: true };
export const a11y = { ...DEFAULTS, ...(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })() };

export function applyA11y() {
  const h = document.documentElement;
  h.style.zoom = a11y.scale === 1 ? '' : a11y.scale;
  h.classList.toggle('a11y-contrast', !!a11y.contrast);
  h.classList.toggle('a11y-motion', !!a11y.motion);
  h.classList.toggle('a11y-font', !!a11y.easyFont);
  h.classList.toggle('a11y-targets', !!a11y.bigTargets);
  h.classList.toggle('a11y-transcripts', !!a11y.showTranscripts);
  if (a11y.easyFont && !$('#font-atkinson')) {
    const l = document.createElement('link');
    l.id = 'font-atkinson'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&display=swap';
    document.head.append(l);
  }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(a11y)); } catch {} applyA11y(); }

/* ---------- screen reader announcements ---------- */
export function announce(text, assertive = false) {
  if (!a11y.announce && !assertive) return;
  const el = $(assertive ? '#sr-alert' : '#sr-live');
  el.textContent = '';
  setTimeout(() => (el.textContent = text), 60);
}

/* ---------- automatic labels for icon-only controls ---------- */
const SYMBOL_LABELS = { '✕': 'Close', '‹': 'Back', '＋': 'Add', '🗑': 'Delete', '✎': 'Edit', '☺': 'Emoji', '↩': 'Reply', '😊': 'React', '🌐': 'Translate', '🔊': 'Read aloud', '▶': 'Play', '❚❚': 'Pause', '★': 'Super like', '❤': 'Like', '💬': 'Message', '1': 'View once' };
function labelize(root = document) {
  for (const b of root.querySelectorAll('button, [role=button], label.icon-btn')) {
    if (b.hasAttribute('aria-label')) continue;
    const text = b.textContent.trim();
    const symbolic = !text || /^[^\p{L}\p{N}]{1,3}$/u.test(text) || text === '1';
    if (symbolic) {
      const l = b.getAttribute('title') || SYMBOL_LABELS[text];
      if (l) b.setAttribute('aria-label', l);
    }
  }
  // clickable non-buttons become keyboard-focusable buttons
  for (const el of root.querySelectorAll('.conv, .comm-row, .m[data-open], .once-bubble[data-once-open], .reel-msg, .quote[data-jump], .reacts, .chat-peer, .tr-note')) {
    if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
    if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
  }
  for (const img of root.querySelectorAll('img:not([alt])')) img.alt = '';
}

export function initA11y(ctx) {
  applyA11y();
  labelize();
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; labelize(); });
  }).observe(document.body, { childList: true, subtree: true });

  // Enter / Space activate role=button elements
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute?.('role') === 'button' && !/^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
      e.preventDefault(); t.click();
    }
  });

  // message list keyboard navigation (↑/↓ between messages, Esc back to composer)
  $('#messages').addEventListener('keydown', (e) => {
    const cur = e.target.closest('.msg, .sys');
    if (!cur || e.target !== cur) return;
    const all = $$('#messages .msg, #messages .sys');
    const i = all.indexOf(cur);
    if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); all[i - 1].focus(); }
    if (e.key === 'ArrowDown' && i < all.length - 1) { e.preventDefault(); all[i + 1].focus(); }
    if (e.key === 'Escape') $('#msg-input').focus();
  });

  // global shortcuts
  const VIEWS = ['discover', 'chats', 'status', 'reels', 'communities', 'contacts', 'ai', 'profile'];
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches('input, textarea, select, [contenteditable]');
    if (e.altKey && /^[1-8]$/.test(e.key) && ctx.setView) { e.preventDefault(); ctx.setView(VIEWS[Number(e.key) - 1]); announce(`${VIEWS[Number(e.key) - 1]} section`); }
    if (e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); openPanel(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && ctx.setView) { e.preventDefault(); ctx.setView('chats'); $('#conv-search').focus(); }
    if (!typing && e.key === '?') { e.preventDefault(); shortcuts(); }
    if (!typing && e.key === 'm' && ctx.state.view === 'chats' && ctx.state.activeId) { e.preventDefault(); $('#messages .msg:last-of-type, #messages .msg')?.focus(); }
  });

  $$('[data-a11y-open]').forEach((b) => (b.onclick = openPanel));
}

function shortcuts() {
  const rows = [
    ['Alt + 1…8', 'Switch section (Discover, Chats, Status, Reels, Community, Contacts, Kidda AI, Profile)'],
    ['Ctrl/⌘ + K', 'Search chats'], ['Alt + A', 'Accessibility settings'], ['?', 'This list'],
    ['M', 'Jump into the message list'], ['↑ / ↓', 'Move between messages'], ['Tab', 'Reach a message’s actions (react, reply, translate, read aloud)'],
    ['Esc', 'Back to the message box / close dialogs'], ['Enter', 'Send · Shift+Enter for a new line'], ['← / → / ↑', 'Pass / like / super like on Discover'],
  ];
  openModal(`<h3>Keyboard shortcuts</h3><table class="kbd-table">${rows.map(([k, d]) => `<tr><th scope="row"><kbd>${esc(k)}</kbd></th><td>${esc(d)}</td></tr>`).join('')}</table><div class="modal-actions"><button class="btn primary" data-close>Got it</button></div>`);
}

export function openPanel() {
  const sw = (key, title, desc) => `<div class="setting"><div><b id="lbl-${key}">${title}</b><small>${desc}</small></div><button type="button" class="switch ${a11y[key] ? 'on' : ''}" role="switch" aria-checked="${!!a11y[key]}" aria-labelledby="lbl-${key}" data-key="${key}"></button></div>`;
  openModal(`
    <h3>♿ Accessibility</h3>
    <p class="muted" style="margin:0">Make Kidda-G work the way you need. Saved on this device.</p>
    <div class="setting"><div><b id="lbl-scale">Text size</b><small>Makes everything bigger, including buttons</small></div></div>
    <div class="sm-row" role="radiogroup" aria-labelledby="lbl-scale">
      ${[[1, 'A', 'Default'], [1.15, 'A+', 'Large'], [1.3, 'A++', 'Larger'], [1.5, 'A+++', 'Largest']].map(([v, l, n]) => `<button type="button" class="chip-btn ${a11y.scale === v ? 'on' : ''}" data-scale="${v}" role="radio" aria-checked="${a11y.scale === v}" aria-label="${n} text">${l}</button>`).join('')}
    </div>
    ${sw('contrast', 'High contrast', 'Solid backgrounds, darker text and stronger outlines')}
    ${sw('motion', 'Reduce motion', 'Turns off animations and autoplaying reels')}
    ${sw('easyFont', 'Easy-read font', 'Atkinson Hyperlegible, designed for low vision and dyslexia')}
    ${sw('bigTargets', 'Bigger buttons', 'Larger tap targets for easier tapping')}
    ${sw('announce', 'Screen reader announcements', 'Announces new messages, matches and calls')}
    ${sw('readAloudAll', 'Read new messages aloud', 'Speaks incoming messages in the open chat')}
    ${sw('transcribe', 'Transcribe my voice notes', 'Adds a text transcript when you record (Chrome, Edge, Safari)')}
    ${sw('showTranscripts', 'Always show transcripts', 'Shows voice-note text without tapping — great for Deaf and hard-of-hearing users')}
    <p class="muted" style="margin:6px 0 0">Tip: press <kbd>?</kbd> for keyboard shortcuts. Voice typing is the 🗣 button in the message box.</p>
    <div class="modal-actions"><button class="btn ghost" id="a11y-reset">Reset</button><button class="btn primary" data-close>Done</button></div>`, (el) => {
    $$('[data-key]', el).forEach((b) => (b.onclick = () => {
      a11y[b.dataset.key] = !a11y[b.dataset.key];
      b.classList.toggle('on', a11y[b.dataset.key]);
      b.setAttribute('aria-checked', a11y[b.dataset.key]);
      save();
    }));
    $$('[data-scale]', el).forEach((b) => (b.onclick = () => {
      a11y.scale = Number(b.dataset.scale);
      $$('[data-scale]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
      save();
    }));
    $('#a11y-reset', el).onclick = () => { Object.assign(a11y, DEFAULTS); save(); closeModal(); openPanel(); toast('Accessibility settings reset'); };
  });
}
