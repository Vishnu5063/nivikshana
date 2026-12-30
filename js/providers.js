// Nivikshana Legal Open Internet Music Providers:
// 1. Audius Open Audio API (full-length independent tracks, free, keyless, no ads)
// 2. Apple iTunes Search API (mainstream catalog discovery + official 30s previews + Spotify search link)
// 3. Radio Browser Open API (40,000+ live internet radio stations worldwide — Telugu, Hindi, Tamil, Lo-Fi, Pop)
(function (global) {
  'use strict';

  const AUDIUS_BASE = 'https://api.audius.co/v1';
  const AUDIUS_APP = 'Nivikshana';
  const RADIO_SERVERS = [
    'https://de1.api.radio-browser.info',
    'https://fi1.api.radio-browser.info',
    'https://all.api.radio-browser.info'
  ];

  // Offline / fallback curated HTTPS live radio stations (always accessible fallback)
  const FALLBACK_RADIO = [
    { id: 'r-soma-groove', title: 'Groove Salad (Ambient Chill)', artist: 'SomaFM · San Francisco', album: 'Live Radio', art: '', streamUrl: 'https://ice2.somafm.com/groovesalad-128-mp3', source: 'radio', duration: 0, isLive: true, tags: 'Ambient, Chill' },
    { id: 'r-soma-lofi', title: 'Drone Zone (Deep Focus)', artist: 'SomaFM · San Francisco', album: 'Live Radio', art: '', streamUrl: 'https://ice2.somafm.com/dronezone-128-mp3', source: 'radio', duration: 0, isLive: true, tags: 'Focus, Space' },
    { id: 'r-soma-indie', title: 'Indie Pop Rocks!', artist: 'SomaFM · San Francisco', album: 'Live Radio', art: '', streamUrl: 'https://ice2.somafm.com/indiepop-128-mp3', source: 'radio', duration: 0, isLive: true, tags: 'Indie, Pop' },
    { id: 'r-soma-beats', title: 'Beat Blender (Electronic)', artist: 'SomaFM · San Francisco', album: 'Live Radio', art: '', streamUrl: 'https://ice2.somafm.com/beatblender-128-mp3', source: 'radio', duration: 0, isLive: true, tags: 'Electronic, Downtempo' }
  ];

  function mapAudiusTrack(t) {
    const art = t.artwork ? (t.artwork['480x480'] || t.artwork['150x150'] || t.artwork['1000x1000'] || '') : '';
    return {
      id: `aud-${t.id}`,
      rawId: t.id,
      title: t.title || 'Untitled Track',
      artist: (t.user && (t.user.name || t.user.handle)) || 'Independent Artist',
      album: t.genre || 'Audius Open Catalog',
      art,
      duration: Number(t.duration) || 0,
      streamUrl: `${AUDIUS_BASE}/tracks/${encodeURIComponent(t.id)}/stream?app_name=${AUDIUS_APP}`,
      source: 'audius', // full-length ad-free track!
      isLive: false,
      playCount: t.play_count || 0
    };
  }

  async function fetchAudiusTrending(genre = '', limit = 18) {
    const gParam = genre && genre !== 'All' ? `&genre=${encodeURIComponent(genre)}` : '';
    const url = `${AUDIUS_BASE}/tracks/trending?app_name=${AUDIUS_APP}&limit=${limit}${gParam}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Audius trending error ' + res.status);
    const json = await res.json();
    return (json.data || []).filter(t => t.id && !t.is_stream_gated).map(mapAudiusTrack);
  }

  async function searchAudius(query, limit = 16) {
    if (!query.trim()) return [];
    const url = `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(query)}&app_name=${AUDIUS_APP}&limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Audius search error ' + res.status);
    const json = await res.json();
    return (json.data || []).filter(t => t.id && !t.is_stream_gated).map(mapAudiusTrack);
  }

  async function searchItunes(query, limit = 18) {
    if (!query.trim()) return [];
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}&country=IN`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('iTunes search error ' + res.status);
    const json = await res.json();
    return (json.results || []).filter(r => r.previewUrl).map(r => ({
      id: `itu-${r.trackId}`,
      title: r.trackName || 'Unknown Track',
      artist: r.artistName || 'Unknown Artist',
      album: r.collectionName || r.primaryGenreName || 'Single',
      art: (r.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
      duration: 30,
      streamUrl: r.previewUrl,
      source: 'preview', // Official 30-second legal preview
      isLive: false,
      spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${r.trackName} ${r.artistName}`)}`
    }));
  }

  async function fetchRadioStations({ query = '', language = '', tag = '', country = '', limit = 24 } = {}) {
    const params = new URLSearchParams({
      limit: String(limit),
      hidebroken: 'true',
      order: 'clickcount',
      reverse: 'true'
    });
    if (query) params.set('name', query);
    if (language) params.set('language', language);
    if (tag) params.set('tag', tag);
    if (country) params.set('countrycode', country);

    for (const host of RADIO_SERVERS) {
      try {
        const res = await fetch(`${host}/json/stations/search?${params.toString()}`);
        if (!res.ok) continue;
        const arr = await res.json();
        const safeHttps = arr.filter(st => st.url_resolved && st.url_resolved.startsWith('https://'));
        if (safeHttps.length) {
          return safeHttps.map(st => ({
            id: `rad-${st.stationuuid}`,
            title: (st.name || 'Live Station').trim().slice(0, 56),
            artist: [st.country || st.countrycode, st.language].filter(Boolean).join(' · ') || 'Global Radio',
            album: `${st.codec || 'MP3'} ${st.bitrate ? st.bitrate + ' kbps' : 'Live'}`,
            art: st.favicon && st.favicon.startsWith('https://') ? st.favicon : '',
            duration: 0,
            streamUrl: st.url_resolved,
            source: 'radio',
            isLive: true,
            tags: st.tags || ''
          }));
        }
      } catch {}
    }
    return FALLBACK_RADIO;
  }

  function parseSpotifyEmbedUrl(raw) {
    const s = (raw || '').trim();
    const m = s.match(/open\.spotify\.com\/(track|album|playlist|artist|episode)\/([a-zA-Z0-9]+)/);
    if (!m) return null;
    return `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0`;
  }

  global.NIV_PROVIDERS = {
    FALLBACK_RADIO,
    fetchAudiusTrending,
    searchAudius,
    searchItunes,
    fetchRadioStations,
    parseSpotifyEmbedUrl
  };
})(window);
