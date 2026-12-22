(function () {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh; style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; img-src data: blob:; media-src data: blob:; font-src data: https://fonts.gstatic.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; navigate-to 'none'">`;
  const escapedStyleEnd = String.raw`<\/style`;
  const escapedScriptEnd = String.raw`<\/script`;
  const htmlTags = new Set([
    'a', 'abbr', 'address', 'area', 'article', 'aside', 'audio', 'b', 'base', 'bdi', 'bdo',
    'blockquote', 'body', 'br', 'button', 'canvas', 'caption', 'cite', 'code', 'col', 'colgroup',
    'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'div', 'dl', 'dt', 'em', 'embed',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'head', 'header', 'hgroup', 'hr', 'html', 'i', 'iframe', 'img', 'input', 'ins', 'kbd', 'label',
    'legend', 'li', 'link', 'main', 'map', 'mark', 'menu', 'meta', 'meter', 'nav', 'noscript',
    'object', 'ol', 'optgroup', 'option', 'output', 'p', 'param', 'picture', 'pre', 'progress', 'q',
    'rp', 'rt', 'ruby', 's', 'samp', 'script', 'search', 'section', 'select', 'slot', 'small',
    'source', 'span', 'strong', 'style', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'template',
    'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track', 'u', 'ul', 'var', 'video',
    'wbr', 'svg', 'animate', 'animatemotion', 'animatetransform', 'circle', 'clippath', 'defs',
    'desc', 'ellipse', 'feblend', 'fecolormatrix', 'fecomponenttransfer', 'fecomposite',
    'feconvolvematrix', 'fediffuselighting', 'fedisplacementmap', 'fedistantlight', 'fedropshadow',
    'feflood', 'fefunca', 'fefuncb', 'fefuncg', 'fefuncr', 'fegaussianblur', 'feimage', 'femerge',
    'femergenode', 'femorphology', 'feoffset', 'fepointlight', 'fespecularlighting', 'fespotlight',
    'fetile', 'feturbulence', 'filter', 'foreignobject', 'g', 'image', 'line', 'lineargradient',
    'marker', 'mask', 'metadata', 'mpath', 'path', 'pattern', 'polygon', 'polyline', 'radialgradient',
    'rect', 'set', 'stop', 'switch', 'symbol', 'text', 'textpath', 'tspan', 'use', 'view',
  ]);
  const toolLabels = {
    web_search: 'Web araması',
    browser_open: 'Herkese açık sayfayı okuma',
    firecrawl_scrape: 'Sayfa içeriğini alma',
    run_cmd: 'Çalışma alanı komutu',
    run_node: 'Node.js kodu',
    read_file: 'Dosya okuma',
    write_file: 'Dosya yazma',
    list_files: 'Dosyaları listeleme',
    composio_list_tools: 'Bağlı araçları listeleme',
    composio_execute: 'Bağlı uygulama aracı',
    agent_delegate: 'Uzman alt ajan',
  };
  let activeActivity = null;
  let iframeDocument = '';
  let currentCode = '';

  function parseCodeBlocks(answer) {
    const text = String(answer || '');
    const blocks = [];
    const outside = [];
    const pattern = /```([a-z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)(?:```|$)/gi;
    let cursor = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      outside.push(text.slice(cursor, start));
      blocks.push({ language: match[1].toLowerCase(), code: match[2].trim() });
      cursor = start + match[0].length;
    }
    outside.push(text.slice(cursor));
    return { blocks, outside: outside.join('\n') };
  }

  function containsHtmlTag(code) {
    if (/<!doctype\s+html\b/i.test(code)) return true;
    for (const match of String(code || '').matchAll(/<\/?([a-z][a-z0-9-]*)\b/gi)) {
      const tagName = match[1].toLowerCase();
      if (htmlTags.has(tagName) || tagName.includes('-')) return true;
    }
    return false;
  }

  function looksLikeHtml(code) {
    return containsHtmlTag(code);
  }

  function isHtmlCodeBlock(block) {
    if (!looksLikeHtml(block.code)) return false;
    if (['', 'html', 'htm', 'markup', 'xml', 'text', 'txt', 'code', 'plaintext'].includes(block.language)) return true;
    return /^(?:<!doctype\s+html\b|<[a-z][a-z0-9-]*\b)/i.test(block.code.trim());
  }

  function escapeHtml(text) {
    return String(text || '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
  }

  function extractPlainHtml(text) {
    const source = String(text || '');
    const throughHtmlEnd = (start) => {
      const end = source.toLowerCase().indexOf('</html', start);
      if (end < 0) return source.slice(start).trim();
      const close = source.indexOf('>', end);
      return source.slice(start, close < 0 ? source.length : close + 1).trim();
    };
    const doctype = /<!doctype\s+html\b/i.exec(source);
    if (doctype) return throughHtmlEnd(doctype.index);
    const htmlStart = /<html\b/i.exec(source);
    if (htmlStart) return throughHtmlEnd(htmlStart.index);
    for (const match of source.matchAll(/<\/?([a-z][a-z0-9-]*)\b/gi)) {
      if (!htmlTags.has(match[1].toLowerCase())) continue;
      const fragment = source.slice(match.index).trim();
      return looksLikeHtml(fragment) ? fragment : '';
    }
    return '';
  }

  function findHtmlBlock(blocks, outside) {
    const labeledBlock = blocks.find((block) => ['html', 'htm', 'markup', 'xml'].includes(block.language) && looksLikeHtml(block.code));
    if (labeledBlock) return labeledBlock;
    const recognizedBlock = blocks.find(isHtmlCodeBlock);
    if (recognizedBlock) return recognizedBlock;
    const code = extractPlainHtml(outside);
    return code ? { language: 'html', code } : null;
  }

  function getSupplementalCode(blocks) {
    return {
      css: blocks.filter((block) => block.language === 'css').map((block) => block.code).filter(Boolean).join('\n\n'),
      js: blocks.filter((block) => ['js', 'javascript'].includes(block.language)).map((block) => block.code).filter(Boolean).join('\n\n'),
    };
  }

  function createCodeOnlyPreview(blocks) {
    const source = blocks.map((block) => [block.language, block.code].filter(Boolean).join('\n')).join('\n\n');
    const style = [
      '<style>body{margin:0;padding:16px;background:#0f172a;color:#e2e8f0}',
      'pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 ui-monospace,monospace}</style>',
    ].join('');
    const documentText = `<!doctype html><html><head><meta charset="utf-8">${csp}${style}</head><body><pre>${escapeHtml(source)}</pre></body></html>`;
    return { html: '', css: '', js: '', source, document: documentText };
  }

  function buildPreviewDocument(html, css, js) {
    const style = css ? ['<style>', css.replace(/<\/style/gi, escapedStyleEnd), '</style>'].join('\n') : '';
    const script = js ? ['<script>', js.replace(/<\/script/gi, escapedScriptEnd), '</script>'].join('\n') : '';
    if (/<html\b/i.test(html)) {
      let documentText = html;
      const headContent = `${csp}${style}`;
      if (/<head\b[^>]*>/i.test(documentText)) {
        documentText = documentText.replace(/<head\b[^>]*>/i, (tag) => `${tag}${headContent}`);
      } else {
        documentText = documentText.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${headContent}</head>`);
      }
      if (script) {
        if (/<\/body\s*>/i.test(documentText)) documentText = documentText.replace(/<\/body\s*>/i, `${script}</body>`);
        else documentText += script;
      }
      return documentText;
    }
    return `<!doctype html><html><head><meta charset="utf-8">${csp}${style}</head><body>${html}${script}</body></html>`;
  }

  function extractPreview(answer) {
    const { blocks, outside } = parseCodeBlocks(answer);
    let htmlBlock = findHtmlBlock(blocks, outside);
    const { css, js } = getSupplementalCode(blocks);
    if (!htmlBlock && (css || js)) htmlBlock = { language: 'html', code: '<main id="live-preview-root"></main>' };
    if (!htmlBlock && blocks.length) {
      return createCodeOnlyPreview(blocks);
    }
    if (!htmlBlock) return null;
    const html = htmlBlock.code;
    const source = [html, css && ['<style>', css, '</style>'].join('\n'), js && ['<script>', js, '</script>'].join('\n')]
      .filter(Boolean)
      .join('\n\n');
    return {
      html,
      css,
      js,
      source,
      document: buildPreviewDocument(html, css, js),
    };
  }

  function buildSandboxDocument(preview) {
    if (!preview || typeof preview.document !== 'string') throw new TypeError('Canlı önizleme için HTML kodu gerekli.');
    return preview.document;
  }

  function openPreviewPanel() {
    const workspace = document.querySelector('.chat-workspace');
    const openButton = document.querySelector('#live-view-open');
    const previewTab = document.querySelector('#live-preview-tab');
    workspace?.classList.remove('live-view-hidden');
    if (openButton) {
      openButton.setAttribute('aria-expanded', 'true');
      openButton.textContent = 'Live View';
    }
    previewTab?.click();
    previewTab?.focus({ preventScroll: true });
  }

  function renderPreview(preview) {
    if (!preview) return false;
    openPreviewPanel();
    iframeDocument = buildSandboxDocument(preview);
    currentCode = preview.source;
    const iframe = document.querySelector('#live-preview-frame');
    const empty = document.querySelector('#live-preview-empty');
    const code = document.querySelector('#live-code-text');
    if (iframe && empty) {
      iframe.srcdoc = iframeDocument;
      iframe.hidden = false;
      empty.hidden = true;
      if (code) code.textContent = currentCode;
    }
    setStatus('Canlı önizleme hazırlandı.');
    return true;
  }

  function showRecentCode(messages) {
    if (!Array.isArray(messages)) return false;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message?.role !== 'assistant') continue;
      const preview = extractPreview(message.text || message.content || '');
      if (preview) return renderPreview(preview);
    }
    return false;
  }

  function isPreviewCommand(text) {
    return /(?:önizlemeye\s+koy|önizleme(?:ye)?|göster|çalıştır|calistir|live\s*view)/i.test(String(text || ''));
  }

  function initialize() {
    const view = document.querySelector('#view-chat');
    const chat = view?.querySelector('.chat');
    if (!view || !chat || document.querySelector('#live-view-panel')) return;

    const workspace = document.createElement('div');
    workspace.className = 'chat-workspace';
    const chatColumn = document.createElement('div');
    chatColumn.className = 'chat-column';
    const chatToolbar = document.createElement('div');
    chatToolbar.className = 'chat-column-toolbar';
    chatToolbar.innerHTML = '<strong>Sohbet</strong><button class="btn sm" id="live-view-open" type="button" aria-expanded="true">Live View</button>';
    const panel = document.createElement('aside');
    panel.className = 'live-view-panel';
    panel.id = 'live-view-panel';
    panel.setAttribute('aria-label', "Solaris AI'nın Canlı Çalışma Alanı");
    panel.innerHTML = `
      <header class="live-window-header">
        <div class="live-window-title">
          <span class="live-window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <strong>Solaris AI'nın Bilgisayarı</strong>
          <button class="icon-btn live-close" id="live-view-close" type="button" aria-label="Live View'ı kapat">×</button>
        </div>
        <div class="live-browser-toolbar">
          <div class="live-tabs" role="tablist" aria-label="Çalışma alanı görünümü">
            <button type="button" class="live-tab active" id="live-preview-tab" role="tab" aria-selected="true">Canlı Önizleme</button>
            <button type="button" class="live-tab" id="live-code-tab" role="tab" aria-selected="false">Kod</button>
          </div>
          <div class="live-actions">
            <button class="btn sm live-download" id="live-download-project" type="button">Projeyi İndir (.zip)</button>
            <button class="icon-btn" id="live-refresh" type="button" aria-label="Önizlemeyi yenile" title="Yenile">↻</button>
            <button class="icon-btn" id="live-fullscreen" type="button" aria-label="Tam ekran" title="Tam ekran">⛶</button>
          </div>
        </div>
      </header>
      <div class="live-status-bar" role="status" aria-live="polite">
        <i class="live-status-indicator" aria-hidden="true"></i><div class="live-status-details"><div class="live-status-summary"><span id="live-status-text">Hazır — Solaris AI'nın çalışma alanı</span><strong id="live-timer">⏱️ 0.0 sn</strong></div><ol id="live-action-log" class="live-action-log" aria-label="Canlı işlem adımları"></ol></div>
      </div>
      <div class="live-view-content">
        <section class="live-pane" id="live-preview-pane" role="tabpanel" aria-labelledby="live-preview-tab">
          <div class="live-preview-empty" id="live-preview-empty"><span aria-hidden="true">◫</span><strong>Canlı önizleme burada görünecek</strong><small>Solaris AI HTML arayüzü oluşturduğunda güvenli alanda çalıştırılır.</small></div>
          <iframe id="live-preview-frame" title="Solaris AI tarafından oluşturulan canlı önizleme" sandbox="allow-scripts" hidden></iframe>
        </section>
        <section class="live-pane live-code-pane" id="live-code-pane" role="tabpanel" aria-labelledby="live-code-tab" hidden>
          <aside class="live-file-sidebar">
            <div class="live-code-heading"><span>Dosyalar</span><button class="btn sm" id="live-new-file" type="button">+ Yeni Dosya</button></div>
            <nav id="live-file-tree" class="live-file-tree" aria-label="Proje dosyaları"></nav>
          </aside>
          <section class="live-editor-pane">
            <div class="live-code-heading"><span id="live-editor-title">Dosya seçin</span><button class="btn sm" id="live-copy-code" type="button">Kodu kopyala</button></div>
            <textarea id="live-code-editor" class="live-code-editor" aria-label="Seçili dosyanın kaynak kodu" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>
            <code id="live-code-text" hidden></code>
          </section>
        </section>
      </div>
      <section class="live-activity" aria-label="Görev adımları">
        <div class="live-activity-heading"><strong>Görev akışı</strong><span id="live-activity-state">Beklemede</span></div>
        <p id="live-goal" hidden></p>
        <ol id="live-plan" class="live-plan" hidden></ol>
        <ul id="live-events" class="live-events"></ul>
      </section>`;

    chat.before(workspace);
    workspace.append(chatColumn, panel);
    chatColumn.append(chatToolbar, chat);

    const previewTab = panel.querySelector('#live-preview-tab');
    const codeTab = panel.querySelector('#live-code-tab');
    const previewPane = panel.querySelector('#live-preview-pane');
    const codePane = panel.querySelector('#live-code-pane');
    const iframe = panel.querySelector('#live-preview-frame');
    const setTab = (name) => {
      const previewSelected = name === 'preview';
      previewTab.classList.toggle('active', previewSelected);
      codeTab.classList.toggle('active', !previewSelected);
      previewTab.setAttribute('aria-selected', String(previewSelected));
      codeTab.setAttribute('aria-selected', String(!previewSelected));
      previewPane.hidden = !previewSelected;
      codePane.hidden = previewSelected;
    };
    previewTab.addEventListener('click', () => setTab('preview'));
    codeTab.addEventListener('click', () => setTab('code'));
    const toggle = (open) => {
      workspace.classList.toggle('live-view-hidden', !open);
      chatToolbar.querySelector('#live-view-open').setAttribute('aria-expanded', String(open));
      chatToolbar.querySelector('#live-view-open').textContent = open ? 'Live View' : 'Live View’ı aç';
    };
    panel.querySelector('#live-view-close').addEventListener('click', () => toggle(false));
    chatToolbar.querySelector('#live-view-open').addEventListener('click', () => toggle(workspace.classList.contains('live-view-hidden')));
    panel.querySelector('#live-refresh').addEventListener('click', () => {
      if (iframeDocument) iframe.srcdoc = iframeDocument;
    });
    panel.querySelector('#live-fullscreen').addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (typeof panel.requestFullscreen === 'function') await panel.requestFullscreen();
        else throw new Error('Bu tarayıcı tam ekran kipini desteklemiyor.');
      } catch (error) {
        if (typeof window.toast === 'function') window.toast(error.message, true);
        else setStatus(error.message, true);
      }
    });
    panel.querySelector('#live-copy-code').addEventListener('click', async () => {
      if (!currentCode) return;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Panoya kopyalama bu tarayıcıda desteklenmiyor.');
        await navigator.clipboard.writeText(currentCode);
        if (typeof window.toast === 'function') window.toast('Kod kopyalandı.');
        setStatus('Kod panoya kopyalandı.');
      } catch (error) {
        const message = error?.message || 'Kod panoya kopyalanamadı.';
        if (typeof window.toast === 'function') window.toast(message, true);
        setStatus(message, true);
      }
    });
  }

  function setStatus(message, error = false) {
    const status = document.querySelector('#live-status-text');
    const state = document.querySelector('#live-activity-state');
    if (status) status.textContent = String(message || '');
    const indicator = document.querySelector('.live-status-indicator');
    if (indicator) {
      indicator.classList.toggle('error', error);
      indicator.classList.toggle('running', Boolean(activeActivity?.running) && !error);
    }
    if (state && error) state.textContent = 'Hata';
  }

  function renderPlan(plan) {
    plan.textContent = '';
    plan.hidden = !activeActivity.steps.length;
    for (const [index, step] of activeActivity.steps.entries()) {
      const item = document.createElement('li');
      const note = step.note ? ` — ${step.note}` : '';
      item.textContent = `[${step.status}] ${step.title}${note}`;
      item.value = index + 1;
      plan.append(item);
    }
  }

  function toolEventLabel(event) {
    if (event.name === 'agent_delegate' && event.role) return `${toolLabels[event.name]} · ${event.role}`;
    return toolLabels[event.name] || 'Araç';
  }

  function toolEventStatus(status) {
    if (status === 'running') return 'Çalışıyor';
    if (status === 'completed') return 'Tamamlandı';
    return 'Hata';
  }

  function toolProgressStatus(status) {
    if (status === 'running') return 'Çalıştırılıyor';
    if (status === 'completed') return 'Tamamlandı';
    return 'Başarısız';
  }

  function activityStateLabel(activity) {
    if (activity.running) return 'Canlı';
    if (activity.failed) return 'Hata';
    return 'Tamamlandı';
  }

  function renderEvents(events) {
    events.textContent = '';
    for (const event of activeActivity.events.slice(-12)) {
      const item = document.createElement('li');
      item.dataset.status = event.status;
      item.textContent = `${toolEventStatus(event.status)} · ${toolEventLabel(event)}`;
      events.append(item);
    }
  }

  function renderActivity() {
    const goal = document.querySelector('#live-goal');
    const plan = document.querySelector('#live-plan');
    const events = document.querySelector('#live-events');
    const state = document.querySelector('#live-activity-state');
    if (!activeActivity) return;
    if (goal) {
      goal.textContent = activeActivity.goal;
      goal.hidden = !activeActivity.goal;
    }
    if (plan) renderPlan(plan);
    if (events) renderEvents(events);
    if (state) state.textContent = activityStateLabel(activeActivity);
    renderActionLog();
    renderTimer();
  }

  function renderActionLog() {
    const list = document.querySelector('#live-action-log');
    if (!list || !activeActivity) return;
    list.textContent = '';
    for (const step of activeActivity.actionLog) {
      const item = document.createElement('li');
      item.dataset.status = step.status;
      const marker = step.status === 'completed' ? '✓' : step.status === 'error' ? '✕' : '…';
      item.textContent = `${marker} ${step.message}`;
      list.append(item);
    }
  }

  function renderTimer() {
    const timer = document.querySelector('#live-timer');
    if (!timer || !activeActivity) return;
    const elapsed = Math.max(0, (activeActivity.endedAt || Date.now()) - activeActivity.startedAt) / 1000;
    timer.textContent = activeActivity.running
      ? `⏱️ ${elapsed.toFixed(1)} sn`
      : `${activeActivity.failed ? '❌' : '✅'} ${elapsed.toFixed(1)} saniyede ${activeActivity.failed ? 'durdu' : 'tamamlandı'}`;
  }

  function updateStudioStep(event) {
    const current = activeActivity.actionLog.find((step) => step.step === event.step);
    const step = {
      step: String(event.step || ''),
      status: String(event.status || 'running'),
      message: String(event.message || ''),
    };
    if (current) Object.assign(current, step);
    else activeActivity.actionLog.push(step);
    if (step.message) setStatus(step.message);
    renderActivity();
  }

  function updatePlan(event) {
    activeActivity.goal = String(event.goal || '');
    activeActivity.steps = Array.isArray(event.steps)
      ? event.steps.map((step) => ({ title: String(step.title || ''), status: String(step.status || 'pending'), note: String(step.note || '') }))
      : [];
    setStatus('Solaris AI görev planını güncelliyor...');
    renderActivity();
  }

  function updateToolEvent(event) {
    const item = {
      id: String(event.id || `${event.name}-${activeActivity.events.length}`),
      name: String(event.name || ''),
      status: String(event.status || 'running'),
      role: String(event.role || ''),
    };
    const existing = activeActivity.events.find((entry) => entry.id === item.id);
    if (existing) Object.assign(existing, item);
    else if (activeActivity.events.length < 24) activeActivity.events.push(item);
    const label = item.name === 'agent_delegate' && item.role ? `Uzman ajan · ${item.role}` : toolLabels[item.name] || 'Araç';
    setStatus(`${toolProgressStatus(item.status)}: ${label}`);
    renderActivity();
  }

  function progress(event) {
    if (!activeActivity || !event || typeof event !== 'object') return;
    if (event.type === 'status') {
      setStatus(event.message || event.status || 'Solaris AI çalışıyor...');
      return;
    }
    if (event.type === 'draft') {
      const preview = extractPreview(event.text || '');
      if (preview) renderPreview(preview);
      return;
    }
    if (event.type === 'plan') {
      updatePlan(event);
      return;
    }
    if (event.type === 'tool') updateToolEvent(event);
    if (event.type === 'studio-step') updateStudioStep(event);
  }

  function start(goal) {
    if (activeActivity?.timer) clearInterval(activeActivity.timer);
    activeActivity = {
      goal: String(goal || ''),
      steps: [],
      events: [],
      actionLog: [{ step: 'analysis', status: 'running', message: 'İstek analiz ediliyor (Solaris AI Mimar)...' }],
      startedAt: Date.now(),
      endedAt: 0,
      timer: null,
      running: true,
      failed: false,
    };
    if (typeof setInterval === 'function') activeActivity.timer = setInterval(renderTimer, 100);
    const state = document.querySelector('#live-activity-state');
    if (state) state.textContent = 'Canlı';
    setStatus('İstek analiz ediliyor...');
    renderActivity();
  }

  function finish(answer) {
    if (activeActivity) {
      activeActivity.running = false;
      activeActivity.endedAt = Date.now();
      if (activeActivity.timer) clearInterval(activeActivity.timer);
      activeActivity.timer = null;
      for (const step of activeActivity.actionLog) {
        if (step.status === 'running') step.status = 'completed';
      }
    }
    const preview = extractPreview(answer);
    if (!renderPreview(preview)) setStatus('Görev tamamlandı.');
    renderActivity();
  }

  function fail(message) {
    if (activeActivity) {
      activeActivity.running = false;
      activeActivity.failed = true;
      activeActivity.endedAt = Date.now();
      if (activeActivity.timer) clearInterval(activeActivity.timer);
      activeActivity.timer = null;
      activeActivity.actionLog.push({ step: 'error', status: 'error', message: message || 'Görev tamamlanamadı.' });
    }
    setStatus(message || 'Görev tamamlanamadı.', true);
    renderActivity();
  }

  window.SolarisLiveView = {
    extractPreview,
    buildSandboxDocument,
    isPreviewCommand,
    showRecentCode,
    start,
    finish,
    fail,
    progress,
    setStatus,
    buildProjectDocument: buildPreviewDocument,
    renderDocument: (documentText, source = '') => renderPreview({ document: documentText, source }),
    isRunning: () => Boolean(activeActivity?.running),
  };
  window.SolarisAgentActivityProgress = progress;
  document.addEventListener('DOMContentLoaded', initialize, { once: true });
  if (document.readyState !== 'loading') initialize();
})();
