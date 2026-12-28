# 30 Haber Sitesi Dijital Reklam Tarama ve Filtreleme Yönergesi

Bu dosya, `deep_batch_all.mjs` ve `build_tabbed_html.mjs` tarafında uygulanan 4 katmanlı filtreleme kurallarını ve yayıncı gruplarına göre teknik davranışları belgeler.

## 1. 4 Katmanlı Programatik / Direkt Ayrım Kuralı

1. **GAM / Ad Server Yanıt Kontrolü (En Kritik Katman):**
   - `doubleclick.net` veya `tpc.googlesyndication.com/simgad/` URL'si tek başına kara listeye alınmaz; çünkü Türkiye'deki haber sitelerinin %90'ı kendi doğrudan sattığı (Direct Sold) Masthead ve Pageskin reklamlarını Google Ad Manager (GAM) üzerinden basar.
   - Bunun yerine `slot.getResponseInformation()` kontrol edilir:
     - `isBackfill === true` -> **ELE** (AdSense / AdX backfill)
     - `lineItemId` yok -> **ELE** (Açık artırma / programatik)
     - `yieldGroupIds` dolu -> **ELE** (Open Bidding / Exchange)
     - `hb_bidder` eşleşmesi (`admatic`, `criteo`, `yango`, `yandex`, `rtbhouse`, `taboola`, `outbrain`, `mgid`, `pubmatic`, `rubicon`, `appnexus`, `openx`, `adform`, `teads`) -> **ELE**
   - Elenen her slot DOM üzerinde `data-db-rejected="1"` ile damgalanır; ikinci aşama DOM/Iframe/Sticky tarayıcıları bu damgalı alanlara bir daha dokunmaz.
2. **Ağ ve DOM Kara Listesi:**
   - `admatic.com.tr`, `adtrafficquality.google`, `youradchoices.com`, `criteo`, `rtbhouse`, `yango`, `yandex`, `yastatic`, `taboola`, `outbrain`, `mgid`, `ins.adsbygoogle`, `[data-ad-client]`, `#abgc`, `#cbb`, `.adchoices`.
3. **Piksel Düzeyinde AdChoices Güvenlik Ağı:**
   - `build_tabbed_html.mjs` tüm kreatif görsellerinin sağ üst şeridini (%22 genişlik, 130px yükseklik) tarayarak `(i) [⋮]`, `(i) [x]` ve mavi AdChoices üçgeni `▷` tespit ettiklerini kesin eler.
4. **Öz Tanıtım (House Ad) vs. Doğrudan Müşteri (Direct Sold):**
   - Yayıncının kendi e-gazete, akademi, radyo veya uygulama tanıtımları (örn. Akşam e-Gazete, Haberler.com Medya Akademisi, Habertürk App) elenerek yalnızca harici reklamverenler raporlanır.

## 2. Yayıncı Gruplarına Göre Site Profilleri

| Medya Grubu | Siteler | Direkt Satış Mimarisi ve Dikkat Edilecekler |
| :--- | :--- | :--- |
| **Gülseven Medya (Kendi Mecralarımız)** | TV100, Medyatava | GAM Direct Masthead/Pageskin + video pre-roll. |
| **Turkuvaz Medya** | Sabah, A Haber, Takvim | GAM Direct + yoğun AdX/Criteo backfill (özellikle MPU ve alt sticky). 3+ rotasyon şart. |
| **Demirören Medya** | Hürriyet, Milliyet, CNN Türk | GAM Direct Masthead/Pageskin + bildirim/KVKK katmanı gizlenmeli. |
| **TürkMedya** | Akşam | GAM Direct Masthead (`970x250`/`980x250`), Kule (`160x600`), Interstitial (`800x600`) ve VAST pre-roll. |
| **Doğuş Medya** | NTV | GAM Direct + tıklama ile açılan tam ekran Interstitial (Saat & Saat vb.) + Pageskin. |
| **Ciner / Can Medya** | Habertürk, Haber Global | GAM Direct + VAST video pre-roll + `1010x250` dolgulu masthead alanı (AdX merkezde dönebiliyor, %22 kenar taraması gerekli). |
| **TE Haber / İhlas / Bağımsızlar** | Milat, Diriliş Postası, Yeni Şafak, Yeni Akit, Yeni Birlik, TRHaber, TGRT Haber, Türkiye Gazetesi, Haber7, En Son Haber, Sözcü, Mynet, Haberler.com, Dünya, Ekonomim, SuperHaber, Timeturk, İnternethaber | Bazıları GAM dışı doğrudan CMS `<a><img>` veya özel HTML5 iframe (`.ek-masthead`, `teimg.com`) kullanır; `Direct/CMS-Banner` ve `Direct/Iframe` dedektörleri aktif tutulur. |
