# Solaris

Solaris, mobil uyumlu AI Atölyesi arayüzünü ve modüllerini koruyan web uygulamasıdır. Asistan, Prompt Atölyesi, Akıllı Tablo, Ödev & Sınav ve Oyun Oluşturucu metin üretiminde NORA AI motorunu kullanır; görsel özellikler Solaris’in mevcut servislerini kullanmaya devam eder.

## AI mimarisi

Solaris’in AI Atölyesi artık [`ai` deposundaki NORA AI motorunu](https://github.com/merhabalikohcffe/ai) birincil metin/oyun üretim sağlayıcısı olarak kullanır. NORA motoru Pollinations OpenAI uyumlu API’sine bağlanır ve selamlama, saat/tarih, basit matematik gibi istekler için yerel yanıtlar üretir. Bu sağlayıcı herkese açık ve kota sınırlı olabilir; kullanılamadığında Solaris’in mevcut `/api/generate` sunucu AI’sine otomatik yedeklenir. Görsel düzenleme ve görüntü girdili istekler Solaris’in mevcut yapılandırılmış servis yolunu kullanmaya devam eder. Oyun oluşturucu da NORA üzerinden yapılandırılmış JSON ister; sağlayıcıya erişilemiyorsa yerel oyun taslağına düşer.

İstemcide sağlayıcı API anahtarı tutulmaz. NORA erişimi uygulamaya ağ isteği gerektirir; harici sağlayıcı kullanım koşulları geçerlidir. `GET /healthz` uygulamanın canlılığını, `GET /api/status` Solaris yedek AI yapılandırmasını gösterir.

Metin yanıtları ayrıca tarayıcıda `https://esm.sh/@ax-llm/ax` üzerinden tembel yüklenen Ax imzasıyla yapılandırılmış bir son kontrolden geçer; model ağırlığı indirilmez. Ax'ın iç `reasoning!` alanı kullanıcıya gösterilmez, yalnızca `finalAnswer` kullanılır. Önceki asistan yanıtına benzeyen veya kendi içinde cümle tekrarı içeren Ax yanıtı reddedilip bir kez yeniden üretilir; tekrar sürerse hata açıkça bildirilir. Tüm AI sağlayıcı isteklerinde sıcaklık `0.55`, OpenAI uyumlu çağrılarda `frequency_penalty: 0.85` ve `presence_penalty: 0.65`; Ollama çağrılarında bunlara ek olarak `repeat_penalty: 1.3` ve `repeat_last_n: 128` kullanılır. Ardışık yinelenen asistan mesajları modele gönderilmeden önce konuşma geçmişinden çıkarılır. Bu ayarlar tekrarları azaltmayı hedefler, ancak modelin olgusal doğruluğunu garanti etmez.

## Planlama ve araç kullanan ajan

NORA, [OpenManus](https://github.com/FoundationAgents/OpenManus) projesindeki ajan yaklaşımını Solaris'in JavaScript/Cloudflare mimarisine uyarlar: çok adımlı görevlerde en fazla 5 adımlı plan oluşturur, Live View panelinde ilerlemeyi gösterir ve researcher, analyst, coder veya reviewer rolünde en fazla 3 uzman alt ajana görev verebilir. Ayarlar'dan uzman alt ajanlar için NORA veya Solaris Worker modeli (Cloudflare Workers AI ya da yapılandırılmış Ollama) seçilebilir. Güncel bilgi için mevcut web aramasını, herkese açık HTTPS sayfalarını salt-okunur açmak için Firecrawl'ı; yapılandırılmışsa Composio ve tarayıcı içi WebContainer araçlarını kullanabilir. Bir istekte en fazla 16 araç çağrısı yapılır.

Sohbet arayüzündeki Live View masaüstünde bölünmüş çalışma alanı, mobilde dikey düzen sunar; görev planı, araç kullanımı ve Ax yanıt kontrolü adımlarını gösterir. Yanıt taslağında kod algılanır algılanmaz önizleme açılır; ayrı HTML/CSS/JavaScript blokları birleştirilir. “Önizlemeye koy”, “göster”, “çalıştır” veya “Live View” komutları son beş mesajdaki en yeni asistan kodunu yeniden yükleyebilir. Iframe yalnızca `allow-scripts` sandbox iznine sahiptir; `allow-same-origin` verilmez ve içerik CSP ile ağ isteklerinden kısıtlanır. Önizleme genel amaçlı uzak site tarayıcısı değildir.

`browser_open` yalnızca herkese açık HTTPS sayfalarının içeriğini alır; giriş yapmaz, tıklamaz, form doldurmaz/göndermez. Kod ve dosya araçları WebContainer içindeki yalıtılmış tarayıcı çalışma alanıyla sınırlıdır; Worker üzerinde komut çalıştırma yoktur. OpenManus'un Python, Browser Use/MCP ve Playwright çalışma zamanı Cloudflare Worker'a doğrudan taşınmadığından bu, OpenManus'un bire bir portu değildir. OpenManus MIT lisanslıdır; bu entegrasyon kaynak kodunu kopyalamak yerine uyumlu ajan davranışını Solaris araçlarıyla uygular.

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
