const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadNora(responses, requests, integrationCalls = []) {
  const window = { innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1 };
  const context = {
    window,
    document: { createElement: () => ({ getContext: () => null }) },
    navigator: { userAgent: 'Node test', language: 'tr-TR', hardwareConcurrency: 4, maxTouchPoints: 0 },
    screen: { width: 1280, height: 800 },
    Intl, Date, Math, AbortController, DOMException, setTimeout, clearTimeout,
    fetch: async (_url, init = {}) => {
      if (_url === '/api/integrations/status') return { ok: true, json: async () => ({ firecrawl: { enabled: true }, composio: { enabled: false } }) };
      if (_url === '/api/integrations/firecrawl/scrape') {
        integrationCalls.push(JSON.parse(init.body));
        return { ok: true, json: async () => ({ url: 'https://example.com', markdown: 'Page text', untrustedContent: true }) };
      }
      requests.push(JSON.parse(init.body));
      const item = responses.shift();
      return { ok: true, json: async () => ({ choices: [{ message: { content: item.text, tool_calls: item.toolCalls }, finish_reason: item.reason }] }) };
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

test('uses Firecrawl only through its Worker adapter and resumes the model tool loop', async () => {
  const requests = [];
  const integrationCalls = [];
  const ai = loadNora([
    { text: '', reason: 'tool_calls', toolCalls: [{ id: 'fc1', function: { name: 'firecrawl_scrape', arguments: '{"url":"https://example.com"}' } }] },
    { text: 'Sayfada Page text içeriği var.', reason: 'stop' },
  ], requests, integrationCalls);
  const result = await ai.askAI([{ role: 'user', content: 'Bu sayfayı incele: https://example.com' }]);
  assert.match(result.text, /Page text/);
  assert.deepEqual(integrationCalls, [{ url: 'https://example.com' }]);
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'firecrawl_scrape'));
});
