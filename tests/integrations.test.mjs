import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import worker from '../worker/index.mjs';

const require = createRequire(import.meta.url);
const { callModel, toMessages } = require('../server.js');
const json = async (response) => response.json();

test('login UI uses saved username and has no Google login button', () => {
  const auth = fs.readFileSync(new URL('../assets/auth.js', import.meta.url), 'utf8');
  assert.match(auth, /Kullanıcı adı/);
  assert.doesNotMatch(auth, /Google ile Giriş Yap/);
  assert.doesNotMatch(auth, /autocomplete="username"|autocomplete="current-password"|autocomplete="new-password"/);
  assert.match(auth, /solaris_access_name/);
  assert.match(auth, /solaris_access_secret/);
  assert.match(auth, /text-security:disc/);
});

test('persistent login session lasts one year', () => {
  const workerSource = fs.readFileSync(new URL('../worker/index.mjs', import.meta.url), 'utf8');
  assert.match(workerSource, /const SESSION_DAYS = 365;/);
  assert.match(workerSource, /Max-Age=\$\{SESSION_DAYS\*86400\}/);
});

test('chat prefers the configured self-hosted AI server', async () => {
  const originalFetch = globalThis.fetch;
  let aiUrl;
  let aiAuthorization;
  let aiBody;
  globalThis.fetch = async (url, init) => {
    aiUrl = url;
    aiAuthorization = init.headers.Authorization;
    aiBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ message: { content: 'Hızlı cevap.' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/solaris/chat', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.240', 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Selam' }] }),
    }), {
      DB: {
        prepare() {
          return {
            bind() { return this; },
            async first() { return { id: 'test-user', email: 'test@example.com' }; },
          };
        },
      },
      SOLARIS_AI_URL: 'https://ai.example.com',
      SOLARIS_AI_TOKEN: 'test-ai-token',
      SOLARIS_AI_MODEL: 'qwen3:4b',
    });

    assert.equal(response.status, 200);
    assert.equal(aiUrl, 'https://ai.example.com/api/chat');
    assert.equal(aiAuthorization, 'Bearer test-ai-token');
    assert.equal(aiBody.model, 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free');
    assert.match(await response.text(), /Hızlı cevap/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('auth initializes missing D1 tables before username registration', async () => {
  let inserted = null;
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      const statement = {
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() { return null; },
        async run() {
          if (sql.includes('INSERT INTO users')) inserted = { sql, values: this.values };
          return { success: true };
        },
      };
      return statement;
    },
  };
  const response = await worker.fetch(new Request('https://solaris.example/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'testuser', password: 'testpass123' }),
  }), { DB: db });

  assert.equal(response.status, 201);
  assert.doesNotMatch(inserted.sql, /username/);
  assert.equal(inserted.values[1], 'testuser@local.solaris');
  assert.ok(statements.some((sql) => /CREATE TABLE IF NOT EXISTS users/.test(sql)));
  assert.ok(statements.some((sql) => /CREATE TABLE IF NOT EXISTS sessions/.test(sql)));
});

function authenticatedEnv(extra = {}) {
  const statement = {
    bind() { return this; },
    async first() { return { id: 'test-user', email: 'test@example.com' }; },
  };
  return { DB: { prepare() { return statement; } }, ...extra };
}

test('Solaris AI proxy pins the Nemotron model and keeps the OpenRouter key server-side', async () => {
  const originalFetch = globalThis.fetch;
  let upstreamUrl;
  let upstreamInit;
  globalThis.fetch = async (url, init) => {
    upstreamUrl = url;
    upstreamInit = init;
    return new Response('data: {"choices":[{"delta":{"content":"Merhaba"}}]}\n\ndata: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/solaris/chat', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.220', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'client-selected-model', stream: true, messages: [{ role: 'user', content: 'Selam' }] }),
    }), authenticatedEnv({ OPENROUTER_API_KEY: 'test-secret' }));

    assert.equal(response.status, 200);
    assert.equal(upstreamUrl, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(upstreamInit.headers.Authorization, 'Bearer test-secret');
    assert.equal(JSON.parse(upstreamInit.body).model, 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free');
    assert.equal(JSON.parse(upstreamInit.body).stream, true);
    assert.equal(response.headers.get('Content-Type'), 'text/event-stream');
    assert.match(await response.text(), /Merhaba/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Solaris AI proxy preserves OpenRouter 429 and Retry-After', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': '37' },
  });
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/solaris/chat', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.221', 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Selam' }] }),
    }), authenticatedEnv({ OPENROUTER_API_KEY: 'test-secret' }));

    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '37');
    assert.match((await response.json()).error.message, /Rate limit/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Workers AI receives the updated temperature and repetition penalties', async () => {
  let generationOptions;
  const env = authenticatedEnv({
    AI: {
      async run(_model, options) {
        generationOptions = options;
        return { response: 'Yanıt.' };
      },
    },
  });
  const response = await worker.fetch(new Request('https://solaris.example/api/generate', {
    method: 'POST',
    headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.230', 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Soru?' }] }] }),
  }), env);

  assert.equal(response.status, 200);
  assert.equal(generationOptions.temperature, 0.55);
  assert.equal(generationOptions.frequency_penalty, 0.85);
  assert.equal(generationOptions.presence_penalty, 0.65);
});

test('Ollama worker requests use repetition penalties in options', async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ message: { content: 'Yanıt.' } }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/generate', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.231', 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [
        { role: 'user', parts: [{ text: 'İlk soru.' }] },
        { role: 'model', parts: [{ text: 'Aynı yanıt.' }] },
        { role: 'assistant', parts: [{ text: ' Aynı   yanıt! ' }] },
        { role: 'user', parts: [{ text: 'Son soru.' }] },
      ] }),
    }), authenticatedEnv({ SOLARIS_AI_URL: 'https://ai.example', SOLARIS_AI_TOKEN: 'test-token' }));

    assert.equal(response.status, 200);
    assert.deepEqual(requestBody.options, {
      temperature: 0.55,
      frequency_penalty: 0.85,
      presence_penalty: 0.65,
      repeat_penalty: 1.3,
      repeat_last_n: 128,
      num_predict: 2048,
    });
    assert.equal(requestBody.messages.filter((message) => message.role === 'assistant' && /Aynı yanıt/i.test(message.content)).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Node server history cleaning removes consecutive duplicate assistant answers', () => {
  const messages = toMessages({ contents: [
    { role: 'user', parts: [{ text: 'Soru.' }] },
    { role: 'model', parts: [{ text: 'Aynı yanıt.' }] },
    { role: 'assistant', parts: [{ text: ' Aynı   yanıt! ' }] },
    { role: 'user', parts: [{ text: 'Devam.' }] },
  ] });

  assert.equal(messages.filter((message) => message.role === 'assistant').length, 1);
  assert.deepEqual(messages.map((message) => message.role), ['user', 'assistant', 'user']);
});

test('Node server sends updated sampling and Ollama repetition options', async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ message: { content: 'Yanıt.' } }), { status: 200 });
  };
  try {
    await callModel([{ role: 'user', content: 'Soru?' }]);
    assert.deepEqual(requestBody.options, {
      temperature: 0.55,
      frequency_penalty: 0.85,
      presence_penalty: 0.65,
      repeat_penalty: 1.3,
      repeat_last_n: 128,
      num_predict: 2048,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('integration status is keyless-safe and E2B is disabled by default', async () => {
  const response = await worker.fetch(new Request('https://solaris.example/api/integrations/status'), {});
  assert.equal(response.status, 200);
  const status = await json(response);
  assert.deepEqual(status.firecrawl, { enabled: true, keyRequired: false });
  assert.deepEqual(status.composio, { enabled: false, loginRequired: true });
  assert.equal(status.e2b.enabled, false);
  assert.equal(status.e2b.keyConfigured, false);
});

test('Composio route remains closed when no server key is configured', async () => {
  const response = await worker.fetch(new Request('https://solaris.example/api/integrations/composio/tools', { method: 'POST' }), {});
  assert.equal(response.status, 503);
  assert.match((await json(response)).error, /COMPOSIO_API_KEY/);
  const linkResponse = await worker.fetch(new Request('https://solaris.example/api/integrations/composio/link', { method: 'POST' }), {});
  assert.equal(linkResponse.status, 503);
});

test('any Composio toolkit can be connected through a validated HTTPS link', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let sessionId = null;
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes('SELECT users.id, users.email')) return { id: 'github-user', email: 'owner@example.com' };
          if (sql.includes('SELECT session_id FROM composio_sessions')) return sessionId ? { session_id: sessionId } : null;
          return null;
        },
        async run() { if (sql.includes('INSERT INTO composio_sessions')) sessionId = values[1]; return { success: true }; },
      };
    },
  };
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const result = calls.length === 1 ? { session_id: 'cs_github' } : { redirect_url: 'https://connect.composio.dev/link/ln_github' };
    return new Response(JSON.stringify(result), { status: calls.length === 1 ? 200 : 201, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/integrations/composio/link', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.234' },
      body: JSON.stringify({ toolkit: 'slack' }),
    }), { DB: db, COMPOSIO_API_KEY: 'server-only-test-key' });
    assert.equal(response.status, 200);
    assert.equal((await json(response)).redirect_url, 'https://connect.composio.dev/link/ln_github');
    assert.match(calls[1].url, /\/session\/cs_github\/link$/);
    const body = JSON.parse(calls[1].init.body);
    assert.equal(body.toolkit, 'slack');
    assert.equal(body.callback_url, 'https://solaris.example/?composio=connected');
    assert.equal(body.alias, 'solaris-github-user-slack');
    assert.equal(new Headers(calls[1].init.headers).get('x-api-key'), 'server-only-test-key');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Composio status endpoint returns connected states for multiple toolkits', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let sessionId = null;
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes('SELECT users.id, users.email')) return { id: 'github-status-user', email: 'owner@example.com' };
          if (sql.includes('SELECT session_id FROM composio_sessions')) return sessionId ? { session_id: sessionId } : null;
          return null;
        },
        async run() { if (sql.includes('INSERT INTO composio_sessions')) sessionId = values[1]; return { success: true }; },
      };
    },
  };
  globalThis.fetch = async () => {
    calls += 1;
    const result = calls === 1 ? { session_id: 'cs_status' } : { items: [{ slug: 'github', connected_account: { id: 'ca_test', status: 'ACTIVE' } }, { slug: 'slack', connected_account: null }] };
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/integrations/composio/status', {
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.235' },
    }), { DB: db, COMPOSIO_API_KEY: 'server-only-test-key' });
    assert.equal(response.status, 200);
    assert.deepEqual(await json(response), { configured: true, toolkits: [{ slug: 'github', connected: true }, { slug: 'slack', connected: false }] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Composio creates and reuses a D1 session for the authenticated user', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let sessionId = null;
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes('SELECT users.id, users.email')) return { id: 'session-owner', email: 'owner@example.com' };
          if (sql.includes('SELECT session_id FROM composio_sessions')) return sessionId ? { session_id: sessionId } : null;
          return null;
        },
        async run() { if (sql.includes('INSERT INTO composio_sessions')) sessionId = values[1]; return { success: true }; },
      };
    },
  };
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(calls.length === 1 ? { session_id: 'cs_test' } : { tools: [{ slug: 'SEARCH_WEB' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const response = await worker.fetch(new Request('https://solaris.example/api/integrations/composio/tools', {
      method: 'POST',
      headers: { Cookie: 'solaris_session=fake', 'CF-Connecting-IP': '198.51.100.233' },
    }), { DB: db, COMPOSIO_API_KEY: 'server-only-test-key' });
    assert.equal(response.status, 200);
    assert.equal(sessionId, 'cs_test');
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/api\/v3\.1\/tool_router\/session$/);
    assert.match(calls[1].url, /\/session\/cs_test\/tools$/);
    assert.equal(new Headers(calls[0].init.headers).get('x-api-key'), 'server-only-test-key');
    assert.equal(calls[0].init.body, JSON.stringify({ user_id: 'session-owner' }));
    assert.deepEqual((await json(response)).tools, { tools: [{ slug: 'SEARCH_WEB' }] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('E2B never executes code from the Cloudflare Worker', async () => {
  const response = await worker.fetch(new Request('https://solaris.example/api/integrations/e2b/run', { method: 'POST' }), { E2B_API_KEY: 'not-used-in-test' });
  assert.equal(response.status, 503);
  assert.match((await json(response)).error, /devre dışı/);
});

test('Firecrawl rejects non-HTTPS and local/private targets before contacting its provider', async () => {
  for (const url of ['http://example.com', 'https://localhost/private', 'https://127.0.0.1/private', 'https://service.internal/']) {
    const request = new Request('https://solaris.example/api/integrations/firecrawl/scrape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'solaris_session=fake', 'CF-Connecting-IP': `192.0.2.${Math.floor(Math.random() * 200) + 1}` },
      body: JSON.stringify({ url }),
    });
    const response = await worker.fetch(request, authenticatedEnv());
    assert.equal(response.status, 400, `${url} should be rejected`);
  }
});
