const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadLiveView(document = { readyState: 'loading', addEventListener() {} }, extras = {}) {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/live-view.js'), 'utf8'), { window, document, ...extras });
  return window.SolarisLiveView;
}

test('builds a preview from HTML, CSS, and JavaScript fences with a restricted CSP', () => {
  const liveView = loadLiveView();
  const preview = liveView.extractPreview([
    '```html',
    '<main><h1>Demo</h1></main>',
    '```',
    '```css',
    'h1 { color: red; }',
    '```',
    '```javascript',
    'document.title = "Demo";',
    '```',
  ].join('\n'));

  assert.ok(preview);
  assert.match(preview.document, /default-src 'none'/);
  assert.match(preview.document, /script-src 'unsafe-inline' https:\/\/cdn\.tailwindcss\.com https:\/\/cdn\.jsdelivr\.net https:\/\/unpkg\.com https:\/\/cdnjs\.cloudflare\.com https:\/\/esm\.sh/);
  assert.match(preview.document, /style-src 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
  assert.match(preview.document, /connect-src 'none'/);
  assert.match(preview.document, /<style>[\s\S]*h1 \{ color: red; \}[\s\S]*<\/style>/);
  assert.match(preview.document, /<script>[\s\S]*document\.title = "Demo";[\s\S]*<\/script>/);
  assert.match(preview.source, /<main><h1>Demo<\/h1><\/main>/);
});

test('ignores ordinary replies and safely previews generic code blocks', () => {
  const liveView = loadLiveView();
  assert.equal(liveView.extractPreview('Yanıt burada.'), null);
  const javascript = liveView.extractPreview('```javascript\nconsole.log("hello");\n```');
  assert.match(javascript.document, /<script>[\s\S]*console\.log\("hello"\);[\s\S]*<\/script>/);
  const python = liveView.extractPreview('```python\nprint("<script>alert(1)</script>")\n```');
  assert.match(python.document, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(liveView.extractPreview('```html\n<h1>Başlık</h1>\n```'));
});

test('detects partial UI code as soon as the draft arrives and opens the preview', () => {
  const classes = new Set(['live-view-hidden']);
  const workspace = { classList: { remove: (name) => classes.delete(name) } };
  const button = { textContent: '', setAttribute() {} };
  let focused = false;
  const previewTab = { click() {}, focus: () => { focused = true; } };
  const iframe = { srcdoc: '', hidden: true };
  const empty = { hidden: false };
  const code = { textContent: '' };
  const state = { textContent: '', hidden: false };
  const status = { textContent: '' };
  const node = () => ({ textContent: '', hidden: false, append() {} });
  const indicator = { classList: { toggle() {} } };
  const elements = {
    '.chat-workspace': workspace,
    '#live-view-open': button,
    '#live-preview-tab': previewTab,
    '#live-preview-frame': iframe,
    '#live-preview-empty': empty,
    '#live-code-text': code,
    '#live-activity-state': state,
    '#live-status-text': status,
    '#live-goal': node(),
    '#live-plan': node(),
    '#live-events': node(),
    '.live-status-indicator': indicator,
  };
  const liveView = loadLiveView({
    readyState: 'loading',
    addEventListener() {},
    querySelector: (selector) => elements[selector] || null,
  });

  liveView.start('Create an interface');
  liveView.progress({ type: 'draft', text: '```html\n<div class="app">' });

  assert.equal(classes.has('live-view-hidden'), false);
  assert.equal(focused, true);
  assert.equal(iframe.hidden, false);
  assert.match(iframe.srcdoc, /<div class="app">/);
});

test('detects HTML markup in unlabeled fences and plain-text replies', () => {
  const liveView = loadLiveView();
  const fenced = liveView.extractPreview('Örnek:\n```\n<!DOCTYPE html><html><body><h1>Merhaba</h1></body></html>\n```');
  const plain = liveView.extractPreview('İşte arayüz:\n<html><body><h1>Merhaba</h1></body></html>\nHazır.');
  const fragment = liveView.extractPreview('Başlık:\n<h1>Merhaba</h1>');

  assert.match(fenced.document, /<!DOCTYPE html>/i);
  assert.match(plain.document, /<html><head>[\s\S]*Content-Security-Policy[\s\S]*<\/head><body><h1>Merhaba<\/h1><\/body><\/html>/i);
  assert.match(fragment.document, /<body><h1>Merhaba<\/h1><\/body>/i);
});

test('renders common inline HTML elements instead of showing the source as code', () => {
  const liveView = loadLiveView();
  const preview = liveView.extractPreview('```html\n<span class="badge">Hazır</span><label for="name">Ad</label>\n```');

  assert.match(preview.document, /<span class="badge">Hazır<\/span><label for="name">Ad<\/label>/);
  assert.doesNotMatch(preview.document, /&lt;span/);
});

test('finds the latest assistant code in recent chat history for preview commands', () => {
  const classes = new Set(['live-view-hidden']);
  const workspace = { classList: { remove: (name) => classes.delete(name) } };
  const button = { textContent: '', setAttribute() {} };
  const previewTab = { click() {}, focus() {} };
  const iframe = { srcdoc: '', hidden: true };
  const empty = { hidden: false };
  const code = { textContent: '' };
  const status = { textContent: '' };
  const elements = {
    '.chat-workspace': workspace,
    '#live-view-open': button,
    '#live-preview-tab': previewTab,
    '#live-preview-frame': iframe,
    '#live-preview-empty': empty,
    '#live-code-text': code,
    '#live-status-text': status,
  };
  const liveView = loadLiveView({
    readyState: 'loading',
    addEventListener() {},
    querySelector: (selector) => elements[selector] || null,
  });
  const history = [
    { role: 'assistant', text: '```html\n<div id="old">old</div>\n```' },
    { role: 'user', text: 'Update the page.' },
    { role: 'assistant', text: '```html\n<div id="latest">latest</div>\n```' },
    { role: 'user', text: 'önizlemeye koy' },
  ];

  assert.equal(liveView.isPreviewCommand('önizlemeye koy'), true);
  assert.equal(liveView.isPreviewCommand('Live View aç'), true);
  assert.equal(liveView.showRecentCode(history), true);
  assert.match(iframe.srcdoc, /id="latest"/);
  assert.doesNotMatch(iframe.srcdoc, /id="old"/);
  assert.equal(liveView.showRecentCode([{ role: 'assistant', text: 'Sıradan yanıt.' }]), false);
});

test('combines separately fenced HTML, CSS, and JavaScript into one sandbox document', () => {
  const liveView = loadLiveView();
  const preview = liveView.extractPreview([
    '```html',
    '<main><h1>Merhaba</h1></main>',
    '```',
    '```css',
    'main { color: rebeccapurple; }',
    '```',
    '```javascript',
    'document.body.dataset.ready = "yes";',
    '```',
  ].join('\n'));

  assert.match(preview.document, /<head>[\s\S]*<style>[\s\S]*main \{ color: rebeccapurple; \}[\s\S]*<\/style>[\s\S]*<\/head>/);
  assert.match(preview.document, /<body><main><h1>Merhaba<\/h1><\/main>[\s\S]*<script>[\s\S]*document\.body\.dataset\.ready = "yes";[\s\S]*<\/script>[\s\S]*<\/body>/);
  assert.match(preview.document, /default-src 'none'/);
});

test('opens the Live View and focuses its preview tab when generated HTML is rendered', () => {
  const classes = new Set(['live-view-hidden']);
  const workspace = { classList: { remove: (name) => classes.delete(name) } };
  const attributes = {};
  const button = {
    textContent: 'Live View’ı aç',
    setAttribute: (name, value) => { attributes[name] = value; },
  };
  let clicked = 0;
  let focused = false;
  const previewTab = {
    click: () => { clicked += 1; },
    focus: (options) => { focused = options.preventScroll; },
  };
  const iframe = { srcdoc: '', hidden: true };
  const empty = { hidden: false };
  const code = { textContent: '' };
  const document = {
    readyState: 'loading',
    addEventListener() {},
    querySelector(selector) {
      return {
        '.chat-workspace': workspace,
        '#live-view-open': button,
        '#live-preview-tab': previewTab,
        '#live-preview-frame': iframe,
        '#live-preview-empty': empty,
        '#live-code-text': code,
      }[selector] || null;
    },
  };
  const liveView = loadLiveView(document);

  liveView.finish('```html\n<main><h1>Merhaba</h1></main>\n```');

  assert.equal(classes.has('live-view-hidden'), false);
  assert.equal(attributes['aria-expanded'], 'true');
  assert.equal(button.textContent, 'Live View');
  assert.ok(clicked > 0);
  assert.equal(focused, true);
  assert.equal(iframe.hidden, false);
  assert.match(iframe.srcdoc, /<main><h1>Merhaba<\/h1><\/main>/);
  assert.equal(empty.hidden, true);
  assert.match(code.textContent, /<main><h1>Merhaba<\/h1><\/main>/);
});

test('keeps the preview iframe sandboxed without same-origin permission', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/live-view.js'), 'utf8');
  assert.match(source, /sandbox="allow-scripts"/);
  assert.doesNotMatch(source, /sandbox="[^"]*allow-same-origin/);
});

test('tracks elapsed time and ordered agent steps until completion', () => {
  const timer = { textContent: '' };
  const log = {
    children: [],
    append(item) { this.children.push(item); },
    set textContent(value) { this.children = []; this.text = value; },
    get textContent() { return this.text || ''; },
  };
  const status = { textContent: '' };
  const selectors = {
    '#live-timer': timer,
    '#live-action-log': log,
    '#live-status-text': status,
  };
  const document = {
    readyState: 'loading',
    addEventListener() {},
    createElement: () => ({ dataset: {}, textContent: '' }),
    querySelector: (selector) => selectors[selector] || null,
  };
  const liveView = loadLiveView(document, {
    setInterval: () => 1,
    clearInterval() {},
  });

  liveView.start('Create a page');
  liveView.progress({ type: 'studio-step', step: 'architecture', status: 'completed', message: 'Teknik mimari ve dosya planı çıkarıldı.' });
  liveView.progress({ type: 'studio-step', step: 'coding', status: 'running', message: 'Kodlar yazılıyor (NORA Geliştirici)...' });
  liveView.finish('Projeyi oluşturdum.');

  assert.match(timer.textContent, /^✅ \d+\.\d saniyede tamamlandı$/);
  assert.equal(log.children.length, 3);
  assert.match(log.children[1].textContent, /^✓ Teknik mimari/);
  assert.match(log.children[2].textContent, /^✓ Kodlar yazılıyor/);
});

test('removes the WebContainer loader and ensure calls from both chat entry points', () => {
  for (const file of ['../index.html', '../ai-studio.html']) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    assert.doesNotMatch(source, /browser-runtime\.bundle\.js|SolarisBrowserRuntime\.ensure|Tarayıcı içi Node\.js hazırlanıyor/);
  }
});

test('uses Nemotron without fallback text or local game fallback in both entry points', () => {
  for (const file of ['../index.html', '../ai-studio.html']) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    assert.doesNotMatch(source, /yerel oyun taslağı açıldı|sunucu AI yedeği|SolarisNoraAI|Pollinations|\/api\/generate/);
    assert.match(source, /Solaris AI Nemotron modelini kullanır/);
  }
});

test('NORA system instructions request complete UI implementations in a single HTML block', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/nora-ai.js'), 'utf8');
  assert.match(source, /Kullanıcı görsel bir arayüz, uygulama, oyun veya web sayfası istediğinde/);
  assert.match(source, /her zaman tek bir eksiksiz \\\`\\\`\\\`html kod bloğu içinde ver/);
  assert.match(source, /harici API\/kütüphane\/CDN'ye bağımlı olmasın/);
  assert.match(source, /JSX\/TSX veya derleme gerektiren framework kodu kullanma/);
});
