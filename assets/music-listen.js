/* Search YouTube and Spotify through Jina Reader; playback stays in official embeds. */
(() => {
  'use strict';

  VIEWS.music = ['Şarkı ara ve dinle', 'Şarkıyı bul, sonucu bu sayfada oynat'];
  const strings = [
    ...VIEWS.music,
    'Şarkıyı bul, sonucu bu sayfada oynat.',
    'Şarkı adı veya sanatçı', 'Şarkı adını, sanatçıyı ya da YouTube/Spotify bağlantısını yaz.',
    'Tüm kaynaklar', 'YouTube', 'Spotify', 'Şarkıyı ara',
    'Şarkı adını veya sanatçıyı gir.', 'Şarkılar aranıyor...',
    'Sonuçlar', 'Oynatıcı', 'Temizle', 'Burada oynat', 'Kaynağı aç',
    'Sonuç bulunamadı. Başka bir şarkı adıyla dene.',
    'Sonuçlar burada gösterilecek.', 'Şarkı adı yazıp ara veya bir YouTube/Spotify bağlantısı yapıştır.',
    'Bir şarkı adı yazıp ara; gerçek sonuçlar listede görünür.',
    'Bir sonucu seç; desteklenen YouTube veya Spotify içeriği bu sayfadaki oynatıcıda açılır.',
    'Arama, Jina Reader üzerinden YouTube ve Spotify’dan sonuç alır. Ücretsiz aramanın istek sınırı vardır.',
    'Arama sorgusu YouTube veya Spotify aramasına gönderilir; bulunan sonuçlar doğrudan listelenir.',
    'Arama sonuçları listeleniyor...', 'Web arama sonuçları gösteriliyor.',
    'Web arama sonuçları gösteriliyor.',
    'YouTube veya Spotify oynatma, kaynağın gömme, hesap ve bölge koşullarına bağlıdır. Bazı içerikler gömülü oynatılamayabilir.',
    'Buraya bir Spotify veya YouTube bağlantısı yapıştırarak da doğrudan açabilirsin.',
    'Şarkı bağlantısı veya arama sonucu seç.',
    'Geçerli bir Spotify bağlantısı/URI ya da YouTube video bağlantısı gir.',
    'Bu bağlantı tanınmadı. Şarkı adı yazabilir veya YouTube/Spotify bağlantısı kullanabilirsin.',
    'YouTube oynatıcısı', 'Spotify oynatıcı', 'YouTube oynatıcı hazır.', 'Spotify oynatıcı hazır.',
    'Ses seviyesi', 'Ses seviyesi yalnızca YouTube oynatıcısında bu sayfadan ayarlanabilir. Spotify sesini Spotify oynatıcısının kendi kontrollerinden değiştir.',
    'YouTube ses kontrolü yüklenemedi. Ses seviyesini oynatıcının kendi kontrollerinden ayarlayabilirsin.',
    'Web araması yapılamadı. Biraz sonra yeniden dene.',
    'Bu sonuç doğrudan oynatılamıyor; kaynağı yeni sekmede açabilirsin.',
    'En fazla beş sonuç gösteriliyor.', 'Arama tamamlandı.'
  ];
  if (typeof DYN !== 'undefined' && Array.isArray(DYN)) DYN.push(...strings);

  const section = document.createElement('section');
  section.className = 'view';
  section.id = 'view-music';
  section.innerHTML = `
    <div class="inner music-inner">
      <header>
        <p class="eyebrow">Şarkı dinle</p>
        <h1 class="hero">Şarkıyı bul, <mark>burada dinle.</mark></h1>
        <p class="lede">Şarkı adını, sanatçıyı ya da YouTube/Spotify bağlantısını yaz.</p>
      </header>
      <div class="card" id="music-form" role="search">
        <div class="field">
          <label for="music-query">Şarkı adı veya sanatçı</label>
          <div class="music-search-row">
            <input id="music-query" type="search" placeholder="Şarkı adını, sanatçıyı ya da YouTube/Spotify bağlantısını yaz." aria-label="Şarkı adı veya sanatçı">
            <select id="music-source" aria-label="Arama kaynağı">
              <option value="all">Tüm kaynaklar</option>
              <option value="youtube">YouTube</option>
              <option value="spotify">Spotify</option>
            </select>
            <button class="btn primary" id="music-search-button" type="button">Şarkıyı ara</button>
          </div>
          <p class="hint" id="music-msg" role="status" aria-live="polite">Bir şarkı adı yazıp “Şarkıyı ara” düğmesine bas. Bir sonuç seçtiğinde oynatıcı burada açılır.</p>
        </div>
      </div>
      <section class="music-results-wrap" aria-labelledby="music-results-title">
        <h2 class="sec" id="music-results-title">Sonuçlar</h2>
        <div class="music-results" id="music-results" role="list" aria-live="polite">
          <p class="hint">Sonuçlar burada gösterilecek.</p>
        </div>
      </section>
      <div class="music-grid">
        <section class="card">
          <div class="row" style="justify-content:space-between">
            <h2 class="sec">Oynatıcı</h2>
            <button class="btn sm" id="music-clear" type="button">Temizle</button>
          </div>
          <div class="music-player-slot" id="music-player-slot" aria-label="Müzik oynatıcı">
            <div class="music-empty"><span class="music-empty-icon" aria-hidden="true">♫</span><p>Şarkı bağlantısı veya arama sonucu seç.</p></div>
          </div>
          <div class="music-volume-control" id="music-volume-control" hidden>
            <label for="music-volume">Ses seviyesi</label>
            <input id="music-volume" type="range" min="0" max="100" step="1" value="80" aria-label="Ses seviyesi">
            <output id="music-volume-value" for="music-volume">80%</output>
          </div>
          <p class="hint music-volume-note">Ses seviyesi yalnızca YouTube oynatıcısında bu sayfadan ayarlanabilir. Spotify sesini Spotify oynatıcısının kendi kontrollerinden değiştir.</p>
          <p class="hint music-note">YouTube veya Spotify oynatma, kaynağın gömme, hesap ve bölge koşullarına bağlıdır. Bazı içerikler gömülü oynatılamayabilir.</p>
        </section>
        <aside class="card">
          <h2 class="sec">Nasıl kullanılır</h2>
          <ol class="music-steps">
            <li>Şarkı adını yazıp ara; gerçek YouTube/Spotify sonuçları listelensin.</li>
            <li>Bir sonuç seç; desteklenen parça bu sayfadaki oynatıcıda açılır.</li>
          </ol>
          <p class="hint">Arama, Jina Reader üzerinden YouTube ve Spotify’ın gerçek sonuçlarını listeler.</p>
          <p class="hint">Arama sorgusu seçtiğin kaynağa gönderilir. YouTube/Spotify gömme ve hesap koşulları geçerlidir.</p>
          <p class="hint">Buraya bir Spotify veya YouTube bağlantısı yapıştırarak da doğrudan açabilirsin.</p>
        </aside>
      </div>
    </div>`;

  const cubeView = document.querySelector('#view-cube');
  if (cubeView) cubeView.before(section);

  const rail = document.querySelector('.rail');
  if (rail && !rail.querySelector('.nav[data-view="music"]')) {
    const nav = document.createElement('button');
    nav.className = 'nav';
    nav.type = 'button';
    nav.dataset.view = 'music';
    nav.setAttribute('aria-label', 'Şarkı dinle');
    const icon = document.createElement('span');
    icon.textContent = '♫';
    const label = document.createElement('b');
    label.textContent = 'Şarkı dinle';
    nav.append(icon, label);
    nav.addEventListener('click', () => show('music'));
    const before = rail.querySelector('.nav[data-view="cube"]');
    rail.insertBefore(nav, before || null);
  }

  const drawer = document.querySelector('#drawer');
  if (drawer) {
    const nav = document.createElement('button');
    nav.className = 'dit';
    nav.type = 'button';
    nav.dataset.go = 'music';
    const icon = document.createElement('span');
    icon.textContent = '♫';
    nav.append(icon, document.createTextNode('Şarkı dinle'));
    nav.addEventListener('click', () => {
      show('music');
      drawer.hidden = true;
    });
    const before = drawer.querySelector('.dit[data-go="cube"]');
    if (before?.parentNode) before.parentNode.insertBefore(nav, before);
    else drawer.append(nav);
  }

  const input = section.querySelector('#music-query');
  const sourceSelect = section.querySelector('#music-source');
  const button = section.querySelector('#music-search-button');
  const clearButton = section.querySelector('#music-clear');
  const slot = section.querySelector('#music-player-slot');
  const volumeControl = section.querySelector('#music-volume-control');
  const volumeInput = section.querySelector('#music-volume');
  const volumeOutput = section.querySelector('#music-volume-value');
  const message = section.querySelector('#music-msg');
  const resultsHost = section.querySelector('#music-results');
  const resourceTypes = new Set(['track', 'album', 'playlist', 'artist', 'show', 'episode']);
  const spotifyIdPattern = /^[A-Za-z0-9]{22}$/;
  const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/;
  let currentResource = null;
  let searching = false;
  let youtubePlayer = null;
  let youtubeGeneration = 0;
  let youtubeApiPromise = null;
  try {
    const savedVolume = Number(localStorage.getItem('atolye.music.youtubeVolume'));
    if (localStorage.getItem('atolye.music.youtubeVolume') !== null && Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 100) volumeInput.value = String(savedVolume);
  } catch {}

  function updateVolumeLabel() {
    volumeOutput.value = `${volumeInput.value}%`;
    volumeInput.setAttribute('aria-valuetext', `${volumeInput.value}%`);
  }

  function applyYouTubeVolume() {
    updateVolumeLabel();
    const volume = Number(volumeInput.value);
    try { localStorage.setItem('atolye.music.youtubeVolume', String(volume)); } catch {}
    if (youtubePlayer && typeof youtubePlayer.setVolume === 'function') youtubePlayer.setVolume(volume);
  }

  function ensureYouTubeApi() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (youtubeApiPromise) return youtubeApiPromise;
    youtubeApiPromise = new Promise((resolve, reject) => {
      const previousReady = window.onYouTubeIframeAPIReady;
      const onReady = () => {
        try { if (typeof previousReady === 'function') previousReady(); } catch {}
        resolve(window.YT);
      };
      window.onYouTubeIframeAPIReady = onReady;
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        if (window.onYouTubeIframeAPIReady === onReady) window.onYouTubeIframeAPIReady = previousReady;
        youtubeApiPromise = null;
        reject(new Error('YouTube IFrame API failed to load'));
      };
      document.head.append(script);
    });
    return youtubeApiPromise;
  }

  updateVolumeLabel();
  volumeInput.addEventListener('input', applyYouTubeVolume);

  function parseSpotifyResource(value) {
    const raw = String(value || '').trim();
    const uri = /^spotify:(track|album|playlist|artist|show|episode):([A-Za-z0-9]{22})$/i.exec(raw);
    if (uri) return { type: uri[1].toLowerCase(), id: uri[2] };

    let url;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.hostname.toLowerCase().replace(/^www\./, '') !== 'open.spotify.com') return null;

    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'embed') parts.shift();
    if (/^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0] || '')) parts.shift();
    const type = String(parts[0] || '').toLowerCase();
    const id = parts[1] || '';
    if (!resourceTypes.has(type) || !spotifyIdPattern.test(id)) return null;
    return { type, id };
  }

  function parseYouTubeVideo(value) {
    let url;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(String(value)) ? String(value) : `https://${value}`);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
    else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'watch') id = url.searchParams.get('v') || '';
      else if (['embed', 'shorts', 'live'].includes(parts[0])) id = parts[1] || '';
    }
    return youtubeIdPattern.test(id) ? id : null;
  }

  function setMessage(text, isError = false) {
    message.textContent = trUI(text);
    message.classList.toggle('err', isError);
  }

  function emptyPlayer() {
    const empty = document.createElement('div');
    empty.className = 'music-empty';
    const icon = document.createElement('span');
    icon.className = 'music-empty-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '♫';
    const text = document.createElement('p');
    text.textContent = trUI('Şarkı bağlantısı veya arama sonucu seç.');
    empty.append(icon, text);
    return empty;
  }

  function loadSpotify(resource) {
    youtubeGeneration++;
    youtubePlayer = null;
    volumeControl.hidden = true;
    const iframe = document.createElement('iframe');
    const theme = document.documentElement.dataset.theme === 'dark' ? 0 : 1;
    iframe.src = `https://open.spotify.com/embed/${resource.type}/${resource.id}?utm_source=generator&theme=${theme}`;
    iframe.title = `${trUI('Spotify oynatıcı')} — ${resource.type}`;
    iframe.width = '100%';
    iframe.height = resource.type === 'track' || resource.type === 'episode' ? '152' : '352';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('allow', 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture');
    iframe.setAttribute('loading', 'lazy');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    slot.replaceChildren(iframe);
    currentResource = { platform: 'spotify', type: resource.type, id: resource.id };
    setMessage('Spotify oynatıcı hazır.');
  }

  function loadYouTube(videoId) {
    youtubeGeneration++;
    const generation = youtubeGeneration;
    youtubePlayer = null;
    const iframe = document.createElement('iframe');
    iframe.id = 'music-youtube-player';
    iframe.src = `https://www.youtube.com/embed/${videoId}?rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
    iframe.title = trUI('YouTube oynatıcı');
    iframe.width = '100%';
    iframe.height = '360';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
    iframe.setAttribute('loading', 'lazy');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    slot.replaceChildren(iframe);
    volumeInput.disabled = false;
    volumeControl.hidden = false;
    currentResource = { platform: 'youtube', id: videoId };
    setMessage('YouTube oynatıcı hazır.');
    ensureYouTubeApi().then(api => {
      if (generation !== youtubeGeneration || !iframe.isConnected) return;
      youtubePlayer = new api.Player(iframe, {
        events: {
          onReady(event) {
            if (generation !== youtubeGeneration) return;
            youtubePlayer = event.target;
            applyYouTubeVolume();
          }
        }
      });
    }).catch(() => {
      if (generation !== youtubeGeneration) return;
      volumeInput.disabled = true;
      setMessage('YouTube ses kontrolü yüklenemedi. Ses seviyesini oynatıcının kendi kontrollerinden ayarlayabilirsin.', true);
    });
  }

  function safeHttpsUrl(value) {
    try {
      const url = new URL(String(value || ''));
      if (url.protocol !== 'https:') return null;
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const allowed = ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'open.spotify.com', 'music.apple.com', 'soundcloud.com', 'bandcamp.com', 'deezer.com', 'tidal.com', 'music.amazon.com'];
      return allowed.some(domain => host === domain || host.endsWith(`.${domain}`)) ? url.href : null;
    } catch {
      return null;
    }
  }

  function appendResult(result) {
    const url = safeHttpsUrl(result.url);
    if (!url) return false;
    const youtubeId = parseYouTubeVideo(url);
    const spotifyResource = parseSpotifyResource(url);
    const title = String(result.title || '').trim();
    if (!title) return false;

    const card = document.createElement('article');
    card.className = 'music-result-card';
    card.setAttribute('role', 'listitem');
    const meta = document.createElement('div');
    meta.className = 'music-result-meta';
    const platform = document.createElement('span');
    platform.className = 'music-platform';
    platform.textContent = youtubeId ? 'YouTube' : spotifyResource ? 'Spotify' : String(result.platform || 'Web').slice(0, 40);
    const heading = document.createElement('h3');
    heading.textContent = title.slice(0, 180);
    const detail = document.createElement('p');
    detail.textContent = String(result.artist || result.description || '').trim().slice(0, 280);
    meta.append(platform, heading);
    if (detail.textContent) meta.append(detail);

    const actions = document.createElement('div');
    actions.className = 'music-result-actions';
    if (youtubeId || spotifyResource) {
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'btn primary sm';
      play.textContent = trUI('Burada oynat');
      play.addEventListener('click', () => youtubeId ? loadYouTube(youtubeId) : loadSpotify(spotifyResource));
      actions.append(play);
    } else {
      const note = document.createElement('span');
      note.className = 'hint';
      note.textContent = trUI('Arama sayfasını aç; oynatmak için doğrudan video/şarkı bağlantısını buraya yapıştır.');
      actions.append(note);
    }
    const external = document.createElement('a');
    external.className = 'music-source-link';
    external.href = url;
    external.target = '_blank';
    external.rel = 'noopener noreferrer';
    external.textContent = trUI('Kaynağı aç');
    actions.append(external);
    card.append(meta, actions);
    resultsHost.append(card);
    return true;
  }

  async function searchMusicSource(query, source, signal) {
    const encoded = encodeURIComponent(query);
    const target = source === 'youtube'
      ? `http://www.youtube.com/results?search_query=${encoded}`
      : `http://open.spotify.com/search/${encoded}`;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', abort, { once: true });
    }
    const timer = setTimeout(abort, 18000);
    try {
      const response = await fetch(`https://r.jina.ai/${target}`, {
        headers: { Accept: 'text/plain' },
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`Arama kaynağı yanıt vermedi (${response.status}).`);
      const body = (await response.text()).slice(0, 100000);
      const pattern = source === 'youtube'
        ? /^\s*###\s+\[([^\]]{1,300})\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/gm
        : /^\s*\[([^\]]{1,300})\]\((https?:\/\/open\.spotify\.com\/[^)\s]+)(?:\s+"[^"]*")?\)/gim;
      const results = [], seen = new Set();
      for (const match of body.matchAll(pattern)) {
        const title = match[1].replace(/&amp;/g, '&').replace(/\\([\\`*_{}\[\]()#+.!|>~-])/g, '$1').trim();
        const url = match[2].replace(/&amp;/g, '&');
        const youtubeId = parseYouTubeVideo(url);
        const spotify = parseSpotifyResource(url);
        if (!title || (source === 'youtube' ? !youtubeId : !spotify)) continue;
        const key = youtubeId ? `youtube:${youtubeId}` : `spotify:${spotify.type}:${spotify.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          title,
          artist: '',
          platform: source === 'youtube' ? 'YouTube' : 'Spotify',
          url: youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : `https://open.spotify.com/${spotify.type}/${spotify.id}`,
          description: ''
        });
        if (results.length >= 8) break;
      }
      return results;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  async function searchSongs(query) {
    const source = sourceSelect.value;
    const sources = source === 'all' ? ['youtube', 'spotify'] : [source];
    const tasks = await Promise.allSettled(sources.map(item => {
      const q = item === 'youtube' ? `${query} official music video` : query;
      return searchMusicSource(q, item);
    }));
    const candidates = tasks.flatMap(task => task.status === 'fulfilled' ? task.value : []);
    if (!candidates.length) {
      const failed = tasks.find(task => task.status === 'rejected');
      if (failed) throw failed.reason;
    }
    return candidates.slice(0, 12);
  }
  button.onclick = async () => {
    if (searching) return;
    const query = input.value.trim();
    if (!query) {
      setMessage('Şarkı adını veya sanatçıyı gir.', true);
      input.focus();
      return;
    }
    const directSpotify = parseSpotifyResource(query);
    const directYouTube = parseYouTubeVideo(query);
    if (directSpotify) {
      loadSpotify(directSpotify);
      return;
    }
    if (directYouTube) {
      loadYouTube(directYouTube);
      return;
    }

    searching = true;
    button.disabled = true;
    clearButton.disabled = true;
    const oldLabel = button.textContent;
    button.textContent = trUI('Şarkılar aranıyor...');
    resultsHost.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'hint';
    loading.textContent = trUI('Şarkılar aranıyor...');
    resultsHost.append(loading);
    setMessage('Şarkılar aranıyor...');
    try {
      const results = await searchSongs(query);
      resultsHost.replaceChildren();
      let count = 0;
      for (const result of results.slice(0, 5)) if (appendResult(result)) count++;
      if (!count) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        empty.textContent = trUI('Sonuç bulunamadı. Başka bir şarkı adıyla dene.');
        resultsHost.append(empty);
        setMessage('Sonuç bulunamadı. Başka bir şarkı adıyla dene.', true);
      } else {
        setMessage('Web arama sonuçları gösteriliyor.');
      }
    } catch (error) {
      resultsHost.replaceChildren();
      const failed = document.createElement('p');
      failed.className = 'hint err';
      failed.textContent = trUI('Web araması yapılamadı. Biraz sonra yeniden dene.');
      resultsHost.append(failed);
      const reason = String(error?.message || '');
      setMessage(reason || trUI('Web araması yapılamadı. Biraz sonra yeniden dene.'), true);
    } finally {
      searching = false;
      button.disabled = false;
      clearButton.disabled = false;
      button.textContent = oldLabel;
    }
  };

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      button.click();
    }
  });

  clearButton.addEventListener('click', () => {
    youtubeGeneration++;
    youtubePlayer = null;
    currentResource = null;
    input.value = '';
    resultsHost.replaceChildren();
    const prompt = document.createElement('p');
    prompt.className = 'hint';
    prompt.textContent = trUI('Sonuçlar burada gösterilecek.');
    resultsHost.append(prompt);
    slot.replaceChildren(emptyPlayer());
    volumeControl.hidden = true;
    volumeInput.disabled = false;
    setMessage('Bir şarkı adı yazıp “Şarkıyı ara” düğmesine bas. Bir sonuç seçtiğinde oynatıcı burada açılır.');
  });

  document.addEventListener('site-language-changed', () => {
    if (!currentResource) return;
    const iframe = slot.querySelector('iframe');
    if (iframe) iframe.title = currentResource.platform === 'youtube' ? trUI('YouTube oynatıcı') : `${trUI('Spotify oynatıcı')} — ${currentResource.type}`;
  });

  scanUI();
  if (UIL.code !== 'tr') setLang(UIL.code);
  if (location.hash.slice(1) === 'music') show('music');
})();
