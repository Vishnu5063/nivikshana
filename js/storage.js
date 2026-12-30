// Nivikshana local persistence: localStorage (library/playlists/EQ) + IndexedDB (local MP3/WAV/M4A/FLAC blobs)
(function (global) {
  'use strict';

  const STATE_KEY = 'nivikshana_state_v1';
  const DB_NAME = 'nivikshana_audio_db';
  const STORE = 'audio_files';

  function openDB() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async function saveAudioBlob(id, blob) {
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
  }

  async function getAudioBlob(id) {
    const db = await openDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  async function deleteAudioBlob(id) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      } catch { resolve(); }
    });
  }

  function defaultState() {
    return {
      liked: [],       // full track metadata objects
      recent: [],      // last 30 played tracks
      localTracks: [], // metadata for IndexedDB-stored audio files
      playlists: [
        { id: 'pl-favorites', name: 'Late Night Vibes', tracks: [] },
        { id: 'pl-workout', name: 'Focus & Workout', tracks: [] }
      ],
      lyricsMap: {},   // { trackId: raw LRC string }
      volume: 0.9,
      shuffle: false,
      repeat: 'off',   // off | all | one
      speed: 1.0,
      eqPreset: 'Flat',
      eqGains: [0, 0, 0, 0, 0] // 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return { ...defaultState(), ...parsed };
    } catch {
      return defaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  global.NIV_STORAGE = {
    loadState, saveState, defaultState,
    saveAudioBlob, getAudioBlob, deleteAudioBlob
  };
})(window);
