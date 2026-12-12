# Solaris self-hosted AI kurulumu

Solaris artık harici AI sağlayıcılarına bağlı değildir. Tarayıcı, mevcut `/api/generate` ve `/api/game-generate` sözleşmesini kullanır; Node sunucusu veya Cloudflare Worker bu istekleri sizin inference sunucunuza iletir. Model ağırlıkları inference sunucusunda kalır ve kullanıcı tarayıcıya model indirmez.

## Önerilen model

Başlangıç için `qwen3:4b` önerilir. Türkçe ve genel görevlerde küçük, hızlı ve düşük maliyetli bir açık ağırlıklı modeldir. Daha iyi kalite için aynı yapılandırmada `qwen3:8b` kullanılabilir.

Yaklaşık kaynak beklentisi:

- `qwen3:4b`: en az 8 GB RAM, pratikte 12 GB RAM daha rahattır. CPU ile çalışır; GPU varsa daha hızlıdır.
- `qwen3:8b`: en az 16 GB RAM, pratikte 24 GB RAM önerilir. 8 GB VRAM sınıfı GPU ile daha akıcı olur.
- Üretimde model sunucusu için sabit HTTPS adresi, otomatik yeniden başlatma ve istek başına zaman aşımı uygulanmalıdır.

Bunlar sağlayıcı fiyatı değildir; sunucunun elektrik, barındırma ve donanım maliyetidir. En düşük maliyet, mevcut ve sürekli açık bir bilgisayarda CPU ile çalıştırmaktır. Ayrı bir VPS veya GPU sunucusu seçilirse maliyet sağlayıcıya ve donanıma göre değişir.

## Ollama ile başlatma

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:4b
OLLAMA_HOST=0.0.0.0:11434 ollama serve
```

Inference adresi internete açılacaksa doğrudan port açmak yerine HTTPS reverse proxy, firewall ve erişim kısıtı kullanın. Solaris Worker'ın erişebileceği adres örneğin `https://ai.example.com` olmalıdır. Ollama API'si sunucu içinde `/api/chat` yolunu sağlar; Solaris bu yolu doğrudan kullanır.

## Harici sunucuda Node çalıştırma

```bash
npm ci
npm start
```

Ortam değişkenleri:

```bash
PORT=10000
SOLARIS_AI_URL=http://127.0.0.1:11434
SOLARIS_AI_MODEL=qwen3:4b
```

`SOLARIS_AI_URL`, Ollama'nın kök adresidir; sona `/api/chat` eklemeyin. Uygulama bunu kendisi ekler. Sunucu durumunu `GET /api/status`, canlılık durumunu `GET /healthz` ile kontrol edebilirsiniz.

## Cloudflare Worker çalıştırma

Bu oturumda herhangi bir ücretli sunucu oluşturulmadı ve gerçek bir inference sunucusuna dağıtım yapılmadı. Aşağıdaki adımlar, sizin yönettiğiniz uygun bir sürekli Linux sunucusu hazır olduğunda uygulanmalıdır.

Worker'ın erişebildiği HTTPS inference adresini `SOLARIS_AI_URL`, Worker ile inference reverse proxy arasında yalnızca sizin bildiğiniz erişim belirtecini `SOLARIS_AI_TOKEN` olarak ayarlayın ve modeli `SOLARIS_AI_MODEL` ile seçin. Worker yalnızca proxy ve statik dosya katmanıdır; model Cloudflare üzerinde çalışmaz.

```bash
npm run build:cloudflare
npx wrangler secret put SOLARIS_AI_URL
npx wrangler secret put SOLARIS_AI_TOKEN
# İstenirse dashboard veya wrangler vars ile SOLARIS_AI_MODEL=qwen3:4b ayarlayın.
npx wrangler deploy
```

Inference reverse proxy'si `Authorization: Bearer <SOLARIS_AI_TOKEN>` başlığını doğrulamalı ve yalnızca Ollama'ya iletmelidir. Worker ile model sunucusu arasında ağ erişimi yoksa `/api/status` `configured: true` gösterse bile üretim isteği başarısız olur. Bu durumda önce inference adresini Worker'ın bulunduğu ağdan erişilebilir HTTPS adresiyle doğrulayın.

## Görsel düzenleme

Görsel düzenleme arayüzü korunmuştur. Metin ve oyun modülleri ortak Ollama motoruna bağlanır. Görsel düzenleme için ayrıca kendi görsel model sunucunuzu `SOLARIS_IMAGE_URL` ile bağlamanız gerekir. Bu değişken verilmezse endpoint güvenli biçimde 503 döner; harici bir görsel API'ye sessizce düşmez.

## Doğrulama

```bash
curl http://127.0.0.1:10000/healthz
curl http://127.0.0.1:10000/api/status
curl -X POST http://127.0.0.1:10000/api/generate \
  -H 'content-type: application/json' \
  -d '{"contents":[{"role":"user","parts":[{"text":"Türkçe tek cümlelik bir selam yaz."}]}],"generationConfig":{"maxOutputTokens":64}}'
```

Yanıt `candidates[0].content.parts[0].text` içinde gerçek model çıktısını içermelidir. `SOLARIS_AI_URL` verilmemişse veya Ollama çalışmıyorsa uygulama sahte cevap üretmez; açıklayıcı bir 503/502 hatası döndürür.
