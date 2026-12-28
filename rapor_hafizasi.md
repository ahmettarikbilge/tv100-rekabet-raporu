# TV100 Dijital Premium Reklamverenler Raporu - Kalıcı İşletim ve Kalite Belleği

## 1. Yayın Takvimi ve Ritim
- **Rapor Günleri:** **Pazartesi · Çarşamba · Cuma** (haftada 3 kez, yönetime sunum için)
- **Canlı Adres:** `https://tv100.ahmettarikbilge.com`
- **GitHub Deposu:** `https://github.com/ahmettarikbilge/tv100-rekabet-raporu`
- **Kapsam:** 30 Türk haber sitesi (`TV100` ve `Medyatava` üstte + 28 rakip site)
- **Komut:** `npm run daily:publish` (`node gunluk_rapor.mjs --fresh --publish`)

## 2. Kritik Filtreleme Kuralları (Asla Kaçırılmayacak & Asla Sızmayacak)
1. **Programatik / Google / Yango / Criteo / Admatic Kesin Eleme:**
   - GAM adımında `isBackfill === true`, `lineItemId === null`, `yieldGroupIds.length > 0` veya programatik `hb_bidder` (`admatic`, `criteo`, `yango`, `yandex`, `rtbhouse`, `taboola`, `outbrain`, `mgid`, `pubmatic`, `rubicon`, `appnexus`, `openx`, `adform`, `teads`) olan her slot `data-db-rejected="1"` ile damgalanır; ikinci aşama DOM tarayıcıları bu alanlara dokunmaz.
   - `doubleclick.net` ve `tpc.googlesyndication.com/simgad/` tek başına kara listeye alınmaz (Türkiye'de Direkt Satışların %90'ı GAM üzerinden döner).
   - Görsel piksel güvenlik ağı: hem mavi AdChoices (`▷`, `(i)[⋮]`, %22 sağ şerit taraması) hem de gri Criteo/AdX (`[i][x]`) köşe ikonları otomatik elenir.
   - Bilinen saf GDN/retargeting kaynakları (`Occasion`, `GetYourGuide`, `Mington`, `Contabo`, `JLCPCB`, `Globalbasecombat`) elenir.
2. **Öz Tanıtım (House Ad) ve Site İçi Gürültü Elemesi:**
   - Yayıncının kendi yan yayın/uygulama tanıtımları (Akşam e-Gazete, Haberler.com Akademi, Ekonomim *Hafta* dergisi, Habertürk App) ve haber içi sosyal medya gömüleri (AFAD Twitter kartı vb.) rapora alınmaz.
3. **Direkt Satış Kaçırmama Kuralı:**
   - KVKK/çerez şeritleri baştan gizlenir; alt şerit sticky, sol/sağ alt yüzen outstream video ve habere gerçek tıklamayla açılan tam ekran geçiş (interstitial) reklamları taranır.
   - Sözlükte olmayan ama Google/programatik olmadığı kesinleşen direkt reklamlar hedef domain'den otomatik marka olarak alınır.

## 3. Sunum, UI ve Excel Standartları
- **Yönetici Özeti:** 3 alt sekme (`1. En Çok Görünen Markalar` varsayılan, `2. Sektör Dağılımı`, `3. Görsel Bazlı Filtre`). Üst KPI kartları yok.
- **Site Butonları:** Üzerindeki sayılar ham banner adedi değil, **tekil Marka-Kampanya sayısı**dır.
- **Tablolar:** Kampanya öncelikli gruplama (`Marka Adı -> Kampanya Adı -> Sektör -> Format · Platform · Boyut`).
- **Mobil (`<= 768px`):** Yatay scroll sıfır (`%42 Marka / %58 Siteler`, `%72 Sektör / %28 Yerleşim`), site detaylarında tablo kapalı akordiyon içinde.
- **Excel (`.xlsx`) Çıktısı:** `Tarih`, `Site` (tıklanabilir link), `Marka Adı`, `Kampanya`, `Sektör`, `Genel Merkez / İl` · **Montserrat** fontu · kalın sabit üst başlık.
- **Görsel Dosya Adları:** Sıra numarasız sabit isim (`domain_creative.webp`) kullanılır; önbellek kayması/kırık link oluşmaz.
- **Üslup:** Uzun tire (`—`) kullanılmaz; düz `-` veya `·` tercih edilir.

## 4. Her Pazartesi / Çarşamba / Cuma Yayın Öncesi QA Kontrol Listesi
1. `node gunluk_rapor.mjs --fresh` çalıştır (eski önbellek ve PNG'ler temizlenir).
2. Çıktıdaki `Sektör: Diğer` ve yeni düşen markaları 30 saniye gözden geçir (House Ad veya Criteo sızması varsa `NON_PREMIUM_BRAND_RE` / `BRAND_RULES` güncelle).
3. `public/arsiv/YYYY-MM-DD/gorseller/` klasöründe kırık/eksik görsel olmadığını doğrula.
4. `git add -A && git commit && git push` ile canlıya gönder ve `https://tv100.ahmettarikbilge.com` üzerinden kontrol et.
