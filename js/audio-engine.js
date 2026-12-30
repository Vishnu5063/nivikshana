// Nivikshana Audio Engine: Web Audio 5-Band EQ, CORS-safe playback, Live Visualizer,
// Sleep Timer, Playback Speed, Synced .LRC Lyrics, and Android/S24 Lock-Screen Media Session.
(function (global) {
  'use strict';

  const EQ_FREQS = [60, 230, 910, 3600, 14000];
  const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];
  const EQ_PRESETS = {
    Flat: [0, 0, 0, 0, 0],
    'Bass Boost': [6, 4, 0, 0, 1],
    Vocal: [-2, 1, 5, 4, 1],
    Treble: [-1, 0, 1, 4, 6],
    'Late Night': [3, 2, -1, -2, -3],
    Electronic: [5, 3, -1, 3, 5]
  };

  let streamEl = null;
  let localEl = null;
  let activeEl = null;
  let audioCtx = null;
  let sourceNode = null;
  let filters = [];
  let analyser = null;
  let eqWired = false;
  let vizRAF = null;
  let sleepTimerId = null;
  let sleepMode = 'off'; // off | minutes | eot

  function init(streamAudioEl, localAudioEl) {
    streamEl = streamAudioEl;
    localEl = localAudioEl || streamAudioEl;
    activeEl = streamEl;
    return streamEl;
  }

  function useElement(isLocal) {
    const next = isLocal ? localEl : streamEl;
    const prev = activeEl;
    if (prev && prev !== next) {
      try { prev.pause(); } catch {}
    }
    activeEl = next;
    return activeEl;
  }

  function getActive() { return activeEl || streamEl; }

  function tryWireWebAudio(gains) {
    if (!localEl || eqWired) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      sourceNode = audioCtx.createMediaElementSource(localEl);
      filters = EQ_FREQS.map((freq, idx) => {
        const f = audioCtx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.0;
        f.gain.value = gains?.[idx] || 0;
        return f;
      });
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;

      let prev = sourceNode;
      for (const f of filters) { prev.connect(f); prev = f; }
      prev.connect(analyser);
      analyser.connect(audioCtx.destination);
      eqWired = true;
    } catch (err) {
      console.warn('WebAudio EQ skipped:', err.message);
    }
  }

  function setEqGains(gains) {
    filters.forEach((f, i) => { f.gain.value = Number(gains[i]) || 0; });
  }

  function resumeCtx() {
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function startVisualizer(canvas) {
    stopVisualizer();
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const bins = new Uint8Array(analyser ? analyser.frequencyBinCount : 24);
    let tick = 0;

    const draw = () => {
      vizRAF = requestAnimationFrame(draw);
      const w = canvas.width = canvas.clientWidth * (window.devicePixelRatio || 1);
      const h = canvas.height = canvas.clientHeight * (window.devicePixelRatio || 1);
      ctx.clearRect(0, 0, w, h);

      const barCount = 24;
      const gap = w / barCount;
      const el = getActive();
      const isPlaying = el && !el.paused;
      let hasData = false;
      if (analyser && isPlaying && el === localEl) {
        analyser.getByteFrequencyData(bins);
        hasData = bins.some(v => v > 4);
      }

      tick += 0.08;
      for (let i = 0; i < barCount; i++) {
        let ratio = 0.08;
        if (hasData) {
          ratio = Math.max(0.1, bins[Math.min(bins.length - 1, i)] / 255);
        } else if (isPlaying) {
          ratio = 0.22 + 0.55 * Math.abs(Math.sin(tick + i * 0.42)) * Math.abs(Math.cos(tick * 0.6 + i * 0.18));
        }
        const bh = Math.max(4, ratio * (h - 6));
        const grad = ctx.createLinearGradient(0, h, 0, h - bh);
        grad.addColorStop(0, '#16A8B8');
        grad.addColorStop(1, '#20D49E');
        ctx.fillStyle = grad;
        const bw = Math.max(3, gap * 0.58);
        const x = i * gap + (gap - bw) / 2;
        ctx.beginPath();
        ctx.roundRect(x, h - bh - 2, bw, bh, 4);
        ctx.fill();
      }
    };
    draw();
  }

  function stopVisualizer() {
    if (vizRAF) { cancelAnimationFrame(vizRAF); vizRAF = null; }
  }

  function setSleepTimer(mode, onTrigger) {
    if (sleepTimerId) { clearTimeout(sleepTimerId); sleepTimerId = null; }
    sleepMode = mode;
    if (mode !== 'off' && mode !== 'eot') {
      const mins = Number(mode);
      if (mins > 0) {
        sleepTimerId = setTimeout(() => {
          sleepMode = 'off';
          const el = getActive();
          if (el) el.pause();
          if (onTrigger) onTrigger();
        }, mins * 60 * 1000);
      }
    }
  }

  function getSleepMode() { return sleepMode; }

  function updateMediaSession(track, handlers) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'Nivikshana',
        artist: track.artist || 'Unknown Artist',
        album: track.album || 'Nivikshana',
        artwork: track.art ? [{ src: track.art, sizes: '512x512', type: 'image/jpeg' }] : []
      });
      navigator.mediaSession.setActionHandler('play', handlers.play);
      navigator.mediaSession.setActionHandler('pause', handlers.pause);
      navigator.mediaSession.setActionHandler('previoustrack', handlers.prev);
      navigator.mediaSession.setActionHandler('nexttrack', handlers.next);
      navigator.mediaSession.setActionHandler('seekto', (d) => {
        const el = getActive();
        if (el && !isNaN(d.seekTime) && !track.isLive) el.currentTime = d.seekTime;
      });
    } catch {}
  }

  function parseLRC(raw) {
    if (!raw) return [];
    const lines = [];
    for (const row of raw.split(/\r?\n/)) {
      const m = row.match(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/);
      if (m) {
        const secs = Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number('0.' + m[3]) : 0);
        if (m[4].trim()) lines.push({ time: secs, text: m[4].trim() });
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  global.NIV_AUDIO = {
    EQ_FREQS, EQ_LABELS, EQ_PRESETS,
    init, useElement, getActive,
    tryWireWebAudio, setEqGains, resumeCtx,
    startVisualizer, stopVisualizer,
    setSleepTimer, getSleepMode,
    updateMediaSession, parseLRC, fmtTime
  };
})(window);
