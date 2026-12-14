/*
 * NORA AI engine adapted from the user's ai-main.zip:
 * src/lib/aiEngine.ts and src/lib/device.ts
 * Original project: https://github.com/merhabalikohcffe/ai
 * Solaris keeps its own UI and uses this engine as its text/game AI provider.
 */
(() => {
  'use strict';

  const TIMEOUT_MS = 90000;
  const SYSTEM_PROMPT = `Sen "NORA" adında Türkçe konuşan, yardımsever ve samimi bir yapay zekasın.
Kurallar:
- Kullanıcının dilinde yanıt ver; aksi belirtilmedikçe Türkçe kullan.
- Yanıtlarını Markdown ile biçimlendir: madde işaretleri, **kalın** vurgular, gerektiğinde kod blokları kullan.
- Net, doğru ve yardımcı ol. Bilmediğin şeyde bunu dürüstçe söyle.
- Selamlamalara sıcak ve kişisel yanıt ver.`;
  const ENDPOINT = { url: 'https://text.pollinations.ai/openai', model: 'openai-fast', name: 'Pollinations GPT (NORA Bulut)' };

  function detectBrowser(ua) {
    if (/Edg\//.test(ua)) return 'Microsoft Edge';
    if (/OPR\//.test(ua)) return 'Opera';
    if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
    if (/Firefox\//.test(ua)) return 'Firefox';
    if (/Chrome\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'Bilinmeyen tarayıcı';
  }
  function detectOS(ua) {
    if (/Windows NT 11/.test(ua)) return 'Windows 11';
    if (/Windows NT 10/.test(ua)) return 'Windows 10';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Android/.test(ua)) return `Android ${(ua.match(/Android ([\d.]+)/) || [])[1] || ''}`.trim();
    if (/iPhone|iPad|iPod/.test(ua)) return `iOS ${((ua.match(/OS (\d+_\d+)/) || [])[1] || '').replace('_', '.')}`.trim();
    if (/Mac OS X/.test(ua)) return `macOS ${((ua.match(/Mac OS X ([\d_.]+)/) || [])[1] || '').replace(/_/g, '.')}`.trim();
    if (/Linux/.test(ua)) return 'Linux';
    return 'Bilinmeyen işletim sistemi';
  }
  function detectGpu() {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl');
      if (!gl) return 'WebGL desteklenmiyor';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch { return 'Tespit edilemedi'; }
  }
  function detectNetwork() {
    const conn = navigator.connection;
    if (!conn?.effectiveType) return 'Bilinmiyor';
    const type = conn.effectiveType.toUpperCase();
    return conn.downlink ? `${type} (~${conn.downlink} Mbps)` : type;
  }
  let devicePromise;
  async function getDeviceSpec() {
    if (devicePromise) return devicePromise;
    devicePromise = (async () => {
      const ua = navigator.userAgent;
      let battery = null;
      try {
        if (navigator.getBattery) {
          const b = await navigator.getBattery();
          battery = { level: Math.round(b.level * 100), charging: b.charging };
        }
      } catch {}
      const deviceType = /iPad|Tablet/.test(ua) ? 'Tablet' : (/Mobi|iPhone|Android/.test(ua) ? 'Telefon' : (navigator.maxTouchPoints > 1 && /Mac/.test(ua) ? 'Tablet' : 'Bilgisayar'));
      return {
        deviceType, os: detectOS(ua), browser: detectBrowser(ua),
        screen: `${screen.width} × ${screen.height}`,
        viewport: `${window.innerWidth} × ${window.innerHeight}`,
        pixelRatio: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        cores: navigator.hardwareConcurrency ?? null,
        memoryGB: navigator.deviceMemory ?? null,
        gpu: detectGpu(), battery, network: detectNetwork(),
        touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    })();
    return devicePromise;
  }
  function deviceSummary(spec) {
    const lines = [`Cihaz türü: ${spec.deviceType}`, `İşletim sistemi: ${spec.os}`, `Tarayıcı: ${spec.browser}`, `Ekran: ${spec.screen} (${spec.pixelRatio}x piksel oranı)`];
    if (spec.cores) lines.push(`İşlemci çekirdeği: ${spec.cores}`);
    if (spec.memoryGB) lines.push(`RAM: ~${spec.memoryGB} GB`);
    lines.push(`Grafik birimi: ${spec.gpu}`);
    if (spec.battery) lines.push(`Pil: %${spec.battery.level}${spec.battery.charging ? ' (şarj oluyor)' : ''}`);
    lines.push(`Ağ: ${spec.network}`, `Dil: ${spec.language} · Saat dilimi: ${spec.timezone}`);
    return lines.join('\n');
  }

  function detectIntent(input) {
    const t = String(input || '').toLowerCase().trim();
    if (/^(merhaba|selam|hey|günaydın|iyi akşamlar|iyi geceler|hello|hi)\b/.test(t)) return 'greeting';
    if (/(nasılsın|naber|ne haber|keyifler|iyi misin)/.test(t)) return 'howareyou';
    if (/(adın ne|ismin ne|kimsin|sen kimin|sen nesin|senin adın)/.test(t)) return 'name';
    if (/(teşekkür|sağ ?ol|saol|eyvallah|thanks)/.test(t)) return 'thanks';
    if (/(görüşürüz|hoşça kal|bay bay|bye|kendine iyi bak)/.test(t)) return 'bye';
    if (/(saat kaç|saat kac|what time)/.test(t)) return 'time';
    if (/(bugün ayın kaçı|hangi gün|tarih ne|bugün ne)/.test(t)) return 'date';
    if (/(telefonum|bilgisayarım|tabletim|cihazım|donanım|ram|işlemci|ekran kartı|pilim|şarjım)/.test(t)) return 'device';
    if (/(ne yapabilirsin|neler yapabilirsin|özelliklerin|yeteneklerin|kim olduğun|nasıl kullanırım)/.test(t)) return 'capabilities';
    if (/(şaka|fıkra|espri|gülme|komik)/.test(t)) return 'joke';
    if (/^[\s\d+\-*/().,^%]+$/.test(t) || /(kaç eder|hesapla|toplam|çarpım|çarp|topla|çıkar|böl)/.test(t)) return 'math';
    if (/(hava durumu|yağmur|sıcaklık|hava nasıl)/.test(t)) return 'weather';
    return null;
  }
  function safeMath(expr) {
    const cleaned = String(expr).replace(/[x×]/gi, '*').replace(/,/g, '.').replace(/[^\d+\-*/().^%]/g, '');
    if (!cleaned || !/\d/.test(cleaned) || !/[+\-*/^%]/.test(cleaned)) return null;
    try {
      const result = Function(`"use strict"; return (${cleaned.replace(/\^/g, '**')});`)();
      if (typeof result !== 'number' || !Number.isFinite(result)) return null;
      return `${cleaned.replace(/\*\*/g, '^')} = **${Math.round(result * 1e10) / 1e10}**`;
    } catch { return null; }
  }
  const JOKES = [
    'Bir programıcı sabah kalkmış, kahvesini içmiş, günaydın demiş… sonra fark etmiş ki dün gece kodu derlemeyi unutmuş. 🙂',
    'İki byte birbirine çarpmış. Biri sormuş: "Napıyorsun?" Diğeri: "Bit bit çekiliyorum."',
    'Bilgisayarım bana küsmüş. Sebebini sordum, "404: Duygu bulunamadı" dedi.',
    'Matematik kitabı bile psikoloğa gitmiş. Çünkü içinde fazla problem varmış.',
    'Adam denize düşmüş, balıklar kurtarmış. Balıklar "suda dikkatli ol" demiş.',
  ];
  function localBrain(input, spec, summary) {
    const intent = detectIntent(input);
    if (!intent) return null;
    const result = (text) => ({ text, engine: 'NORA Yerel Beyin' });
    switch (intent) {
      case 'greeting': return result('Merhaba! Ben NORA. Seninle sohbet etmek için buradayım. Bugün nasıl yardımcı olabilirim?');
      case 'howareyou': return result('Teşekkür ederim, iyiyim! Sunucularda nefes alıyorum, sen nasılsın? Anlatmak istediğin bir şey var mı?');
      case 'name': return result('Benim adım **NORA**. Tarayıcının içinde yaşayan, internete bağlanabilen ama hiçbir şey indirmeyen bir yapay zekayım.');
      case 'thanks': return result('Ne demek, her zaman! Başka bir konuda yardımcı olabilir miyim?');
      case 'bye': return result('Görüşmek üzere! Kendine iyi bak, ihtiyacın olduğunda buradayım.');
      case 'time': return result(`Şu an saat **${new Date().toLocaleTimeString('tr-TR')}**.`);
      case 'date': return result(`Bugün **${new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })}**.`);
      case 'device': return result(spec ? `Cihazını otomatik olarak şu şekilde tanıdım:\n\n${summary}` : 'Cihaz bilgilerini henüz okuyamadım, sayfayı yenilersen tekrar deneyeceğim.');
      case 'capabilities': return result('Yapabildiklerim:\n\n- **Sohbet**: her konuda Türkçe konuşabilirim\n- **Cihaz tanıma**: telefon, bilgisayar ya da tabletini otomatik tanırım\n- **Matematik**: "12 * 45 + 3" gibi hesaplar yaparım\n- **Saat ve tarih**: anında söyleyebilirim\n- **Şakalar**: ruh halini iyi etmek için buradayım\n- **Kod ve bilgi**: internete bağlanabildiğim zaman daha geniş konularda yanıtlarım');
      case 'joke': return result(JOKES[Math.floor(Date.now() / 1000) % JOKES.length]);
      case 'math': {
        const nums = String(input).replace(/[^\d+\-*/().,^%xX]/g, ' ');
        const value = safeMath(nums || input);
        return result(value ? `Hesapladım: ${value}` : 'Hesaplamaya çalıştım ama ifadeyi anlayamadım. Örneğin "12 * 45 + 3" gibi yazabilirsin.');
      }
      case 'weather': return result('Canlı hava durumu verisi çekemiyorum. Güncel bilgi için Solaris’te Web’de ara özelliğini kullanabilirsin.');
      default: return null;
    }
  }

  function makeTimedSignal(externalSignal, timeoutMs = TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('NORA AI zaman aşımına uğradı.')), timeoutMs);
    const abort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) abort();
      else externalSignal.addEventListener('abort', abort, { once: true });
    }
    return { signal: controller.signal, cleanup() { clearTimeout(timer); externalSignal?.removeEventListener('abort', abort); } };
  }
  async function tryCloud(messages, options = {}) {
    const timed = makeTimedSignal(options.signal, options.timeoutMs || TIMEOUT_MS);
    try {
      const response = await fetch(ENDPOINT.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: ENDPOINT.model, messages, temperature: 0.7, max_tokens: options.maxOutputTokens || 2048, referrer: 'nora-ai-assistant' }),
        signal: timed.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return null;
      const text = data?.choices?.[0]?.message?.content;
      return typeof text === 'string' && text.trim() ? { text: options.codeOutput ? text : text.trim(), engine: ENDPOINT.name, finishReason: data?.choices?.[0]?.finish_reason || null } : null;
    } finally { timed.cleanup(); }
  }
  async function trySimpleFallback(prompt, options) {
    const timed = makeTimedSignal(options.signal);
    try {
      const url = `https://text.pollinations.ai/${encodeURIComponent(prompt)}?referrer=nora-ai-assistant`;
      const response = await fetch(url, { method: 'GET', signal: timed.signal });
      if (!response.ok) return null;
      const text = (await response.text()).trim();
      return text.length > 1 ? { text, engine: 'Pollinations Simple (NORA)' } : null;
    } finally { timed.cleanup(); }
  }
  function removeRepeatedParagraphs(text) {
    const seen = new Set();
    return text.split(/(\n\s*\n)/).map((part) => {
      if (!part.trim()) return part;
      const key = part.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
      if (key.length < 60) return part;
      if (seen.has(key)) return '';
      seen.add(key);
      return part;
    }).join('').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function askAI(messages, options = {}) {
    if (options.signal?.aborted) throw new DOMException('İstek durduruldu.', 'AbortError');
    const history = Array.isArray(messages) ? messages.filter((m) => m && typeof m.content === 'string').slice(-10) : [{ role: 'user', content: String(messages || '') }];
    const prompt = [...history].reverse().find((m) => m.role === 'user')?.content || '';
    const spec = await getDeviceSpec().catch(() => null);
    const summary = spec ? deviceSummary(spec) : '';
    const local = localBrain(prompt, spec, summary);
    if (local) return local;
    const cloudMessages = [{ role: 'system', content: SYSTEM_PROMPT }];
    if (summary) cloudMessages.push({ role: 'system', content: `Kullanıcının cihazı (otomatik algılandı):\n${summary}` });
    cloudMessages.push(...history.map((m) => ({ role: m.role === 'model' ? 'assistant' : m.role, content: m.content })));
    try {
      let cloud = await tryCloud(cloudMessages, options);
      if (cloud) {
        let answer = cloud.text;
        let finishReason = cloud.finishReason;
        for (let attempt = 0; options.codeOutput && finishReason === 'length' && attempt < 8; attempt++) {
          const continuation = await tryCloud([...cloudMessages, { role: 'assistant', content: answer }, { role: 'user', content: 'Yanıtın çıktı sınırında kesildi. Kaldığın noktadan devam et; önceki içeriği tekrarlama. Eksik kodu tamamla ve sözdizimini kapat.' }], options);
          if (!continuation) break;
          answer += continuation.text;
          finishReason = continuation.finishReason;
        }
        if (options.codeOutput) answer = removeRepeatedParagraphs(answer);
        return { ...cloud, text: answer, complete: finishReason !== 'length', truncated: finishReason === 'length' };
      }
      if (options.codeOutput) throw new Error('Kod yanıtı için NORA bulut motoruna ulaşılamadı.');
      const simple = await trySimpleFallback(`${SYSTEM_PROMPT}\n\nKullanıcı: ${prompt}\nNORA:`, options);
      if (simple) return simple;
    } catch (error) {
      if (options.signal?.aborted) throw error;
    }
    throw new Error('NORA AI sağlayıcısına ulaşılamadı veya kota dolu. Solaris sunucu AI yedeği deneniyor.');
  }

  window.SolarisNoraAI = { askAI, getDeviceSpec, deviceSummary };
})();
