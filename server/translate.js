// Message translation. Uses the configured AI (best quality, detects the source language itself);
// otherwise falls back to the free MyMemory API (no key, ~5k chars/day per IP, 500 bytes per request).
const LANGS = {
  en: 'English', hi: 'Hindi', pa: 'Punjabi', ur: 'Urdu', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati',
  kn: 'Kannada', ml: 'Malayalam', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ar: 'Arabic',
  ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', tr: 'Turkish', id: 'Indonesian',
};

// Rough source-language guess by script (only needed for the MyMemory fallback).
function guessLang(text) {
  const t = String(text);
  const tests = [
    [/[਀-੿]/, 'pa'], [/[ऀ-ॿ]/, 'hi'], [/[ঀ-৿]/, 'bn'], [/[઀-૿]/, 'gu'],
    [/[஀-௿]/, 'ta'], [/[ఀ-౿]/, 'te'], [/[ಀ-೿]/, 'kn'], [/[ഀ-ൿ]/, 'ml'],
    [/[؀-ۿ]/, 'ar'], [/[Ѐ-ӿ]/, 'ru'], [/[぀-ヿ]/, 'ja'], [/[가-힯]/, 'ko'], [/[一-鿿]/, 'zh'],
  ];
  for (const [re, code] of tests) if (re.test(t)) return code;
  return 'en';
}

module.exports = (ctx) => {
  const { app, db, auth } = ctx;
  const cacheGet = db.prepare('SELECT text FROM translations WHERE message_id = ? AND lang = ?');
  const cacheSet = db.prepare('INSERT OR REPLACE INTO translations (message_id, lang, text) VALUES (?,?,?)');

  async function translate(text, target) {
    const name = LANGS[target] || target;
    if (ctx.ai && ctx.ai.provider !== 'offline') {
      const out = await ctx.ai.complete(
        `You are a translation engine inside a chat app. Translate the user's message into ${name}. Keep the tone, slang, emoji and line breaks. If it is already in ${name}, return it unchanged. Output ONLY the translation — no quotes, notes or explanations.`,
        [{ role: 'user', content: text }], 800);
      if (out) return { text: out, provider: ctx.ai.provider };
    }
    const src = guessLang(text);
    if (src === target) return { text, provider: 'none', same: true };
    const q = Buffer.from(text).subarray(0, 480).toString(); // MyMemory limit: 500 bytes
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${src}|${target}${process.env.MYMEMORY_EMAIL ? `&de=${encodeURIComponent(process.env.MYMEMORY_EMAIL)}` : ''}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const out = j?.responseData?.translatedText;
    if (!r.ok || Number(j.responseStatus) !== 200 || !out || /MYMEMORY WARNING/i.test(out)) {
      throw new Error(j?.responseDetails || 'Free translation limit reached — add an AI key for unlimited translation');
    }
    return { text: out, provider: 'mymemory' };
  }
  ctx.translate = translate;

  app.get('/api/languages', (_req, res) => res.json(LANGS));

  app.post('/api/translate', auth, async (req, res) => {
    const target = String(req.body?.target || req.user.lang || 'en');
    if (!LANGS[target]) return res.status(400).json({ error: 'Unsupported language' });
    let text = req.body?.text ? String(req.body.text).slice(0, 2000) : null;
    const messageId = Number(req.body?.messageId) || null;
    if (messageId) {
      const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
      if (!m || !db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(m.conversation_id, req.user.id)) return res.status(404).json({ error: 'Message not found' });
      if (m.deleted || m.view_once || !m.body) return res.status(400).json({ error: 'Nothing to translate' });
      const cached = cacheGet.get(messageId, target);
      if (cached) return res.json({ text: cached.text, target, cached: true });
      text = m.body;
    }
    if (!text || !text.trim()) return res.status(400).json({ error: 'Nothing to translate' });
    try {
      const out = await translate(text, target);
      if (messageId) cacheSet.run(messageId, target, out.text);
      res.json({ text: out.text, target, provider: out.provider });
    } catch (e) {
      const offline = e.name === 'TimeoutError' || /fetch failed|ENOTFOUND|ECONN/i.test(e.message);
      res.status(502).json({ error: offline ? 'Translation service unreachable — check the internet connection or add an AI key' : e.message || 'Translation failed' });
    }
  });
};

module.exports.LANGS = LANGS;
