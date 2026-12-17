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


## Tarayıcı içi Node.js araçları

Kod çalıştırma, test veya dosya işlemi gerektiğinde NORA araçları kendisi seçer; ayrı terminal modu yoktur. `@webcontainer/api` ile Node.js/npm/npx ve proje dosyaları kullanıcının tarayıcısındaki ayrılmış sanal çalışma alanında çalışır. Windows `cmd.exe` veya PowerShell değildir; Solaris sayfası kullanıcının bilgisayarındaki komut satırına ya da dosyalarına erişmez. Solaris’in Worker’ına komut yürütme API’si eklenmemiştir.

WebContainer’ı derlemek için `npm install` gerekir. `npm start` tarayıcı runtime dosyasını oluşturup yerel sayfayı başlatır; `npm run build:cloudflare` aynı dosyayı Cloudflare statik paketine ekler. `/_headers` dosyası WebContainer’ın istediği `Cross-Origin-Embedder-Policy: credentialless` ve `Cross-Origin-Opener-Policy: same-origin` başlıklarını sağlar. Komut özelliği güvenli bağlam/cross-origin isolation ve desteklenen masaüstü Chromium tabanlı tarayıcı gerektirir; Manus içi gömülü önizlemede bu başlıklar etkisiz kalabilir. Tarayıcı desteklemiyorsa NORA normal yanıt verir, komut çalıştırdığını iddia etmez.

Çalışma alanı tarayıcı içinde kalır; komutlar `node`, `npm`, `npx` veya sınırlı dosya/klasör araçlarıyla yürür. Node işlemi en fazla 15 saniye, `npm`/`npx` en fazla 90 saniye; çıktı 16 KB, metin dosyaları en fazla 2 MB’dır. Araç çıktısı NORA yanıtı oluşturulurken Pollinations sağlayıcısına gönderilebilir; hassas bilgi yazdırılmamalıdır. Bu entegrasyon prototip için uygundur. WebContainers’ın resmî lisans koşuluna göre ticari/kâr amaçlı üretim kullanımında lisans gerekir; lisans alınmadan üretime açılmamalıdır.
