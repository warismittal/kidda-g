// Screenshot shield.
// Web pages cannot fully block OS screenshots (and phones don't tell websites at all), so this layers the strongest
// deterrents a browser allows:
//  • hides private content the instant a screenshot shortcut starts (⌘⇧3/4/5 on Mac, Win+Shift+S / PrintScreen on Windows)
//  • blurs chats whenever the app loses focus (snipping tools, app switcher, screen-recording pickers)
//  • tells the other person "📸 … may have taken a screenshot"
//  • watermarks view-once media with the viewer's name, blocks save / drag / copy of media, and disables printing
import { $, toast } from './ui.js';
import { announce } from './a11y.js';

export function initShield(ctx) {
  const { state } = ctx;
  const html = document.documentElement;
  let hideTimer = null;
  let lastReport = 0;

  function hide(reason) {
    html.classList.add('shielded');
    $('#shield-reason').textContent = reason || 'Hidden for privacy';
    clearTimeout(hideTimer);
  }
  function show(delay = 0) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => html.classList.remove('shielded'), delay);
  }

  // Which conversation / private thing is on screen right now?
  function context() {
    if (!$('#once-viewer').classList.contains('hidden')) return { kind: 'view-once', conversationId: ctx.onceConvId?.() };
    if (!$('#story').classList.contains('hidden')) return { kind: 'status', ownerId: ctx.storyOwnerId?.() };
    if (state.view === 'chats' && state.activeId) return { kind: 'chat', conversationId: state.activeId };
    return null;
  }

  function reportScreenshot() {
    const c = context();
    if (!c || Date.now() - lastReport < 8000) return;
    lastReport = Date.now();
    state.socket.emit('screenshot', c);
    toast('Screenshots are off in Kidda-G 🔒', c.kind === 'chat' ? 'The other person has been notified' : 'The owner has been notified', { error: true });
    announce('Screenshot blocked. The other person was notified.', true);
  }

  // Screenshot shortcuts: modifiers arrive before the OS grabs the screen, so hide immediately.
  const held = new Set();
  window.addEventListener('keydown', (e) => {
    held.add(e.key);
    const meta = e.metaKey || held.has('Meta') || held.has('OS');
    const shift = e.shiftKey || held.has('Shift');
    if (e.key === 'PrintScreen') {
      hide('Screenshots are disabled');
      navigator.clipboard?.writeText?.('Screenshots are disabled on Kidda-G').catch(() => {});
      reportScreenshot();
      show(1500);
      return;
    }
    if (meta && shift) {
      hide('Screenshots are disabled');
      if (['3', '4', '5', '6', 's', 'S', '#', '$', '%'].includes(e.key)) reportScreenshot();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); toast('Printing is disabled in Kidda-G'); }
  }, true);
  window.addEventListener('keyup', (e) => {
    held.delete(e.key);
    if (e.key === 'PrintScreen') { navigator.clipboard?.writeText?.('').catch(() => {}); return; }
    if (!e.metaKey && !e.shiftKey && !held.has('Meta') && !held.has('Shift')) show(500);
  }, true);

  // Losing focus = a snipping tool, screen recorder picker, app switcher or another window took over.
  window.addEventListener('blur', () => { held.clear(); hide('Hidden while Kidda-G is in the background'); });
  window.addEventListener('focus', () => show(150));
  document.addEventListener('visibilitychange', () => (document.hidden ? hide('Hidden while Kidda-G is in the background') : show(150)));
  html.addEventListener('pointerdown', () => { if (document.hasFocus()) show(0); });

  // No saving, dragging or copying private media.
  const MEDIA = '.messages img, .messages video, .once-viewer, .story-content, .reel-box, .card .photo, #lightbox';
  document.addEventListener('contextmenu', (e) => { if (e.target.closest(MEDIA)) { e.preventDefault(); toast('Saving media is disabled 🔒'); } });
  document.addEventListener('dragstart', (e) => { if (e.target.closest(MEDIA)) e.preventDefault(); });
  document.addEventListener('copy', (e) => { if (e.target.closest?.('.once-viewer') || !$('#once-viewer').classList.contains('hidden')) e.preventDefault(); });
  window.addEventListener('beforeprint', () => hide('Printing is disabled'));
  window.addEventListener('afterprint', () => show(300));

  // Someone else tried to screenshot something of mine
  state.socket.on('screenshot', ({ name, kind }) => {
    toast(`📸 ${name} may have taken a screenshot`, kind === 'view-once' ? 'of your view-once media' : kind === 'status' ? 'of your status' : 'of your chat', { error: true });
  });

  // Watermark for view-once media: viewer's @username + time, repeated across the image.
  ctx.watermark = () => {
    const tag = `@${state.me.username || state.me.name} · ${new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`;
    return `<div class="watermark" aria-hidden="true">${Array.from({ length: 24 }, () => `<span>${tag}</span>`).join('')}</div>`;
  };
}
