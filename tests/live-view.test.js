const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadLiveView() {
  const window = {};
  const document = { readyState: 'loading', addEventListener() {} };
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

test('keeps the preview iframe sandboxed without same-origin permission', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/live-view.js'), 'utf8');
  assert.match(source, /sandbox="allow-scripts"/);
  assert.doesNotMatch(source, /sandbox="[^"]*allow-same-origin/);
});
