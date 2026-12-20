const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadStudio() {
  const previews = [];
  const assets = [];
  const window = {
    SolarisLiveView: {
      buildProjectDocument: (html, css, js) => {
        assets.push({ html, css, js });
        return `PREVIEW\n${html}\n${css}\n${js}`;
      },
      renderDocument: (document, source) => {
        previews.push({ document, source });
        return true;
      },
      setStatus() {},
    },
    setTimeout,
    clearTimeout,
  };
  const document = {
    readyState: 'loading',
    addEventListener() {},
    querySelector() { return null; },
  };
  const context = { window, document };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/nora-ai.js'), 'utf8'), context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/live-studio.js'), 'utf8'), context);
  return { studio: window.SolarisStudio, assets, previews };
}

test('bundles project HTML, CSS, and JavaScript while removing local asset tags', () => {
  const { studio, assets, previews } = loadStudio();
  studio.applyFiles([
    {
      path: 'index.html',
      content: '<!doctype html><html><head><link rel="stylesheet" href="css/style.css"></head><body><main>App</main><script src="js/app.js"></script></body></html>',
    },
    { path: 'css/style.css', content: 'main { color: red; }' },
    { path: 'js/app.js', content: 'document.body.dataset.ready = "yes";' },
  ], { replace: true });

  assert.doesNotMatch(assets[0].html, /css\/style\.css|js\/app\.js/);
  assert.equal(assets[0].css, 'main { color: red; }');
  assert.equal(assets[0].js, 'document.body.dataset.ready = "yes";');
  assert.match(previews[0].document, /PREVIEW/);
  assert.match(previews[0].source, /---FILE: js\/app\.js---/);
});

test('preserves virtual project paths when adding files to a ZIP archive', () => {
  const { studio } = loadStudio();
  studio.applyFiles([
    { path: 'index.html', content: '<main></main>' },
    { path: 'css/style.css', content: 'main { color: red; }' },
  ], { replace: true });
  const entries = [];
  const zip = { file: (filePath, content) => entries.push([filePath, content]) };

  assert.equal(studio.addFilesToZip(zip), zip);
  assert.deepEqual(entries, [
    ['index.html', '<main></main>'],
    ['css/style.css', 'main { color: red; }'],
  ]);
});

test('rejects unsafe virtual paths before mutating the project', () => {
  const { studio } = loadStudio();
  studio.applyFiles([{ path: 'index.html', content: '<main></main>' }], { replace: true });

  assert.throws(() => studio.applyFiles([{ path: '../outside.js', content: 'bad' }], { replace: true }), /çalışma alanının dışına/);
  assert.equal(JSON.stringify(studio.getFilesSnapshot()), JSON.stringify([{ path: 'index.html', content: '<main></main>' }]));
});
