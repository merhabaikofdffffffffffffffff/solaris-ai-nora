# Solaris

Solaris, mobil uyumlu AI Atölyesi arayüzünü ve modüllerini koruyan web uygulamasıdır. Asistan, Prompt Atölyesi, Akıllı Tablo, Ödev & Sınav ve Oyun Oluşturucu metin üretiminde NORA AI motorunu kullanır; görsel özellikler Solaris’in mevcut servislerini kullanmaya devam eder.

## AI mimarisi

Solaris’in AI Atölyesi artık [`ai` deposundaki NORA AI motorunu](https://github.com/merhabalikohcffe/ai) birincil metin/oyun üretim sağlayıcısı olarak kullanır. NORA motoru Pollinations OpenAI uyumlu API’sine bağlanır ve selamlama, saat/tarih, basit matematik gibi istekler için yerel yanıtlar üretir. Bu sağlayıcı herkese açık ve kota sınırlı olabilir; kullanılamadığında Solaris’in mevcut `/api/generate` sunucu AI’sine otomatik yedeklenir. Görsel düzenleme ve görüntü girdili istekler Solaris’in mevcut yapılandırılmış servis yolunu kullanmaya devam eder. Oyun oluşturucu da NORA üzerinden yapılandırılmış JSON ister; sağlayıcıya erişilemiyorsa yerel oyun taslağına düşer.

İstemcide sağlayıcı API anahtarı tutulmaz. NORA erişimi uygulamaya ağ isteği gerektirir; harici sağlayıcı kullanım koşulları geçerlidir. `GET /healthz` uygulamanın canlılığını, `GET /api/status` Solaris yedek AI yapılandırmasını gösterir.

## Geliştirme komutları

```bash
npm run build:sheet
npm run build:cloudflare
npm start
```

`npm run build:cloudflare` mevcut HTML ve asset dosyalarını `public/` klasörüne hazırlar. Tasarım ve modül dosyaları korunmuştur.
