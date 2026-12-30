/* Nivikshana — Ad-Free Personal Music Player & Open Internet Radio PWA */
(function () {
  'use strict';

  const S = window.NIV_STORAGE;
  const P = window.NIV_PROVIDERS;
  const A = window.NIV_AUDIO;

  let state = S.loadState();
  const streamEl = document.getElementById('niv-audio');
  const localEl = document.getElementById('niv-local-audio') || streamEl;
  A.init(streamEl, localEl);
  const getAudio = () => A.getActive();
  streamEl.volume = state.volume ?? 0.9;
  localEl.volume = state.volume ?? 0.9;
  streamEl.playbackRate = state.speed ?? 1.0;
  localEl.playbackRate = state.speed ?? 1.0;

  const ui = {
    route: 'home', // home | search | radio | library
    searchQuery: '',
    searchTab: 'all', // all | audius | preview | radio
    searchResults: { audius: [], preview: [], radio: [], loading: false },
    homeTrending: [],
    homeGenre: 'All',
    homeRadio: [],
    homeLoading: true,
    radioFilter: 'Telugu',
    radioQuery: '',
    radioStations: [],
    radioLoading: false,
    libTab: 'playlists', // playlists | liked | local | recent
    activePlaylistId: null,
    queue: [],
    queueIdx: -1,
    currentTrack: null,
    npOpen: false,
    lyricsOpen: false,
    activeBlobUrl: null
  };

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function persist() { S.saveState(state); renderSidebarPlaylists(); }

  function toast(msg) {
    const r = document.getElementById('toast-root');
    if (!r) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    r.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.2s'; setTimeout(() => el.remove(), 220); }, 2400);
  }

  function isLiked(id) { return state.liked.some(t => t.id === id); }

  function toggleLike(track) {
    if (!track) return;
    if (isLiked(track.id)) {
      state.liked = state.liked.filter(t => t.id !== track.id);
      toast('Removed from Liked Songs');
    } else {
      state.liked.unshift({ ...track });
      toast('Saved to Liked Songs');
    }
    persist();
    syncPlayerChrome();
    if (ui.route === 'library' || ui.route === 'home') render();
    if (ui.npOpen) renderNowPlayingSheet();
  }

  function ICONS(name) {
    const m = {
      play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7V5z" fill="currentColor" stroke="none"/></svg>',
      pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/></svg>',
      heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7-4.4-9-9.1C1.4 7.7 3.8 4.5 7.4 4.5c2 0 3.5 1 4.6 2.5 1.1-1.5 2.6-2.5 4.6-2.5 3.6 0 6 3.2 4.4 6.9-2 4.7-9 9.1-9 9.1z"/></svg>',
      plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
      close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
      trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
      ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4"/></svg>',
      prev: '<svg viewBox="0 0 24 24"><path d="M6 6v12M18 6l-9 6 9 6V6z" fill="currentColor" stroke="none"/></svg>',
      next: '<svg viewBox="0 0 24 24"><path d="M18 6v12M6 6l9 6-9 6V6z" fill="currentColor" stroke="none"/></svg>',
      shuffle: '<svg viewBox="0 0 24 24"><path d="M16 4h4v4M4 20L20 4M20 16v4h-4M15 15l5 5M4 4l5 5"/></svg>',
      repeat: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4M3 11v-1a4 4 0 014-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 01-4 4H3"/></svg>',
      queue: '<svg viewBox="0 0 24 24"><path d="M4 7h12M4 12h12M4 17h8M17 15l3 2-3 2v-4z"/></svg>'
    };
    return m[name] || '';
  }

  function sourceBadge(track) {
    if (track.source === 'audius') return '<span class="badge-mini is-full">Full</span>';
    if (track.source === 'local') return '<span class="badge-mini is-full">Local</span>';
    if (track.source === 'radio') return '<span class="badge-mini is-live">Live</span>';
    if (track.source === 'preview') return '<span class="badge-mini is-preview">30s Preview</span>';
    return '';
  }

  function artHtml(track, fallbackChar = '♪') {
    const ch = track.source === 'radio' ? '📻' : fallbackChar;
    if (track.art) {
      return `<img src="${esc(track.art)}" alt="${esc(track.title)}" loading="lazy" onerror="this.replaceWith(document.createTextNode('${esc(ch)}'))" />`;
    }
    return ch === '📻' ? '📻' : esc((track.title || '♪').charAt(0).toUpperCase());
  }

  // ==================== PLAYBACK ENGINE ====================
  async function playQueueTrack(idx) {
    if (idx < 0 || idx >= ui.queue.length) return;
    ui.queueIdx = idx;
    const track = ui.queue[idx];
    ui.currentTrack = track;

    if (ui.activeBlobUrl) { URL.revokeObjectURL(ui.activeBlobUrl); ui.activeBlobUrl = null; }

    const isLocal = track.source === 'local';
    let url = track.streamUrl || '';
    if (isLocal) {
      const blob = await S.getAudioBlob(track.id);
      if (!blob) { toast('Audio file missing from browser storage'); return; }
      url = URL.createObjectURL(blob);
      ui.activeBlobUrl = url;
    }

    const audioEl = A.useElement(isLocal);
    audioEl.removeAttribute('crossorigin');
    audioEl.volume = state.volume ?? 0.9;
    audioEl.src = url;
    audioEl.playbackRate = track.isLive ? 1.0 : (state.speed || 1.0);

    try {
      if (isLocal) A.tryWireWebAudio(state.eqGains);
      A.resumeCtx();
      await audioEl.play();
    } catch (err) {
      console.warn('Playback warning:', err.message);
      if (track.source === 'radio') toast('Station unavailable or blocked — try another live station.');
      else toast('Tap Play to start audio (browser autoplay rule).');
    }

    // Add to recently played
    state.recent = [track, ...state.recent.filter(t => t.id !== track.id)].slice(0, 30);
    persist();
    syncPlayerChrome();
    A.updateMediaSession(track, {
      play: () => getAudio().play(),
      pause: () => getAudio().pause(),
      prev: playPrev,
      next: playNext
    });
    if (ui.npOpen) renderNowPlayingSheet();
    renderTrackHighlights();
  }

  function playList(tracks, startIdx = 0) {
    if (!tracks || !tracks.length) return;
    ui.queue = tracks.map(t => ({ ...t }));
    playQueueTrack(startIdx);
  }

  function playNext() {
    const audioEl = getAudio();
    if (!ui.queue.length) return;
    if (state.repeat === 'one' && ui.currentTrack && !ui.currentTrack.isLive) {
      audioEl.currentTime = 0; audioEl.play().catch(() => {}); return;
    }
    if (state.shuffle && ui.queue.length > 1) {
      let next = Math.floor(Math.random() * ui.queue.length);
      if (next === ui.queueIdx) next = (next + 1) % ui.queue.length;
      playQueueTrack(next); return;
    }
    if (ui.queueIdx + 1 < ui.queue.length) playQueueTrack(ui.queueIdx + 1);
    else if (state.repeat === 'all') playQueueTrack(0);
    else { audioEl.pause(); syncPlayerChrome(); }
  }

  function playPrev() {
    const audioEl = getAudio();
    if (!ui.queue.length) return;
    if (audioEl.currentTime > 3 && !ui.currentTrack?.isLive) { audioEl.currentTime = 0; return; }
    if (ui.queueIdx > 0) playQueueTrack(ui.queueIdx - 1);
    else playQueueTrack(ui.queue.length - 1);
  }

  function togglePlayPause() {
    if (!ui.currentTrack) {
      if (ui.homeTrending.length) playList(ui.homeTrending, 0);
      else if (state.localTracks.length) playList(state.localTracks, 0);
      else toast('Pick any song, radio station, or upload local music!');
      return;
    }
    const audioEl = getAudio();
    A.resumeCtx();
    if (audioEl.paused) audioEl.play().catch(() => toast('Press play again to resume.'));
    else audioEl.pause();
  }

  function syncPlayerChrome() {
    const audioEl = getAudio();
    const t = ui.currentTrack;
    const isPlaying = t && !audioEl.paused;
    document.getElementById('pb-title').textContent = t ? t.title : 'Nothing playing';
    document.getElementById('pb-artist').textContent = t ? t.artist : 'Pick any track, radio, or upload';
    document.getElementById('pb-art').innerHTML = t ? artHtml(t) : '♪';

    const playBtnIcon = isPlaying ? ICONS('pause') : ICONS('play');
    document.getElementById('btn-play').innerHTML = playBtnIcon;
    document.getElementById('btn-shuffle').classList.toggle('is-active', Boolean(state.shuffle));
    document.getElementById('btn-repeat').classList.toggle('is-active', state.repeat !== 'off');
    document.getElementById('btn-repeat').title = `Repeat: ${state.repeat}`;

    const lkBtn = document.getElementById('btn-like-now');
    lkBtn.classList.toggle('heart-btn', true);
    lkBtn.classList.toggle('is-liked', Boolean(t && isLiked(t.id)));

    const npPlay = document.getElementById('np-play-btn');
    if (npPlay) npPlay.innerHTML = playBtnIcon;
    const npLike = document.getElementById('np-like-btn');
    if (npLike) npLike.classList.toggle('is-liked', Boolean(t && isLiked(t.id)));
  }

  function renderTrackHighlights() {
    document.querySelectorAll('[data-track-id]').forEach(el => {
      el.classList.toggle('is-playing', Boolean(ui.currentTrack && el.dataset.trackId === ui.currentTrack.id));
    });
  }

  function attachAudioListeners(el) {
    el.addEventListener('play', () => { if (el === getAudio()) syncPlayerChrome(); });
    el.addEventListener('pause', () => { if (el === getAudio()) syncPlayerChrome(); });
    el.addEventListener('ended', () => {
      if (el !== getAudio()) return;
      if (A.getSleepMode() === 'eot') { A.setSleepTimer('off'); toast('Sleep timer paused playback.'); return; }
      playNext();
    });
    el.addEventListener('error', () => {
      if (el !== getAudio() || !ui.currentTrack) return;
      toast(`Stream error on "${ui.currentTrack.title}" — try another track.`);
    });
    el.addEventListener('timeupdate', () => {
      if (el !== getAudio()) return;
      const cur = el.currentTime || 0;
      const dur = ui.currentTrack?.isLive ? 0 : (el.duration || ui.currentTrack?.duration || 0);
      const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
      document.getElementById('time-cur').textContent = ui.currentTrack?.isLive ? 'LIVE' : A.fmtTime(cur);
      document.getElementById('time-dur').textContent = ui.currentTrack?.isLive ? '24/7' : A.fmtTime(dur);
      document.getElementById('seek-slider').value = pct;
      document.getElementById('pb-progress-fill').style.width = `${pct}%`;

      const npSeek = document.getElementById('np-seek-slider');
      if (npSeek) { npSeek.value = pct; }
      const npCur = document.getElementById('np-cur');
      if (npCur) npCur.textContent = ui.currentTrack?.isLive ? 'LIVE' : A.fmtTime(cur);
      const npDur = document.getElementById('np-dur');
      if (npDur) npDur.textContent = ui.currentTrack?.isLive ? '24/7' : A.fmtTime(dur);

      // Highlight active lyric line
      const lyBox = document.getElementById('np-lyrics');
      if (lyBox && ui.currentTrack) {
        const lines = A.parseLRC(state.lyricsMap[ui.currentTrack.id]);
        if (lines.length) {
          let activeIdx = 0;
          for (let i = 0; i < lines.length; i++) if (cur >= lines[i].time) activeIdx = i;
          lyBox.querySelectorAll('.lyric-line').forEach((node, idx) => {
            node.classList.toggle('is-active', idx === activeIdx);
          });
        }
      }
    });
  }
  attachAudioListeners(streamEl);
  if (localEl !== streamEl) attachAudioListeners(localEl);

  // ==================== NAVIGATION & VIEWS ====================
  function renderSidebarPlaylists() {
    const el = document.getElementById('side-playlists');
    if (!el) return;
    el.innerHTML = state.playlists.map(p => `<button type="button" class="side-pl-btn" data-open-pl="${esc(p.id)}">${esc(p.name)} (${p.tracks.length})</button>`).join('');
    el.querySelectorAll('[data-open-pl]').forEach(b => b.addEventListener('click', () => {
      ui.activePlaylistId = b.dataset.openPl; ui.libTab = 'playlists'; navigate('library', { keepPlaylist: true });
    }));
  }

  function navigate(route, { keepPlaylist = false, skipAutoLoad = false } = {}) {
    ui.route = route;
    if (route !== 'library' || !keepPlaylist) ui.activePlaylistId = null;
    history.replaceState(null, '', '#' + route);
    document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('is-active', el.dataset.nav === route));
    render();
    if (route === 'radio' && !skipAutoLoad && !ui.radioStations.length) loadRadio();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function greetingText() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  function renderCard(track, listAttr, idx) {
    const badge = track.source === 'audius' ? '<span class="media-badge">Full</span>'
      : track.source === 'preview' ? '<span class="media-badge is-preview">30s</span>'
      : track.source === 'radio' ? '<span class="media-badge is-live">Live</span>' : '';
    return `
      <article class="media-card" data-play-list="${esc(listAttr)}" data-play-idx="${idx}" data-track-id="${esc(track.id)}">
        <div class="media-art">
          ${artHtml(track)}
          ${badge}
          <span class="play-fab" aria-hidden="true">${ICONS('play')}</span>
        </div>
        <div class="media-title">${esc(track.title)}</div>
        <div class="media-sub">${esc(track.artist)}</div>
      </article>
    `;
  }

  function renderTrackRow(track, listAttr, idx, showRemovePl = '') {
    const playing = ui.currentTrack && ui.currentTrack.id === track.id;
    return `
      <div class="track-row ${playing ? 'is-playing' : ''}" data-play-list="${esc(listAttr)}" data-play-idx="${idx}" data-track-id="${esc(track.id)}">
        <div class="tr-art">${artHtml(track)}</div>
        <div class="tr-meta">
          <div class="tr-title">${esc(track.title)}</div>
          <div class="tr-sub">${sourceBadge(track)} <span>${esc(track.artist)}</span></div>
        </div>
        <div class="tr-actions">
          ${track.spotifySearchUrl ? `<a href="${esc(track.spotifySearchUrl)}" target="_blank" rel="noopener noreferrer" class="icon-btn" title="Open on Spotify" aria-label="Open on Spotify" onclick="event.stopPropagation()">${ICONS('ext')}</a>` : ''}
          <button type="button" class="icon-btn heart-btn ${isLiked(track.id) ? 'is-liked' : ''}" data-row-like="${esc(listAttr)}:${idx}" aria-label="Like">${ICONS('heart')}</button>
          <button type="button" class="icon-btn" data-row-add="${esc(listAttr)}:${idx}" title="Add to playlist / queue" aria-label="Add to playlist or queue">${ICONS('plus')}</button>
          ${showRemovePl ? `<button type="button" class="icon-btn" data-rm-pl="${esc(showRemovePl)}:${idx}" style="color:var(--danger)" title="Remove" aria-label="Remove from playlist">${ICONS('trash')}</button>` : ''}
        </div>
      </div>
    `;
  }

  function renderHomeView() {
    const genres = ['All', 'Electronic', 'Hip-Hop/Rap', 'Pop', 'Lo-Fi', 'Alternative', 'R&B/Soul'];
    return `
      <h1 class="hero-greeting">${greetingText()}</h1>
      <div class="notice-strip">
        <span><strong>Zero Ads · Open Streaming</strong> — Full Audius tracks, 40,000+ Live Radio stations, mainstream 30s previews &amp; local audio.</span>
        <button type="button" class="btn btn-surface btn-xs" id="home-embed-btn">Play Spotify Link</button>
      </div>

      <div class="quick-grid">
        <button type="button" class="quick-tile" id="qt-liked"><div class="quick-tile-art">♥</div><span class="quick-tile-title">Liked Songs${state.liked.length ? ` (${state.liked.length})` : ''}</span></button>
        <button type="button" class="quick-tile" id="qt-local"><div class="quick-tile-art" style="background:linear-gradient(135deg,#2a3b4c,#16a8b8);color:#fff">♫</div><span class="quick-tile-title">My Uploads${state.localTracks.length ? ` (${state.localTracks.length})` : ''}</span></button>
        <button type="button" class="quick-tile" id="qt-telugu"><div class="quick-tile-art" style="background:linear-gradient(135deg,#f0b24d,#e06f4e);color:#140e07">FM</div><span class="quick-tile-title">Telugu Radio</span></button>
        <button type="button" class="quick-tile" id="qt-hindi"><div class="quick-tile-art" style="background:linear-gradient(135deg,#7c6cf0,#20d49e);color:#fff">IN</div><span class="quick-tile-title">Hindi FM</span></button>
        <button type="button" class="quick-tile" id="qt-lofi"><div class="quick-tile-art" style="background:linear-gradient(135deg,#1d2d35,#20d49e);color:#fff">☾</div><span class="quick-tile-title">Lo-Fi Chill</span></button>
        <button type="button" class="quick-tile" id="qt-search"><div class="quick-tile-art" style="background:linear-gradient(135deg,#27303f,#52607a);color:#fff">⌕</div><span class="quick-tile-title">Search Music</span></button>
      </div>

      <div class="section-head">
        <div>
          <h2 class="section-title">Trending Full-Length Tracks</h2>
          <p class="section-sub">Open catalog via Audius — full songs, zero ads, instant seek</p>
        </div>
      </div>
      <div class="pill-strip" style="margin-bottom:12px">
        ${genres.map(g => `<button type="button" class="chip ${ui.homeGenre === g ? 'is-active' : ''}" data-home-genre="${esc(g)}">${esc(g)}</button>`).join('')}
      </div>
      ${ui.homeLoading ? `<div class="empty-state">Loading live full-length tracks...</div>` :
        ui.homeTrending.length ? `<div class="card-grid">${ui.homeTrending.slice(0, 10).map((t, i) => renderCard(t, 'homeTrending', i)).join('')}</div>` :
        `<div class="empty-state"><h4>Could not reach Audius right now</h4><p>Try Search, Live Radio, or upload your own MP3/M4A songs.</p><button type="button" class="btn btn-accent btn-sm" id="home-retry-btn">Retry</button></div>`}

      ${ui.homeRadio.length ? `
        <div class="section-head">
          <div><h2 class="section-title">Live Radio Stations</h2><p class="section-sub">24/7 ad-free HTTPS streams</p></div>
          <button type="button" class="btn btn-ghost btn-xs" data-nav="radio">Browse all →</button>
        </div>
        <div class="card-grid">${ui.homeRadio.slice(0, 5).map((t, i) => renderCard(t, 'homeRadio', i)).join('')}</div>
      ` : ''}

      ${state.recent.length ? `
        <div class="section-head"><h2 class="section-title">Recently Played</h2></div>
        <div class="track-list">${state.recent.slice(0, 6).map((t, i) => renderTrackRow(t, 'recent', i)).join('')}</div>
      ` : ''}
    `;
  }

  function renderSearchView() {
    const r = ui.searchResults;
    const moods = ['Telugu', 'Hindi', 'Anirudh', 'Arijit Singh', 'Lo-Fi', 'Electronic', 'Chill', 'Workout', 'Tamil', 'Pop'];
    const total = r.audius.length + r.preview.length + r.radio.length;

    return `
      <h1 class="hero-greeting" style="font-size:22px;margin-bottom:10px">Search Music &amp; Radio</h1>
      <form id="page-search-form" style="display:flex;gap:8px;margin-bottom:12px">
        <input type="search" id="page-search-input" value="${esc(ui.searchQuery)}" placeholder="Search songs, artists, Telugu, Hindi, Lo-Fi..." style="flex:1;min-width:0;height:44px;padding:0 16px;border-radius:var(--r-pill);background:var(--card);border:1px solid var(--border-strong);outline:none" />
        <button type="submit" class="btn btn-accent" style="height:44px">Search</button>
      </form>

      <div class="pill-strip" style="margin-bottom:14px">
        ${moods.map(m => `<button type="button" class="chip" data-quick-search="${esc(m)}">${esc(m)}</button>`).join('')}
      </div>

      ${ui.searchQuery ? `
        <div class="pill-strip" style="margin-bottom:14px">
          <button type="button" class="chip ${ui.searchTab === 'all' ? 'is-active' : ''}" data-stab="all">All (${total})</button>
          <button type="button" class="chip ${ui.searchTab === 'audius' ? 'is-active' : ''}" data-stab="audius">Full Tracks (${r.audius.length})</button>
          <button type="button" class="chip ${ui.searchTab === 'preview' ? 'is-active' : ''}" data-stab="preview">Mainstream Previews (${r.preview.length})</button>
          <button type="button" class="chip ${ui.searchTab === 'radio' ? 'is-active' : ''}" data-stab="radio">Live Radio (${r.radio.length})</button>
        </div>
      ` : ''}

      ${r.loading ? `<div class="empty-state">Searching Audius, Apple Music catalog &amp; Live Radio...</div>` :
        !ui.searchQuery ? `<div class="empty-state"><h4>Discover music across the internet</h4><p>Search full-length independent tracks (Audius), mainstream song previews (iTunes), or live radio stations — or tap any mood above.</p></div>` :
        total === 0 ? `<div class="empty-state"><h4>No matches for "${esc(ui.searchQuery)}"</h4><p>Try another artist, song title, or genre.</p></div>` : `
          ${(ui.searchTab === 'all' || ui.searchTab === 'audius') && r.audius.length ? `
            <div class="section-head"><h2 class="section-title">Full-Length Tracks (Audius)</h2></div>
            <div class="track-list">${r.audius.map((t, i) => renderTrackRow(t, 'srAudius', i)).join('')}</div>
          ` : ''}
          ${(ui.searchTab === 'all' || ui.searchTab === 'preview') && r.preview.length ? `
            <div class="section-head"><div><h2 class="section-title">Mainstream Catalog (30s Official Previews)</h2><p class="section-sub">Tap the link icon on any track to open full song on Spotify</p></div></div>
            <div class="track-list">${r.preview.map((t, i) => renderTrackRow(t, 'srPreview', i)).join('')}</div>
          ` : ''}
          ${(ui.searchTab === 'all' || ui.searchTab === 'radio') && r.radio.length ? `
            <div class="section-head"><h2 class="section-title">Live Radio Stations</h2></div>
            <div class="track-list">${r.radio.map((t, i) => renderTrackRow(t, 'srRadio', i)).join('')}</div>
          ` : ''}
        `}
    `;
  }

  function renderRadioView() {
    const filters = ['Telugu', 'Hindi', 'Tamil', 'India', 'Lo-Fi', 'Bollywood', 'Pop', 'Chill', 'Jazz', 'Classical'];
    return `
      <div class="section-head" style="margin-top:0">
        <div>
          <h1 class="hero-greeting" style="font-size:22px">Live Internet Radio</h1>
          <p class="section-sub">24/7 free HTTPS streams from 40,000+ worldwide stations</p>
        </div>
      </div>
      <form id="radio-search-form" style="display:flex;gap:8px;margin-bottom:12px">
        <input type="search" id="radio-search-input" value="${esc(ui.radioQuery)}" placeholder="Search station name..." style="flex:1;min-width:0;height:40px;padding:0 14px;border-radius:var(--r-pill);background:var(--card);border:1px solid var(--border-strong);outline:none" />
        <button type="submit" class="btn btn-accent btn-sm" style="height:40px">Find</button>
      </form>
      <div class="pill-strip" style="margin-bottom:14px">
        ${filters.map(f => `<button type="button" class="chip ${ui.radioFilter === f ? 'is-active' : ''}" data-rad-filter="${esc(f)}">${esc(f)}</button>`).join('')}
      </div>
      ${ui.radioLoading ? `<div class="empty-state">Tuning into ${esc(ui.radioFilter)} stations...</div>` :
        `<div class="card-grid">${ui.radioStations.map((st, i) => renderCard(st, 'radioStations', i)).join('')}</div>`}
    `;
  }

  function renderLibraryView() {
    if (ui.activePlaylistId) {
      const pl = state.playlists.find(p => p.id === ui.activePlaylistId);
      if (pl) {
        return `
          <button type="button" class="btn btn-ghost btn-xs" id="back-lib" style="margin-bottom:8px">← Back to Library</button>
          <div class="section-head" style="margin-top:0">
            <div><h1 class="hero-greeting" style="font-size:22px">${esc(pl.name)}</h1><p class="section-sub">${pl.tracks.length} tracks</p></div>
            <div style="display:flex;gap:8px">
              ${pl.tracks.length ? `<button type="button" class="btn btn-accent btn-sm" id="play-all-pl">Play All</button>` : ''}
              <button type="button" class="btn btn-danger btn-sm" id="del-pl">Delete</button>
            </div>
          </div>
          ${pl.tracks.length ? `<div class="track-list">${pl.tracks.map((t, i) => renderTrackRow(t, 'activePl', i, pl.id)).join('')}</div>` :
            `<div class="empty-state"><h4>Empty playlist</h4><p>Tap + next to any song, radio station, or upload to add it here.</p></div>`}
        `;
      }
    }

    return `
      <div class="section-head" style="margin-top:0">
        <h1 class="hero-greeting" style="font-size:22px">Your Library</h1>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn btn-surface btn-sm" id="lib-new-pl">+ Playlist</button>
          <button type="button" class="btn btn-accent btn-sm" id="lib-upload-btn">+ Upload</button>
        </div>
      </div>

      <div class="pill-strip" style="margin-bottom:14px">
        <button type="button" class="chip ${ui.libTab === 'playlists' ? 'is-active' : ''}" data-ltab="playlists">Playlists (${state.playlists.length})</button>
        <button type="button" class="chip ${ui.libTab === 'liked' ? 'is-active' : ''}" data-ltab="liked">Liked (${state.liked.length})</button>
        <button type="button" class="chip ${ui.libTab === 'local' ? 'is-active' : ''}" data-ltab="local">Local Files (${state.localTracks.length})</button>
        <button type="button" class="chip ${ui.libTab === 'recent' ? 'is-active' : ''}" data-ltab="recent">Recent (${state.recent.length})</button>
      </div>

      ${ui.libTab === 'playlists' ? `
        <div class="card-grid">
          ${state.playlists.map(p => `
            <article class="media-card" data-open-pl-card="${esc(p.id)}">
              <div class="media-art">${p.tracks[0]?.art ? `<img src="${esc(p.tracks[0].art)}" alt="${esc(p.name)}" loading="lazy" onerror="this.replaceWith(document.createTextNode('♫'))" />` : '♫'}</div>
              <div class="media-title">${esc(p.name)}</div>
              <div class="media-sub">${p.tracks.length} tracks</div>
            </article>
          `).join('')}
        </div>
      ` : ''}

      ${ui.libTab === 'liked' ? (state.liked.length ? `<div class="track-list">${state.liked.map((t, i) => renderTrackRow(t, 'liked', i)).join('')}</div>` :
        `<div class="empty-state"><h4>No liked songs yet</h4><p>Tap the heart icon on any track or live radio station.</p></div>`) : ''}

      ${ui.libTab === 'local' ? `
        <label class="empty-state" style="display:block;cursor:pointer;margin-bottom:14px;padding:24px">
          <input type="file" accept="audio/*" multiple id="local-audio-input" hidden />
          <h4>Drop MP3, M4A, WAV, OGG, or FLAC files here</h4>
          <p style="margin:4px 0 0">Stored privately in your phone's IndexedDB — full ad-free offline playback with 5-band Equalizer!</p>
        </label>
        ${state.localTracks.length ? `<div class="track-list">${state.localTracks.map((t, i) => renderTrackRow(t, 'local', i)).join('')}</div>` : ''}
      ` : ''}

      ${ui.libTab === 'recent' ? (state.recent.length ? `<div class="track-list">${state.recent.map((t, i) => renderTrackRow(t, 'recent', i)).join('')}</div>` :
        `<div class="empty-state"><h4>Nothing played yet</h4><p>Start streaming from Home, Search, or Live Radio.</p></div>`) : ''}
    `;
  }

  function resolveList(name) {
    if (name === 'homeTrending') return ui.homeTrending;
    if (name === 'homeRadio') return ui.homeRadio;
    if (name === 'srAudius') return ui.searchResults.audius;
    if (name === 'srPreview') return ui.searchResults.preview;
    if (name === 'srRadio') return ui.searchResults.radio;
    if (name === 'radioStations') return ui.radioStations;
    if (name === 'liked') return state.liked;
    if (name === 'local') return state.localTracks;
    if (name === 'recent') return state.recent;
    if (name === 'activePl') return state.playlists.find(p => p.id === ui.activePlaylistId)?.tracks || [];
    return [];
  }

  // ==================== FULL-SCREEN NOW PLAYING SHEET ====================
  function renderNowPlayingSheet() {
    const audioEl = getAudio();
    const root = document.getElementById('nowplaying-root');
    const t = ui.currentTrack;
    if (!ui.npOpen || !t) { root.hidden = true; A.stopVisualizer(); return; }
    root.hidden = false;
    const isPlaying = !audioEl.paused;
    const lyrics = A.parseLRC(state.lyricsMap[t.id]);
    const dur = t.isLive ? 0 : (audioEl.duration || t.duration || 0);
    const pct = dur > 0 ? Math.min(100, ((audioEl.currentTime || 0) / dur) * 100) : 0;

    root.innerHTML = `
      <div class="np-head">
        <button type="button" class="icon-btn" id="np-close" aria-label="Minimize player">${ICONS('down')}</button>
        <div style="text-align:center">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent)">Now Playing</div>
          <div style="font-size:12px;color:var(--ink-2)">${esc(t.album || 'Nivikshana')}</div>
        </div>
        <button type="button" class="icon-btn" id="np-add-pl" title="Add to playlist" aria-label="Add to playlist">${ICONS('plus')}</button>
      </div>

      <div class="np-body">
        <div class="np-art-wrap">${artHtml(t)}</div>
        <canvas id="np-viz"></canvas>

        <div class="np-info">
          <div style="min-width:0">
            <h2>${esc(t.title)}</h2>
            <p>${sourceBadge(t)} ${esc(t.artist)}</p>
          </div>
          <button type="button" class="icon-btn heart-btn ${isLiked(t.id) ? 'is-liked' : ''}" id="np-like-btn" aria-label="Like track">${ICONS('heart')}</button>
        </div>

        <div class="np-seek">
          <input type="range" id="np-seek-slider" min="0" max="100" value="${pct}" step="0.1" aria-label="Seek position" ${t.isLive ? 'disabled' : ''} />
          <div class="np-times tabular"><span id="np-cur">${t.isLive ? 'LIVE' : A.fmtTime(audioEl.currentTime)}</span><span id="np-dur">${t.isLive ? '24/7' : A.fmtTime(dur)}</span></div>
        </div>

        <div class="np-controls">
          <button type="button" class="pbtn ${state.shuffle ? 'is-active' : ''}" id="np-shuf" aria-label="Toggle shuffle">${ICONS('shuffle')}</button>
          <button type="button" class="pbtn" id="np-prev" aria-label="Previous track">${ICONS('prev')}</button>
          <button type="button" class="pbtn-play np-play" id="np-play-btn" aria-label="${isPlaying ? 'Pause' : 'Play'}">${isPlaying ? ICONS('pause') : ICONS('play')}</button>
          <button type="button" class="pbtn" id="np-next" aria-label="Next track">${ICONS('next')}</button>
          <button type="button" class="pbtn ${state.repeat !== 'off' ? 'is-active' : ''}" id="np-rep" aria-label="Repeat mode: ${state.repeat}">${ICONS('repeat')}</button>
        </div>

        <div class="np-tools">
          <button type="button" class="chip" id="np-eq-btn">EQ · ${esc(state.eqPreset)}</button>
          <button type="button" class="chip" id="np-speed-btn">${state.speed}× Speed</button>
          <button type="button" class="chip" id="np-sleep-btn">Sleep: ${esc(A.getSleepMode())}</button>
          <button type="button" class="chip ${ui.lyricsOpen ? 'is-active' : ''}" id="np-lyrics-btn">Lyrics</button>
          <button type="button" class="chip" id="np-queue-btn">Queue</button>
          ${t.spotifySearchUrl ? `<a href="${esc(t.spotifySearchUrl)}" target="_blank" rel="noopener noreferrer" class="chip" style="color:var(--accent)">Open on Spotify ↗</a>` : ''}
        </div>

        ${ui.lyricsOpen ? `
          <div class="lyrics-box" id="np-lyrics">
            ${lyrics.length ? lyrics.map(l => `<div class="lyric-line" data-seek-sec="${l.time}">${esc(l.text)}</div>`).join('') :
              `<div style="text-align:center;color:var(--ink-2);font-size:12.5px">No synced lyrics yet.<br/><button type="button" class="btn btn-surface btn-xs" id="np-paste-lrc" style="margin-top:8px">Paste .LRC Lyrics</button></div>`}
          </div>
        ` : ''}
      </div>
    `;

    A.startVisualizer(document.getElementById('np-viz'));
    root.querySelector('#np-close').addEventListener('click', () => { ui.npOpen = false; renderNowPlayingSheet(); });
    root.querySelector('#np-play-btn').addEventListener('click', togglePlayPause);
    root.querySelector('#np-prev').addEventListener('click', playPrev);
    root.querySelector('#np-next').addEventListener('click', playNext);
    root.querySelector('#np-shuf').addEventListener('click', () => { state.shuffle = !state.shuffle; persist(); syncPlayerChrome(); renderNowPlayingSheet(); });
    root.querySelector('#np-rep').addEventListener('click', () => {
      state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
      persist(); syncPlayerChrome(); renderNowPlayingSheet(); toast(`Repeat: ${state.repeat}`);
    });
    root.querySelector('#np-like-btn').addEventListener('click', () => toggleLike(t));
    root.querySelector('#np-add-pl').addEventListener('click', () => openTrackMenuModal(t));
    root.querySelector('#np-eq-btn').addEventListener('click', openEqModal);
    root.querySelector('#np-queue-btn').addEventListener('click', openQueueDrawer);
    root.querySelector('#np-speed-btn').addEventListener('click', () => {
      const speeds = [0.75, 1, 1.25, 1.5, 2];
      state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length];
      getAudio().playbackRate = t.isLive ? 1 : state.speed;
      persist(); renderNowPlayingSheet(); toast(`Speed: ${state.speed}×`);
    });
    root.querySelector('#np-sleep-btn').addEventListener('click', () => {
      const modes = ['off', '15', '30', '45', '60', 'eot'];
      const next = modes[(modes.indexOf(A.getSleepMode()) + 1) % modes.length];
      A.setSleepTimer(next, () => { toast('Sleep timer paused playback'); syncPlayerChrome(); });
      renderNowPlayingSheet(); toast(`Sleep timer: ${next === 'eot' ? 'End of track' : next === 'off' ? 'Off' : next + ' min'}`);
    });
    root.querySelector('#np-lyrics-btn').addEventListener('click', () => { ui.lyricsOpen = !ui.lyricsOpen; renderNowPlayingSheet(); });
    root.querySelector('#np-seek-slider').addEventListener('input', (e) => {
      const el = getAudio();
      const d = el.duration || t.duration || 0;
      if (d && !t.isLive) el.currentTime = (Number(e.target.value) / 100) * d;
    });
    root.querySelectorAll('[data-seek-sec]').forEach(el => el.addEventListener('click', () => {
      if (!t.isLive) getAudio().currentTime = Number(el.dataset.seekSec);
    }));
    const lrcBtn = root.querySelector('#np-paste-lrc');
    if (lrcBtn) lrcBtn.addEventListener('click', () => openLrcModal(t));
  }

  // ==================== MODALS & DRAWERS ====================
  function openModal({ title, bodyHtml, footHtml = '', onMount = null }) {
    const r = document.getElementById('modal-root');
    r.innerHTML = `<div class="modal-backdrop" id="m-bd"><div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" id="m-x" aria-label="Close modal">${ICONS('close')}</button></div><div class="modal-body">${bodyHtml}</div>${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}</div></div>`;
    const close = () => { r.innerHTML = ''; };
    r.querySelector('#m-x').addEventListener('click', close);
    r.querySelector('#m-bd').addEventListener('click', e => { if (e.target.id === 'm-bd') close(); });
    if (onMount) onMount(r, close);
  }

  function openQueueDrawer() {
    const r = document.getElementById('drawer-root');
    r.innerHTML = `<div class="drawer-backdrop" id="d-bd"><div class="drawer-panel"><div class="modal-head"><h3>Queue (${ui.queue.length})</h3><button type="button" class="icon-btn" id="d-x" aria-label="Close queue">${ICONS('close')}</button></div><div class="modal-body">
      ${ui.queue.length ? ui.queue.map((t, i) => `
        <div class="track-row ${i === ui.queueIdx ? 'is-playing' : ''}" data-q-play="${i}">
          <div class="tr-art">${artHtml(t)}</div>
          <div class="tr-meta"><div class="tr-title">${esc(t.title)}</div><div class="tr-sub">${esc(t.artist)}</div></div>
          <button type="button" class="icon-btn" data-q-rm="${i}" aria-label="Remove from queue">${ICONS('close')}</button>
        </div>`).join('') : `<div class="empty-state">Queue is empty</div>`}
    </div></div></div>`;
    const close = () => { r.innerHTML = ''; };
    r.querySelector('#d-x').addEventListener('click', close);
    r.querySelector('#d-bd').addEventListener('click', e => { if (e.target.id === 'd-bd') close(); });
    r.querySelectorAll('[data-q-play]').forEach(el => el.addEventListener('click', e => { if (e.target.closest('[data-q-rm]')) return; playQueueTrack(+el.dataset.qPlay); close(); }));
    r.querySelectorAll('[data-q-rm]').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation(); const i = +btn.dataset.qRm; ui.queue.splice(i, 1); if (i < ui.queueIdx) ui.queueIdx--; close(); openQueueDrawer();
    }));
  }

  function openEqModal() {
    openModal({
      title: '5-Band Equalizer',
      bodyHtml: `
        <p style="margin-top:0;font-size:12px;color:var(--ink-2)">Active on local uploaded audio files (Android/Desktop Chrome Web Audio). Online radio and streams bypass EQ to avoid CORS blocking.</p>
        <div class="eq-presets">
          ${Object.keys(A.EQ_PRESETS).map(pr => `<button type="button" class="chip ${state.eqPreset === pr ? 'is-active' : ''}" data-eq-p="${esc(pr)}">${esc(pr)}</button>`).join('')}
        </div>
        <div class="eq-grid">
          ${A.EQ_LABELS.map((lbl, i) => `
            <div class="eq-band">
              <strong class="tabular" id="eq-v-${i}">${state.eqGains[i] > 0 ? '+' : ''}${state.eqGains[i]}dB</strong>
              <input type="range" min="-10" max="10" step="1" value="${state.eqGains[i]}" data-eq-i="${i}" aria-label="${lbl} gain" />
              <span>${lbl}</span>
            </div>`).join('')}
        </div>`,
      onMount(r) {
        r.querySelectorAll('[data-eq-p]').forEach(b => b.addEventListener('click', () => {
          state.eqPreset = b.dataset.eqP; state.eqGains = [...A.EQ_PRESETS[state.eqPreset]];
          A.setEqGains(state.eqGains); persist(); openEqModal();
        }));
        r.querySelectorAll('[data-eq-i]').forEach(inp => inp.addEventListener('input', () => {
          const i = +inp.dataset.eqI; state.eqGains[i] = Number(inp.value); state.eqPreset = 'Custom';
          r.querySelector(`#eq-v-${i}`).textContent = `${state.eqGains[i] > 0 ? '+' : ''}${state.eqGains[i]}dB`;
          A.setEqGains(state.eqGains); persist();
        }));
      }
    });
  }

  function openSpotifyEmbedModal() {
    openModal({
      title: 'Play Official Spotify Link',
      bodyHtml: `
        <p style="margin-top:0;font-size:12.5px;color:var(--ink-2)">Paste any official <code>open.spotify.com</code> track, album, playlist, or artist link to open Spotify's official authorized embed player.</p>
        <form id="sp-form" style="display:flex;gap:8px;margin-bottom:12px">
          <input id="sp-url" placeholder="https://open.spotify.com/track/..." aria-label="Spotify URL" style="flex:1;min-width:0;padding:9px 12px;border-radius:var(--r-pill);border:1px solid var(--border-strong);background:var(--bg-2)" />
          <button type="submit" class="btn btn-accent btn-sm" id="sp-load">Load</button>
        </form>
        <div id="sp-frame"></div>`,
      onMount(r) {
        r.querySelector('#sp-form').addEventListener('submit', (e) => {
          e.preventDefault();
          const embed = P.parseSpotifyEmbedUrl(r.querySelector('#sp-url').value);
          if (!embed) { toast('Paste a valid open.spotify.com link'); return; }
          getAudio().pause();
          r.querySelector('#sp-frame').innerHTML = `<iframe src="${esc(embed)}" width="100%" height="352" style="border:0;border-radius:14px" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`;
        });
      }
    });
  }

  function openTrackMenuModal(track) {
    openModal({
      title: track.title,
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px">
          <button type="button" class="btn btn-surface btn-full" id="tm-queue">Add to Playing Queue</button>
          <button type="button" class="btn btn-surface btn-full" id="tm-lrc">Paste Synced .LRC Lyrics</button>
          ${track.spotifySearchUrl ? `<a href="${esc(track.spotifySearchUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-accent btn-full">Open Full Track on Spotify ↗</a>` : ''}
        </div>
        <strong style="font-size:12px;color:var(--ink-2);display:block;margin-bottom:6px">Add to Playlist</strong>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${state.playlists.map(p => `<button type="button" class="btn btn-surface btn-sm" style="justify-content:space-between" data-add-to-pl="${esc(p.id)}"><span>${esc(p.name)}</span><span>+</span></button>`).join('')}
        </div>`,
      onMount(r, close) {
        r.querySelector('#tm-queue').addEventListener('click', () => { ui.queue.push({ ...track }); toast('Added to Queue'); close(); });
        r.querySelector('#tm-lrc').addEventListener('click', () => { close(); openLrcModal(track); });
        r.querySelectorAll('[data-add-to-pl]').forEach(b => b.addEventListener('click', () => {
          const pl = state.playlists.find(p => p.id === b.dataset.addToPl);
          if (pl && !pl.tracks.some(x => x.id === track.id)) { pl.tracks.push({ ...track }); persist(); toast(`Added to ${pl.name}`); }
          close();
        }));
      }
    });
  }

  function openLrcModal(track) {
    openModal({
      title: `Lyrics — ${track.title}`,
      bodyHtml: `<div class="field"><label>Paste .LRC formatted lyrics (e.g. [00:12.50] First line)</label><textarea id="lrc-ta" style="min-height:180px">${esc(state.lyricsMap[track.id] || '')}</textarea></div>`,
      footHtml: `<button type="button" class="btn btn-accent btn-sm" id="lrc-save">Save Lyrics</button>`,
      onMount(r, close) {
        r.querySelector('#lrc-save').addEventListener('click', () => {
          state.lyricsMap[track.id] = r.querySelector('#lrc-ta').value;
          persist(); close(); if (ui.npOpen) renderNowPlayingSheet(); toast('Synced lyrics saved!');
        });
      }
    });
  }

  function openNewPlaylistModal() {
    openModal({
      title: 'Create Playlist',
      bodyHtml: `<div class="field"><label>Playlist Name</label><input id="pl-name" placeholder="e.g. Telugu Roadtrip, Gym Phonk" /></div>`,
      footHtml: `<button type="button" class="btn btn-accent btn-sm" id="pl-create">Create</button>`,
      onMount(r, close) {
        r.querySelector('#pl-create').addEventListener('click', () => {
          const n = r.querySelector('#pl-name').value.trim(); if (!n) return;
          state.playlists.unshift({ id: 'pl-' + Date.now(), name: n, tracks: [] });
          persist(); close(); render(); toast(`Created "${n}"`);
        });
      }
    });
  }

  function openSettingsModal() {
    openModal({
      title: 'Nivikshana Settings',
      bodyHtml: `
        <p style="margin-top:0;font-size:12.5px;color:var(--ink-2)">All playlists, liked tracks, lyrics, and uploaded MP3/M4A/WAV/FLAC files stay private in your browser.</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="btn btn-surface btn-full" id="st-eq">Open 5-Band Equalizer</button>
          <button type="button" class="btn btn-surface btn-full" id="st-sp">Play Official Spotify Link</button>
          <button type="button" class="btn btn-accent btn-full" id="st-export">Export Library JSON Backup</button>
        </div>`,
      onMount(r, close) {
        r.querySelector('#st-eq').addEventListener('click', () => { close(); openEqModal(); });
        r.querySelector('#st-sp').addEventListener('click', () => { close(); openSpotifyEmbedModal(); });
        r.querySelector('#st-export').addEventListener('click', () => {
          const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'nivikshana-backup.json'; a.click();
          toast('Exported backup JSON');
        });
      }
    });
  }

  async function handleLocalFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(f.name));
    if (!files.length) return;
    let added = 0;
    for (const f of files) {
      const id = 'loc-' + Date.now() + '-' + added;
      await S.saveAudioBlob(id, f);
      const cleanTitle = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      state.localTracks.unshift({ id, title: cleanTitle, artist: 'Local File', album: 'On-Device Library', art: '', duration: 0, streamUrl: '', source: 'local', isLive: false });
      added++;
    }
    persist();
    ui.route = 'library'; ui.libTab = 'local'; render();
    toast(`Added ${added} local song(s) — zero ads!`);
  }

  // ==================== DATA LOADERS ====================
  async function loadHomeData(genre = 'All') {
    ui.homeLoading = true; ui.homeGenre = genre; if (ui.route === 'home') render();
    try {
      const [trending, radio] = await Promise.all([
        P.fetchAudiusTrending(genre, 15).catch(() => []),
        ui.homeRadio.length ? Promise.resolve(ui.homeRadio) : P.fetchRadioStations({ tag: 'lofi', limit: 6 }).catch(() => P.FALLBACK_RADIO)
      ]);
      ui.homeTrending = trending;
      ui.homeRadio = radio.length ? radio : P.FALLBACK_RADIO;
    } catch { ui.homeRadio = P.FALLBACK_RADIO; }
    ui.homeLoading = false;
    if (ui.route === 'home') render();
  }

  async function runSearch(query) {
    const q = (query || '').trim();
    ui.searchQuery = q;
    ui.searchTab = 'all';
    const gs = document.getElementById('global-search');
    if (gs && gs.value !== q) gs.value = q;
    if (!q) { render(); return; }
    ui.searchResults.loading = true;
    ui.route = 'search';
    history.replaceState(null, '', '#search');
    document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('is-active', el.dataset.nav === 'search'));
    render();
    const [aud, itu, rad] = await Promise.all([
      P.searchAudius(q, 14).catch(() => []),
      P.searchItunes(q, 14).catch(() => []),
      P.fetchRadioStations({ query: q, limit: 12 }).catch(() => [])
    ]);
    ui.searchResults = { audius: aud, preview: itu, radio: rad, loading: false };
    render();
  }

  async function loadRadio(filter = ui.radioFilter, q = ui.radioQuery) {
    ui.radioFilter = filter; ui.radioQuery = q; ui.radioLoading = true; if (ui.route === 'radio') render();
    const opts = { limit: 24 };
    if (q) opts.query = q;
    else if (filter === 'India') opts.country = 'IN';
    else if (['Telugu', 'Hindi', 'Tamil'].includes(filter)) opts.language = filter.toLowerCase();
    else opts.tag = filter.toLowerCase();
    ui.radioStations = await P.fetchRadioStations(opts).catch(() => P.FALLBACK_RADIO);
    ui.radioLoading = false;
    if (ui.route === 'radio') render();
  }

  // ==================== RENDER & BIND ====================
  function render() {
    const root = document.getElementById('view-root');
    if (ui.route === 'home') root.innerHTML = renderHomeView();
    else if (ui.route === 'search') root.innerHTML = renderSearchView();
    else if (ui.route === 'radio') root.innerHTML = renderRadioView();
    else if (ui.route === 'library') root.innerHTML = renderLibraryView();
    bindViewEvents();
  }

  function bindViewEvents() {
    const root = document.getElementById('view-root');

    root.querySelectorAll('[data-play-list]').forEach(el => el.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      playList(resolveList(el.dataset.playList), +el.dataset.playIdx);
    }));
    root.querySelectorAll('[data-row-like]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const [ln, idx] = b.dataset.rowLike.split(':');
      toggleLike(resolveList(ln)[+idx]);
    }));
    root.querySelectorAll('[data-row-add]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const [ln, idx] = b.dataset.rowAdd.split(':');
      const t = resolveList(ln)[+idx];
      if (t) openTrackMenuModal(t);
    }));
    root.querySelectorAll('[data-rm-pl]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const [plId, idx] = b.dataset.rmPl.split(':');
      const pl = state.playlists.find(p => p.id === plId);
      if (pl) { pl.tracks.splice(+idx, 1); persist(); render(); }
    }));

    // Home
    root.querySelectorAll('[data-home-genre]').forEach(b => b.addEventListener('click', () => loadHomeData(b.dataset.homeGenre)));
    const hRetry = root.querySelector('#home-retry-btn'); if (hRetry) hRetry.addEventListener('click', () => loadHomeData(ui.homeGenre));
    const hEmbed = root.querySelector('#home-embed-btn'); if (hEmbed) hEmbed.addEventListener('click', openSpotifyEmbedModal);
    const qtLiked = root.querySelector('#qt-liked'); if (qtLiked) qtLiked.addEventListener('click', () => { ui.libTab = 'liked'; navigate('library'); });
    const qtLocal = root.querySelector('#qt-local'); if (qtLocal) qtLocal.addEventListener('click', () => { ui.libTab = 'local'; navigate('library'); });
    const qtTel = root.querySelector('#qt-telugu'); if (qtTel) qtTel.addEventListener('click', () => { navigate('radio', { skipAutoLoad: true }); loadRadio('Telugu', ''); });
    const qtHin = root.querySelector('#qt-hindi'); if (qtHin) qtHin.addEventListener('click', () => { navigate('radio', { skipAutoLoad: true }); loadRadio('Hindi', ''); });
    const qtLofi = root.querySelector('#qt-lofi'); if (qtLofi) qtLofi.addEventListener('click', () => { navigate('radio', { skipAutoLoad: true }); loadRadio('Lo-Fi', ''); });
    const qtSr = root.querySelector('#qt-search'); if (qtSr) qtSr.addEventListener('click', () => navigate('search'));
    root.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.nav)));

    // Search
    const sf = root.querySelector('#page-search-form');
    if (sf) sf.addEventListener('submit', e => { e.preventDefault(); runSearch(root.querySelector('#page-search-input').value); });
    root.querySelectorAll('[data-quick-search]').forEach(b => b.addEventListener('click', () => runSearch(b.dataset.quickSearch)));
    root.querySelectorAll('[data-stab]').forEach(b => b.addEventListener('click', () => { ui.searchTab = b.dataset.stab; render(); }));

    // Radio
    const rf = root.querySelector('#radio-search-form');
    if (rf) rf.addEventListener('submit', e => { e.preventDefault(); loadRadio(ui.radioFilter, root.querySelector('#radio-search-input').value.trim()); });
    root.querySelectorAll('[data-rad-filter]').forEach(b => b.addEventListener('click', () => loadRadio(b.dataset.radFilter, '')));

    // Library
    root.querySelectorAll('[data-ltab]').forEach(b => b.addEventListener('click', () => { ui.libTab = b.dataset.ltab; render(); }));
    const lnPl = root.querySelector('#lib-new-pl'); if (lnPl) lnPl.addEventListener('click', openNewPlaylistModal);
    const lUp = root.querySelector('#lib-upload-btn'); if (lUp) lUp.addEventListener('click', () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*'; inp.multiple = true;
      inp.addEventListener('change', e => handleLocalFiles(e.target.files)); inp.click();
    });
    const locIn = root.querySelector('#local-audio-input'); if (locIn) locIn.addEventListener('change', e => handleLocalFiles(e.target.files));
    root.querySelectorAll('[data-open-pl-card]').forEach(c => c.addEventListener('click', () => { ui.activePlaylistId = c.dataset.openPlCard; render(); }));
    const bLib = root.querySelector('#back-lib'); if (bLib) bLib.addEventListener('click', () => { ui.activePlaylistId = null; render(); });
    const pAll = root.querySelector('#play-all-pl'); if (pAll) pAll.addEventListener('click', () => {
      const pl = state.playlists.find(p => p.id === ui.activePlaylistId); if (pl) playList(pl.tracks, 0);
    });
    const dPl = root.querySelector('#del-pl'); if (dPl) dPl.addEventListener('click', () => {
      state.playlists = state.playlists.filter(p => p.id !== ui.activePlaylistId); ui.activePlaylistId = null; persist(); render(); toast('Playlist deleted');
    });
  }

  function init() {
    renderSidebarPlaylists();
    syncPlayerChrome();

    document.querySelectorAll('[data-nav]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); navigate(el.dataset.nav); }));
    document.getElementById('top-search-form').addEventListener('submit', e => { e.preventDefault(); runSearch(document.getElementById('global-search').value); });
    document.getElementById('side-new-playlist').addEventListener('click', openNewPlaylistModal);
    document.getElementById('side-upload-audio').addEventListener('click', () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*'; inp.multiple = true;
      inp.addEventListener('change', e => handleLocalFiles(e.target.files)); inp.click();
    });
    document.getElementById('side-spotify-embed').addEventListener('click', openSpotifyEmbedModal);
    document.getElementById('open-eq-top').addEventListener('click', openEqModal);
    document.getElementById('open-embed-top').addEventListener('click', openSpotifyEmbedModal);
    document.getElementById('open-settings-top').addEventListener('click', openSettingsModal);

    // Player bar listeners
    document.getElementById('btn-play').addEventListener('click', togglePlayPause);
    document.getElementById('btn-prev').addEventListener('click', playPrev);
    document.getElementById('btn-next').addEventListener('click', playNext);
    document.getElementById('btn-shuffle').addEventListener('click', () => { state.shuffle = !state.shuffle; persist(); syncPlayerChrome(); toast(state.shuffle ? 'Shuffle on' : 'Shuffle off'); });
    document.getElementById('btn-repeat').addEventListener('click', () => {
      state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
      persist(); syncPlayerChrome(); toast(`Repeat: ${state.repeat}`);
    });
    document.getElementById('btn-like-now').addEventListener('click', () => { if (ui.currentTrack) toggleLike(ui.currentTrack); });
    document.getElementById('btn-queue').addEventListener('click', openQueueDrawer);
    const expandEl = document.getElementById('pb-expand-area');
    const openNp = () => { if (ui.currentTrack) { ui.npOpen = true; renderNowPlayingSheet(); } };
    expandEl.addEventListener('click', openNp);
    expandEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNp(); } });
    document.getElementById('seek-slider').addEventListener('input', e => {
      const el = getAudio();
      const dur = el.duration || ui.currentTrack?.duration || 0;
      if (dur && !ui.currentTrack?.isLive) el.currentTime = (Number(e.target.value) / 100) * dur;
    });
    document.getElementById('vol-slider').value = state.volume ?? 0.9;
    document.getElementById('vol-slider').addEventListener('input', e => {
      state.volume = Number(e.target.value);
      streamEl.volume = state.volume;
      localEl.volume = state.volume;
      persist();
    });

    const h = location.hash.replace('#', '');
    if (['home', 'search', 'radio', 'library'].includes(h)) ui.route = h;
    document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('is-active', el.dataset.nav === ui.route));
    render();
    loadHomeData('All');
    if (ui.route === 'radio') loadRadio();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
