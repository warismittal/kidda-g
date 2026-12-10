// Keeps a free Render instance awake by pinging its own public URL.
// Render sets RENDER_EXTERNAL_URL automatically; any host can use KEEPALIVE_URL.
// Turn off with KEEPALIVE=off.
module.exports = function keepAlive() {
  const off = /^(off|false|0|no)$/i.test(process.env.KEEPALIVE || '');
  const base = (process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (off || !base) return;

  const url = `${base}/healthz`;
  const minutes = Math.max(1, Number(process.env.KEEPALIVE_MINUTES) || 10);
  let fails = 0;

  const ping = async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'kidda-g-keepalive' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (fails) console.log('💓 Keep-alive back to normal');
      fails = 0;
    } catch (e) {
      fails++;
      if (fails === 1 || fails % 6 === 0) console.warn(`💓 Keep-alive ping failed (${fails}x): ${e.message}`);
    }
  };

  setInterval(ping, minutes * 60 * 1000).unref();
  setTimeout(ping, 30 * 1000).unref();
  console.log(`💓 Keep-alive on: pinging ${url} every ${minutes} min`);
};
