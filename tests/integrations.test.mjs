import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';

const json = async (response) => response.json();

function authenticatedEnv(extra = {}) {
  const statement = {
    bind() { return this; },
    async first() { return { id: 'test-user', email: 'test@example.com' }; },
  };
  return { DB: { prepare() { return statement; } }, ...extra };
}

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
  assert.equal(generationOptions.temperature, 0.45);
  assert.equal(generationOptions.frequency_penalty, 0.75);
  assert.equal(generationOptions.presence_penalty, 0.5);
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
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Soru?' }] }] }),
    }), authenticatedEnv({ SOLARIS_AI_URL: 'https://ai.example', SOLARIS_AI_TOKEN: 'test-token' }));

    assert.equal(response.status, 200);
    assert.deepEqual(requestBody.options, {
      temperature: 0.45,
      frequency_penalty: 0.75,
      presence_penalty: 0.5,
      repeat_penalty: 1.25,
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
    assert.equal(calls[1].init.headers['x-api-key'], 'server-only-test-key');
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
    assert.equal(calls[0].init.headers['x-api-key'], 'server-only-test-key');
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
