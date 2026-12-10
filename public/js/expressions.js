// Expressions panel: every emoji (search, categories, skin tones, recents), GIFs and stickers (+ sticker maker).
import { $, $$, api, uploadFile, esc, toast, openModal, closeModal } from './ui.js';

const RECENT_KEY = 'kiddag_recent_emoji';
const TONE_KEY = 'kiddag_skin_tone';
const GROUP_ICONS = ['😀', '👋', null, '🐻', '🍔', '✈️', '⚽', '💡', '❤️', '🏁'];
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];

export function initExpressions(ctx) {
  const panel = $('#xp');
  let data = null;        // { groups, emoji }
  let mode = 'composer';  // composer | react
  let onReact = null;
  let tab = 'emoji';
  let q = '';
  let gifT;
  let tone = Number(localStorage.getItem(TONE_KEY) || 0);
  const recents = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
  const addRecent = (e) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recents().filter((x) => x !== e)].slice(0, 32))); } catch {} };

  async function loadEmoji() {
    if (!data) data = await fetch('/data/emoji.json').then((r) => r.json());
    return data;
  }
  const glyph = (e) => (tone && e.s?.[tone - 1]) || e.u;

  /* ---------- open / close ---------- */
  function open(nextMode = 'composer', opts = {}) {
    mode = nextMode;
    onReact = opts.onReact || null;
    panel.classList.toggle('react-mode', mode === 'react');
    if (mode === 'react') tab = 'emoji';
    panel.classList.remove('hidden');
    if (opts.anchor) {
      const r = opts.anchor.getBoundingClientRect();
      const w = panel.offsetWidth, h = panel.offsetHeight;
      panel.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left - w / 2))}px`;
      panel.style.top = `${Math.max(8, r.top - h - 8)}px`;
      panel.style.bottom = 'auto';
    } else { panel.style.left = ''; panel.style.top = ''; panel.style.bottom = ''; }
    switchTab(tab);
    setTimeout(() => $('#xp-search').focus(), 30);
  }
  function close() {
    panel.classList.add('hidden');
    panel.classList.remove('react-mode');
    if (mode === 'composer') $('#msg-input')?.focus();
  }
  const isOpen = () => !panel.classList.contains('hidden');

  function switchTab(t) {
    tab = t;
    q = '';
    $('#xp-search').value = '';
    $('#xp-search').placeholder = { emoji: 'Search all emoji', gif: 'Search GIFs', sticker: 'Stickers' }[t];
    $('#xp-search').parentElement.classList.toggle('hidden', t === 'sticker');
    $$('#xp [role=tab]').forEach((b) => { b.setAttribute('aria-selected', b.dataset.tab === t); b.classList.toggle('on', b.dataset.tab === t); });
    render();
  }

  async function render() {
    const body = $('#xp-body');
    const cats = $('#xp-cats');
    const foot = $('#xp-foot');
    if (tab === 'emoji') {
      const d = await loadEmoji();
      const query = q.toLowerCase();
      let html = '';
      if (query) {
        const hits = d.emoji.filter((e) => e.n.includes(query) || e.t?.includes(query)).slice(0, 240);
        html = hits.length ? `<div class="xp-grid">${hits.map(btn).join('')}</div>` : `<p class="muted xp-empty">No emoji for “${esc(q)}”</p>`;
        cats.innerHTML = '';
      } else {
        const rec = recents().length ? recents() : ['😂', '❤️', '😍', '🥺', '🔥', '✨', '👍', '🙏', '😭', '💀', '🫶', '😊', '🥰', '😎', '🤭', '💯'];
        if (rec.length) html += `<h4 id="xpg-r">${recents().length ? 'Recently used' : 'Popular'}</h4><div class="xp-grid">${rec.map((u) => `<button type="button" data-emoji="${u}" aria-label="${u}">${u}</button>`).join('')}</div>`;
        d.groups.forEach((g, gi) => {
          if (!g) return;
          const list = d.emoji.filter((e) => e.g === gi);
          html += `<h4 id="xpg-${gi}">${esc(g)}</h4><div class="xp-grid">${list.map(btn).join('')}</div>`;
        });
        cats.innerHTML = (rec.length ? '<button type="button" data-jump="r" aria-label="Recently used">🕘</button>' : '') +
          d.groups.map((g, gi) => (g ? `<button type="button" data-jump="${gi}" aria-label="${esc(g)}">${GROUP_ICONS[gi]}</button>` : '')).join('');
      }
      body.innerHTML = html;
      foot.innerHTML = `<span class="muted">Skin tone</span>${TONES.map((t, i) => `<button type="button" class="tone ${i === tone ? 'on' : ''}" data-tone="${i}" aria-label="Skin tone ${i ? i : 'default'}" aria-pressed="${i === tone}">${t}</button>`).join('')}<span class="muted grow">${d.emoji.length} emoji</span>`;
    } else if (tab === 'gif') {
      cats.innerHTML = '';
      body.innerHTML = '<p class="muted xp-empty">Loading GIFs…</p>';
      const res = await api(`/gifs?q=${encodeURIComponent(q)}`).catch(() => ({ items: [], builtin: [] }));
      if (tab !== 'gif') return;
      const tile = (g) => `<button type="button" class="gif" data-gif="${esc(g.url)}" aria-label="GIF: ${esc(g.title || 'animated')}"><img src="${esc(g.preview || g.url)}" alt="" loading="lazy" /></button>`;
      body.innerHTML =
        (res.builtin.length ? `<h4>Kidda-G originals</h4><div class="xp-gifs">${res.builtin.map(tile).join('')}</div>` : '') +
        (res.items.length ? `<h4>${q ? 'Results' : 'Trending'}</h4><div class="xp-gifs">${res.items.map(tile).join('')}</div>` : '') +
        (!res.items.length && !res.builtin.length ? `<p class="muted xp-empty">No GIFs for “${esc(q)}”</p>` : '') +
        (res.provider === 'builtin' ? '<p class="muted xp-note">Add a GIPHY or Tenor API key to search millions of GIFs.</p>' : '');
      foot.innerHTML = `<label class="btn ghost small">⬆ Upload GIF<input type="file" accept="image/gif,image/webp,video/mp4" id="xp-gif-up" hidden /></label><span class="grow"></span>${res.provider === 'giphy' ? '<small class="muted">Powered by GIPHY</small>' : res.provider === 'tenor' ? '<small class="muted">Via Tenor</small>' : ''}`;
      $('#xp-gif-up').onchange = uploadGif;
    } else {
      const s = await api('/stickers');
      if (tab !== 'sticker') return;
      cats.innerHTML = `<button type="button" data-jump="mine" aria-label="My stickers">⭐</button>` + s.packs.map((p) => `<button type="button" data-jump="${p.id}" aria-label="${esc(p.name)}"><img src="${p.items[0]}" alt="" /></button>`).join('');
      const tile = (url, id) => `<div class="st-wrap"><button type="button" class="sticker" data-sticker="${esc(url)}" aria-label="Sticker"><img src="${esc(url)}" alt="" loading="lazy" /></button>${id ? `<button type="button" class="st-del" data-del-sticker="${id}" aria-label="Delete sticker">✕</button>` : ''}</div>`;
      body.innerHTML =
        `<h4 id="xpg-mine">My stickers</h4><div class="xp-stickers"><button type="button" class="sticker make" id="xp-make" aria-label="Make a sticker from a photo"><span>＋</span><small>Make one</small></button>${s.mine.map((m) => tile(m.url, m.id)).join('')}</div>` +
        s.packs.map((p) => `<h4 id="xpg-${p.id}">${esc(p.name)}</h4><div class="xp-stickers">${p.items.map((u) => tile(u)).join('')}</div>`).join('');
      foot.innerHTML = '<span class="muted grow">Tip: make stickers from your own photos ✨</span>';
      $('#xp-make').onclick = () => { close(); stickerMaker(); };
    }
  }
  const btn = (e) => `<button type="button" data-emoji="${glyph(e)}" title="${esc(e.n)}" aria-label="${esc(e.n)}">${glyph(e)}</button>`;

  /* ---------- events ---------- */
  panel.addEventListener('click', async (e) => {
    const t = e.target.closest('[role=tab]');
    if (t) return switchTab(t.dataset.tab);
    const em = e.target.closest('[data-emoji]');
    if (em) {
      const u = em.dataset.emoji;
      addRecent(u);
      if (mode === 'react') { onReact?.(u); return close(); }
      const input = $('#msg-input');
      const s = input.selectionStart ?? input.value.length;
      input.value = input.value.slice(0, s) + u + input.value.slice(input.selectionEnd ?? s);
      input.selectionStart = input.selectionEnd = s + u.length;
      input.dispatchEvent(new Event('input'));
      return;
    }
    const j = e.target.closest('[data-jump]');
    if (j) return $(`#xpg-${j.dataset.jump}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const tn = e.target.closest('[data-tone]');
    if (tn) { tone = Number(tn.dataset.tone); localStorage.setItem(TONE_KEY, tone); return render(); }
    const g = e.target.closest('[data-gif]');
    if (g) { ctx.sendMessage({ type: 'gif', mediaUrl: g.dataset.gif, body: '' }); return close(); }
    const del = e.target.closest('[data-del-sticker]');
    if (del) { await api(`/stickers/${del.dataset.delSticker}`, { method: 'DELETE' }); return render(); }
    const st = e.target.closest('[data-sticker]');
    if (st) { ctx.sendMessage({ type: 'sticker', mediaUrl: st.dataset.sticker, body: '' }); return close(); }
  });
  $('#xp-search').addEventListener('input', (e) => {
    q = e.target.value.trim();
    clearTimeout(gifT);
    gifT = setTimeout(render, tab === 'gif' ? 350 : 60);
  });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !e.target.closest('#xp, #btn-emoji, [data-react-more], #btn-attach, #attach-menu')) close();
  });

  async function uploadGif(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { const up = await uploadFile(f); ctx.sendMessage({ type: 'gif', mediaUrl: up.url, body: '' }); close(); }
    catch (err) { toast('Upload failed', err.message, { error: true }); }
  }

  /* ---------- sticker maker ---------- */
  async function stickerMaker(file) {
    const COLORS = ['#1f8bff', '#ff4f8b', '#ffb21a', '#20c997', '#8b5cff', '#ffffff'];
    let img = null, shape = 'round', color = COLORS[0];
    openModal(`
      <h3>Make a sticker</h3>
      <canvas id="sm-canvas" width="512" height="512" class="sm-canvas" aria-label="Sticker preview"></canvas>
      <label class="btn ghost small" style="align-self:center">📷 Choose photo<input type="file" accept="image/*" id="sm-file" hidden /></label>
      <div class="sm-row" role="radiogroup" aria-label="Shape">
        ${['round', 'circle', 'heart', 'full'].map((s) => `<button type="button" class="chip-btn ${s === shape ? 'on' : ''}" data-shape="${s}" role="radio" aria-checked="${s === shape}">${{ round: '▢ Rounded', circle: '◯ Circle', heart: '♡ Heart', full: '⬚ Full' }[s]}</button>`).join('')}
      </div>
      <label>Caption <small class="muted">(optional)</small><input id="sm-text" maxlength="24" placeholder="e.g. kidda?" /></label>
      <div class="sm-row" role="radiogroup" aria-label="Caption colour">${COLORS.map((c) => `<button type="button" class="swatch ${c === color ? 'on' : ''}" data-color="${c}" style="background:${c}" aria-label="Colour ${c}" role="radio" aria-checked="${c === color}"></button>`).join('')}</div>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ghost" id="sm-save">Save</button><button class="btn primary" id="sm-send">Save & send</button></div>`, async (el) => {
      try { await document.fonts.load('48px "Bagel Fat One"'); } catch {}
      const cv = $('#sm-canvas', el);
      const g = cv.getContext('2d');
      const draw = () => {
        g.clearRect(0, 0, 512, 512);
        const pad = 26, S = 512 - pad * 2;
        const path = new Path2D();
        if (shape === 'circle') path.arc(256, 256, S / 2, 0, Math.PI * 2);
        else if (shape === 'heart') {
          const x = 256, y = 150, w = S, h = S * 0.92;
          path.moveTo(x, y + h * 0.25);
          path.bezierCurveTo(x, y, x - w / 2, y - h * 0.1, x - w / 2, y + h * 0.28);
          path.bezierCurveTo(x - w / 2, y + h * 0.55, x - w * 0.1, y + h * 0.7, x, y + h * 0.82);
          path.bezierCurveTo(x + w * 0.1, y + h * 0.7, x + w / 2, y + h * 0.55, x + w / 2, y + h * 0.28);
          path.bezierCurveTo(x + w / 2, y - h * 0.1, x, y, x, y + h * 0.25);
        } else if (shape === 'round') path.roundRect(pad, pad, S, S, 70);
        else path.rect(pad, pad, S, S);
        // white sticker border + shadow
        g.save(); g.shadowColor = 'rgba(15,42,68,.3)'; g.shadowBlur = 18; g.shadowOffsetY = 8;
        g.lineWidth = 30; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.stroke(path); g.fillStyle = '#fff'; g.fill(path); g.restore();
        if (img) {
          g.save(); g.clip(path);
          const s = Math.max(S / img.width, S / img.height);
          g.drawImage(img, 256 - (img.width * s) / 2, 256 - (img.height * s) / 2, img.width * s, img.height * s);
          g.restore();
        } else {
          g.fillStyle = '#9db3c9'; g.font = '600 26px "DM Sans", sans-serif'; g.textAlign = 'center'; g.fillText('Choose a photo', 256, 262);
        }
        const text = $('#sm-text', el).value.trim();
        if (text) {
          let size = 84;
          g.font = `${size}px "Bagel Fat One", "DM Sans", sans-serif`;
          while (g.measureText(text).width > 440 && size > 30) { size -= 4; g.font = `${size}px "Bagel Fat One", "DM Sans", sans-serif`; }
          g.save(); g.translate(256, 470); g.rotate(-0.08); g.textAlign = 'center'; g.lineJoin = 'round';
          g.lineWidth = 16; g.strokeStyle = color === '#ffffff' ? '#0f2a44' : '#fff'; g.strokeText(text, 0, 0);
          g.fillStyle = color; g.fillText(text, 0, 0); g.restore();
        }
      };
      const loadFile = (f) => {
        if (!f) return;
        const im = new Image();
        im.onload = () => { img = im; draw(); };
        im.src = URL.createObjectURL(f);
      };
      $('#sm-file', el).onchange = (e) => loadFile(e.target.files[0]);
      $('#sm-text', el).oninput = draw;
      $$('[data-shape]', el).forEach((b) => (b.onclick = () => { shape = b.dataset.shape; $$('[data-shape]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); draw(); }));
      $$('[data-color]', el).forEach((b) => (b.onclick = () => { color = b.dataset.color; $$('[data-color]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); draw(); }));
      const save = async (andSend) => {
        if (!img) return toast('Choose a photo first');
        const blob = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.9));
        const up = await uploadFile(blob, 'sticker.webp');
        await api('/stickers', { method: 'POST', body: { url: up.url } });
        closeModal();
        if (andSend && ctx.state.activeId) ctx.sendMessage({ type: 'sticker', mediaUrl: up.url, body: '' });
        else toast('Sticker saved ⭐', 'Find it under Stickers → My stickers');
      };
      $('#sm-save', el).onclick = () => save(false).catch((e) => toast('Could not save', e.message, { error: true }));
      $('#sm-send', el).onclick = () => save(true).catch((e) => toast('Could not save', e.message, { error: true }));
      draw();
      if (file) loadFile(file);
    });
  }

  return { open, close, isOpen, stickerMaker, openTab: (t) => { tab = t; open('composer'); } };
}
