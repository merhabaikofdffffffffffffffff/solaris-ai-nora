const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadNora(responses, requests, integrationCalls = [], localWebSearch, serverResponses = [], serverRequests = [], axModule) {
  const defaultAx = {
    ai: (config) => ({ config }),
    ax: () => ({ forward: async (_client, input) => ({ finalAnswer: input.draftAnswer }) }),
  };
  const window = { innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, SolarisAx: axModule || defaultAx };
  if (localWebSearch) window.localWebSearch = localWebSearch;
  const context = {
    window,
    document: { createElement: () => ({ getContext: () => null }) },
    navigator: { userAgent: 'Node test', language: 'tr-TR', hardwareConcurrency: 4, maxTouchPoints: 0 },
    screen: { width: 1280, height: 800 },
    Intl, Date, Math, AbortController, DOMException, Headers, setTimeout, clearTimeout,
    fetch: async (_url, init = {}) => {
      if (_url === '/api/integrations/status') return { ok: true, json: async () => ({ firecrawl: { enabled: true }, composio: { enabled: false } }) };
      if (_url === '/api/integrations/firecrawl/scrape') {
        integrationCalls.push(JSON.parse(init.body));
        return { ok: true, json: async () => ({ url: 'https://example.com', markdown: 'Page text', untrustedContent: true }) };
      }
      if (_url === '/api/generate') {
        serverRequests.push(JSON.parse(init.body));
        const item = serverResponses.shift();
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: item.text }] } }] }) };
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
  for (const request of requests) {
    assert.equal(request.temperature, 0.55);
    assert.equal(request.frequency_penalty, 0.85);
    assert.equal(request.presence_penalty, 0.65);
  }
});

test('evaluates local arithmetic without dynamic code execution', async () => {
  const ai = loadNora([], []);
  const result = await ai.askAI([{ role: 'user', content: '2 + 3 * 4 hesapla' }]);
  const exponent = await ai.askAI([{ role: 'user', content: '2^3^2 kaç eder' }]);
  const injection = await ai.askAI([{ role: 'user', content: 'hesapla 2 + globalThis.process.exit()' }]);

  assert.match(result.text, /14/);
  assert.match(exponent.text, /512/);
  assert.doesNotMatch(injection.text, /Hesapladım:/);
});

test('uses Ax private reasoning and structured final answer without changing provider history', async () => {
  const requests = [];
  const axCalls = [];
  const progress = [];
  const axModule = {
    ai: (config) => ({ config }),
    ax: (signature) => ({
      forward: async (client, input, options) => {
        axCalls.push({ signature, client, input, options });
        await client.config.options.fetch('https://ax-bridge.invalid/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: 'Bearer placeholder', 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'openai-fast', temperature: client.config.config.temperature, messages: [] }),
        });
        return { reasoning: 'private analysis', finalAnswer: 'Doğrulanmış son yanıt.' };
      },
    }),
  };
  const ai = loadNora([{ text: 'Taslak yanıt.', reason: 'stop' }], requests, [], undefined, [], [], axModule);
  const result = await ai.askAI([
    { role: 'user', content: 'Sorumu yanıtla.' },
    { role: 'assistant', content: 'Önceki yanıt.' },
    { role: 'user', content: 'Bu son sorum.' },
  ], { onAgentProgress: (event) => progress.push(event) });

  assert.equal(result.text, 'Doğrulanmış son yanıt.');
  assert.equal(axCalls.length, 1);
  assert.match(axCalls[0].signature, /previousAssistant:string, repetitionDetected:boolean/);
  assert.match(axCalls[0].signature, /reasoning!:string, finalAnswer:string/);
  assert.match(axCalls[0].input.conversation, /assistant: Önceki yanıt\./);
  assert.match(axCalls[0].input.conversation, /user: Bu son sorum\./);
  assert.equal(axCalls[0].input.draftAnswer, 'Taslak yanıt.');
  assert.equal(axCalls[0].input.previousAssistant, 'Önceki yanıt.');
  assert.equal(axCalls[0].input.repetitionDetected, false);
  assert.equal(axCalls[0].client.config.config.temperature, 0.55);
  assert.equal(axCalls[0].client.config.config.frequencyPenalty, 0.85);
  assert.equal(axCalls[0].client.config.config.presencePenalty, 0.65);
  for (const request of requests) {
    assert.equal(request.temperature, 0.55);
    assert.equal(request.frequency_penalty, 0.85);
    assert.equal(request.presence_penalty, 0.65);
  }
  assert.deepEqual(progress.filter((event) => event.type === 'status').map((event) => event.message), [
    'NORA yanıtı oluşturuyor...',
    'Ax yanıtı gözden geçiriyor...',
    'Ax yanıt kontrolünü tamamladı.',
  ]);
});

test('removes consecutive duplicate assistant answers from NORA provider history', async () => {
  const requests = [];
  const repeated = 'Önceki yanıt aynıydı.';
  const ai = loadNora([{ text: 'Yeni yanıt.', reason: 'stop' }], requests);

  await ai.askAI([
    { role: 'user', content: 'İlk soru.' },
    { role: 'assistant', content: repeated },
    { role: 'assistant', content: ' Önceki   yanıt aynıydı! ' },
    { role: 'assistant', content: repeated },
    { role: 'user', content: 'Yeni soru.' },
  ]);

  const assistantDuplicates = requests[0].messages.filter((message) => message.role === 'assistant' && /Önceki yanıt aynıydı/i.test(message.content));
  assert.equal(assistantDuplicates.length, 1);
});

test('publishes the first provider draft immediately for Live View detection', async () => {
  const progress = [];
  const draft = '```html\n<div class="preview">';
  const ai = loadNora([{ text: draft, reason: 'stop' }], []);

  await ai.askAI([{ role: 'user', content: 'Build a web interface.' }], {
    codeOutput: true,
    onAgentProgress: (event) => progress.push(event),
  });

  assert.ok(progress.some((event) => event.type === 'draft' && event.text === draft));
});

test('asks Ax to rewrite drafts that repeat an earlier answer or a sentence internally', async () => {
  const cases = [
    {
      messages: [
        { role: 'user', content: 'Explain the solar system.' },
        { role: 'assistant', content: 'Güneş sistemi sekiz gezegenden oluşur. Dünya bu gezegenlerden biridir. Mars.' },
        { role: 'user', content: 'Summarize it.' },
      ],
      draft: 'Güneş sistemi sekiz gezegenden oluşur. Dünya bu gezegenlerden biridir.',
    },
    {
      messages: [{ role: 'user', content: 'Be concise.' }],
      draft: 'Yanıt kısa ve doğrudandır. Yanıt kısa ve doğrudandır.',
    },
  ];

  for (const example of cases) {
    let axInput;
    const axModule = {
      ai: (config) => ({ config }),
      ax: () => ({
        forward: async (_client, input) => {
          axInput = input;
          return { finalAnswer: 'Kısa ve konuya odaklanan yeni yanıt.' };
        },
      }),
    };
    const ai = loadNora([{ text: example.draft, reason: 'stop' }], [], [], undefined, [], [], axModule);
    const result = await ai.askAI(example.messages);
    assert.equal(axInput.repetitionDetected, true);
    assert.equal(axInput.draftAnswer, example.draft);
    assert.equal(result.text, 'Kısa ve konuya odaklanan yeni yanıt.');
  }
});

test('retries an Ax result that still repeats and refuses it if the retry repeats again', async () => {
  const previous = 'Bu, önceki cevabın birebir tekrarıdır.';
  const run = async (answers) => {
    let calls = 0;
    const axModule = {
      ai: (config) => ({ config }),
      ax: () => ({
        forward: async (_client, input) => {
          calls += 1;
          if (calls === 1) assert.equal(input.repetitionDetected, true);
          return { finalAnswer: answers.shift() };
        },
      }),
    };
    const ai = loadNora([{ text: previous, reason: 'stop' }], [], [], undefined, [], [], axModule);
    return { result: await ai.askAI([
      { role: 'assistant', content: previous },
      { role: 'user', content: 'Kısaca yanıtla.' },
    ]), calls };
  };

  const recovered = await run([previous, 'Yeni ve doğrudan yanıt.']);
  assert.equal(recovered.result.text, 'Yeni ve doğrudan yanıt.');
  assert.equal(recovered.calls, 2);

  let calls = 0;
  const axModule = {
    ai: (config) => ({ config }),
    ax: () => ({
      forward: async () => {
        calls += 1;
        return { finalAnswer: previous };
      },
    }),
  };
  const ai = loadNora([{ text: previous, reason: 'stop' }], [], [], undefined, [], [], axModule);
  await assert.rejects(ai.askAI([
    { role: 'assistant', content: previous },
    { role: 'user', content: 'Kısaca yanıtla.' },
  ]), /Tekrarsız yeni yanıt üretilemedi/);
  assert.equal(calls, 2);
});

test('does not fall back to a known repetitive draft when the Ax rewrite request fails', async () => {
  const repeated = 'Bu, önceki cevabın birebir tekrarıdır.';
  let calls = 0;
  const axModule = {
    ai: (config) => ({ config }),
    ax: () => ({
      forward: async () => {
        calls += 1;
        if (calls === 2) throw new Error('Ax rewrite request failed');
        return { finalAnswer: repeated };
      },
    }),
  };
  const ai = loadNora([{ text: repeated, reason: 'stop' }], [], [], undefined, [], [], axModule);

  await assert.rejects(ai.askAI([
    { role: 'assistant', content: repeated },
    { role: 'user', content: 'Kısaca yanıtla.' },
  ]), (error) => error.repetitionRejected === true && /Ax rewrite request failed/.test(error.message));
  assert.equal(calls, 2);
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

test('plans multi-step work, reports progress, and lets the agent search the web', async () => {
  const requests = [];
  const progress = [];
  const searches = [];
  const toolCall = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
  const ai = loadNora([
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('plan', 'agent_plan', { goal: 'Verify current project guidance', steps: ['Find current guidance', 'Summarize supported facts'] })] },
    { text: '', reason: 'tool_calls', toolCalls: [
      toolCall('start-1', 'agent_step', { step: 1, status: 'in_progress' }),
      toolCall('search', 'web_search', { query: 'current project guidance', max_results: 2 }),
    ] },
    { text: '', reason: 'tool_calls', toolCalls: [
      toolCall('finish-1', 'agent_step', { step: 1, status: 'completed', note: 'Search results reviewed' }),
      toolCall('start-2', 'agent_step', { step: 2, status: 'in_progress' }),
    ] },
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('finish-2', 'agent_step', { step: 2, status: 'completed' })] },
    { text: 'I verified the available guidance.', reason: 'stop' },
  ], requests, [], async (query, options) => {
    searches.push({ query, maxResults: options.maxResults });
    return [{ title: 'Guidance', url: 'https://example.com/guide', snippet: 'Relevant public information' }];
  });

  const result = await ai.askAI(
    [{ role: 'user', content: 'Research the current guidance and summarize it.' }],
    { onAgentProgress: (plan) => progress.push(plan) },
  );

  assert.match(result.text, /verified the available guidance/i);
  assert.deepEqual(searches, [{ query: 'current project guidance', maxResults: 2 }]);
  assert.equal(result.agentPlan.goal, 'Verify current project guidance');
  assert.deepEqual(Array.from(result.agentPlan.steps, (step) => step.status), ['completed', 'completed']);
  assert.equal(result.agentPlan.steps[0].note, 'Search results reviewed');
  const planProgress = progress.filter((event) => event.type === 'plan');
  assert.equal(planProgress.length, 5);
  assert.equal(progress.filter((event) => event.type === 'tool').length, 2);
  assert.equal(planProgress.at(-1).steps[1].status, 'completed');
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'agent_plan'));
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'agent_step'));
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'web_search'));
});

test('does not report plan steps completed before they are started', async () => {
  const requests = [];
  const toolCall = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
  const ai = loadNora([
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('plan', 'agent_plan', { goal: 'Check a task', steps: ['Perform the task'] })] },
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('complete-too-soon', 'agent_step', { step: 1, status: 'completed' })] },
    { text: 'I could not verify completion.', reason: 'stop' },
  ], requests);

  const result = await ai.askAI([{ role: 'user', content: 'Check this task.' }]);

  assert.equal(result.agentPlan.steps[0].status, 'pending');
  assert.match(requests[2].messages.at(-1).content, /durum geçişine izin verilmiyor/);
});

test('delegates work to a separately selected Solaris Worker model', async () => {
  const requests = [];
  const serverRequests = [];
  const toolCall = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
  const ai = loadNora([
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('plan', 'agent_plan', { goal: 'Review a proposal', steps: ['Get independent analysis'] })] },
    { text: '', reason: 'tool_calls', toolCalls: [toolCall('analyst', 'agent_delegate', { role: 'analyst', task: 'Identify risks', context: 'Proposal summary' })] },
    { text: 'The analyst found two risks.', reason: 'stop' },
  ], requests, [], undefined, [{ text: 'The proposal omits a rollback plan.' }], serverRequests);

  const result = await ai.askAI(
    [{ role: 'user', content: 'Review this proposal.' }],
    { specialistProvider: 'solaris' },
  );

  assert.match(result.text, /two risks/);
  assert.equal(serverRequests.length, 1);
  assert.match(serverRequests[0].contents[0].parts[0].text, /Identify risks/);
  assert.match(requests[0].tools.map((tool) => tool.function.name).join(','), /agent_delegate/);
});

test('opens public pages through the read-only browser adapter', async () => {
  const requests = [];
  const integrationCalls = [];
  const ai = loadNora([
    { text: '', reason: 'tool_calls', toolCalls: [{ id: 'open', function: { name: 'browser_open', arguments: '{"url":"https://example.com"}' } }] },
    { text: 'The public page says Page text.', reason: 'stop' },
  ], requests, integrationCalls);

  const result = await ai.askAI([{ role: 'user', content: 'Read https://example.com' }]);

  assert.match(result.text, /Page text/);
  assert.deepEqual(integrationCalls, [{ url: 'https://example.com' }]);
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'browser_open'));
});

test('skips the studio pipeline for greetings and classifies new and existing UI projects', async () => {
  const requests = [];
  const ai = loadNora([], requests);

  assert.equal(ai.classifyStudioRequest('Merhaba, nasılsın?'), '');
  assert.equal(ai.classifyStudioRequest('Bana bir web uygulaması oluştur.'), 'create');
  assert.equal(ai.classifyStudioRequest('Menüyü sağa al.', [{ path: 'index.html', content: '<main></main>' }]), 'edit');
  assert.equal(ai.classifyStudioRequest('Menüyü sağa al.'), '');

  const greeting = await ai.askAI([{ role: 'user', content: 'Merhaba' }]);
  assert.ok(greeting.text);
  assert.equal(requests.length, 0);
});

test('runs the architect and coder stages and returns parsed project files', async () => {
  const requests = [];
  const progress = [];
  const ai = loadNora([
    { text: '1. index.html içinde erişilebilir görev formu oluştur. 2. CSS dosyasına responsive tasarım ekle.', reason: 'stop' },
    { text: [
      '---FILE: index.html---',
      '<!doctype html><html><head><title>Görevler</title><link rel="stylesheet" href="css/style.css"></head><body><main><h1>Görevler</h1></main></body></html>',
      '---FILE: css/style.css---',
      'body { color: #123; }',
      '---FILE: js/app.js---',
      'document.body.dataset.ready = "yes";',
    ].join('\n'), reason: 'stop' },
  ], requests);

  const result = await ai.askAI(
    [{ role: 'user', content: 'Bana bir görev takip web uygulaması oluştur.' }],
    { onAgentProgress: (event) => progress.push(event) },
  );

  assert.equal(requests.length, 2);
  assert.match(requests[0].messages[0].content, /NORA Mimarısın/);
  assert.match(requests[1].messages[0].content, /NORA Geliştirici\/Kodlayıcı ajanısın/);
  assert.deepEqual(Array.from(result.files, (file) => file.path), ['index.html', 'css/style.css', 'js/app.js']);
  assert.equal(result.replaceProject, true);
  assert.match(result.text, /Projeyi oluşturdum/);
  assert.ok(progress.some((event) => event.message?.startsWith('NORA Mimar:')));
  assert.ok(progress.some((event) => event.message?.startsWith('NORA Geliştirici:')));
});

test('includes existing project files in both stages and rejects unsafe file paths', async () => {
  const requests = [];
  const existing = [{ path: 'index.html', content: '<main>Eski içerik</main>' }];
  const ai = loadNora([
    { text: 'index.html içindeki menü stilini değiştir.', reason: 'stop' },
    { text: '---FILE: css/menu.css---\nnav { margin-left: auto; }', reason: 'stop' },
  ], requests);

  const result = await ai.askAI(
    [{ role: 'user', content: 'Menüyü sağa al.' }],
    { studioProject: existing },
  );

  assert.equal(result.replaceProject, false);
  assert.match(requests[0].messages.at(-1).content, /---FILE: index\.html---[\s\S]*Eski içerik/);
  assert.match(requests[1].messages.at(-1).content, /---FILE: index\.html---[\s\S]*Eski içerik/);
  assert.throws(() => ai.parseProjectFiles('---FILE: ../../outside.js---\nalert(1)'), /çalışma alanının dışına/);
  assert.throws(() => ai.parseProjectFiles('Yanıt dosya belirtmiyor.'), /dosya işaretleyicisi bulunamadı/);
});
