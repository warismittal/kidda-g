// Shared voice recorder: MediaRecorder + live level meter + optional live transcript (Web Speech API).
// Used by chat voice notes, profile voice intros and voice statuses.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canTranscribe = !!SR;
export const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

const LOCALE = { en: 'en-IN', hi: 'hi-IN', pa: 'pa-IN', ur: 'ur-PK', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN' };
export const speechLocale = (lang = 'en') => LOCALE[lang] || lang;

/**
 * Start recording. Returns a controller:
 *   elapsed() → seconds recorded (excludes paused time)
 *   pause() / resume() / paused
 *   stop()   → Promise<{ blob, duration, mime, ext, transcript }>
 *   cancel()
 */
export async function startRecording({ transcribe = false, lang = 'en', onLevel, onTranscript, maxSeconds = 300 } = {}) {
  if (!canRecord) throw new Error('Voice recording needs a modern browser on https or localhost');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);

  // level meter
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC();
  const an = actx.createAnalyser();
  an.fftSize = 256;
  actx.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.frequencyBinCount);

  let acc = 0, last = Date.now(), paused = false, finished = false;
  const tick = setInterval(() => {
    const now = Date.now();
    if (!paused) acc += now - last;
    last = now;
    if (!paused && onLevel) {
      an.getByteTimeDomainData(buf);
      onLevel(buf.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 128);
    }
    if (acc / 1000 >= maxSeconds) ctl.autoStop?.();
  }, 100);

  // live transcript
  let finalText = '', interim = '', recog = null;
  if (transcribe && SR) {
    try {
      recog = new SR();
      recog.lang = speechLocale(lang);
      recog.continuous = true;
      recog.interimResults = true;
      recog.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
          else interim += r[0].transcript;
        }
        onTranscript?.((finalText + ' ' + interim).trim());
      };
      recog.onend = () => { if (!finished && !paused) try { recog.start(); } catch {} };
      recog.onerror = () => {};
      recog.start();
    } catch { recog = null; }
  }

  function cleanup() {
    finished = true;
    clearInterval(tick);
    try { recog?.stop(); } catch {}
    stream.getTracks().forEach((t) => t.stop());
    actx.close().catch(() => {});
  }

  const ctl = {
    get paused() { return paused; },
    elapsed: () => (acc + (paused ? 0 : Date.now() - last)) / 1000,
    pause() {
      if (paused || rec.state !== 'recording') return;
      rec.pause(); paused = true;
      try { recog?.stop(); } catch {}
    },
    resume() {
      if (!paused) return;
      rec.resume(); paused = false; last = Date.now();
      try { recog?.start(); } catch {}
    },
    stop() {
      return new Promise((resolve) => {
        const duration = Math.round(ctl.elapsed() * 10) / 10;
        rec.onstop = () => {
          cleanup();
          const type = rec.mimeType || mime || 'audio/webm';
          resolve({
            blob: new Blob(chunks, { type }), duration, mime: type,
            ext: type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm',
            transcript: (finalText + ' ' + interim).trim(),
          });
        };
        if (rec.state === 'paused') rec.resume();
        rec.stop();
      });
    },
    cancel() { rec.onstop = null; try { rec.stop(); } catch {} cleanup(); },
  };
  return ctl;
}
