const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadNora(responses, requests) {
  const window = { innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1 };
  const context = {
    window,
    document: { createElement: () => ({ getContext: () => null }) },
    navigator: { userAgent: 'Node test', language: 'tr-TR', hardwareConcurrency: 4, maxTouchPoints: 0 },
    screen: { width: 1280, height: 800 },
    Intl, Date, Math, AbortController, DOMException, setTimeout, clearTimeout,
    fetch: async (_url, init) => {
      requests.push(JSON.parse(init.body));
      const item = responses.shift();
      return { ok: true, json: async () => ({ choices: [{ message: { content: item.text }, finish_reason: item.reason }] }) };
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/nora-ai.js'), 'utf8'), context);
  return window.SolarisNoraAI;
}

test('continues code output up to eight times and preserves exact chunk whitespace', async () => {
  const responses = [
    { text: 'function main() {\n', reason: 'length' },
    { text: '  return 42;\n', reason: 'length' },
    { text: '}\n', reason: 'length' },
    { text: '// done\n', reason: 'stop' },
  ];
  const requests = [];
  const ai = loadNora(responses, requests);
  const result = await ai.askAI([{ role: 'user', content: 'Write a complete JavaScript function.' }], { codeOutput: true, maxOutputTokens: 8192 });
  assert.equal(result.text, 'function main() {\n  return 42;\n}\n// done');
  assert.equal(result.complete, true);
  assert.equal(result.truncated, false);
  assert.equal(requests.length, 4);
  for (const request of requests) assert.equal(request.max_tokens, 8192);
});

test('reports unresolved truncation after eight continuation attempts', async () => {
  const responses = Array.from({ length: 9 }, (_, i) => ({ text: `chunk${i}`, reason: 'length' }));
  const requests = [];
  const ai = loadNora(responses, requests);
  const result = await ai.askAI([{ role: 'user', content: 'Write a very large source file.' }], { codeOutput: true });
  assert.equal(requests.length, 9);
  assert.equal(result.complete, false);
  assert.equal(result.truncated, true);
  assert.equal(result.text, 'chunk0chunk1chunk2chunk3chunk4chunk5chunk6chunk7chunk8');
});

test('removes identical repeated paragraphs from a repetitive code-mode response', async () => {
  const repeated = 'Kodun tamamlanmasını bekliyordum, ancak kodun sonuna ulaştığım anda bir hata buldum.';
  const requests = [];
  const ai = loadNora([{ text: `${repeated}\n\n${repeated}\n\n${repeated}`, reason: 'stop' }], requests);
  const result = await ai.askAI([{ role: 'user', content: 'Generate a complete software implementation.' }], { codeOutput: true });
  assert.equal(result.text, repeated);
  assert.equal(result.complete, true);
});
