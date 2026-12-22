const DEFAULT_MODEL = 'qwen3:4b';
const FREE_WORKERS_AI_MODEL = '@cf/meta/llama-3.2-3b-instruct';
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_REQUESTS = 30;
const DAILY_MAX_REQUESTS = 1000;
const GAME_DAILY_MAX_REQUESTS = 150;
const ipHits = new Map();
let dayKey = new Date().toISOString().slice(0, 10);
let dailyCount = 0;
let gameDailyCount = 0;

function send(status, value, headers = {}) { return new Response(JSON.stringify(value), { status, headers: { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', ...headers } }); }
const SESSION_DAYS = 365;
function b64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCodePoint(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function unb64(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.codePointAt(0));
}
async function digest(value) { return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))); }
async function passwordHash(password,saltBytes) { const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']); const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:saltBytes,iterations:100000,hash:'SHA-256'},key,256); return b64(new Uint8Array(bits)); }
function cookieToken(request) { return request.headers.get('Cookie')?.match(/(?:^|;\s*)solaris_session=([^;]+)/)?.[1]||''; }
async function currentUser(request, env) {
  const token = cookieToken(request);
  if (!token || !env.DB) return null;
  const hash = await digest(token);
  const row = await env.DB.prepare('SELECT users.id, users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=?1 AND sessions.expires_at>?2')
    .bind(hash, Date.now())
    .first();
  return row || null;
}
function sessionCookie(token) { return `solaris_session=${token}; Path=/; Max-Age=${SESSION_DAYS*86400}; HttpOnly; Secure; SameSite=Lax`; }
function clearSessionCookie() { return 'solaris_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'; }
async function authBody(request) { try { const body=await request.json(); return body&&typeof body==='object'?body:null; } catch { return null; } }
const GOOGLE_AUTHORIZE_URL='https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL='https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL='https://openidconnect.googleapis.com/v1/userinfo';
function googleConfigured(env) { return Boolean(String(env.GOOGLE_CLIENT_ID||'').trim()&&String(env.GOOGLE_CLIENT_SECRET||'').trim()); }
function isValidEmail(email) {
  const parts = email.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1] || /\s/.test(email)) return false;
  const domainLabels = parts[1].split('.');
  return domainLabels.length > 1 && domainLabels.every((label) => label.length > 0);
}
function normalizeUsername(value) { return String(value || '').trim().toLowerCase(); }
function isValidUsername(username) { return /^[a-z0-9_.-]{3,30}$/.test(normalizeUsername(username)); }
function oauthRedirect(request,env) { return String(env.GOOGLE_REDIRECT_URI||new URL('/api/auth/google/callback',request.url).href).trim(); }
async function googleStart(request,env) {
  if(request.method!=='GET')return send(405,{error:'Bu uç nokta yalnızca GET kabul eder.'},{Allow:'GET'});
  if(!googleConfigured(env))return send(503,{error:'Google ile giriş henüz yapılandırılmadı. OAuth bilgileri sunucu tarafında bekleniyor.'});
  if(!env.DB)return send(503,{error:'Hesap sistemi henüz yapılandırılmadı.'});
  const state=b64(crypto.getRandomValues(new Uint8Array(32))),stateHash=await digest(state);
  await env.DB.prepare('INSERT INTO oauth_states(state_hash,provider,expires_at) VALUES(?1,?2,?3)').bind(stateHash,'google',Date.now()+10*60*1000).run();
  const params=new URLSearchParams({client_id:String(env.GOOGLE_CLIENT_ID).trim(),redirect_uri:oauthRedirect(request,env),response_type:'code',scope:'openid email profile',state,access_type:'online',prompt:'select_account'});
  const headers=new Headers({Location:`${GOOGLE_AUTHORIZE_URL}?${params}`});headers.append('Set-Cookie',`solaris_oauth_state=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);return new Response(null,{status:302,headers});
}
async function googleCallback(request,env) {
  if(request.method!=='GET')return send(405,{error:'Bu uç nokta yalnızca GET kabul eder.'},{Allow:'GET'});
  if(!googleConfigured(env))return send(503,{error:'Google ile giriş henüz yapılandırılmadı.'});
  const url=new URL(request.url),code=url.searchParams.get('code'),state=url.searchParams.get('state'),cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)solaris_oauth_state=([^;]+)/)?.[1]||'';
  if(url.searchParams.get('error'))return new Response(`<h1>Google ile giriş iptal edildi</h1><p>Solaris giriş ekranına dönebilirsiniz.</p>`,{status:400,headers:{'Content-Type':'text/html; charset=utf-8'}});
  if(!code||!state||!cookie||state!==cookie)return send(400,{error:'Google OAuth state doğrulaması başarısız.'});
  const stateRow=await env.DB.prepare('SELECT state_hash FROM oauth_states WHERE state_hash=?1 AND provider=?2 AND expires_at>?3').bind(await digest(state),'google',Date.now()).first();
  if(!stateRow)return send(400,{error:'Google OAuth isteği süresi dolmuş veya geçersiz.'});
  await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash=?1').bind(await digest(state)).run();
  const tokenResponse=await fetch(GOOGLE_TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:String(env.GOOGLE_CLIENT_ID).trim(),client_secret:String(env.GOOGLE_CLIENT_SECRET).trim(),redirect_uri:oauthRedirect(request,env),grant_type:'authorization_code'})});
  const tokenData=await tokenResponse.json().catch(()=>({}));if(!tokenResponse.ok||!tokenData.access_token)return send(502,{error:'Google erişim belirteci alınamadı.'});
  const profileResponse=await fetch(GOOGLE_USERINFO_URL,{headers:{Authorization:`Bearer ${tokenData.access_token}`}}),profile=await profileResponse.json().catch(()=>({}));
  const email=String(profile.email||'').trim().toLowerCase();if(!profileResponse.ok||!profile.sub||!profile.email||profile.email_verified!==true)return send(502,{error:'Google hesabı doğrulanamadı.'});
  let user=await env.DB.prepare('SELECT u.id,u.email FROM oauth_accounts a JOIN users u ON u.id=a.user_id WHERE a.provider=?1 AND a.provider_user_id=?2').bind('google',String(profile.sub)).first();
  if(!user)user=await env.DB.prepare('SELECT id,email FROM users WHERE email=?1').bind(email).first();
  if(!user){const salt=new Uint8Array(16);crypto.getRandomValues(salt);const id=crypto.randomUUID(),placeholder=await passwordHash(crypto.randomUUID(),salt);await env.DB.prepare('INSERT INTO users(id,email,password_hash,password_salt,created_at) VALUES(?1,?2,?3,?4,?5)').bind(id,email,placeholder,b64(salt),Date.now()).run();user={id,email};}
  await env.DB.prepare('INSERT OR IGNORE INTO oauth_accounts(provider,provider_user_id,user_id,created_at) VALUES(?1,?2,?3,?4)').bind('google',String(profile.sub),user.id,Date.now()).run();
  const token=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?1,?2,?3)').bind(await digest(token),user.id,Date.now()+SESSION_DAYS*86400000).run();
  const headers=new Headers({Location:'/'});headers.append('Set-Cookie',sessionCookie(token));headers.append('Set-Cookie','solaris_oauth_state=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');return new Response(null,{status:302,headers});
}
async function handleAuth(request, env, action) {
  const allowedMethods = action === 'me' ? ['GET', 'POST'] : ['POST'];
  if (!allowedMethods.includes(request.method)) {
    return send(405, { error: 'Geçersiz yöntem.' }, { Allow: allowedMethods.join(', ') });
  }
  if (!env.DB) {
    return send(503, { error: 'Hesap sistemi henüz yapılandırılmadı.' });
  }
  try {
    await ensureAuthSchema(env.DB);
  } catch (error) {
    console.error('Auth schema initialization failed:', error);
    return send(503, { error: 'Hesap veritabanı hazırlanamadı. Lütfen biraz sonra tekrar deneyin.' });
  }
  if (action === 'me') {
    return currentUserResponse(request, env);
  }
  if (action === 'logout') {
    return send(200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
  }
  const body = await authBody(request);
  const username = normalizeUsername(body?.username);
  const password = String(body?.password || '');
  if (!isValidUsername(username) || password.length < (action === 'register' ? 8 : 1)) {
    return send(400, { error: 'Geçerli bir kullanıcı adı ve parola girin.' });
  }
  try {
    if (action === 'register') {
      return await registerUser(env, username, password);
    }
    return await loginUser(env, username, password);
  } catch (error) {
    return send(500, { error: 'Hesap işlemi sırasında sunucu hatası oluştu.' });
  }
}
async function ensureAuthSchema(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires_at)').run();
}
async function currentUserResponse(request, env) {
  const user = await currentUser(request, env);
  return send(200, {
    authenticated: Boolean(user),
    user: user ? { id: user.id, username: user.username || user.email } : null,
  });
}
async function registerUser(env, username, password) {
  const email = `${username}@local.solaris`;
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email=?1').bind(email).first();
  if (existing) return send(409, { error: 'Bu kullanıcı adı zaten kayıtlı.' });
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await passwordHash(password, salt);
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO users(id,email,password_hash,password_salt,created_at) VALUES(?1,?2,?3,?4,?5)')
    .bind(id, email, hash, b64(salt), Date.now())
    .run();
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?1,?2,?3)')
    .bind(await digest(token), id, Date.now() + SESSION_DAYS * 86400000)
    .run();
  return send(201, { ok: true, user: { id, username } }, { 'Set-Cookie': sessionCookie(token) });
}
async function loginUser(env, username, password) {
  const email = username.includes('@') ? username : `${username}@local.solaris`;
  const user = await env.DB.prepare('SELECT id,email,password_hash,password_salt FROM users WHERE email=?1')
    .bind(email)
    .first();
  if (!user) {
    return send(401, { error: 'Kullanıcı adı veya parola hatalı.' });
  }
  const hash = await passwordHash(password, unb64(user.password_salt));
  if (hash !== user.password_hash) {
    return send(401, { error: 'Kullanıcı adı veya parola hatalı.' });
  }
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?1,?2,?3)')
    .bind(await digest(token), user.id, Date.now() + SESSION_DAYS * 86400000)
    .run();
  return send(200, { ok: true, user: { id: user.id, username: user.username || username } }, { 'Set-Cookie': sessionCookie(token) });
}
async function requireUser(request,env) { const user=await currentUser(request,env);return user||send(401,{error:'AI özelliklerini kullanmak için Solaris hesabınızla giriş yapın.'}); }
function clientIp(request) { return request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'; }
function rateLimit(ip) {
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter((timestamp) => now - timestamp < IP_WINDOW_MS);
  if (hits.length >= IP_MAX_REQUESTS) return false;
  hits.push(now);
  ipHits.set(ip, hits);
  return true;
}
function resetDaily() { const today=new Date().toISOString().slice(0,10);if(today!==dayKey){dayKey=today;dailyCount=0;gameDailyCount=0;} }
function accessError(request) {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) {
        return send(403, { error: 'Yalnızca aynı siteden gelen istekler kabul edilir.' });
      }
    } catch {
      return send(403, { error: 'Origin başlığı geçersiz.' });
    }
  }
  if (!rateLimit(clientIp(request))) {
    return send(429, { error: 'Çok fazla AI isteği gönderildi. 10 dakika sonra yeniden dene.' }, { 'Retry-After': '600' });
  }
  return null;
}
async function readJson(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error('İstek çok büyük.'), { status: 413 });
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw Object.assign(new Error('İstek çok büyük.'), { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('İstek JSON biçiminde değil.'), { status: 400 });
  }
}
function localUrl(env) {
  const raw = String(env.SOLARIS_AI_URL || '').trim().replace(/\/$/, '');
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') {
      throw Object.assign(new Error('Cloudflare Worker için SOLARIS_AI_URL HTTPS olmalıdır.'), { status: 503 });
    }
    return url.href.replace(/\/$/, '');
  } catch (error) {
    if (error?.status) throw error;
    throw Object.assign(new Error('SOLARIS_AI_URL geçerli bir HTTPS adresi değil.'), { status: 503 });
  }
}
function workersAiModel(env) { const requested=String(env.SOLARIS_AI_MODEL||DEFAULT_MODEL).trim(); return requested.startsWith('@cf/') ? requested : FREE_WORKERS_AI_MODEL; }
function cleanRepeatedAssistantMessages(messages) {
  const cleaned = [];
  for (const message of messages) {
    const key = message.role === 'assistant'
      ? message.content.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      : '';
    const previous = cleaned.at(-1);
    const previousKey = previous?.role === 'assistant'
      ? previous.content.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      : '';
    if (key && key === previousKey) continue;
    cleaned.push(message);
  }
  return cleaned;
}
function messagesFromPayload(payload) {
  const contents = Array.isArray(payload?.contents) ? payload.contents : [];
  const messages = contents.map((item) => ({
    role: item.role === 'model' || item.role === 'assistant' ? 'assistant' : 'user',
    content: (Array.isArray(item.parts) ? item.parts : [])
      .map((part) => typeof part?.text === 'string' ? part.text : '')
      .join(''),
  })).filter((message) => message.content);
  return cleanRepeatedAssistantMessages(messages);
}
async function callLocal(messages,env,{json=false,maxOutputTokens=2048,model}={}) {
  const base=localUrl(env);
  if(!base&&env.AI){
    try{
      const result=await env.AI.run(workersAiModel(env),{messages,max_tokens:Math.min(8192,Math.max(128,Number(maxOutputTokens)||2048)),temperature:0.55,frequency_penalty:0.85,presence_penalty:0.65});
      const text=result?.response||result?.text||'';
      if(!String(text).trim())throw new Error('Cloudflare Workers AI boş yanıt verdi.');
      return String(text).trim();
    }catch(e){
      throw Object.assign(new Error(e?.message||'Cloudflare Workers AI yanıt veremedi.'),{status:502});
    }
  }
  if(!base)throw Object.assign(new Error('SOLARIS_AI_URL yapılandırılmamış.'),{status:503});
  if(!String(env.SOLARIS_AI_TOKEN||'').trim())throw Object.assign(new Error('SOLARIS_AI_TOKEN yapılandırılmamış.'),{status:503});
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
  try{
    const selectedModel=model||env.SOLARIS_AI_MODEL||DEFAULT_MODEL;
    const openAiCompatible=String(env.SOLARIS_AI_PROVIDER||'').toLowerCase()==='openai'||/\/v1\/?$/.test(base);
    const endpoint=openAiCompatible?(base.endsWith('/v1')?`${base}/chat/completions`:`${base}/v1/chat/completions`):`${base}/api/chat`;
    const body=openAiCompatible?{
      model:selectedModel,
      messages,
      stream:false,
      max_tokens:Math.min(8192,Math.max(128,Number(maxOutputTokens)||2048)),
      temperature:0.55,
    }:{
      model:selectedModel,
      messages,
      stream:false,
      format:json?'json':undefined,
      options:{temperature:0.55,frequency_penalty:0.85,presence_penalty:0.65,repeat_penalty:1.3,repeat_last_n:128,num_predict:Math.min(8192,Math.max(128,Number(maxOutputTokens)||2048))},
    };
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${env.SOLARIS_AI_TOKEN}`},body:JSON.stringify(body),signal:controller.signal});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(data?.error||`Yerel AI sunucusu (${r.status})`);
    const text=data?.message?.content||data?.choices?.[0]?.message?.content||data?.response||'';
    if(!String(text).trim())throw new Error('Yerel model boş yanıt verdi.');
    return String(text).trim();
  }catch(e){
    if(e.name==='AbortError')throw Object.assign(new Error('Yerel AI zaman aşımına uğradı.'),{status:504});
    throw e;
  }finally{clearTimeout(timer);}
}
async function handleGenerate(request, env) {
  if (request.method !== 'POST') {
    return send(405, { error: { message: 'Bu uç nokta yalnızca POST kabul eder.' } }, { Allow: 'POST' });
  }
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const blocked = accessError(request);
  if (blocked) return blocked;
  resetDaily();
  if (dailyCount >= DAILY_MAX_REQUESTS) return send(429, { error: { message: 'Günlük AI kullanım sınırına ulaşıldı.' } });

  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    return send(error.status || 400, { error: { message: error.message } });
  }
  const messages = messagesFromPayload(payload);
  if (!messages.length) return send(400, { error: { message: 'Geçerli sohbet mesajı bulunamadı.' } });
  dailyCount += 1;
  try {
    const text = await callLocal(messages, env, {
      json: payload?.generationConfig?.responseMimeType === 'application/json',
      maxOutputTokens: payload?.generationConfig?.maxOutputTokens,
    });
    return send(200, { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }] });
  } catch (error) {
    return send(error.status || 502, { error: { message: error.message || 'Yerel AI yanıt veremedi.' } });
  }
}
async function openRouterError(upstream) {
  const data = await upstream.json().catch(() => ({}));
  const retryAfter = upstream.headers.get('Retry-After');
  const headers = retryAfter ? { 'Retry-After': retryAfter } : {};
  return send(upstream.status, { error: { message: data?.error?.message || `OpenRouter isteği başarısız (${upstream.status}).` } }, headers);
}
function openRouterStream(upstream) {
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
async function openRouterJson(upstream) {
  const data = await upstream.json().catch(() => null);
  return data ? send(200, data) : send(502, { error: { message: 'OpenRouter geçerli JSON yanıtı döndürmedi.' } });
}
function openRouterResponse(upstream, payload) {
  if (!upstream.ok) return openRouterError(upstream);
  if (payload.stream && upstream.body) return openRouterStream(upstream);
  return openRouterJson(upstream);
}
async function handleSolarisChat(request, env) {
  if (request.method !== 'POST') return send(405, { error: { message: 'Bu uç nokta yalnızca POST kabul eder.' } }, { Allow: 'POST' });
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const blocked = accessError(request);
  if (blocked) return blocked;
  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    return send(error.status || 400, { error: { message: error.message } });
  }
  if (!Array.isArray(payload?.messages) || !payload.messages.length) {
    return send(400, { error: { message: 'Geçerli sohbet mesajları gerekli.' } });
  }
  resetDaily();
  if (dailyCount >= DAILY_MAX_REQUESTS) return send(429, { error: { message: 'Günlük AI kullanım sınırına ulaşıldı.' } });
  dailyCount += 1;

  if (String(env.SOLARIS_AI_URL || '').trim()) {
    try {
      const text = await callLocal(payload.messages, env, {
        json: payload?.response_format?.type === 'json_object',
        maxOutputTokens: payload?.max_tokens,
        model: payload?.model || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
      });
      return openRouterJson(new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    } catch (error) {
      return send(error?.status || 502, { error: { message: error?.message || 'Özel AI sunucusuna ulaşılamadı.' } });
    }
  }

  if (!String(env.OPENROUTER_API_KEY || '').trim()) {
    return send(503, { error: { message: 'AI sunucusu yapılandırılmamış. SOLARIS_AI_URL/SOLARIS_AI_TOKEN veya OPENROUTER_API_KEY tanımlayın.' } });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': new URL(request.url).origin,
        'X-Title': 'Solaris AI',
      },
      body: JSON.stringify({ ...payload, model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free' }),
      signal: controller.signal,
    });
    return openRouterResponse(upstream, payload);
  } catch (error) {
    if (error?.name === 'AbortError') return send(504, { error: { message: 'OpenRouter isteği zaman aşımına uğradı.' } });
    return send(502, { error: { message: 'OpenRouter sağlayıcısına ulaşılamadı.' } });
  } finally {
    clearTimeout(timer);
  }
}
const GAME_SYSTEM='Sen tarayıcıda oynanabilir mini oyunlar tasarlayan bir oyun tasarımcısısın. Yalnızca geçerli JSON nesnesi döndür. Şema: {"genre":"korku|macera|yaris|hayatta-kalma|bulmaca","title":"kısa Türkçe ad","goal":"oyuncunun net amacı","difficulty":1,"mechanic":"maze|runner|lanes","world":"sahne adı","player":"oyuncu","itemLabel":"toplanacak şey","hazardLabel":"tehlike","target":3,"speed":4,"colors":{"background":"#112233","ground":"#223344","wall":"#334455","player":"#ffffff","item":"#ffee00","hazard":"#ff3355","accent":"#00ccff"},"map":["16 karakterli 9 satır"],"events":[{"type":"item|hazard","distance":1,"lane":0}]}. Maze için 16x9 haritada # . S E C H kullan. Runner ve lanes için 8-14 olay üret.';
async function handleGame(request, env) {
  if (request.method !== 'POST') return send(405, { error: 'Bu uç nokta yalnızca POST kabul eder.' }, { Allow: 'POST' });
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const blocked = accessError(request);
  if (blocked) return blocked;
  resetDaily();
  if (gameDailyCount >= GAME_DAILY_MAX_REQUESTS) {
    return send(429, { error: 'Oyun oluşturucunun günlük kullanım sınırına ulaşıldı.' });
  }
  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    return send(error.status || 400, { error: error.message });
  }
  const idea = String(payload?.idea || '').trim().slice(0, 1200);
  if (!idea) return send(400, { error: 'Oyun fikri boş olamaz.' });
  const allowedGenres = ['auto', 'korku', 'macera', 'yaris', 'hayatta-kalma', 'bulmaca'];
  const genre = allowedGenres.includes(payload?.genre) ? payload.genre : 'auto';
  const allowedModes = ['create', 'regenerate', 'improve'];
  const mode = allowedModes.includes(payload?.mode) ? payload.mode : 'create';
  const previous = payload?.previous && typeof payload.previous === 'object' ? payload.previous : null;
  gameDailyCount += 1;
  try {
    const raw = await callLocal([
      { role: 'system', content: GAME_SYSTEM },
      { role: 'user', content: JSON.stringify({ idea, selectedGenre: genre, mode, previous }) },
    ], env, { json: true, maxOutputTokens: 2600 });
    let jsonText = raw.trim();
    if (jsonText.toLowerCase().startsWith('```json')) {
      jsonText = jsonText.slice(7).trimStart();
    }
    if (jsonText.endsWith('```')) {
      jsonText = jsonText.slice(0, -3).trimEnd();
    }
    return send(200, JSON.parse(jsonText));
  } catch (error) {
    return send(error.status || 502, { error: error.message || 'Yerel oyun motoru yanıt veremedi.' });
  }
}
async function handleImageEdit(request, env) {
  const target = String(env.SOLARIS_IMAGE_URL || '').trim();
  if (request.method !== 'POST') return send(405, { error: 'Bu uç nokta yalnızca POST kabul eder.' }, { Allow: 'POST' });
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const blocked = accessError(request);
  if (blocked) return blocked;
  if (!target) return send(503, { error: 'Görsel düzenleme için SOLARIS_IMAGE_URL ile kendi görsel model sunucunuzu bağlayın.' });
  return fetch(target, {
    method: 'POST',
    headers: {
      'Content-Type': request.headers.get('content-type') || 'application/octet-stream',
      Authorization: `Bearer ${env.SOLARIS_AI_TOKEN || ''}`,
    },
    body: request.body,
  });
}
function integrationConfigured(value) { return Boolean(String(value||'').trim()); }
function integrationUrl(raw) {
  let url;try{url=new URL(String(raw||''));}catch{return null;}
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||(url.port&&url.port!=='443')||!host.includes('.')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||host.endsWith('.test'))return null;
  if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)||host.startsWith('[')||host==='metadata.google.internal')return null;
  return url.href;
}
async function integrationFetch(url,init={},timeoutMs=30000) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'error' });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw Object.assign(new Error('Entegrasyon isteği zaman aşımına uğradı.'), { status: 504 });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
async function integrationBody(request) { try { return await readJson(request); } catch(error) { throw Object.assign(error,{status:error.status||400}); } }
async function handleFirecrawl(request,env) {
  if(request.method!=='POST')return send(405,{error:'Bu uç nokta yalnızca POST kabul eder.'},{Allow:'POST'});
  const user=await requireUser(request,env);if(user instanceof Response)return user;
  const blocked=accessError(request);if(blocked)return blocked;
  let body;try{body=await integrationBody(request);}catch(error){return send(error.status||400,{error:error.message});}
  const target=integrationUrl(body?.url);if(!target)return send(400,{error:'Yalnızca herkese açık HTTPS sayfaları desteklenir; yerel/IP adresleri, kimlik bilgileri ve özel portlar reddedilir.'});
  const key=String(env.FIRECRAWL_API_KEY||'').trim();
  try{
    const response=await integrationFetch('https://api.firecrawl.dev/v2/scrape',{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:`Bearer ${key}`}:{})},body:JSON.stringify({url:target,formats:['markdown']})});
    const result=await response.json().catch(()=>({}));if(!response.ok||result?.success===false)return send(response.status>=400&&response.status<500?response.status:502,{error:'Firecrawl sayfayı alamadı; hedef veya sağlayıcı sınırını kontrol edin.'});
    const data=result?.data||result;const markdown=typeof data?.markdown==='string'?data.markdown:'';
    if(!markdown)return send(502,{error:'Firecrawl yanıtında Markdown içeriği bulunamadı.'});
    return send(200,{url:target,title:String(data?.metadata?.title||'').slice(0,300),markdown:markdown.slice(0,24000),truncated:markdown.length>24000,untrustedContent:true});
  }catch(error){return send(error.status||502,{error:'Firecrawl isteği başarısız oldu.'});}
}
async function composioCall(path,env,init={}) {
  const headers = new Headers(init.headers);
  headers.set('x-api-key', String(env.COMPOSIO_API_KEY || '').trim());
  headers.set('Content-Type', 'application/json');
  const response = await integrationFetch(`https://backend.composio.dev/api/v3.1${path}`, { ...init, headers });
  if (!response.ok) return { error: true, status: response.status };
  let data;
  try {
    data = await response.json();
  } catch {
    return { error: true, status: 502 };
  }
  return { data, status: response.status };
}
async function getComposioSession(user,env) {
  const row=await env.DB.prepare('SELECT session_id FROM composio_sessions WHERE user_id=?1').bind(user.id).first();if(row?.session_id)return row.session_id;
  const created=await composioCall('/tool_router/session',env,{method:'POST',body:JSON.stringify({user_id:user.id})});
  if(created.error)return null;
  const sessionId=String(created.data?.session_id||created.data?.id||'').trim();if(!sessionId||sessionId.length>300)return null;
  await env.DB.prepare('INSERT INTO composio_sessions(user_id,session_id,updated_at) VALUES(?1,?2,?3) ON CONFLICT(user_id) DO UPDATE SET session_id=excluded.session_id,updated_at=excluded.updated_at').bind(user.id,sessionId,Date.now()).run();return sessionId;
}
async function handleComposio(request,env,action) {
  if(request.method!=='POST')return send(405,{error:'Bu uç nokta yalnızca POST kabul eder.'},{Allow:'POST'});
  if(!integrationConfigured(env.COMPOSIO_API_KEY))return send(503,{error:'Composio kapalı: COMPOSIO_API_KEY sunucu tarafında tanımlı değil.'});
  const user = await requireUser(request, env);
  if (user instanceof Response) {
    return user;
  }
  if (!env.DB) {
    return send(503, { error: 'Composio için kullanıcı oturumu saklayan D1 veritabanı gerekli.' });
  }
  const blocked=accessError(request);if(blocked)return blocked;
  const sessionId=await getComposioSession(user,env);if(!sessionId)return send(502,{error:'Composio oturumu oluşturulamadı.'});
  if(action==='tools'){
    const result=await composioCall(`/tool_router/session/${encodeURIComponent(sessionId)}/tools`,env,{method:'GET'});
    return result.error?send(502,{error:'Composio araç listesi alınamadı.'}):send(200,{sessionId,tools:result.data});
  }
  let body;try{body=await integrationBody(request);}catch(error){return send(error.status||400,{error:error.message});}
  const slug=String(body?.tool_slug||'');const args=body?.arguments;
  if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(slug)||!args||typeof args!=='object'||Array.isArray(args))return send(400,{error:'Geçerli tool_slug ve arguments nesnesi gereklidir.'});
  if(new TextEncoder().encode(JSON.stringify(args)).byteLength>32000)return send(413,{error:'Composio araç argümanları çok büyük.'});
  const result=await composioCall(`/tool_router/session/${encodeURIComponent(sessionId)}/execute`,env,{method:'POST',body:JSON.stringify({tool_slug:slug,arguments:args})});
  return result.error?send(502,{error:'Composio aracı çalıştırılamadı.'}):send(200,{result:result.data,untrustedContent:true});
}
async function handleComposioLink(request,env) {
  if(request.method!=='POST')return send(405,{error:'Bu uç nokta yalnızca POST kabul eder.'},{Allow:'POST'});
  if(!integrationConfigured(env.COMPOSIO_API_KEY))return send(503,{error:'Composio bağlantıları kapalı: COMPOSIO_API_KEY sunucu tarafında tanımlı değil.'});
  const user = await requireUser(request, env);
  if (user instanceof Response) {
    return user;
  }
  if (!env.DB) {
    return send(503, { error: 'Composio bağlantısı için kullanıcı oturumunu saklayan D1 veritabanı gerekli.' });
  }
  const blocked=accessError(request);if(blocked)return blocked;
  let body;try{body=await integrationBody(request);}catch(error){return send(error.status||400,{error:error.message});}
  const toolkit=String(body?.toolkit||'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(toolkit))return send(400,{error:'Geçerli bir Composio toolkit adı gereklidir.'});
  const sessionId=await getComposioSession(user,env);if(!sessionId)return send(502,{error:'Composio oturumu oluşturulamadı.'});
  const callbackUrl=`${new URL(request.url).origin}/?composio=connected`;
  const result=await composioCall(`/tool_router/session/${encodeURIComponent(sessionId)}/link`,env,{method:'POST',body:JSON.stringify({toolkit,alias:`solaris-${user.id}-${toolkit}`,callback_url:callbackUrl})});
  if(result.error)return send(502,{error:result.status===404?`Composio’da ${toolkit} toolkit veya yetkilendirme ayarı bulunamadı.`:`${toolkit} bağlantısı oluşturulamadı.`});
  const redirectUrl=String(result.data?.redirect_url||'');let parsed;
  try{parsed=new URL(redirectUrl);}catch{return send(502,{error:'Composio geçerli bir yetkilendirme bağlantısı döndürmedi.'});}
  if(parsed.protocol!=='https:'||!(parsed.hostname==='composio.dev'||parsed.hostname.endsWith('.composio.dev')))return send(502,{error:'Composio güvenli olmayan bir yetkilendirme adresi döndürdü; bağlantı reddedildi.'});
  return send(200,{redirect_url:parsed.href});
}
async function handleComposioStatus(request,env) {
  if(request.method!=='GET')return send(405,{error:'Bu uç nokta yalnızca GET kabul eder.'},{Allow:'GET'});
  if(!integrationConfigured(env.COMPOSIO_API_KEY))return send(503,{configured:false,connected:false,error:'COMPOSIO_API_KEY sunucu tarafında tanımlı değil.'});
  const user = await requireUser(request, env);
  if (user instanceof Response) {
    return user;
  }
  if (!env.DB) {
    return send(503, { error: 'Composio için D1 veritabanı gerekli.' });
  }
  const blocked=accessError(request);if(blocked)return blocked;
  const sessionId=await getComposioSession(user,env);if(!sessionId)return send(502,{error:'Composio oturumu oluşturulamadı.'});
  const result=await composioCall(`/tool_router/session/${encodeURIComponent(sessionId)}/toolkits?limit=100`,env,{method:'GET'});
  if(result.error)return send(502,{error:'Composio bağlantı durumları alınamadı.'});
  const toolkits=(Array.isArray(result.data?.items)?result.data.items:[]).map(item=>({slug:String(item?.slug||''),connected:Boolean(item?.connected_account)})).filter(item=>/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(item.slug));
  return send(200,{configured:true,toolkits});
}
function handleIntegrationStatus(env) { return send(200,{firecrawl:{enabled:true,keyRequired:false},composio:{enabled:integrationConfigured(env.COMPOSIO_API_KEY),loginRequired:true},e2b:{enabled:false,keyConfigured:integrationConfigured(env.E2B_API_KEY),reason:'E2B Code Interpreter SDK Node çekirdek modüllerine bağlı ve bu Cloudflare Worker derlemesine uyumlu değil; çalıştırma kapalı.'}}); }
function usageUnavailable() { const next=new Date(); next.setUTCHours(24,0,0,0); return {available:false,used:null,remaining:null,limit:10000,resetAtUtc:next.toISOString(),resetVerified:false,reason:'Hesap geneli Cloudflare Workers AI Neurons analitiği için sunucu tarafı Analytics erişimi yapılandırılmadı.'}; }
const routes = [
  { path: '/healthz', handler: () => send(200, { ok: true }) },
  { path: '/api/auth/google/start', handler: (request, env) => googleStart(request, env) },
  { path: '/api/auth/google/callback', handler: (request, env) => googleCallback(request, env) },
  { path: '/api/auth/google/config', method: 'GET', handler: (_request, env) => send(200, { configured: googleConfigured(env) }) },
  { path: '/api/auth/register', handler: (request, env) => handleAuth(request, env, 'register') },
  { path: '/api/auth/login', handler: (request, env) => handleAuth(request, env, 'login') },
  { path: '/api/auth/logout', handler: (request, env) => handleAuth(request, env, 'logout') },
  { path: '/api/auth/me', handler: (request, env) => handleAuth(request, env, 'me') },
  { path: '/api/usage', method: 'GET', handler: () => send(200, usageUnavailable()) },
  {
    path: '/api/status',
    method: 'GET',
    handler: (_request, env) => {
      const workersAi = Boolean(env.AI && !env.SOLARIS_AI_URL);
      return send(200, {
        configured: workersAi || Boolean(env.SOLARIS_AI_URL && env.SOLARIS_AI_TOKEN),
        provider: workersAi ? 'cloudflare-workers-ai-free' : 'self-hosted-ollama',
        model: workersAi ? workersAiModel(env) : env.SOLARIS_AI_MODEL || DEFAULT_MODEL,
        requestedModel: env.SOLARIS_AI_MODEL || DEFAULT_MODEL,
        imageConfigured: Boolean(env.SOLARIS_IMAGE_URL),
        authConfigured: Boolean(env.DB),
        googleAuthConfigured: googleConfigured(env),
      });
    },
  },
  { path: '/api/integrations/status', method: 'GET', handler: (_request, env) => handleIntegrationStatus(env) },
  { path: '/api/integrations/firecrawl/scrape', handler: (request, env) => handleFirecrawl(request, env) },
  { path: '/api/integrations/composio/link', handler: (request, env) => handleComposioLink(request, env) },
  { path: '/api/integrations/composio/status', handler: (request, env) => handleComposioStatus(request, env) },
  { path: '/api/integrations/composio/tools', handler: (request, env) => handleComposio(request, env, 'tools') },
  { path: '/api/integrations/composio/execute', handler: (request, env) => handleComposio(request, env, 'execute') },
  {
    path: '/api/integrations/e2b/run',
    handler: () => send(503, { error: 'E2B çalıştırma devre dışı: mevcut SDK Cloudflare Worker ile uyumlu değil.' }),
  },
  { path: '/api/generate', handler: (request, env) => handleGenerate(request, env) },
  { path: '/api/solaris/chat', handler: (request, env) => handleSolarisChat(request, env) },
  { path: '/api/game-generate', handler: (request, env) => handleGame(request, env) },
  { path: '/api/image-edit', handler: (request, env) => handleImageEdit(request, env) },
];

async function handleRequest(request, env) {
  const { pathname } = new URL(request.url);
  const route = routes.find((entry) => entry.path === pathname && (!entry.method || entry.method === request.method));
  if (route) return route.handler(request, env);
  if (env.ASSETS?.fetch) return env.ASSETS.fetch(request);
  return new Response('Not Found', { status: 404 });
}

export default { fetch: handleRequest };
