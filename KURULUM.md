# Solaris Self-Hosted Kurulum

Bu sürüm mevcut Solaris tasarımını ve Cloudflare Workers altyapısını korur. Gerçek Ollama/Qwen3 4B inference sunucusu henüz kurulmamıştır; bu dosya yalnızca sunucu hazır olduğunda uygulanacak adımları içerir.

## 1. Ollama sunucusu

Ayrı Ubuntu sunucusunda Ollama kurulmalı ve model indirilmelidir:

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:4b
sudo systemctl enable --now ollama
```

Ollama doğrudan internete açık bırakılmamalıdır. Önünde HTTPS reverse proxy bulunmalı; proxy yalnızca Cloudflare Worker'dan gelen `Authorization: Bearer <SOLARIS_AI_TOKEN>` başlığını kabul edip isteği yerel Ollama servisine (`127.0.0.1:11434`) iletmelidir.

## 2. Cloudflare Worker sırları

Worker projesinin kök inference adresini girin; URL'nin sonuna `/api/chat` eklemeyin:

```bash
npx wrangler secret put SOLARIS_AI_URL
npx wrangler secret put SOLARIS_AI_TOKEN
npx wrangler deploy
```

Model değişkeni `wrangler.toml` içinde hazırdır:

```text
SOLARIS_AI_MODEL=qwen3:4b
```

`SOLARIS_AI_URL` HTTPS olmalıdır. Token'ı kaynak koduna, GitHub'a veya istemci JavaScript'ine yazmayın.

## 3. Kontrol

Dağıtımdan sonra şu uç noktaları kontrol edin:

```text
GET  /healthz
GET  /api/status
POST /api/generate
POST /api/game-generate
```

Gerçek Ollama sunucusu ve Qwen3 4B modeli kurulmadan canlı AI yanıtı beklenmemelidir; endpoint bu durumda hata/503 döndürmelidir. Kullanıcıların tarayıcısına model indirilmez.

## Yasaklananlar

Bu proje için Oracle Cloud, Render, ücretli sunucu satın alma, Cloudflare ücretli planına geçiş ve harici AI API'leri kullanılmaz. Hesap, ödeme veya sunucu oluşturma işlemi bu teslim kapsamında yapılmamıştır.
