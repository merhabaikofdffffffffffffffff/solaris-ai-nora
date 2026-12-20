const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadLiveView(document = { readyState: 'loading', addEventListener() {} }) {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/live-view.js'), 'utf8'), { window, document });
  return window.SolarisLiveView;
}

test('builds a preview from HTML, CSS, and JavaScript fences with a restrictive CSP', () => {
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
  assert.match(preview.document, /connect-src 'none'/);
  assert.match(preview.document, /<style>[\s\S]*h1 \{ color: red; \}[\s\S]*<\/style>/);
  assert.match(preview.document, /<script>[\s\S]*document\.title = "Demo";[\s\S]*<\/script>/);
  assert.match(preview.source, /<main><h1>Demo<\/h1><\/main>/);
});

test('ignores ordinary replies and non-HTML code examples', () => {
  const liveView = loadLiveView();
  assert.equal(liveView.extractPreview('Yanıt burada.'), null);
  assert.equal(liveView.extractPreview('```javascript\nconsole.log("hello");\n```'), null);
  assert.ok(liveView.extractPreview('```html\n<h1>Başlık</h1>\n```'));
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

test('NORA system instructions request complete UI implementations in a single HTML block', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/nora-ai.js'), 'utf8');
  assert.match(source, /Kullanıcı görsel bir arayüz, uygulama, oyun veya web sayfası istediğinde/);
  assert.match(source, /her zaman tek bir eksiksiz \\\`\\\`\\\`html kod bloğu içinde ver/);
});
