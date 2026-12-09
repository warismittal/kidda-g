// Location sharing: a one-off pin or live location (15 min / 1 h / 8 h) with an OpenStreetMap preview.
import { $, $$, esc, clock, toast, openModal, closeModal } from './ui.js';

const live = new Map(); // messageId -> { watchId, until, last }

const bbox = (lat, lng, d = 0.006) => `${lng - d},${lat - d * 0.6},${lng + d},${lat + d * 0.6}`;
export const mapEmbed = (lat, lng) => `https://www.openstreetmap.org/export/embed.html?bbox=${bbox(lat, lng)}&layer=mapnik&marker=${lat},${lng}`;
export const mapsLink = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export function initLocation(ctx) {
  const { state } = ctx;

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Location is not available in this browser'));
      navigator.geolocation.getCurrentPosition((p) => resolve(p.coords), (e) => reject(new Error(e.code === 1 ? 'Location permission was denied' : 'Could not get your location')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
    });
  }

  async function addressOf(lat, lng) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${lat}&lon=${lng}`, { headers: { 'Accept-Language': state.me?.lang || 'en' } });
      const j = await r.json();
      return j.display_name?.split(',').slice(0, 3).join(',') || '';
    } catch { return ''; }
  }

  async function open() {
    const convId = state.activeId;
    openModal(`
      <h3>Share location</h3>
      <div class="loc-preview" id="lp-map"><p class="muted">📡 Finding you…</p></div>
      <p class="muted" id="lp-addr" aria-live="polite" style="margin:0"></p>
      <button class="btn primary wide" id="lp-send" disabled>📍 Send current location</button>
      <fieldset class="live-box">
        <legend>🟢 Share live location</legend>
        <p class="muted" style="margin:0 0 8px">Great for first dates — a friend can follow along while this tab stays open.</p>
        <div class="sm-row" role="radiogroup" aria-label="Live location duration">
          ${[[15, '15 min'], [60, '1 hour'], [480, '8 hours']].map(([m, l], i) => `<button type="button" class="chip-btn ${i ? '' : 'on'}" data-live="${m}" role="radio" aria-checked="${!i}">${l}</button>`).join('')}
        </div>
        <button class="btn ghost wide" id="lp-live" disabled>Share live location</button>
      </fieldset>
      <div class="modal-actions"><button class="btn ghost" data-close>Cancel</button></div>`, async (el) => {
      let mins = 15, coords = null;
      $$('[data-live]', el).forEach((b) => (b.onclick = () => { mins = Number(b.dataset.live); $$('[data-live]', el).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); }));
      try {
        coords = await getPosition();
        $('#lp-map', el).innerHTML = `<iframe title="Map preview of your location" src="${mapEmbed(coords.latitude, coords.longitude)}" loading="lazy"></iframe>`;
        $('#lp-send', el).disabled = $('#lp-live', el).disabled = false;
        $('#lp-addr', el).textContent = `Accuracy ±${Math.round(coords.accuracy)} m`;
        addressOf(coords.latitude, coords.longitude).then((a) => { if (a) $('#lp-addr', el).textContent = `${a} · ±${Math.round(coords.accuracy)} m`; });
      } catch (e) {
        $('#lp-map', el).innerHTML = `<p class="muted">⚠️ ${esc(e.message)}. Allow location access in your browser and try again.</p>`;
      }
      const send = (liveMinutes) => {
        const label = $('#lp-addr', el).textContent.split(' · ±')[0];
        closeModal();
        ctx.sendMessage({ type: 'location', lat: round(coords.latitude), lng: round(coords.longitude), liveMinutes, body: label.startsWith('Accuracy') ? '' : label }, convId, (msg) => {
          if (liveMinutes && msg?.id) startLive(msg.id, Date.now() + liveMinutes * 60000);
        });
      };
      $('#lp-send', el).onclick = () => send(0);
      $('#lp-live', el).onclick = () => send(mins);
    });
  }
  const round = (n) => Math.round(n * 1e5) / 1e5;

  function startLive(messageId, until) {
    if (live.has(messageId) || !navigator.geolocation) return;
    const entry = { until, last: 0 };
    entry.watchId = navigator.geolocation.watchPosition((p) => {
      if (Date.now() > entry.until) return stopLive(messageId, false);
      if (Date.now() - entry.last < 15000) return; // at most every 15 s
      entry.last = Date.now();
      state.socket.emit('location:update', { messageId, lat: round(p.coords.latitude), lng: round(p.coords.longitude) });
    }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    entry.timer = setTimeout(() => stopLive(messageId, false), until - Date.now());
    live.set(messageId, entry);
    toast('Sharing live location 🟢', `Until ${clock(until)} — keep this tab open`);
  }
  function stopLive(messageId, tellServer = true) {
    const e = live.get(messageId);
    if (e) { navigator.geolocation.clearWatch(e.watchId); clearTimeout(e.timer); live.delete(messageId); }
    if (tellServer) state.socket.emit('location:stop', { messageId });
  }

  // resume live shares after a reload (only for my own still-active shares)
  ctx.resumeLive = (messages) => {
    for (const m of messages) if (m.type === 'location' && m.senderId === state.me.id && m.location?.liveUntil > Date.now()) startLive(m.id, m.location.liveUntil);
  };

  function bubble(m) {
    const { lat, lng, liveUntil } = m.location || {};
    if (lat == null) return '<div class="txt">📍 Location</div>';
    const isLive = liveUntil && liveUntil > Date.now();
    const ended = liveUntil && !isLive;
    const mine = m.senderId === state.me.id;
    return `<div class="loc">
      <div class="loc-map"><iframe title="Map of ${isLive ? 'live ' : ''}location from ${esc(m.senderName || 'contact')}" src="${mapEmbed(lat, lng)}" loading="lazy" tabindex="-1"></iframe></div>
      <div class="loc-info">
        <b>${isLive ? '<span class="live-dot" aria-hidden="true"></span>Live location' : ended ? '📍 Live location ended' : '📍 Location'}</b>
        <small>${isLive ? `Until ${clock(liveUntil)}` : ''}${m.body ? (isLive ? ' · ' : '') + esc(m.body) : ''}</small>
      </div>
      <div class="loc-actions"><a href="${mapsLink(lat, lng)}" target="_blank" rel="noopener">Open in Maps ↗</a>${mine && isLive ? `<button type="button" class="link-btn" data-stop-live="${m.id}">Stop sharing</button>` : ''}</div>
    </div>`;
  }

  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-stop-live]');
    if (s) { stopLive(Number(s.dataset.stopLive)); toast('Stopped sharing live location'); }
  });

  return { open, bubble, stopLive };
}
