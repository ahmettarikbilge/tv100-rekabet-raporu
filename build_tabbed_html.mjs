import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const dateArg = process.argv.find((a) => a.startsWith('--date='));
const now = new Date();
const dateSlug = dateArg ? dateArg.slice(7) : now.toISOString().slice(0, 10);
const reportDateObj = dateArg ? new Date(`${dateSlug}T12:00:00+03:00`) : now;
const reportDateTR = reportDateObj.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });

const sitesOrder = JSON.parse(fs.readFileSync(path.resolve('sites.json'), 'utf-8'));
const datedReportsRoot = path.resolve('deep_reports', dateSlug);
const activeReportsRoot = fs.existsSync(datedReportsRoot) ? datedReportsRoot : path.resolve('deep_reports');
const ocrPath = path.join(activeReportsRoot, 'all_deep_ocr.json');
const ocrMap = fs.existsSync(ocrPath) ? JSON.parse(fs.readFileSync(ocrPath, 'utf-8')) : {};

const PUBLIC_DIR = path.resolve('public');
const ARCHIVE_DIR = path.join(PUBLIC_DIR, 'arsiv', dateSlug);
const IMG_OUT_ABS = path.join(ARCHIVE_DIR, 'gorseller');
fs.mkdirSync(IMG_OUT_ABS, { recursive: true });

// robots.txt (keep out of search engines while publicly viewable via direct link)
fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf-8');

const NOISE_REGEX = /tüm çerezleri kabul|çerez ayarlarına git|çerez politikası|cerez\(cookie\)|kvkk ve gdpr|google'da takip edin|tercih edilen kaynaklar|bildirimlere izin ver|size bildirim göndermek|daha\s*\|\s*sonra\s*\|\s*izin|engelle\s*\|\s*izin\s*ver|google news|visit site|sponsorlu i[çg]erik|sponsortu i|jlcpcb|habertürk app|haberler\.com\s*\|\s*medya\s*akademi|e-gazete\s*bir\s*t[iı]k|yango\s*ads|yandex\s*ads|\byango\b.*reklam|\|\s*(?:ad|d)\s*[:⋮]\s*\||\bad\s*[:⋮]\s*\|/i;

const BRAND_RULES = [
  { regex: /garanti\s*bbv|guranti\s*be|tami\s*(fiziki\s*)?pos|paracard\s*bonus|miles&smiles.*garanti|iphone\s*kirala/i, brand: 'Garanti BBVA', sector: 'Bankacılık & Finans' },
  { regex: /ziraat\s*banka|bankkart/i, brand: 'Ziraat Bankası', sector: 'Bankacılık & Finans' },
  { regex: /türkiye\s*hayat\s*emekl|turkiye\s*hayat\s*emekl/i, brand: 'Türkiye Hayat Emeklilik', sector: 'Sigorta & BES' },
  { regex: /anadolu\s*hayat/i, brand: 'Anadolu Hayat Emeklilik', sector: 'Sigorta & BES' },
  { regex: /kat[iı]l[iı]m\s*emekl|atilim\s*emekl|erken\s*bes/i, brand: 'Katılım Emeklilik', sector: 'Sigorta & BES' },
  { regex: /hayat\s*finans|günlük\s*hayat\s*hesap|birikimin\s*i[çc]in\s*net\s*kazan/i, brand: 'Hayat Finans', sector: 'Bankacılık & Finans' },
  { regex: /vak[iı]f\s*kat[iı]l[iı]m|vaki[ef]m.*40\.000|kif\s*katilim|emeklilere.*40\.000/i, brand: 'Vakıf Katılım', sector: 'Bankacılık & Finans' },
  { regex: /vak[iı]fbank|vakrfbank|valofbank|türkiye'ye\s*de[gğ]er|\bvinov\b/i, brand: 'VakıfBank', sector: 'Bankacılık & Finans' },
  { regex: /kuveytt[üu]rk|kuueytt[üu]rk|ceb[iı]mpos|bana\s*göre\s*bankacılık/i, brand: 'Kuveyt Türk', sector: 'Bankacılık & Finans' },
  { regex: /dünya\s*kat[iı]l[iı]m/i, brand: 'Dünya Katılım Bankası', sector: 'Bankacılık & Finans' },
  { regex: /emlak\s*kat[iı]l[iı]m|kat[iı]l[iı]m\s*finans\s*sekt[öo]r|katilimevim\s*ve\s*birevim/i, brand: 'Emlak Katılım (Katılımevim & Birevim)', sector: 'Tasarruf Finansman' },
  { regex: /halkbank|paraf\s*premium|halk[iı]n\s*akademisi/i, brand: 'Halkbank', sector: 'Bankacılık & Finans' },
  { regex: /i[sş]cep|i[sş]\s*banka|isbank\.com|maxipuan/i, brand: 'Türkiye İş Bankası', sector: 'Bankacılık & Finans' },
  { regex: /i[sş]\s*sanat|isanai|cisanat|cisanai|schönbrunn|michel\s*cami/i, brand: 'İş Sanat', sector: 'Kültür & Sanat' },
  { regex: /stablex/i, brand: 'Stablex', sector: 'Kripto & Fintech' },
  { regex: /akbank|wings.*mil\s*puan|juzdan/i, brand: 'Akbank', sector: 'Bankacılık & Finans' },
  { regex: /teb\s*portf[öo]y|bnp\s*paribas|cepteteb|teb-ay/i, brand: 'TEB / CEPTETEB', sector: 'Bankacılık & Finans' },
  { regex: /yap[iı]\s*kredi|yapikredi/i, brand: 'Yapı Kredi', sector: 'Bankacılık & Finans' },
  { regex: /denizbank|enizbank/i, brand: 'DenizBank', sector: 'Bankacılık & Finans' },
  { regex: /\bqnb\b|qnbcard|anbcard|\bonb\b.*miles/i, brand: 'QNB', sector: 'Bankacılık & Finans' },
  { regex: /fibabanka|kiraz\s*hesap/i, brand: 'Fibabanka', sector: 'Bankacılık & Finans' },
  { regex: /odeabank/i, brand: 'Odeabank', sector: 'Bankacılık & Finans' },
  { regex: /\bing\b|ing'li|ing\s*mobil/i, brand: 'ING', sector: 'Bankacılık & Finans' },
  { regex: /enpara|en\s*\|\s*eny\s*\|\s*para|en\s*para\s*bank/i, brand: 'Enpara.com', sector: 'Bankacılık & Finans' },
  { regex: /\bn\s*kolay\b|nkolay/i, brand: 'N Kolay', sector: 'Bankacılık & Finans' },
  { regex: /papara/i, brand: 'Papara', sector: 'Kripto & Fintech' },
  { regex: /\bmidas\b/i, brand: 'Midas', sector: 'Kripto & Fintech' },
  { regex: /emaa\s*blue/i, brand: 'Emaa Blue Portföy', sector: 'Bankacılık & Finans' },
  { regex: /paytr/i, brand: 'PayTR', sector: 'Bankacılık & Finans' },
  { regex: /merkezi\s*kay[iı]t/i, brand: 'Merkezi Kayıt İstanbul (MKK)', sector: 'Bankacılık & Finans' },
  { regex: /eminevim|arac[iı]na\s*giden\s*plan|evine\s*giden.*plan\s*hazir/i, brand: 'Eminevim', sector: 'Tasarruf Finansman' },
  { regex: /fuzul|finansman\s*bedeli.*1\.000\.000/i, brand: 'Fuzul Ev', sector: 'Tasarruf Finansman' },
  { regex: /sinpa[sş]|sinpag|sinpc/i, brand: 'Sinpaş Yapı Tasarruf Sandığı (YTS)', sector: 'Tasarruf Finansman' },
  { regex: /albayrak\s*tasarruf|albayrakfinans/i, brand: 'Albayrak Tasarruf Finansman', sector: 'Tasarruf Finansman' },
  { regex: /ko[çc]\s*toplulu|koc\s*toplulu|oc\s*toplulu|noc\s*torlulu|vuhbi\s*ko|okuldan\s*ögren/i, brand: 'Koç Topluluğu (100. Yıl)', sector: 'Holding & Kurumsal' },
  { regex: /turkish\s*airlines|tk\s*asistan|official\s*store/i, brand: 'Türk Hava Yolları (THY)', sector: 'Turizm & Havacılık' },
  { regex: /\bajet\b/i, brand: 'AJet', sector: 'Turizm & Havacılık' },
  { regex: /pegasus|flypgs/i, brand: 'Pegasus', sector: 'Turizm & Havacılık' },
  { regex: /sunexpress/i, brand: 'SunExpress', sector: 'Turizm & Havacılık' },
  { regex: /etstur|ets'des|bu\s*yaz\s*da\s*ets|erken\s*al.*az\s*öde/i, brand: 'Etstur', sector: 'Turizm & Havacılık' },
  { regex: /jolly\s*tur|jollytur/i, brand: 'Jolly Tur', sector: 'Turizm & Havacılık' },
  { regex: /turkcell|turkeell|turicell|luracell|superonline|superfiber|ilk\s*2\s*ay\s*ücretsiz.*950/i, brand: 'Turkcell Superonline', sector: 'Telekomünikasyon' },
  { regex: /t[üu]rk\s*telekom|playstore\.com|jet\s*ders|operat[öo]r.*mobil\s*[öo]deme|en\s*prestijli\s*numarasi\s*444/i, brand: 'Türk Telekom', sector: 'Telekomünikasyon' },
  { regex: /vodafone/i, brand: 'Vodafone', sector: 'Telekomünikasyon' },
  { regex: /emlak\s*konut|prakkonut|drakkonut|draknonut|praknonut|enlak\s*konut|hayalinizdeki\s*eve.*ilk\s*adim/i, brand: 'Emlak Konut', sector: 'Gayrimenkul & AVM' },
  { regex: /i[sş][iı]l\s*i[sş][iı]l|jsil\s*isil|istanbul\s*al[iı][sş]veri[sş]\s*merkezi/i, brand: 'İstanbul Alışveriş Merkezi (İFM)', sector: 'Gayrimenkul & AVM' },
  { regex: /folkart/i, brand: 'Folkart', sector: 'Gayrimenkul & AVM' },
  { regex: /oliville|wyndham.*art[iı]\s*m[üu]lk/i, brand: 'Oliville / Wyndham (Artı Mülk)', sector: 'Gayrimenkul & AVM' },
  { regex: /albert\s*genau|alberigenau/i, brand: 'Albert Genau', sector: 'Yapı & Ev' },
  { regex: /casper|caspe\b|excalibur|nirvana\s*s100/i, brand: 'Casper', sector: 'Teknoloji & Elektronik' },
  { regex: /teknosa|\bpreo\b/i, brand: 'Teknosa / Preo', sector: 'Teknoloji & Elektronik' },
  { regex: /grundig/i, brand: 'Grundig', sector: 'Teknoloji & Elektronik' },
  { regex: /ar[çc]elik/i, brand: 'Arçelik', sector: 'Teknoloji & Elektronik' },
  { regex: /\bbeko\b/i, brand: 'Beko', sector: 'Teknoloji & Elektronik' },
  { regex: /vestel/i, brand: 'Vestel', sector: 'Teknoloji & Elektronik' },
  { regex: /samsung/i, brand: 'Samsung', sector: 'Teknoloji & Elektronik' },
  { regex: /mediamarkt/i, brand: 'MediaMarkt', sector: 'Teknoloji & Elektronik' },
  { regex: /dyson/i, brand: 'Dyson', sector: 'Teknoloji & Elektronik' },
  { regex: /philips/i, brand: 'Philips', sector: 'Teknoloji & Elektronik' },
  { regex: /bosch/i, brand: 'Bosch', sector: 'Teknoloji & Elektronik' },
  { regex: /siemens/i, brand: 'Siemens', sector: 'Teknoloji & Elektronik' },
  { regex: /miele/i, brand: 'Miele', sector: 'Teknoloji & Elektronik' },
  { regex: /iphone\s*degis\s*tokus|eski\s*cihaz\s*bedeline/i, brand: 'Apple Yetkili Satıcı (iPhone Değiş Tokuş)', sector: 'Teknoloji & Elektronik' },
  { regex: /mercedes-benz|e-class.*rafine/i, brand: 'Mercedes-Benz', sector: 'Otomotiv & Akaryakıt' },
  { regex: /porsche/i, brand: 'Porsche', sector: 'Otomotiv & Akaryakıt' },
  { regex: /volvo/i, brand: 'Volvo', sector: 'Otomotiv & Akaryakıt' },
  { regex: /audi\s*a3|\baudi\b/i, brand: 'Audi', sector: 'Otomotiv & Akaryakıt' },
  { regex: /yeni\s*t-roc|volkswagen/i, brand: 'Volkswagen', sector: 'Otomotiv & Akaryakıt' },
  { regex: /jeep\.?\s*compass/i, brand: 'Jeep', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bfiat\b|fiat\.com\.tr|\begea\b|\bdoblo\b/i, brand: 'Fiat', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bford\b.*(?:puma|focus|kuga|transit|ranger)|ford\.com\.tr/i, brand: 'Ford', sector: 'Otomotiv & Akaryakıt' },
  { regex: /renault\.com\.tr|\brenault\b.*(?:clio|megane|austral|rafale|duster)/i, brand: 'Renault', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bopel\b|opel\.com\.tr/i, brand: 'Opel', sector: 'Otomotiv & Akaryakıt' },
  { regex: /peugeot/i, brand: 'Peugeot', sector: 'Otomotiv & Akaryakıt' },
  { regex: /citro[eë]n/i, brand: 'Citroen', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bskoda\b/i, brand: 'Skoda', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bbmw\b/i, brand: 'BMW', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\btogg\b/i, brand: 'Togg', sector: 'Otomotiv & Akaryakıt' },
  { regex: /chery/i, brand: 'Chery', sector: 'Otomotiv & Akaryakıt' },
  { regex: /\bbyd\b/i, brand: 'BYD', sector: 'Otomotiv & Akaryakıt' },
  { regex: /toyota/i, brand: 'Toyota', sector: 'Otomotiv & Akaryakıt' },
  { regex: /hyundai/i, brand: 'Hyundai', sector: 'Otomotiv & Akaryakıt' },
  { regex: /alpine\s*a290/i, brand: 'Alpine (Renault)', sector: 'Otomotiv & Akaryakıt' },
  { regex: /2plan|suv\s*aracini\s*aninda\s*sat/i, brand: '2Plan', sector: 'Otomotiv & Akaryakıt' },
  { regex: /carvak/i, brand: 'Carvak', sector: 'Otomotiv & Akaryakıt' },
  { regex: /petlas/i, brand: 'Petlas', sector: 'Otomotiv & Akaryakıt' },
  { regex: /continental|ontinental/i, brand: 'Continental', sector: 'Otomotiv & Akaryakıt' },
  { regex: /castrol/i, brand: 'Castrol', sector: 'Otomotiv & Akaryakıt' },
  { regex: /opet|opetite|fasty/i, brand: 'Opet', sector: 'Otomotiv & Akaryakıt' },
  { regex: /trendyol/i, brand: 'Trendyol', sector: 'E-Ticaret & Perakende' },
  { regex: /hepsiburada/i, brand: 'Hepsiburada', sector: 'E-Ticaret & Perakende' },
  { regex: /amazon\.com\.tr|amazon\s*dan\s*al/i, brand: 'Amazon', sector: 'E-Ticaret & Perakende' },
  { regex: /ptt\s*\|\s*avm|pttavm/i, brand: 'PttAVM', sector: 'E-Ticaret & Perakende' },
  { regex: /\bb[iìí]m\b.*kalbimde|kolbimde\s*benim|aktüel\s*ürünleri.*b[iìí]m/i, brand: 'BİM', sector: 'E-Ticaret & Perakende' },
  { regex: /migros/i, brand: 'Migros', sector: 'E-Ticaret & Perakende' },
  { regex: /carrefoursa/i, brand: 'CarrefourSA', sector: 'E-Ticaret & Perakende' },
  { regex: /h[iı]zl[iı]\s*[çc]i[çc]ek|hizh\s*cicek/i, brand: 'Hızlı Çiçek', sector: 'E-Ticaret & Perakende' },
  { regex: /\bflo\b|flo\.com\.tr|flo\s*ma[gğ]aza/i, brand: 'FLO', sector: 'Moda & Perakende' },
  { regex: /saat\s*&\s*saat|saatvesaat|philipp\s*plein.*saat|welder.*saat/i, brand: 'Saat & Saat', sector: 'Moda & Perakende' },
  { regex: /occasion|oscasioon/i, brand: 'Occasion', sector: 'Moda & Perakende' },
  { regex: /lc\s*waikiki|lcw\.com/i, brand: 'LC Waikiki', sector: 'Moda & Perakende' },
  { regex: /boyner/i, brand: 'Boyner', sector: 'Moda & Perakende' },
  { regex: /ki[gğ][iı]l[iı]/i, brand: 'Kiğılı', sector: 'Moda & Perakende' },
  { regex: /vogel/i, brand: 'Vogel', sector: 'Moda & Perakende' },
  { regex: /north\s*sails|nobth\s*sails/i, brand: 'North Sails', sector: 'Moda & Perakende' },
  { regex: /zen'siz|yeni\s*yil.*zen/i, brand: 'Zen Pırlanta', sector: 'Moda & Perakende' },
  { regex: /pa[sş]abah[çc]e|pasahahce/i, brand: 'Paşabahçe', sector: 'Yapı & Ev' },
  { regex: /bambi|bombl\s*yatak/i, brand: 'Bambi Yatak', sector: 'Yapı & Ev' },
  { regex: /yata[sş]|enza\s*home/i, brand: 'Yataş / Enza Home', sector: 'Yapı & Ev' },
  { regex: /istikbal/i, brand: 'İstikbal', sector: 'Yapı & Ev' },
  { regex: /bellona/i, brand: 'Bellona', sector: 'Yapı & Ev' },
  { regex: /ko[çc]ta[sş]/i, brand: 'Koçtaş', sector: 'Yapı & Ev' },
  { regex: /tepe\s*home|tepehome/i, brand: 'Tepe Home', sector: 'Yapı & Ev' },
  { regex: /magnimore/i, brand: 'Magnimore (Tab İlaç)', sector: 'Sağlık & İlaç' },
  { regex: /\blilly\b|answers\s*for\s*patients/i, brand: 'Eli Lilly', sector: 'Sağlık & İlaç' },
  { regex: /ted\s*atakent|ted\s*kolej|ted\s*istanbul/i, brand: 'TED Koleji', sector: 'Eğitim' },
  { regex: /do[gğ]a.*bursluluk|turkiye'nin\s*doga'sinda/i, brand: 'Doğa Koleji', sector: 'Eğitim' },
  { regex: /u[gğ]ur.*bursluluk/i, brand: 'Uğur Okulları', sector: 'Eğitim' },
  { regex: /terakki/i, brand: 'Terakki Vakfı Okulları', sector: 'Eğitim' },
  { regex: /çamlica\s*kampüsü.*düzey\s*belirleme|düzey\s*belirleme\s*sinavi.*9\s*ocak/i, brand: 'Bilfen / Çamlıca Koleji', sector: 'Eğitim' },
  { regex: /stablex/i, brand: 'Stablex', sector: 'Kripto & Fintech' },
  { regex: /binance/i, brand: 'Binance', sector: 'Kripto & Fintech' },
  { regex: /chobani/i, brand: 'Chobani', sector: 'FMCG & İçecek' },
  { regex: /s[üu]ta[sş]/i, brand: 'Sütaş', sector: 'FMCG & İçecek' },
  { regex: /büyük\s*ikramiye.*1\s*milyar/i, brand: 'Milli Piyango', sector: 'Şans Oyunları & Eğlence' },
  { regex: /t[üu]rk\s*alt[iı]n|tork\s*altin/i, brand: 'Türk Altın İşletmeleri', sector: 'Madencilik & Sanayi' },
  { regex: /daha\s*17|dahaizoyun|dahatzoyun/i, brand: 'Daha Daha (Coca-Cola)', sector: 'FMCG & İçecek' },
  { regex: /ak[iı]ll[iı]\s*fatura/i, brand: 'Akıllı Fatura', sector: 'Teknoloji & Yazılım' },
  { regex: /swarovski/i, brand: 'Swarovski', sector: 'Moda & Perakende' }
];

function extractCampaign(brand, ocrText, vastInfo = '') {
  const t = `${ocrText || ''} ${vastInfo || ''}`.replace(/\s+/g, ' ').trim();
  if (/iphone\s*kirala/i.test(t)) return 'Garanti BBVA Mobil\'den iPhone Kirala (Aylık 5.750 TL)';
  if (/miles&smiles.*10\s*kat/i.test(t)) return 'Miles&Smiles Garanti BBVA - 10 Kata Kadar Mil';
  if (/dijital\s*asistan.*ugi/i.test(t)) return 'İşinizin Dijital Asistanı Ugi';
  if (/bist\s*30/i.test(t)) return 'BIST 30 Al/Sat Sinyalleri';
  if (/tami\s*(fiziki\s*)?pos/i.test(t)) return 'Tami Fiziki POS\'a Başvur';
  if (/paracard\s*bonus/i.test(t)) return 'Paracard Bonus Sanal\'la';
  if (/bes\s*birikim/i.test(t)) return 'BES Birikimlerinizi Yıl Bitmeden İleri Taşıyın (Son Gün 30 Aralık)';
  if (/büyük\s*d[üu][sş][üu]nen\s*bes/i.test(t)) return 'Büyük Düşünen BES Modeli Oluyor!';
  if (/40\.000.*promosyon/i.test(t)) return 'Emeklilere 40.000 TL\'ye Varan Promosyon';
  if (/100\.000.*0,99/i.test(t)) return 'İşCep 100.000 TL %0,99 Faizli Nakit Fırsatı';
  if (/250\s*tl.*sabit.*visa/i.test(t)) return 'İşCep Visa ile 250 TL Sabit Yurt Dışı Para Transferi';
  if (/iscep\s*hayat|is\s*cep\s*hayat/i.test(t)) return 'İşCep Hayatım - Evinizin Tüm İhtiyaçları';
  if (/maxipuan/i.test(t)) return 'Maximum Kart MaxiPuan Fırsatı';
  if (/kobi.*özel|bana\s*göre\s*bankacılık/i.test(t)) return 'Bana Göre Bankacılık - KOBİ\'lere Özel Çözümler';
  if (/mesafe\s*tanimadan/i.test(t)) return 'Şirketiniz Mesafe Tanımadan Dünya Katılımlı Olsun';
  if (/gücümüze\s*güç/i.test(t)) return 'Katılımevim ve Birevim Emlak Katılım Çatısında';
  if (/paraf\s*premium/i.test(t)) return 'Paraf Premium\'la Hayat Size Özel (Ayda 36.000 TL Kazanç)';
  if (/halk[iı]n\s*akademisi/i.test(t)) return 'Halkın Akademisi - Herkese Açık & Ücretsiz';
  if (/5\.000\s*tl.*promosyon|swift\s*ücreti\s*yok/i.test(t)) return 'Yeni ING\'lilere 5.000 TL Promosyon & Masrafsız EFT/SWIFT';
  if (/teb-ay|cepteteb/i.test(t)) return 'TEB-AY Yapay Zeka Akıllı Yardımcınız CEPTETEB\'de';
  if (/teb\s*portf/i.test(t)) return 'TEB Portföy Üçüncü Fon Sepeti Fonu (TCF)';
  if (/kolay\s*[çc]ek/i.test(t)) return 'Yapı Kredi Faktoring - Kolay Çek';
  if (/ithalat\s*[öo]demeleri/i.test(t)) return 'Yapı Kredi Mobil Dış Ticaret';
  if (/denizbank|enizbank/i.test(t)) return 'Fırsatların Maksimumu DenizBank Kredi Kartlarında';
  if (/burak\s*kut|qnb\s*kredi/i.test(t)) return 'QNB Kredi Kartı - Dünya Kadar ParaPuan (Burak Kut)';
  if (/kiraz\s*hesap/i.test(t)) return 'Kiraz Hesap %43 Hoş Geldin Faizi';
  if (/enpara/i.test(t)) return 'Tatiller Biter Ama Enpara\'nın Masrafsızlığı Ömür Boyu Sürer';
  if (/n\s*kolay.*trader|n\s*kolay/i.test(t)) return 'N Kolay Trader\'la Borsa İstanbul\'da %0 Komisyon';
  if (/topolino|yap[ıi]\s*kredi\s*step/i.test(t)) return 'Yapı Kredi Step\'ten Fiat Topolino Çekilişi';
  if (/emaa\s*blue/i.test(t)) return 'Emaa Blue Portföy Çoklu Varlık Katılım Fonu';
  if (/paytr/i.test(t)) return 'PayTR Sanal POS - Tek POS\'la Tüm Kartlara Taksit';
  if (/erken\s*bes/i.test(t)) return 'Erken BES - %100 Faizsiz +%20 Devlet Katkısı';
  if (/okuldan\s*ögren|100\s*ya/i.test(t)) return 'Koç Topluluğu 100 Yaşında - Okuldan Öğrendim Eğitim Hareketi';
  if (/excalibur.*g915/i.test(t)) return 'Excalibur G915 - Güçlü. Hızlı. İnce. (20,5 mm)';
  if (/excalibur.*g8|excalibur.*gab7|b[üu]y[üu]k\s*ekran/i.test(t)) return 'Excalibur G887 - Büyük Ekran Büyük Heyecan';
  if (/nirvana\s*s100.*intel/i.test(t)) return 'Nirvana S100 - Intel Core Ultra Yapay Zeka';
  if (/nirvana\s*s100/i.test(t)) return 'Casper Nirvana S100 AI - Peşin Fiyatına 6 Taksit';
  if (/pad\s*z10\s*pro/i.test(t)) return 'Casper PAD Z10 PRO - 14.2" OLED, 6 Taksit';
  if (/ilk\s*ad[iı]m|hayalinizdeki\s*eve/i.test(t)) return 'İlk Adım Ödeme Sistemi (%5 Peşinat, 120 Ay Vade, Son Gün 31 Aralık)';
  if (/k[iı][sş]\s*festivali|i[sş][iı]l\s*i[sş][iı]l|jsil\s*isil/i.test(t)) return 'Işıl Işıl İstanbul Kış Festivali (11 Aralık – 10 Ocak)';
  if (/folkart/i.test(t)) return 'Folkart Mona Mavişehir - İzmir\'de Hayat Terasa Açılıyor';
  if (/oliville|wyndham/i.test(t)) return 'Oliville Wyndham - Golden Visa, 12 Ay Vade';
  if (/albert\s*genau|alberigenau/i.test(t)) return 'Balkonu Odaya Dönüştürür - Ödüllü Cam Balkon';
  if (/anahtar\s*kelime\s*sinp|sinpa[sş]/i.test(t)) return 'İster Ev İster Araba - Anahtar Kelime Sinpaş YTS (Oktay Kaynarca)';
  if (/3\.000\.000/i.test(t)) return '3.000.000 TL\'lik Araba Ayda 30.000 TL Peşinatsız';
  if (/arac[iı]na\s*giden\s*plan|evine\s*giden.*plan/i.test(t)) return 'Evine / Aracına Giden Plan Hazır - 7. Ayda Teslim';
  if (/7\.\s*ayda\s*teslim/i.test(t)) return 'Doğru Plan ile 7. Ayda Teslim';
  if (/tk\s*asistan/i.test(t)) return 'TK Asistan - Seyahatin Her Adımında Yanında';
  if (/official\s*store/i.test(t)) return 'Turkish Airlines Official Store';
  if (/1000\s*megabit|superfiber|ilk\s*2\s*ay\s*ücretsiz/i.test(t)) return 'Superonline Fiber - İlk 2 Ay Ücretsiz (950 TL/Ay)';
  if (/playstore|operat[öo]r.*mobil\s*[öo]deme/i.test(t)) return 'Playstore.com - Tüm Operatörlerden Mobil Ödeme, 12 Taksit';
  if (/en\s*prestijli\s*numarasi\s*444/i.test(t)) return 'Türkiye\'nin En Prestijli Numarası 444 - Bu İşte Beraberiz';
  if (/bu\s*fiyatlara\s*u[çc]ars[iı]n/i.test(t)) return 'AJet Mobil - Bu Fiyatlara Uçarsın!';
  if (/ets'des|bu\s*yaz\s*da\s*ets|erken\s*al.*az\s*öde/i.test(t)) return 'Bu Yaz da ETS\'desin - %45\'e Varan Erken Rezervasyon';
  if (/e-class/i.test(t)) return 'Mercedes-Benz E-Class - Yenilikçi Teknoloji, Rafine Konfor';
  if (/porsche/i.test(t)) return 'Her Koşulda Üstün Porsche Performansı';
  if (/volvo\s*es90/i.test(t)) return 'Tamamen Elektrikli Volvo ES90';
  if (/audi\s*a3/i.test(t)) return 'Değişimin Kapısını Aç - Yeni Audi A3';
  if (/t-roc/i.test(t)) return 'Yeni Volkswagen T-Roc Style - Çok Özel Fiyatlarla';
  if (/jeep.*compass/i.test(t)) return 'Jeep Compass - Orijinal Jeep';
  if (/alpine\s*a290/i.test(t)) return '%100 Elektrikli Alpine A290 - 220 HP, 0-100 km/s 6,4 sn';
  if (/2plan|suv\s*aracini/i.test(t)) return 'SUV Aracını Anında Sat - Hemen Ön Teklif Al';
  if (/carvak/i.test(t)) return 'Carvak İkinci El Araç Fırsatları';
  if (/petlas/i.test(t)) return 'Sen Güçlü Dur Diye Biz Durmadan Çalışıyoruz';
  if (/castrol/i.test(t)) return 'Castrol MAGNATEC - Ford\'un Bi Bildiği Var';
  if (/opet/i.test(t)) return 'Herkesin Keyfine Göre Kahvesi Opet\'te';
  if (/wings.*100\.000/i.test(t)) return 'Wings - 100.000\'e Varan Mil Puan Ayrıcalığı';
  if (/birikimin\s*i[çc]in\s*net/i.test(t)) return 'Avantajlı Hesap - Birikimin İçin Net Kazanç';
  if (/günlük\s*hayat\s*hesap/i.test(t)) return 'Günlük Hayat Hesap - Bugün Hayat\'tan Ne Kazandın?';
  if (/trendyol/i.test(t)) return 'Türk Futbolunun En Büyük Destekçisi Trendyol Süper Lig';
  if (/ki[gğ][iı]l[iı]/i.test(t)) return 'Yeni Yıl Fırsatları %50 İndirim';
  if (/vogel/i.test(t)) return 'Vogel Yeni Kış Koleksiyonu';
  if (/north\s*sails|nobth\s*sails/i.test(t)) return 'Aralık Fırsatları Net %60 İndirim';
  if (/zen'siz/i.test(t)) return 'Yeni Yıl Zen\'siz Olmaz - Seçili Pırlantalarda %50 İndirim';
  if (/bambi|bombl\s*yatak/i.test(t)) return 'Bambi\'de Yılın Son Fırsatları';
  if (/magnimore/i.test(t)) return 'Ecem Erkek & Seda Bakan\'ın Magnezyum Tercihi - Magnimore Plus';
  if (/miele/i.test(t)) return 'Miele Dünyasını Keşfedin (%25–%30 İndirim)';
  if (/iphone\s*degis\s*tokus/i.test(t)) return 'iPhone Değiş Tokuş - Eski Cihaz Bedeline Ek 6.000 TL İndirim';
  if (/schönbrunn/i.test(t)) return 'Schönbrunn Saray Orkestrası (13 Mayıs 2027)';
  if (/michel\s*cami/i.test(t)) return 'Michel Camilo & Tomatito Konseri';
  if (/do[gğ]a.*bursluluk/i.test(t)) return 'Türkiye\'nin Doğa\'sında Bursluluk Sınavı (9–10 Ocak 2027)';
  if (/u[gğ]ur.*bursluluk/i.test(t)) return 'Uğur Bursluluk Sınavı (9–10 Ocak 2027)';
  if (/terakki/i.test(t)) return 'Öğrenci Kabul Sınavı - Tek Terakki İki Yerleşke';
  if (/düzey\s*belirleme/i.test(t)) return 'Düzey Belirleme Sınavı (9 Ocak 2027)';
  if (/h[iı]zl[iı]\s*[çc]i[çc]ek|hizh\s*cicek/i.test(t)) return 'Hediyeni Unuttun Mu? 30 Dakikada Kapında';
  if (/kalbimde|kolbimde/i.test(t)) return '27 Aralık Aktüel Ürünler - Kalbimde Benim';
  if (/stablex/i.test(t)) return 'Kripto Para Piyasasında Hafta Sonu Altın Alabilirsin';
  if (/1\s*milyar/i.test(t)) return 'Yılbaşı Büyük İkramiye 1 Milyar TL';
  if (/t[üu]rk\s*alt[iı]n|tork\s*altin/i.test(t)) return 'Biz Türkiye İçin Varız (turkaltinisletmeleri.com)';
  if (/lilly|answers\s*for\s*patients/i.test(t)) return 'We\'ll Never Stop Looking for Answers for Patients';
  if (/t[üu]rkiye'ye\s*de[gğ]er/i.test(t)) return 'İnsana, Üretime ve Geleceğe Verilen Değer';
  if (/vinov/i.test(t)) return 'VakıfBank Vinov İş Yeri Mobil - Tahsilatlar Artık Cebinizde';
  if (/metal\s*kredi\s*kart|reserve/i.test(t)) return 'VakıfBank Metal Kredi Kartları - Her Anınızı Özel Yaşayın';
  if (/sermaye\s*piyasalar/i.test(t)) return 'Finansal Altyapı Hizmetleri Kurumsal';
  if (/ak[iı]ll[iı]\s*fatura/i.test(t)) return 'Akıllı Fatura - Ücretsiz (Video Pre-roll)';
  if (/daha\s*17|dahaizoyun|dahatzoyun/i.test(t)) return 'Daha 17 Oyunu Yayında';
  if (/swarovski/i.test(t)) return 'Swarovski Video Pre-roll (15 sn)';
  if (/fiat\s*topolino/i.test(t)) return 'Yapı Kredi Step\'ten Fiat Topolino Çekilişi!';

  // Smart fallback: extract clean, meaningful campaign headline directly from creative OCR
  if (ocrText) {
    const brandNorm = String(brand || '').toLowerCase().replace(/[^a-zçğıöşü0-9]+/gi, '');
    const parts = String(ocrText)
      .split(/\s*\|\s*/)
      .map(s => s.replace(/\s+/g, ' ').trim())
      .filter(s => {
        if (s.length < 4 || s.length > 90) return false;
        if (/^(reklam|advertising|hemen\s*ke[sş]fet|hemen\s*ba[sş]vur|hemen\s*indir|hemen\s*al|detayl[iı]\s*bilgi|sat[iı]n\s*al|t[iı]kla|incele|ke[sş]fet|fiyat\s*al[iı]n|daha\s*fazla\s*bilgi)$/i.test(s)) return false;
        if (/^[a-z0-9.-]+\.(com|com\.tr|net|org|k12\.tr)$/i.test(s)) return false;
        if (/ki[sş]isel\s*verilerin|aydinlatma\s*metni|çerez|cerez|kvkk|kanunu\s*uyarinca|gizlilik\s*ilkeleri|kullanim\s*sartlari|kisise[l]?lestirilmis\s*reklam/i.test(s)) return false;
        const clean = s.toLowerCase().replace(/[^a-zçğıöşü0-9]+/gi, '');
        if (clean.length < 3 || clean === brandNorm) return false;
        // Skip pure numeric/symbol OCR noise
        if (!/[a-zçğıöşü]{3,}/i.test(s)) return false;
        return true;
      });
    if (parts.length > 0) {
      let headline = parts[0];
      if (parts.length > 1 && (headline.length + parts[1].length) < 68) {
        headline += ' - ' + parts[1];
      }
      if (headline.length > 78) headline = headline.slice(0, 75).trim() + '…';
      return headline;
    }
  }
  return 'Marka Kampanyası';
}

const UI_OVERLAP_REGEX = /gündem\s*\|\s*politika|daha\s*sonra\s*\|\s*izin|engelle\s*\|\s*izin|kabul\s*et|çerez|cerez|anasayfa\s*›|euro\s*\|\s*55/i;
const DUAL_BRAND_CHECK = [
  /turkcell|superonline|superfiber/i,
  /vak[iı]fbank|türkiye'ye\s*de[gğ]er|\bvinov\b/i,
  /emlak\s*konut|ilk\s*ad[iı]m/i,
  /casper|excalibur|nirvana\s*s100/i,
  /garanti\s*bbv|paracard/i,
  /kuveyt|kuueyt/i,
  /\bqnb\b|qnbcard|anbcard/i,
  /halkbank|paraf\s*premium/i,
  /eminevim/i,
  /fuzul/i,
  /turkish\s*airlines|tk\s*asistan/i,
  /etstur|ets'des/i,
  /i[sş]cep|isbank\.com/i,
  /vak[iı]f\s*kat[iı]l/i,
  /hayat\s*finans/i,
  /akbank|wings/i
];

function isCorruptedCreative(ocrText, dimsStr) {
  if (ocrText && UI_OVERLAP_REGEX.test(ocrText)) return 'UI_OVERLAP';
  if (ocrText) {
    let brandHits = 0;
    for (const rx of DUAL_BRAND_CHECK) {
      if (rx.test(ocrText)) brandHits++;
    }
    if (brandHits >= 2) return 'DUAL_BRAND_OVERLAP';
  }
  const m = String(dimsStr || '').match(/^(\d+)x(\d+)/);
  if (m) {
    const w = parseInt(m[1], 10), h = parseInt(m[2], 10);
    if (h > 1050 || (w > 1350 && h > 400)) return 'WEIRD_WRAPPER_SIZE';
  }
  return null;
}

function extractBrandFromVast(vastAds) {
  if (!Array.isArray(vastAds) || vastAds.length === 0) return null;
  for (const v of vastAds) {
    const raw = `${v.advertiser || ''} ${v.adTitle || ''} ${v.clickThrough || ''}`;
    for (const rule of BRAND_RULES) {
      if (rule.regex.test(raw)) return { brand: rule.brand, sector: rule.sector, duration: v.duration || '' };
    }
    if (v.advertiser && !/google|doubleclick|adsense/i.test(v.advertiser)) {
      return { brand: v.advertiser, sector: 'Diğer', duration: v.duration || '' };
    }
  }
  return null;
}

const allRows = [];
const siteSummaries = [];
const seenRowKeys = new Set();

function addRow(r) {
  const key = `${r.site}|${r.format}|${r.platform}|${r.brand}|${r.campaign}`.toLowerCase();
  if (seenRowKeys.has(key)) return;
  seenRowKeys.add(key);
  allRows.push(r);
}

const AD_TECH_DOMAINS_RE = /doubleclick|googlesyndication|googleadservices|google\.com|adservice|gemius|criteo|taboola|outbrain|mgid|yandex|teads|primis|adform|adnxs|rubicon|pubmatic|openx|casalemedia|smartadserver|tmd\.com|turkuvaz|ilan\.gov\.tr|tmgrup|dengage|onesignal|facebook|instagram|twitter|x\.com|youtube\.com|youtu\.be|tiktok|whatsapp|t\.me/i;

const HOUSE_AD_RE = /habertürk app|ntv radyo|ntv belgesel|tv100 canlı|haberler\.com.*medya akademi|e-gazete|sabah\.com\.tr|hürriyet e-gazete|milliyet e-gazete|takvim e-gazete/i;

function extractFallbackBrand(ad, ocrText, publisherDomain) {
  const pubClean = String(publisherDomain || '').replace(/^www\./, '').toLowerCase();
  const candidates = [];
  if (ad.linkHint) {
    try {
      const h = new URL(ad.linkHint).hostname.replace(/^www\./, '').toLowerCase();
      if (h && (h === pubClean || h.endsWith('.' + pubClean))) {
        return { brand: pubClean.split('.')[0].toUpperCase() + ' (Öz Tanıtım)', sector: 'Medya / Öz Tanıtım', isHouse: true };
      }
      if (h && !AD_TECH_DOMAINS_RE.test(h)) candidates.push(h);
    } catch {}
  }
  const domMatches = String(ocrText || '').match(/\b([a-z0-9-]{3,}\.(?:com\.tr|com|net\.tr|org\.tr|k12\.tr|edu\.tr|gov\.tr))\b/gi) || [];
  for (const dm of domMatches) {
    const h = dm.toLowerCase();
    if (h !== pubClean && !h.includes(pubClean) && !AD_TECH_DOMAINS_RE.test(h)) candidates.push(h);
  }
  if (candidates.length > 0) {
    const dom = candidates[0];
    const base = dom.split('.')[0];
    if (base.length >= 3 && !pubClean.includes(base)) {
      const pretty = base.length <= 4 ? base.toUpperCase() : base.charAt(0).toUpperCase() + base.slice(1);
      return { brand: pretty, sector: 'Diğer' };
    }
  }
  // Zero-drop fallback: if it has a valid creative or OCR text, extract first clean headline token
  const parts = String(ocrText || '').split('|').map((s) => s.trim()).filter((s) => s.length >= 3 && !/^(reklam|kapat|x|i|sponsorlu|ilan|keşfet|detaylı bilgi|hemen incele|tıkla)$/i.test(s));
  if (parts.length > 0) {
    const first = parts[0].replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ0-9\s.&-]/g, '').trim().slice(0, 32);
    if (first.length >= 3) return { brand: first, sector: 'Diğer' };
  }
  if (ad.creativeRelPath) {
    return { brand: 'Görsel Kreatif', sector: 'Diğer' };
  }
  return null;
}

for (const sObj of sitesOrder) {
  const domainSlug = new URL(sObj.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
  const jsonPath = path.join(activeReportsRoot, domainSlug, 'deep_scan.json');
  let scanTime = '-';
  let filteredGoogle = 0;

  if (fs.existsSync(jsonPath)) {
    const d = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    filteredGoogle = d.filteredGoogleCount || 0;
    if (d.scannedTimeTR) scanTime = d.scannedTimeTR;
    else if (d.scannedAt) scanTime = new Date(d.scannedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

    for (const ad of (d.ads || [])) {
      const rel = ad.creativeRelPath || '';
      const ocrText = rel ? (ocrMap[rel] || '') : '';
      if (ocrText && NOISE_REGEX.test(ocrText)) continue;

      let matchedBrand = null;
      let matchedSector = 'Diğer';
      let vastDuration = '';

      if (ad.format === 'Video Pre-roll') {
        const vb = extractBrandFromVast(ad.vastAds);
        if (vb) { matchedBrand = vb.brand; matchedSector = vb.sector; vastDuration = vb.duration; }
      }
      if (!matchedBrand && (ocrText || ad.linkHint)) {
        const combined = `${ocrText} ${ad.linkHint || ''}`;
        for (const rule of BRAND_RULES) {
          if (rule.regex.test(combined)) { matchedBrand = rule.brand; matchedSector = rule.sector; break; }
        }
      }
      let isHouse = Boolean(HOUSE_AD_RE.test(ocrText));
      if (!matchedBrand) {
        const fb = extractFallbackBrand(ad, ocrText, domainSlug);
        if (fb) {
          matchedBrand = fb.brand;
          matchedSector = fb.sector;
          if (fb.isHouse) isHouse = true;
        }
      }
      if (!matchedBrand) continue;

      const corr = isCorruptedCreative(ocrText, ad.dimensions);
      if (corr === 'WEIRD_WRAPPER_SIZE') continue;

      let adSource = ad.adSource || 'Direct Sold';
      let adNetwork = ad.adNetwork || ad.source || 'GAM Direct';
      if (isHouse) {
        adSource = 'House Ad (Öz Tanıtım)';
        adNetwork = 'Yayıncı Öz Tanıtım';
      }

      const campaign = extractCampaign(matchedBrand, ocrText, vastDuration ? `(${vastDuration})` : '');
      addRow({
        site: sObj.name,
        domain: domainSlug,
        scanTime,
        format: ad.format,
        platform: ad.platform,
        adSource,
        adNetwork,
        verifiedDirect: Boolean(ad.verifiedDirect),
        dimensions: vastDuration ? `${ad.dimensions} (${vastDuration})` : ad.dimensions,
        brand: matchedBrand,
        sector: matchedSector,
        campaign,
        creativeRelPath: rel || null
      });
    }
  }
  siteSummaries.push({ site: sObj.name, domain: domainSlug, url: sObj.url, own: Boolean(sObj.own), scanTime, filteredGoogle });
}

// Verified direct/pre-roll items from 2026-12-25 only
const verifiedToday = dateSlug === '2026-12-25' ? [
  { site: 'Habertürk', domain: 'haberturk.com', scanTime: '11:49', format: 'Video Pre-roll', platform: 'Desktop – Video', dimensions: '640x480 (25 sn)', brand: 'Albayrak Tasarruf Finansman', sector: 'Tasarruf Finansman', campaign: 'Birgül & Erdem Şanlı Tasarruf Finansman Reklam Filmi', creativeRelPath: 'reports/haberturk.com/preroll/video2_frame_3.png' },
  { site: 'Habertürk', domain: 'haberturk.com', scanTime: '11:34', format: 'Pop-up / Interstitial', platform: 'Desktop – Haber Detay', dimensions: '800x600', brand: 'Fuzul Ev', sector: 'Tasarruf Finansman', campaign: 'Şimdi Dilediğiniz Fırsatla Kendi Aracınızla Yola Çıkmanın Vakti!', creativeRelPath: 'reports/haberturk.com/desktop_haber_detay_video_play.png' },
  { site: 'Habertürk', domain: 'haberturk.com', scanTime: '11:34', format: 'Menü Sponsorluğu', platform: 'Desktop – Anasayfa', dimensions: 'Özel (Header)', brand: 'Etstur', sector: 'Turizm & Havacılık', campaign: 'etstur Gastro Menü Sponsorluğu', creativeRelPath: 'reports/haberturk.com/desktop_anasayfa_top.png' },
  { site: 'Habertürk', domain: 'haberturk.com', scanTime: '11:34', format: 'Mobil Banner', platform: 'Mobil – Anasayfa', dimensions: '320x100', brand: 'Garanti BBVA', sector: 'Bankacılık & Finans', campaign: 'Paracard Bonus Sanal\'la', creativeRelPath: 'reports/haberturk.com/mobil_anasayfa_top.png' },
  { site: 'Haber Global', domain: 'haberglobal.com', scanTime: '11:49', format: 'Video Pre-roll', platform: 'Desktop – Video', dimensions: 'Video (21 sn, VAST)', brand: 'Eminevim', sector: 'Tasarruf Finansman', campaign: 'Ev Almanın En Kolay Yolu (eminevim.com)', creativeRelPath: 'reports/haberglobal.com/creatives/desktop_anasayfa_03_kare_banner_mpu_300x250.png' },
  { site: 'Haber Global', domain: 'haberglobal.com', scanTime: '11:40', format: 'Mobil Video Masthead', platform: 'Mobil – Anasayfa', dimensions: '320x100', brand: 'Binance', sector: 'Kripto & Fintech', campaign: 'Scammers are getting smarter / 310M+', creativeRelPath: 'reports/haberglobal.com/creatives/mobil_anasayfa_01_masthead_390x121.png' }
] : [];
for (const v of verifiedToday) {
  if (!v.creativeRelPath || fs.existsSync(path.resolve(v.creativeRelPath))) addRow(v);
}

// Pixel-level Google / DAA AdChoices ((i) [:] / (i) [x] AND blue triangle ▷) detector
async function hasGoogleAdChoices(imgPath) {
  try {
    const img = sharp(imgPath);
    const meta = await img.metadata();
    if (!meta.width || !meta.height || meta.width < 100 || meta.height < 50) return false;

    // 1. Check extreme top-right 24x20 for semi-transparent DAA AdChoices blue triangle ▷
    const tw = Math.min(24, meta.width), th = Math.min(20, meta.height);
    const { data: tData } = await img.clone().extract({ left: meta.width - tw, top: 0, width: tw, height: th }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let teal = 0;
    for (let i = 0; i < tData.length; i += 4) {
      const r = tData[i], g = tData[i + 1], b = tData[i + 2];
      if (r < 75 && g > 145 && g < 220 && b > 175 && b < 245 && (b - r) > 110) teal++;
    }
    if (teal >= 14 && teal <= 130) return true;

    // 2. Check top-right strip (wider on padded mastheads like 1010x250 wrapping centered 728px Google Responsive Display Ads)
    const cw = Math.min(Math.max(160, Math.round(meta.width * 0.22)), meta.width);
    const ch = Math.min(130, meta.height);
    const { data } = await img.extract({ left: meta.width - cw, top: 0, width: cw, height: ch }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let wy = 0; wy <= ch - 16; wy += 2) {
      for (let wx = 0; wx <= cw - 20; wx += 2) {
        let cyan = 0, white = 0;
        for (let y = wy; y < wy + 16; y++) {
          for (let x = wx; x < wx + 20; x++) {
            const i = (y * cw + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            if (r < 95 && g > 130 && g < 225 && b > 165 && b < 252 && (b - r) > 80) cyan++;
            else if (r > 225 && g > 225 && b > 225) white++;
          }
        }
        if (cyan >= 14 && cyan <= 95 && white >= 110) return true;
      }
    }
    // 3. Check extreme top-right 38x20 for grayscale Criteo/AdX [i] [x] on pure white/light-gray corner
    const gw = Math.min(38, meta.width), gh = Math.min(20, meta.height);
    const { data: gData } = await img.clone().extract({ left: meta.width - gw, top: 0, width: gw, height: gh }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let gWhite = 0, gLeftDark = 0, gRightDark = 0;
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = (y * gw + x) * 4;
        const r = gData[i], g = gData[i + 1], b = gData[i + 2];
        const neutral = Math.abs(r - g) < 16 && Math.abs(g - b) < 16;
        if (neutral && r > 225) gWhite++;
        else if (neutral && r < 145) {
          if (x < gw / 2) gLeftDark++;
          else gRightDark++;
        }
      }
    }
    if (gWhite >= 440 && gLeftDark >= 16 && gLeftDark <= 90 && gRightDark >= 12 && gRightDark <= 80) return true;

    return false;
  } catch {
    return false;
  }
}

const NON_PREMIUM_BRAND_RE = /^(ignore_this_destination\.com|jlcpcb\.com|youtube\.com|contabo\.com|globalbasecombat|occasion|getyourguide|mington|mignton|hafta|halta|afad)$/i;
const CRITEO_FEED_RE = /(?:TL\s*\d{3,}|€\s*\d{2,}\.\d{3}).*%\d{2}|%\d{2}.*(?:TL\s*\d{3,}|€\s*\d{2,}\.\d{3})|pasabahce\.com'a\s*özel.*kapat\s*x/i;

// Zero-drop tagging: re-tag AdChoices / Criteo / GDN instead of deleting, and convert all creatives to WebP
const imgMap = new Map();
const sourceStats = {};
let seq = 0;
const cleanRows = [];

for (const r of allRows) {
  const rOcr = r.creativeRelPath ? (ocrMap[r.creativeRelPath] || '') : '';
  if (!r.adSource) r.adSource = 'Direct Sold';
  if (!r.adNetwork) r.adNetwork = 'GAM Direct';

  if (NON_PREMIUM_BRAND_RE.test(r.brand || '') || CRITEO_FEED_RE.test(rOcr)) {
    if (r.adSource === 'Direct Sold') {
      r.adSource = '3. Parti Ağ';
      r.adNetwork = 'Criteo / GDN';
    }
  }
  if (r.creativeRelPath) {
    const srcAbs = path.resolve(r.creativeRelPath);
    if (fs.existsSync(srcAbs)) {
      if (r.adSource === 'Direct Sold' && !r.verifiedDirect && await hasGoogleAdChoices(srcAbs)) {
        r.adSource = 'Programmatic Direct / DV360';
        r.adNetwork = 'DV360 / Google AdChoices';
      }
      if (!imgMap.has(r.creativeRelPath)) {
        const base = path.basename(srcAbs, path.extname(srcAbs));
        ++seq;
        const fname = `${r.domain}_${base}.webp`;
        const destAbs = path.join(IMG_OUT_ABS, fname);
        try {
          if (!fs.existsSync(destAbs)) {
            await sharp(srcAbs).webp({ quality: 78 }).toFile(destAbs);
          }
          imgMap.set(r.creativeRelPath, `/arsiv/${dateSlug}/gorseller/${fname}`);
        } catch {
          const fallbackName = `${r.domain}_${path.basename(srcAbs)}`;
          fs.copyFileSync(srcAbs, path.join(IMG_OUT_ABS, fallbackName));
          imgMap.set(r.creativeRelPath, `/arsiv/${dateSlug}/gorseller/${fallbackName}`);
        }
      }
      r.imgSrc = imgMap.get(r.creativeRelPath);
    }
  }
  sourceStats[r.adSource] = (sourceStats[r.adSource] || 0) + 1;
  cleanRows.push(r);
}
console.log('Reklam Kaynağı Dağılımı (Sıfır Eleme):', sourceStats);
allRows.length = 0;
allRows.push(...cleanRows);

// Discover all available archive dates in public/arsiv/
const arsivRoot = path.join(PUBLIC_DIR, 'arsiv');
const availableDates = fs.readdirSync(arsivRoot)
  .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && fs.statSync(path.join(arsivRoot, d)).isDirectory())
  .sort()
  .reverse();

const scanTimes = siteSummaries.map((s) => s.scanTime).filter((t) => /^\d{2}:\d{2}$/.test(t)).sort();
const timeRange = scanTimes.length ? `${scanTimes[0]} – ${scanTimes[scanTimes.length - 1]} (TSİ)` : now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

function buildHtml(isArchivePage) {
  // When opened via file:// locally OR served from Cloudflare Pages, use relative paths cleanly
  const prefix = isArchivePage ? '' : `arsiv/${dateSlug}/`;
  const rowsForPage = allRows.map((r) => ({
    ...r,
    imgSrc: r.imgSrc ? `${prefix}gorseller/${path.basename(r.imgSrc)}` : null
  }));

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Dijital Premium Reklamverenler Raporu - ${reportDateTR}</title>
  <script src="https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js" onerror="this.onerror=null;this.src='https://unpkg.com/exceljs@4.4.0/dist/exceljs.min.js'"></script>
  <style>
    :root {
      --bg: #f4f6fb;
      --surface: #ffffff;
      --surface-soft: #f7f9fd;
      --border: #dfe6f2;
      --border-strong: #c5d2e8;
      --text: #1f2d47;
      --text-secondary: #445573;
      --muted: #6f7f99;
      --ink: #2b3f66;
      --ink-hover: #223354;
      --ink-soft: #eaf0fa;
      --accent: #c94a58;
      --accent-hover: #b53d4b;
      --accent-soft: #fdf2f3;
      --accent-border: #f0c9ce;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      font-size: 13.5px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    /* Clean Editorial Top Header - Soft Pastel Navy / Crimson / White */
    .top-header {
      background: var(--surface);
      border-top: 3px solid var(--accent);
      border-bottom: 1px solid var(--border);
      padding: 16px 28px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .top-header h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.3px;
      color: var(--text);
    }
    .meta-pills { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 4px; font-size: 12px; color: var(--muted); }
    .meta-pill { display: inline-flex; align-items: center; gap: 5px; }
    .meta-pill strong { color: var(--text-secondary); font-weight: 600; }
    .header-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .archive-select {
      padding: 7px 10px;
      border-radius: 6px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
    }
    .action-btn {
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      padding: 7px 12px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      background: var(--surface);
      color: var(--text);
      transition: background .12s, border-color .12s;
    }
    .action-btn:hover { background: var(--ink-soft); border-color: var(--ink); }
    .btn-csv { background: var(--ink); color: #fff; border-color: var(--ink); }
    .btn-csv:hover { background: var(--ink-hover); border-color: var(--ink-hover); }

    /* Minimal Sticky Navigation */
    .nav-wrapper {
      position: sticky;
      top: 0;
      z-index: 100;
      background: rgba(255,255,255,0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 10px 20px 12px;
    }
    .nav-inner { max-width: 1480px; margin: 0 auto; }
    .own-sites-row {
      display: flex;
      justify-content: center;
      gap: 10px;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }
    .own-site-btn {
      position: relative;
      min-width: 136px;
      padding: 8px 16px 7px;
      border-radius: 8px;
      border: 1.5px solid var(--accent-border);
      background: var(--accent-soft);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: all .14s;
    }
    .own-site-btn:hover { border-color: var(--accent); background: #fbe8ea; }
    .own-site-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); box-shadow: 0 3px 10px rgba(201,74,88,.22); }
    .own-site-btn .site-favicon { width: 20px; height: 20px; }
    .own-site-btn .own-cnt {
      position: absolute;
      top: 4px;
      right: 6px;
      font-size: 10px;
      font-weight: 700;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }
    .own-site-btn.active .own-cnt { color: #fde2e5; }
    .summary-tab-row { display: flex; justify-content: center; margin-top: 10px; }
    .summary-tab-btn {
      width: 100%;
      max-width: 300px;
      padding: 10px 24px;
      border-radius: 9px;
      border: 1.5px solid var(--ink);
      background: var(--surface-soft);
      color: var(--ink);
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: .2px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 2px 6px rgba(43,63,102,.08);
      transition: all .14s;
    }
    .summary-tab-btn:hover { background: var(--ink-soft); transform: translateY(-1px); }
    .summary-tab-btn.active {
      background: var(--accent);
      color: #fff;
      border-color: var(--accent);
      box-shadow: 0 4px 12px rgba(201,74,88,.24);
    }

    /* Mobile-only compact sticky bar & drawer */
    .mobile-nav-bar { display: none; }
    .mobile-drawer-backdrop { display: none; }
    .mob-site-acc { display: none; }

    @media (max-width: 768px) {
      .top-header { padding: 12px 14px; gap: 8px; }
      .top-header h1 { font-size: 15.5px; }
      .meta-pills { margin-top: 2px; font-size: 11.5px; }
      .header-actions { width: 100%; display: grid; grid-template-columns: 1fr auto; gap: 6px; }
      .btn-print { display: none; }
      .nav-wrapper { padding: 8px 12px; }
      .desktop-nav-inner { display: none; }
      .mobile-nav-bar {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .mob-bar-btn {
        padding: 9px 10px;
        border-radius: 7px;
        border: 1.5px solid #cbd5e1;
        background: #fff;
        color: var(--text);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .mob-bar-btn.primary-active { background: var(--ink); color: #fff; border-color: var(--ink); }
      .mobile-drawer-backdrop.open {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(15,23,42,.55);
        z-index: 300;
      }
      .mobile-drawer {
        position: fixed;
        left: 0; right: 0; bottom: 0;
        max-height: 82vh;
        background: #fff;
        border-radius: 16px 16px 0 0;
        padding: 14px 14px 24px;
        overflow-y: auto;
        z-index: 301;
        box-shadow: 0 -10px 30px rgba(0,0,0,.2);
      }
      .mobile-drawer-head {
        display: flex; align-items: center; justify-content: space-between;
        padding-bottom: 10px; margin-bottom: 10px; border-bottom: 1px solid var(--border);
        font-weight: 700; font-size: 14px;
      }
      .mobile-drawer-close { border: 1px solid var(--border); background: #f8fafc; border-radius: 6px; width: 30px; height: 30px; font-size: 18px; cursor: pointer; }
      .mobile-drawer .own-sites-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }
      .mobile-drawer .own-site-btn { min-width: 0; width: 100%; }
      .mobile-drawer .sites-grid-nav { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
      .mobile-drawer .site-tab-btn { padding: 9px 4px 7px; }
      .main-container { padding: 0 12px; margin: 14px auto 40px; }
      .kpi-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 14px; }
      .kpi-card { padding: 11px 12px; }
      .kpi-card:first-child { grid-column: span 2; }
      .kpi-val { font-size: 20px; }
      .summary-subnav {
        display: flex !important;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        gap: 6px;
        padding-bottom: 4px;
        margin-bottom: 14px;
      }
      .subnav-btn { flex: 0 0 auto; padding: 8px 12px; font-size: 12px; white-space: nowrap; }
      .section-card { padding: 14px 14px; }
      .filter-row { grid-template-columns: 1fr; gap: 6px; }
      .creative-feed { justify-content: center; gap: 12px; }
      .creative-card { width: 100% !important; max-width: 100% !important; }
      .creative-img-wrap { display: flex; justify-content: center; background: #fafafa; padding: 6px; }
      .lightbox-inner { min-width: 0; width: 94vw; padding: 14px; }
      .match-chip { padding: 7px 10px; }

      /* Mobile-only simplified tables & site accordion */
      .desk-site-tbl { display: none; }
      .mob-site-acc {
        display: block;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--surface-soft);
        overflow: hidden;
      }
      .mob-site-acc summary {
        list-style: none;
        padding: 10px 12px;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--ink);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .mob-site-acc summary::-webkit-details-marker { display: none; }
      .mob-site-acc summary::after {
        content: '▾';
        font-size: 13px;
        color: var(--muted);
        transition: transform .15s;
      }
      .mob-site-acc[open] summary::after { transform: rotate(180deg); }
      .mob-site-acc .tbl-wrap { background: #fff; border-top: 1px solid var(--border); }
      .tbl-site-mob td { padding: 8px 10px; font-size: 12px; }
      .tbl-site-mob td:first-child { white-space: nowrap; }

      /* Yönetici Özeti -> En Çok Görünen Markalar (sadece Marka Adı + Yayınlandığı Siteler, sıfır yatay scroll) */
      .tbl-brands { table-layout: fixed; width: 100%; }
      .tbl-brands th:nth-child(1), .tbl-brands td:nth-child(1),
      .tbl-brands th:nth-child(3), .tbl-brands td:nth-child(3),
      .tbl-brands th:nth-child(4), .tbl-brands td:nth-child(4),
      .tbl-brands th:nth-child(6), .tbl-brands td:nth-child(6) { display: none; }
      .tbl-brands th, .tbl-brands td { padding: 9px 7px; white-space: normal; word-break: break-word; vertical-align: top; }
      .tbl-brands th:nth-child(2), .tbl-brands td:nth-child(2) { width: 42%; font-size: 12.5px; line-height: 1.35; }
      .tbl-brands th:nth-child(5), .tbl-brands td:nth-child(5) { width: 58%; font-size: 11.5px; line-height: 1.45; color: var(--text-secondary); }

      /* Yönetici Özeti -> Sektör Dağılımı (sadece Sektör + Toplam Yerleşim) */
      .tbl-sectors { table-layout: fixed; width: 100%; }
      .tbl-sectors th:nth-child(2), .tbl-sectors td:nth-child(2),
      .tbl-sectors th:nth-child(4), .tbl-sectors td:nth-child(4) { display: none; }
      .tbl-sectors th, .tbl-sectors td { padding: 10px 8px; white-space: normal; }
      .tbl-sectors th:nth-child(1), .tbl-sectors td:nth-child(1) { width: 72%; }
      .tbl-sectors th:nth-child(3), .tbl-sectors td:nth-child(3) { width: 28%; text-align: right; font-size: 14px; color: var(--ink); }
    }

    .sites-grid-nav { display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); gap: 5px; }
    @media (max-width: 1320px) { .sites-grid-nav { grid-template-columns: repeat(7, minmax(0, 1fr)); } }
    @media (max-width: 720px) { .sites-grid-nav { grid-template-columns: repeat(4, minmax(0, 1fr)); } }

    .site-tab-btn {
      position: relative;
      padding: 7px 4px 6px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      text-align: center;
      transition: all .12s;
      overflow: hidden;
    }
    .site-tab-btn:hover { border-color: var(--border-strong); background: var(--ink-soft); color: var(--ink); }
    .site-tab-btn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    .site-favicon { width: 18px; height: 18px; border-radius: 3px; object-fit: contain; background: #fff; padding: 1px; }
    .site-favicon-lg { width: 22px; height: 22px; border-radius: 4px; vertical-align: middle; margin-right: 8px; object-fit: contain; background: #fff; border: 1px solid var(--border); padding: 2px; }
    .site-favicon-sm { width: 15px; height: 15px; border-radius: 3px; vertical-align: middle; margin-right: 6px; object-fit: contain; }
    .site-tab-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; line-height: 1.2; }
    .site-tab-count {
      position: absolute;
      top: 3px;
      right: 4px;
      font-size: 9.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .site-tab-btn.active .site-tab-count { color: #cbd5e1; }

    /* Main Content */
    .main-container { max-width: 1320px; margin: 20px auto 64px; padding: 0 20px; }
    .section-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 20px 22px;
      margin-bottom: 18px;
    }
    .section-title {
      margin: 0 0 14px;
      font-size: 15px;
      font-weight: 700;
      color: var(--text);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-bottom: 10px;
      border-bottom: 1px solid #f3f4f6;
    }

    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .kpi-card { background: var(--surface); border: 1px solid var(--border); border-top: 2.5px solid var(--ink); border-radius: 8px; padding: 14px 16px; }
    .kpi-card:nth-child(2) { border-top-color: var(--accent); }
    .kpi-label { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .4px; }
    .kpi-val { font-size: 24px; font-weight: 700; margin-top: 4px; color: var(--ink); font-variant-numeric: tabular-nums; }
    .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }

    .tbl-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
    th {
      background: var(--surface-soft);
      color: var(--ink);
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: .35px;
      padding: 9px 12px;
      border-bottom: 1px solid var(--border);
      text-align: left;
      white-space: nowrap;
    }
    td { padding: 9px 12px; border-bottom: 1px solid #edf1f8; vertical-align: middle; color: var(--text-secondary); }
    td b { color: var(--text); font-weight: 600; }
    tr:hover td { background: var(--surface-soft); }
    .clickable-row { cursor: pointer; }
    .center { text-align: center; }

    /* Restrained Editorial Tags (No rainbow pills) */
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      border: 1px solid var(--border);
      background: #f9fafb;
      color: var(--text-secondary);
    }
    .b-purple { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .b-amber { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .b-blue { background: #f8fafc; color: #1e293b; border-color: #cbd5e1; }
    .b-green { background: #f9fafb; color: #4b5563; border-color: #e5e7eb; }
    .b-gray { background: #f9fafb; color: #6b7280; border-color: #e5e7eb; }
    .dims { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--muted); }
    .bar-bg { background: #e5e7eb; border-radius: 2px; height: 6px; width: 120px; overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 8px; }
    .bar-fill { background: var(--ink); height: 100%; }

    .filter-row { display: grid; grid-template-columns: 1.5fr repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
    @media (max-width: 820px) { .filter-row { grid-template-columns: 1fr 1fr; } }
    .filter-row input, .filter-row select { width: 100%; padding: 7px 10px; border: 1px solid var(--border-strong); border-radius: 6px; font-size: 12.5px; background: var(--surface); color: var(--text); }

    /* Tangram / Natural-Size Side-by-Side Creative Gallery */
    .creative-feed {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: flex-start;
      gap: 14px;
    }
    .creative-card {
      width: fit-content;
      max-width: 100%;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      display: inline-flex;
      flex-direction: column;
    }
    .creative-card-head {
      padding: 8px 11px;
      border-bottom: 1px solid #f3f4f6;
      background: #fafafa;
      width: 100%;
      max-width: 100%;
    }
    .creative-head-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .creative-brand { font-size: 12.5px; font-weight: 700; color: var(--text); }
    .creative-meta { font-size: 10.5px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .creative-campaign {
      font-size: 11.5px;
      color: var(--text-secondary);
      margin-top: 2px;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    .creative-img-wrap {
      display: block;
      background: #fff;
      line-height: 0;
    }
    .creative-img-wrap img {
      max-width: 100%;
      height: auto;
      display: block;
      cursor: zoom-in;
    }

    .lightbox { display: none; position: fixed; inset: 0; background: rgba(15,23,42,.82); z-index: 1000; align-items: center; justify-content: center; padding: 24px; }
    .lightbox.open { display: flex; }
    .lightbox-inner { background: #fff; border-radius: 10px; padding: 20px 24px; max-width: 94vw; max-height: 94vh; width: auto; min-width: min(92vw, 560px); overflow: auto; text-align: center; position: relative; box-shadow: 0 24px 60px rgba(0,0,0,.35); }
    .lightbox-inner img { max-width: 100%; max-height: 62vh; border-radius: 4px; margin: 12px auto 0; display: block; border: 1px solid var(--border); }
    .lightbox-close { position: absolute; top: 12px; right: 14px; width: 32px; height: 32px; border-radius: 6px; border: 1px solid var(--border); background: #fff; font-size: 18px; cursor: pointer; }
    .lightbox-matches { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border); text-align: left; }
    .lightbox-matches-title { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .35px; color: var(--muted); margin-bottom: 8px; }
    .match-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .match-chip {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px; border-radius: 6px;
      border: 1px solid var(--border-strong); background: #f9fafb;
      font-size: 12px; font-weight: 600; color: var(--text);
      cursor: pointer; transition: all .12s;
    }
    .match-chip:hover { background: var(--ink); color: #fff; border-color: var(--ink); }
    .match-chip span.m-sub { font-weight: 400; font-size: 11px; opacity: .75; }
    .view-toggle { display: inline-flex; border: 1px solid var(--border-strong); border-radius: 6px; overflow: hidden; }
    .view-toggle button { border: none; background: #fff; padding: 5px 11px; font-size: 12px; font-weight: 600; color: var(--muted); cursor: pointer; }
    .view-toggle button.active { background: var(--ink); color: #fff; }
    .summary-subnav {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    @media (max-width: 960px) { .summary-subnav { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    .subnav-btn {
      padding: 12px 15px;
      border-radius: 9px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
      transition: all .14s;
    }
    .subnav-btn:hover { background: var(--ink-soft); border-color: var(--ink); color: var(--ink); }
    .subnav-btn.active {
      background: var(--ink);
      color: #fff;
      border-color: var(--ink);
      box-shadow: inset 0 -3px 0 var(--accent), 0 3px 10px rgba(43,63,102,.16);
    }
    .subnav-btn .sn-cnt { font-size: 11px; opacity: .75; font-variant-numeric: tabular-nums; }
    @media print { .nav-wrapper, .header-actions, .filter-row, .summary-subnav { display: none !important; } }
    .source-bar-wrap { max-width: 1460px; margin: 12px auto 0; padding: 0 20px; }
    .source-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px; box-shadow: 0 1px 3px rgba(15,23,42,.04); }
    .source-bar-label { font-size: 11.5px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; margin-right: 4px; }
    .src-pill { display: inline-flex; align-items: center; gap: 6px; border: 1.5px solid #d5deed; background: #f8fafd; color: #475569; border-radius: 99px; padding: 5px 11px; font-size: 12px; font-weight: 600; cursor: pointer; transition: .14s; }
    .src-pill:hover { border-color: #94a3b8; background: #fff; }
    .src-pill .src-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
    .src-pill .src-cnt { font-size: 11px; font-weight: 700; background: rgba(15,23,42,.07); padding: 1px 6px; border-radius: 99px; }
    .src-pill.active { background: #2b3f66; border-color: #2b3f66; color: #fff; }
    .src-pill.active .src-cnt { background: rgba(255,255,255,.22); color: #fff; }
    .src-quick-group { margin-left: auto; display: flex; gap: 6px; flex-wrap: wrap; }
    .src-quick-btn { border: 1px solid #cbd5e1; background: #fff; color: #2b3f66; border-radius: 8px; padding: 5px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; transition: .14s; }
    .src-quick-btn:hover { background: #eff6ff; border-color: #2b3f66; }
    @media (max-width: 768px) {
      .source-bar-wrap { padding: 0 10px; margin-top: 8px; }
      .source-bar { padding: 8px 10px; gap: 5px; }
      .src-pill { font-size: 11px; padding: 4px 8px; }
      .src-quick-group { margin-left: 0; width: 100%; }
    }
  </style>
</head>
<body>

<div class="top-header">
  <div>
    <h1>Dijital Premium Reklamverenler Raporu</h1>
    <div class="meta-pills">
      <span class="meta-pill"><strong>${reportDateTR}</strong> · ${timeRange}</span>
    </div>
  </div>
  <div class="header-actions">
    <select class="archive-select" onchange="if(this.value) location.href=this.value" title="Geçmiş Rapor Arşivi">
      ${availableDates.map((d) => `<option value="${isArchivePage ? `../${d}/` : `arsiv/${d}/`}" ${d === dateSlug ? 'selected' : ''}>Arşiv: ${d}</option>`).join('')}
    </select>
    <button class="action-btn btn-csv" onclick="exportExcel()">Excel (.xlsx) İndir</button>
    <button class="action-btn btn-print" onclick="window.print()">Yazdır / PDF</button>
  </div>
</div>

<div class="nav-wrapper">
  <div class="nav-inner desktop-nav-inner">
    <div class="own-sites-row" id="ownSitesNav"></div>
    <div class="sites-grid-nav" id="sitesNav"></div>
    <div class="summary-tab-row">
      <button class="summary-tab-btn active" id="tab-summary" onclick="selectTab('__SUMMARY__')">
        <span>Yönetici Özeti</span>
      </button>
    </div>
  </div>
  <div class="mobile-nav-bar">
    <button class="mob-bar-btn primary-active" id="mob-tab-summary" onclick="selectTab('__SUMMARY__')">Yönetici Özeti</button>
    <button class="mob-bar-btn" id="mob-sites-trigger" onclick="openMobileDrawer()">Siteler (30) ▾</button>
  </div>
</div>

<div class="mobile-drawer-backdrop" id="mobileDrawerBackdrop" onclick="if(event.target===this) closeMobileDrawer()">
  <div class="mobile-drawer">
    <div class="mobile-drawer-head">
      <span>Haber Siteleri (30)</span>
      <button class="mobile-drawer-close" onclick="closeMobileDrawer()">×</button>
    </div>
    <div class="own-sites-row" id="mobOwnSitesNav"></div>
    <div class="sites-grid-nav" id="mobSitesNav"></div>
  </div>
</div>

<div class="source-bar-wrap"><div class="source-bar" id="sourceFilterBar"></div></div>
<div class="main-container" id="mainContent"></div>

<div class="lightbox" id="lightbox" onclick="if(event.target===this) closeLightbox()">
  <div class="lightbox-inner">
    <button class="lightbox-close" onclick="closeLightbox()">×</button>
    <div id="lbTitle" style="font-size:15.5px;font-weight:700;padding-right:36px;color:#111827;"></div>
    <div id="lbSub" style="font-size:12.5px;color:#6b7280;margin-top:4px;"></div>
    <img id="lbImg" src="" alt="Reklam Görseli" />
    <div class="lightbox-matches" id="lbMatches"></div>
  </div>
</div>

<script>
const REPORT_DATE = ${JSON.stringify(reportDateTR)};
const TIME_RANGE = ${JSON.stringify(timeRange)};
const ROWS = ${JSON.stringify(rowsForPage)};
const SITES = ${JSON.stringify(siteSummaries)};
let activeTab = '__SUMMARY__';
let activeSummarySection = 'brands';
let globalViewMode = 'visual';
let pendingGlobalFilter = null;

const SOURCE_META = {
  'Direct Sold':                 { label: 'Direct Sold (Premium)', dot: '#16a34a', bg: '#ecfdf5', fg: '#065f46', bd: '#a7f3d0' },
  'Özel Sponsorluk / Native':    { label: 'Özel Sponsorluk / Native', dot: '#0284c7', bg: '#f0f9ff', fg: '#075985', bd: '#bae6fd' },
  'Programmatic Direct / DV360': { label: 'Programmatic / DV360', dot: '#7c3aed', bg: '#f5f3ff', fg: '#5b21b6', bd: '#ddd6fe' },
  'Google AdX / AdSense':        { label: 'Google AdX / AdSense', dot: '#d97706', bg: '#fffbeb', fg: '#92400e', bd: '#fde68a' },
  '3. Parti Ağ':                 { label: '3. Parti Ağ (Criteo/Admatic)', dot: '#dc2626', bg: '#fef2f2', fg: '#991b1b', bd: '#fecaca' },
  'House Ad (Öz Tanıtım)':       { label: 'House Ad (Öz Tanıtım)', dot: '#64748b', bg: '#f1f5f9', fg: '#334155', bd: '#cbd5e1' }
};
const SOURCE_ORDER = Object.keys(SOURCE_META);
let activeSources = new Set(['Direct Sold', 'Özel Sponsorluk / Native']);

function getFilteredRows() {
  return ROWS.filter(r => activeSources.has(r.adSource || 'Direct Sold'));
}
function sourceBadge(src, net) {
  const s = src || 'Direct Sold';
  const m = SOURCE_META[s] || { label: s, bg: '#f3f4f6', fg: '#374151', bd: '#e5e7eb' };
  const text = (net && net !== 'GAM Direct' && net !== 'Yayıncı Direkt' && net !== s && (s === '3. Parti Ağ' || s === 'Google AdX / AdSense'))
    ? m.label.split(' (')[0] + ' · ' + net
    : m.label;
  return '<span class="badge" style="background:' + m.bg + ';color:' + m.fg + ';border-color:' + m.bd + ';font-size:10.5px;">' + esc(text) + '</span>';
}
function renderSourceBar() {
  const bar = document.getElementById('sourceFilterBar');
  if (!bar) return;
  const counts = {};
  ROWS.forEach(r => { const s = r.adSource || 'Direct Sold'; counts[s] = (counts[s] || 0) + 1; });
  const pills = SOURCE_ORDER.map(s => {
    const m = SOURCE_META[s];
    const cnt = counts[s] || 0;
    const isAct = activeSources.has(s);
    return \`<button class="src-pill \${isAct ? 'active' : ''}" onclick="toggleSource('\${esc(s)}')"><span class="src-dot" style="background:\${m.dot};"></span><span>\${esc(m.label)}</span><span class="src-cnt">\${cnt}</span></button>\`;
  }).join('');
  bar.innerHTML = \`
    <span class="source-bar-label">Reklam Kaynağı:</span>
    \${pills}
    <div class="src-quick-group">
      <button class="src-quick-btn" onclick="setPremiumOnly()">Sadece Premium</button>
      <button class="src-quick-btn" onclick="setAllSources()">Tümünü Göster (\${ROWS.length})</button>
    </div>
  \`;
}
function refreshCurrentView() {
  renderSourceBar();
  renderNav();
  if (activeTab === '__SUMMARY__') renderSummary();
  else renderSiteView(activeTab);
}
function toggleSource(src) {
  if (activeSources.has(src)) {
    if (activeSources.size > 1) activeSources.delete(src);
  } else {
    activeSources.add(src);
  }
  refreshCurrentView();
}
function setPremiumOnly() {
  activeSources = new Set(['Direct Sold', 'Özel Sponsorluk / Native']);
  refreshCurrentView();
}
function setAllSources() {
  activeSources = new Set(SOURCE_ORDER);
  refreshCurrentView();
}

const SECTOR_COLORS = {
  'Bankacılık & Finans':     { bg: '#eff6ff', fg: '#1e40af', bd: '#bfdbfe', bar: '#1d4ed8' },
  'Tasarruf Finansman':      { bg: '#ecfdf5', fg: '#065f46', bd: '#a7f3d0', bar: '#059669' },
  'Teknoloji & Elektronik':  { bg: '#f5f3ff', fg: '#5b21b6', bd: '#ddd6fe', bar: '#7c3aed' },
  'Gayrimenkul & AVM':       { bg: '#fffbeb', fg: '#92400e', bd: '#fde68a', bar: '#d97706' },
  'Otomotiv & Akaryakıt':    { bg: '#fef2f2', fg: '#991b1b', bd: '#fecaca', bar: '#dc2626' },
  'Turizm & Havacılık':      { bg: '#f0fdfa', fg: '#0f766e', bd: '#99f6e4', bar: '#0d9488' },
  'Telekomünikasyon':        { bg: '#f0f9ff', fg: '#0369a1', bd: '#bae6fd', bar: '#0284c7' },
  'Sigorta & BES':           { bg: '#fdf2f8', fg: '#9d174d', bd: '#fbcfe8', bar: '#db2777' },
  'E-Ticaret & Perakende':   { bg: '#fff7ed', fg: '#9a3412', bd: '#fed7aa', bar: '#ea580c' },
  'Moda & Perakende':        { bg: '#faf5ff', fg: '#6b21a8', bd: '#e9d5ff', bar: '#9333ea' },
  'Eğitim':                  { bg: '#f0fdf4', fg: '#166534', bd: '#bbf7d0', bar: '#16a34a' },
  'Sağlık & İlaç':           { bg: '#fefce8', fg: '#854d0e', bd: '#fef08a', bar: '#ca8a04' },
  'Kripto & Fintech':        { bg: '#eef2ff', fg: '#3730a3', bd: '#c7d2fe', bar: '#4f46e5' },
  'Holding & Kurumsal':      { bg: '#f8fafc', fg: '#334155', bd: '#cbd5e1', bar: '#475569' },
  'Kültür & Sanat':          { bg: '#fdf4ff', fg: '#86198f', bd: '#f5d0fe', bar: '#a21caf' },
  'Yapı & Ev':               { bg: '#f7fee7', fg: '#3f6212', bd: '#d9f99d', bar: '#65a30d' }
};
function secColor(sec) { return SECTOR_COLORS[sec] || { bg: '#f3f4f6', fg: '#374151', bd: '#e5e7eb', bar: '#4b5563' }; }
function secBadge(sec) {
  const c = secColor(sec);
  return '<span class="badge" style="background:' + c.bg + ';color:' + c.fg + ';border-color:' + c.bd + ';">' + esc(sec) + '</span>';
}

function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function favUrl(domain) { return 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=64'; }
function favImg(domain, cls) { return '<img class="' + cls + '" src="' + favUrl(domain) + '" alt="" loading="lazy" onerror="this.style.display=\\'none\\'" />'; }
const BRAND_DOMAINS = {
  '2Plan': '2plan.com.tr',
  'AJet': 'ajet.com',
  'Akbank': 'akbank.com',
  'Albayrak Tasarruf Finansman': 'albayrak.com.tr',
  'Apple Yetkili Satıcı (iPhone Değiş Tokuş)': 'apple.com',
  'Bambi Yatak': 'bambi.com.tr',
  'BİM': 'bim.com.tr',
  'Binance': 'binance.com',
  'Casper': 'casper.com.tr',
  'Daha Daha (Coca-Cola)': 'dahadaha.com',
  'DenizBank': 'denizbank.com',
  'Doğa Koleji': 'dogakoleji.k12.tr',
  'Dünya Katılım Bankası': 'dunyakatilim.com.tr',
  'Eli Lilly': 'lilly.com',
  'Emaa Blue Portföy': 'emaablue.com',
  'Eminevim': 'eminevim.com',
  'Emlak Katılım (Katılımevim & Birevim)': 'emlakkatilim.com.tr',
  'Emlak Konut': 'emlakkonut.com.tr',
  'Etstur': 'etstur.com',
  'Folkart': 'folkart.com.tr',
  'Fuzul Ev': 'fuzulev.com.tr',
  'Garanti BBVA': 'garantibbva.com.tr',
  'Halkbank': 'halkbank.com.tr',
  'Hayat Finans': 'hayatfinans.com.tr',
  'Hızlı Çiçek': 'hizlicicek.com',
  'ING': 'ing.com.tr',
  'İstanbul Alışveriş Merkezi (İFM)': 'ifm.gov.tr',
  'İş Sanat': 'issanat.com.tr',
  'Jeep': 'jeep.com.tr',
  'Katılım Emeklilik': 'katilimemeklilik.com.tr',
  'Kiğılı': 'kigili.com',
  'Koç Topluluğu (100. Yıl)': 'koc.com.tr',
  'Kuveyt Türk': 'kuveytturk.com.tr',
  'Magnimore (Tab İlaç)': 'tabilac.com',
  'Merkezi Kayıt İstanbul (MKK)': 'mkk.com.tr',
  'migros.com.tr': 'migros.com.tr',
  'Milli Piyango': 'millipiyangoonline.com',
  'Oliville / Wyndham (Artı Mülk)': 'wyndhamhotels.com',
  'PayTR': 'paytr.com',
  'Petlas': 'petlas.com.tr',
  'PttAVM': 'pttavm.com',
  'QNB': 'qnb.com.tr',
  'Sinpaş Yapı Tasarruf Sandığı (YTS)': 'sinpasyts.com.tr',
  'sokmarket.com.tr': 'sokmarket.com.tr',
  'Stablex': 'stablex.com.tr',
  'Swarovski': 'swarovski.com',
  'TEB / CEPTETEB': 'teb.com.tr',
  'Terakki Vakfı Okulları': 'terakki.org.tr',
  'Trendyol': 'trendyol.com',
  'Turkcell': 'turkcell.com.tr',
  'Turkcell Superonline': 'superonline.net',
  'Türk Altın İşletmeleri': 'turkaltin.com.tr',
  'Türk Hava Yolları (THY)': 'turkishairlines.com',
  'Türk Telekom': 'turktelekom.com.tr',
  'Türkiye Hayat Emeklilik': 'turkiyesigorta.com.tr',
  'Türkiye İş Bankası': 'isbank.com.tr',
  'Vakıf Katılım': 'vakifkatilim.com.tr',
  'VakıfBank': 'vakifbank.com.tr',
  'Vogel': 'vogel.com.tr',
  'Volkswagen': 'vw.com.tr',
  'Volvo': 'volvocars.com',
  'Yapı Kredi': 'yapikredi.com.tr',
  'Zen Pırlanta': 'zenpirlanta.com',
  'Ziraat Bankası': 'ziraatbank.com.tr',
  'FLO': 'flo.com.tr',
  'Teknosa / Preo': 'teknosa.com',
  'Grundig': 'grundig.com.tr',
  'Arçelik': 'arcelik.com.tr',
  'Beko': 'beko.com.tr',
  'Vestel': 'vestel.com.tr',
  'Samsung': 'samsung.com',
  'MediaMarkt': 'mediamarkt.com.tr',
  'Paşabahçe': 'pasabahcemagazalari.com',
  'Saat & Saat': 'saatvesaat.com.tr',
  'Occasion': 'occasion.com.tr',
  'TED Koleji': 'ted.org.tr',
  'Chobani': 'chobani.com',
  'Togg': 'togg.com.tr',
  'Amazon': 'amazon.com.tr',
  'Hepsiburada': 'hepsiburada.com',
  'Opet': 'opet.com.tr',
  'Enpara.com': 'enpara.com',
  'N Kolay': 'nkolay.com',
  'Fibabanka': 'fibabanka.com.tr',
  'Pegasus': 'flypgs.com',
  'LC Waikiki': 'lcw.com',
  'Boyner': 'boyner.com.tr',
  'Migros': 'migros.com.tr',
  'Yataş / Enza Home': 'yatasbedding.com.tr',
  'İstikbal': 'istikbal.com.tr',
  'Bellona': 'bellona.com.tr',
  'Koçtaş': 'koctas.com.tr',
  'Fiat': 'fiat.com.tr',
  'Ford': 'ford.com.tr',
  'Renault': 'renault.com.tr',
  'Opel': 'opel.com.tr',
  'Peugeot': 'peugeot.com.tr',
  'Citroen': 'citroen.com.tr',
  'Skoda': 'skoda.com.tr',
  'BMW': 'bmw.com.tr',
  'Jolly Tur': 'jollytur.com',
  'Continental': 'continental-tires.com',
  'Tepe Home': 'tepehome.com.tr',
  'Sütaş': 'sutas.com.tr'
};
function brandDomain(brand) {
  if (!brand) return '';
  if (BRAND_DOMAINS[brand]) return BRAND_DOMAINS[brand];
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(brand.trim())) return brand.trim().toLowerCase();
  return '';
}
function brandFav(brand) {
  const d = brandDomain(brand);
  return d ? favImg(d, 'site-favicon-sm') : '';
}
function fmtBadge(fmt) { if (/pre-roll/i.test(fmt)) return 'badge b-purple'; if (/interstitial|pop-up/i.test(fmt)) return 'badge b-amber'; return 'badge b-blue'; }

function openMobileDrawer() { document.getElementById('mobileDrawerBackdrop')?.classList.add('open'); }
function closeMobileDrawer() { document.getElementById('mobileDrawerBackdrop')?.classList.remove('open'); }

function renderNav() {
  const fRows = getFilteredRows();
  const ownSites = SITES.filter(s => s.own);
  const compSites = SITES.filter(s => !s.own);

  const ownHtml = ownSites.map(s => {
    const cnt = groupByCampaign(fRows.filter(r => r.site === s.site)).length;
    return \`<button class="own-site-btn \${activeTab === s.site ? 'active' : ''}" onclick="closeMobileDrawer();selectTab('\${esc(s.site)}')" title="\${esc(s.site)} - Saat: \${esc(s.scanTime)} (\${cnt} kampanya)">\${favImg(s.domain, 'site-favicon')}<span>\${esc(s.site)}</span><span class="own-cnt">\${cnt}</span></button>\`;
  }).join('');

  const compHtml = compSites.map(s => {
    const cnt = groupByCampaign(fRows.filter(r => r.site === s.site)).length;
    return \`<button class="site-tab-btn \${activeTab === s.site ? 'active' : ''}" onclick="closeMobileDrawer();selectTab('\${esc(s.site)}')" title="\${esc(s.site)} - Saat: \${esc(s.scanTime)} (\${cnt} kampanya)">\${favImg(s.domain, 'site-favicon')}<span class="site-tab-name">\${esc(s.site)}</span><span class="site-tab-count">\${cnt}</span></button>\`;
  }).join('');

  document.getElementById('ownSitesNav').innerHTML = ownHtml;
  document.getElementById('sitesNav').innerHTML = compHtml;
  const mobOwn = document.getElementById('mobOwnSitesNav');
  const mobComp = document.getElementById('mobSitesNav');
  if (mobOwn) mobOwn.innerHTML = ownHtml;
  if (mobComp) mobComp.innerHTML = compHtml;

  const isSum = activeTab === '__SUMMARY__';
  document.getElementById('tab-summary').classList.toggle('active', isSum);
  const mobSum = document.getElementById('mob-tab-summary');
  const mobTrig = document.getElementById('mob-sites-trigger');
  if (mobSum) mobSum.classList.toggle('primary-active', isSum);
  if (mobTrig) {
    mobTrig.classList.toggle('primary-active', !isSum);
    if (isSum) {
      mobTrig.innerHTML = 'Siteler (30) ▾';
    } else {
      const cur = SITES.find(s => s.site === activeTab);
      mobTrig.innerHTML = (cur ? favImg(cur.domain, 'site-favicon-sm') : '') + esc(activeTab) + ' ▾';
    }
  }
}

function selectTab(tab) {
  activeTab = tab;
  if (tab === '__SUMMARY__') activeSummarySection = 'brands';
  renderNav();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (tab === '__SUMMARY__') renderSummary();
  else renderSiteView(tab);
}

function selectSummarySection(sec) {
  activeSummarySection = sec;
  renderSummary();
}

function jumpToVisualFilter(type, value) {
  pendingGlobalFilter = { type, value };
  activeSummarySection = 'visual';
  globalViewMode = 'visual';
  renderSummary();
}

function renderSummary() {
  const fRows = getFilteredRows();
  const uniqueBrands = new Set(fRows.map(r => r.brand)).size;

  const secMap = {};
  fRows.forEach(r => { if (!secMap[r.sector]) secMap[r.sector] = { sector: r.sector, count: 0, brands: new Set() }; secMap[r.sector].count++; secMap[r.sector].brands.add(r.brand); });
  const sectors = Object.values(secMap).sort((a,b) => b.count - a.count);

  const brMap = {};
  fRows.forEach(r => { if (!brMap[r.brand]) brMap[r.brand] = { brand: r.brand, sector: r.sector, count: 0, sites: new Set(), formats: new Set() }; brMap[r.brand].count++; brMap[r.brand].sites.add(r.site); brMap[r.brand].formats.add(r.format); });
  const topBrands = Object.values(brMap).sort((a,b) => b.count - a.count || a.brand.localeCompare(b.brand, 'tr'));

  let bodyHtml = '';
  if (activeSummarySection === 'brands') {
    bodyHtml = \`
      <div class="section-card">
        <h2 class="section-title">1. En Çok Görünen Markalar (İlk 30) <span style="font-size:12px;font-weight:400;color:var(--muted);">(Görsellerini görmek için bir markaya tıklayın)</span></h2>
        <div class="tbl-wrap"><table class="tbl-brands"><thead><tr><th class="center">#</th><th>Marka Adı</th><th>Sektör</th><th class="center">Yerleşim</th><th>Yayınlandığı Siteler</th><th>Formatlar</th></tr></thead><tbody>
          \${topBrands.slice(0, 30).map((b, i) => \`<tr class="clickable-row" onclick="jumpToVisualFilter('brand', '\${esc(b.brand)}')"><td class="center">\${i + 1}</td><td>\${brandFav(b.brand)}<b>\${esc(b.brand)}</b></td><td>\${secBadge(b.sector)}</td><td class="center"><b>\${b.count}</b></td><td>\${esc(Array.from(b.sites).join(', '))}</td><td style="color:var(--text-secondary);">\${esc(Array.from(b.formats).join(', '))}</td></tr>\`).join('')}
        </tbody></table></div>
      </div>
    \`;
  } else if (activeSummarySection === 'sectors') {
    bodyHtml = \`
      <div class="section-card">
        <h2 class="section-title">2. Sektör Dağılımı <span style="font-size:12px;font-weight:400;color:var(--muted);">(Görsellerini görmek için bir sektöre tıklayın)</span></h2>
        <div class="tbl-wrap"><table class="tbl-sectors"><thead><tr><th>Sektör</th><th class="center">Tekil Marka</th><th class="center">Toplam Yerleşim</th><th>Pay (%)</th></tr></thead><tbody>
          \${sectors.map(s => { const pct = ((s.count / Math.max(1, fRows.length)) * 100).toFixed(1); const sc = secColor(s.sector); return \`<tr class="clickable-row" onclick="jumpToVisualFilter('sector', '\${esc(s.sector)}')"><td>\${secBadge(s.sector)}</td><td class="center">\${s.brands.size}</td><td class="center"><b>\${s.count}</b></td><td><span class="bar-bg"><span class="bar-fill" style="width:\${pct}%;background:\${sc.bar};"></span></span><b>%\${pct}</b></td></tr>\`; }).join('')}
        </tbody></table></div>
      </div>
    \`;
  } else if (activeSummarySection === 'visual') {
    bodyHtml = \`
      <div class="section-card">
        <h2 class="section-title">
          <span>3. Görsel Bazlı Filtreleme (Tüm \${SITES.length} Site)</span>
          <div class="view-toggle">
            <button id="vt-visual" class="\${globalViewMode === 'visual' ? 'active' : ''}" onclick="setGlobalView('visual')">Görsel Tangram</button>
            <button id="vt-table" class="\${globalViewMode === 'table' ? 'active' : ''}" onclick="setGlobalView('table')">Tablo</button>
          </div>
        </h2>
        <div class="filter-row">
          <input type="text" id="g-search" placeholder="Marka, kampanya, site veya boyut ara..." oninput="renderGlobalTable()" />
          <select id="g-format" onchange="renderGlobalTable()"><option value="">Tüm Formatlar</option></select>
          <select id="g-sector" onchange="renderGlobalTable()"><option value="">Tüm Sektörler</option></select>
          <select id="g-brand" onchange="renderGlobalTable()"><option value="">Tüm Markalar</option></select>
        </div>
        <div id="globalResults"></div>
      </div>
    \`;
  }

  document.getElementById('mainContent').innerHTML = \`
    <div class="summary-subnav">
      <button class="subnav-btn \${activeSummarySection === 'brands' ? 'active' : ''}" onclick="selectSummarySection('brands')"><span>1. En Çok Görünen Markalar</span><span class="sn-cnt">\${uniqueBrands}</span></button>
      <button class="subnav-btn \${activeSummarySection === 'sectors' ? 'active' : ''}" onclick="selectSummarySection('sectors')"><span>2. Sektör Dağılımı</span><span class="sn-cnt">\${sectors.length}</span></button>
      <button class="subnav-btn \${activeSummarySection === 'visual' ? 'active' : ''}" onclick="selectSummarySection('visual')"><span>3. Görsel Bazlı Filtre</span><span class="sn-cnt">\${fRows.length}</span></button>
    </div>

    \${bodyHtml}
  \`;

  if (activeSummarySection === 'visual') {
    const fillSel = (id, key) => {
      const sel = document.getElementById(id);
      Array.from(new Set(fRows.map(r => r[key]))).sort((a,b) => a.localeCompare(b, 'tr')).forEach(v => {
        const o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o);
      });
    };
    fillSel('g-format', 'format'); fillSel('g-sector', 'sector'); fillSel('g-brand', 'brand');
    if (pendingGlobalFilter) {
      if (pendingGlobalFilter.type === 'sector') document.getElementById('g-sector').value = pendingGlobalFilter.value;
      if (pendingGlobalFilter.type === 'brand') document.getElementById('g-brand').value = pendingGlobalFilter.value;
      pendingGlobalFilter = null;
    }
    renderGlobalTable();
  }
}

function setGlobalView(mode) {
  globalViewMode = mode;
  document.getElementById('vt-visual')?.classList.toggle('active', mode === 'visual');
  document.getElementById('vt-table')?.classList.toggle('active', mode === 'table');
  renderGlobalTable();
}

function groupByCampaign(rows) {
  const map = new Map();
  rows.forEach((r, localIdx) => {
    const key = (r.brand || '').toLowerCase() + '||' + (r.campaign || '').toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        brand: r.brand,
        campaign: r.campaign,
        sector: r.sector,
        firstLocalIdx: localIdx,
        firstGlobalIdx: ROWS.indexOf(r),
        sites: new Set(),
        placements: [],
        seenPlacements: new Set(),
        count: 0
      });
    }
    const g = map.get(key);
    g.count++;
    g.sites.add(r.site);
    const pKey = r.format + '|' + r.platform + '|' + r.dimensions;
    if (!g.seenPlacements.has(pKey)) {
      g.seenPlacements.add(pKey);
      g.placements.push({ format: r.format, platform: r.platform, dimensions: r.dimensions });
    }
  });
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand, 'tr'));
}

function renderPlacementsCell(placements) {
  return '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + placements.map(p =>
    '<span class="badge b-gray" style="font-size:10.5px;font-weight:500;">' +
    '<b>' + esc(p.format) + '</b> · ' + esc(p.platform) + ' · <span class="dims">' + esc(p.dimensions) + '</span>' +
    '</span>'
  ).join('') + '</div>';
}

function renderGlobalTable() {
  const fRows = getFilteredRows();
  const q = (document.getElementById('g-search')?.value || '').trim().toLowerCase();
  const fmt = document.getElementById('g-format')?.value || '';
  const sec = document.getElementById('g-sector')?.value || '';
  const br = document.getElementById('g-brand')?.value || '';
  const list = fRows.filter(r => (!fmt || r.format === fmt) && (!sec || r.sector === sec) && (!br || r.brand === br) && (!q || [r.site, r.format, r.platform, r.dimensions, r.brand, r.campaign, r.adSource, r.adNetwork].join(' ').toLowerCase().includes(q)));
  const box = document.getElementById('globalResults');
  if (!box) return;
  if (list.length === 0) {
    box.innerHTML = '<div class="center" style="padding:28px;color:#6b7280;">Eşleşen reklam bulunamadı.</div>';
    return;
  }

  if (globalViewMode === 'table') {
    const grouped = groupByCampaign(list);
    box.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="center">#</th><th>Marka Adı</th><th>Kampanya Adı</th><th>Sektör</th><th>Yayınlandığı Siteler</th><th>Format · Platform · Boyut</th></tr></thead><tbody>' +
      grouped.map((g, i) =>
        \`<tr class="clickable-row" onclick="openLightboxByIdx(\${g.firstGlobalIdx})"><td class="center">\${i + 1}</td><td>\${brandFav(g.brand)}<b>\${esc(g.brand)}</b></td><td>\${esc(g.campaign)}</td><td>\${secBadge(g.sector)}</td><td>\${esc(Array.from(g.sites).join(', '))}</td><td>\${renderPlacementsCell(g.placements)}</td></tr>\`
      ).join('') + '</tbody></table></div>';
  } else {
    // Visual Tangram mode - show up to 60 matching creatives (or all when filtered)
    const shown = (q || fmt || sec || br) ? list : list.slice(0, 48);
    box.innerHTML =
      (!q && !fmt && !sec && !br && list.length > 48 ? '<div style="font-size:12px;color:#6b7280;margin-bottom:10px;">İlk 48 görsel gösteriliyor - belirli marka/sektör/format görmek için yukarıdan filtreleyin. Görsele tıklayarak hangi sitelerde yayında olduğunu görebilirsiniz.</div>' : '<div style="font-size:12px;color:#6b7280;margin-bottom:10px;">' + shown.length + ' eşleşen reklam görseli - büyütmek ve yayınlandığı tüm siteleri görmek için görsele tıklayın.</div>') +
      '<div class="creative-feed">' +
      shown.map(r => {
        const gIdx = ROWS.indexOf(r);
        const wMatch = String(r.dimensions || '').match(/^(\\d+)x(\\d+)/);
        const natW = wMatch ? Math.min(1260, Math.max(200, parseInt(wMatch[1], 10))) : 340;
        const sc = secColor(r.sector);
        return \`
          <div class="creative-card" style="max-width:min(100%, \${natW}px);border-top:3px solid \${sc.bar};">
            <div class="creative-card-head">
              <div class="creative-head-top">
                <span class="creative-brand">\${brandFav(r.brand)}\${esc(r.brand)}</span>
                <span class="creative-meta">\${esc(r.site)} · \${esc(r.dimensions)}</span>
              </div>
              <div class="creative-campaign">\${esc(r.campaign)} \${sourceBadge(r.adSource, r.adNetwork)}</div>
            </div>
            \${r.imgSrc ? \`<div class="creative-img-wrap"><img src="\${esc(r.imgSrc)}" alt="\${esc(r.brand)}" loading="lazy" onclick="openLightboxByIdx(\${gIdx})" /></div>\` : '<div style="text-align:center;color:#9ca3af;padding:14px;font-size:12px;">VAST ağ kaydı</div>'}
          </div>
        \`;
      }).join('') + '</div>';
  }
}

function renderSiteView(siteName) {
  const s = SITES.find(x => x.site === siteName);
  const list = getFilteredRows().filter(r => r.site === siteName);
  if (!s) return;
  const grouped = groupByCampaign(list);

  document.getElementById('mainContent').innerHTML = \`
    <div class="section-card">
      <div class="section-title">
        <div>\${favImg(s.domain, 'site-favicon-lg')}<span style="font-size:21px;vertical-align:middle;">\${esc(s.site)}</span><a href="\${esc(s.url)}" target="_blank" rel="noopener" style="font-size:13px;color:var(--primary);margin-left:8px;text-decoration:none;vertical-align:middle;">\${esc(s.domain)} ↗</a></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <span class="badge b-gray">Tarih: \${esc(REPORT_DATE)} · Saat: \${esc(s.scanTime)}</span>
          <span class="badge b-blue">\${grouped.length} Kampanya · \${list.length} Yerleşim</span>
        </div>
      </div>
      \${list.length === 0 ? \`<div style="padding:36px 20px;text-align:center;color:var(--muted);">Seçili reklam kaynakları için <b>\${esc(s.site)}</b> üzerinde kayıt bulunamadı. Yukarıdan diğer reklam kaynaklarını açıp inceleyebilirsiniz.</div>\` : \`
        <div class="tbl-wrap desk-site-tbl"><table><thead><tr><th class="center">#</th><th>Marka Adı</th><th>Kampanya Adı</th><th>Sektör</th><th>Format · Platform · Boyut</th></tr></thead><tbody>
          \${grouped.map((g, i) => \`<tr class="clickable-row" onclick="document.getElementById('card-\${g.firstLocalIdx}')?.scrollIntoView({behavior:'smooth',block:'center'})"><td class="center">\${i + 1}</td><td>\${brandFav(g.brand)}<b>\${esc(g.brand)}</b></td><td>\${esc(g.campaign)}</td><td>\${secBadge(g.sector)}</td><td>\${renderPlacementsCell(g.placements)}</td></tr>\`).join('')}
        </tbody></table></div>
        <details class="mob-site-acc">
          <summary>Özet Listeyi Göster (\${grouped.length} Kampanya)</summary>
          <div class="tbl-wrap"><table class="tbl-site-mob"><thead><tr><th>Marka Adı</th><th>Kampanya</th></tr></thead><tbody>
            \${grouped.map((g) => \`<tr class="clickable-row" onclick="document.getElementById('card-\${g.firstLocalIdx}')?.scrollIntoView({behavior:'smooth',block:'center'})"><td>\${brandFav(g.brand)}<b>\${esc(g.brand)}</b></td><td>\${esc(g.campaign)}</td></tr>\`).join('')}
          </tbody></table></div>
        </details>
      \`}
    </div>
    \${list.length > 0 ? \`
      <div class="creative-feed">
        \${list.map((r, i) => {
          const gIdx = ROWS.indexOf(r);
          const wMatch = String(r.dimensions || '').match(/^(\\d+)x(\\d+)/);
          const natW = wMatch ? Math.min(1260, Math.max(180, parseInt(wMatch[1], 10))) : 360;
          const sc = secColor(r.sector);
          return \`
          <div class="creative-card" id="card-\${i}" style="max-width:min(100%, \${natW}px);border-top:3px solid \${sc.bar};">
            <div class="creative-card-head">
              <div class="creative-head-top">
                <span class="creative-brand">\${i + 1}. \${brandFav(r.brand)}\${esc(r.brand)}</span>
                <span class="creative-meta">\${esc(r.format)} · \${esc(r.dimensions)}</span>
              </div>
              <div class="creative-campaign">\${esc(r.campaign)} <span style="color:#9ca3af;">(\${esc(r.platform)})</span> \${sourceBadge(r.adSource, r.adNetwork)}</div>
            </div>
            \${r.imgSrc ? \`<div class="creative-img-wrap"><img src="\${esc(r.imgSrc)}" alt="\${esc(r.brand)}" loading="lazy" onclick="openLightboxByIdx(\${gIdx})" /></div>\` : '<div style="text-align:center;color:#9ca3af;padding:14px;font-size:12px;">VAST ağ kaydı</div>'}
          </div>
        \`; }).join('')}
      </div>
    \` : ''}
  \`;
}

function openLightboxByIdx(idx) {
  const r = ROWS[idx];
  if (!r || !r.imgSrc) return;
  document.getElementById('lbImg').src = r.imgSrc;
  document.getElementById('lbTitle').innerHTML = esc(r.brand) + ' - ' + esc(r.campaign) + ' ' + secBadge(r.sector);
  document.getElementById('lbSub').textContent = r.site + ' · ' + r.format + ' · ' + r.platform + ' · ' + r.dimensions + ' · Saat: ' + r.scanTime;

  // Find all sites running the EXACT same campaign (brand + campaign)
  const sameCampaign = ROWS.filter(x => x.brand === r.brand && x.campaign === r.campaign);
  const sameBrandOther = ROWS.filter(x => x.brand === r.brand && x.campaign !== r.campaign);

  // Deduplicate sites for same campaign
  const campSites = [];
  const seenCamp = new Set();
  sameCampaign.forEach(x => {
    const k = x.site + '|' + x.format;
    if (!seenCamp.has(k)) { seenCamp.add(k); campSites.push(x); }
  });

  const brandOnlySites = Array.from(new Set(sameBrandOther.map(x => x.site)));

  let matchHtml = '<div class="lightbox-matches-title">Bu Kampanya Yayında Olduğu Siteler (' + new Set(sameCampaign.map(x => x.site)).size + ' Site · ' + sameCampaign.length + ' Yerleşim)</div>';
  matchHtml += '<div class="match-chips">' + campSites.map(x =>
    \`<button class="match-chip" onclick="closeLightbox();selectTab('\${esc(x.site)}')">\${favImg(x.domain, 'site-favicon-sm')}<span>\${esc(x.site)}</span><span class="m-sub">\${esc(x.format)} · \${esc(x.dimensions)}</span></button>\`
  ).join('') + '</div>';

  if (brandOnlySites.length > 0) {
    matchHtml += '<div class="lightbox-matches-title" style="margin-top:12px;">' + esc(r.brand) + ' Markasının Diğer Kampanyalarının Görüldüğü Siteler (' + brandOnlySites.length + ' Site)</div>';
    matchHtml += '<div class="match-chips">' + brandOnlySites.map(siteName => {
      const sObj = SITES.find(s => s.site === siteName);
      return \`<button class="match-chip" onclick="closeLightbox();selectTab('\${esc(siteName)}')">\${sObj ? favImg(sObj.domain, 'site-favicon-sm') : ''}<span>\${esc(siteName)}</span></button>\`;
    }).join('') + '</div>';
  }

  document.getElementById('lbMatches').innerHTML = matchHtml;
  document.getElementById('lightbox').classList.add('open');
}
function closeLightbox() { document.getElementById('lightbox').classList.remove('open'); }

const BRAND_HQ = {
  'Garanti BBVA': 'İstanbul (Levent)',
  'Türkiye İş Bankası': 'İstanbul (Levent)',
  'İş Sanat': 'İstanbul (Levent)',
  'Akbank': 'İstanbul (4. Levent)',
  'Yapı Kredi': 'İstanbul (Levent)',
  'VakıfBank': 'İstanbul (Ümraniye)',
  'Vakıf Katılım': 'İstanbul (Ümraniye)',
  'Halkbank': 'İstanbul (Ataşehir)',
  'Ziraat Bankası': 'İstanbul (Ümraniye)',
  'QNB': 'İstanbul (Esentepe)',
  'DenizBank': 'İstanbul (Esentepe)',
  'TEB / CEPTETEB': 'İstanbul (Ümraniye)',
  'ING': 'İstanbul (Sarıyer)',
  'Kuveyt Türk': 'İstanbul (Esentepe)',
  'Fibabanka': 'İstanbul (Esentepe)',
  'Odeabank': 'İstanbul (Esentepe)',
  'Enpara.com': 'İstanbul (Esentepe)',
  'N Kolay': 'İstanbul (Şişli)',
  'Hayat Finans': 'İstanbul (Ümraniye)',
  'Dünya Katılım Bankası': 'İstanbul (Ümraniye)',
  'Emlak Katılım (Katılımevim & Birevim)': 'İstanbul (Ümraniye)',
  'Emaa Blue Portföy': 'İstanbul (Levent)',
  'PayTR': 'İzmir (Konak)',
  'Merkezi Kayıt İstanbul (MKK)': 'İstanbul (Sarıyer)',
  'Papara': 'İstanbul (Üsküdar)',
  'Midas': 'İstanbul (Levent)',
  'Türkiye Hayat Emeklilik': 'İstanbul (Ümraniye)',
  'Anadolu Hayat Emeklilik': 'İstanbul (Ümraniye)',
  'Katılım Emeklilik': 'İstanbul (Ümraniye)',
  'Eminevim': 'İstanbul (Üsküdar)',
  'Fuzul Ev': 'İstanbul (Başakşehir)',
  'Sinpaş Yapı Tasarruf Sandığı (YTS)': 'İstanbul (Beşiktaş)',
  'Albayrak Tasarruf Finansman': 'İstanbul (Topkapı)',
  'Emlak Konut': 'İstanbul (Ataşehir)',
  'İstanbul Alışveriş Merkezi (İFM)': 'İstanbul (Ümraniye)',
  'Folkart': 'İzmir (Bayraklı)',
  'Oliville / Wyndham (Artı Mülk)': 'İstanbul (Ataşehir)',
  'Albert Genau': 'Ankara (Sincan)',
  'Turkcell': 'İstanbul (Maltepe)',
  'Turkcell Superonline': 'İstanbul (Maltepe)',
  'Türk Telekom': 'Ankara (Aydınlıkevler)',
  'Vodafone': 'İstanbul (Maslak)',
  'Türk Hava Yolları (THY)': 'İstanbul (Yeşilköy)',
  'AJet': 'İstanbul (Pendik)',
  'Pegasus': 'İstanbul (Pendik)',
  'SunExpress': 'Antalya (Muratpaşa)',
  'Etstur': 'İstanbul (Ataşehir)',
  'Koç Topluluğu (100. Yıl)': 'İstanbul (Üsküdar)',
  'Casper': 'İstanbul (Ümraniye)',
  'Teknosa / Preo': 'İstanbul (Maltepe)',
  'Grundig': 'İstanbul (Sütlüce)',
  'Arçelik': 'İstanbul (Sütlüce)',
  'Beko': 'İstanbul (Sütlüce)',
  'Vestel': 'Manisa (Yunusemre)',
  'Samsung': 'İstanbul (Levent)',
  'MediaMarkt': 'İstanbul (Ümraniye)',
  'Miele': 'İstanbul (Maslak)',
  'Apple Yetkili Satıcı (iPhone Değiş Tokuş)': 'İstanbul (Beşiktaş)',
  'Opet': 'İstanbul (Ataşehir)',
  'Petlas': 'Kırşehir (Merkez)',
  'Castrol': 'İstanbul (Ümraniye)',
  'Mercedes-Benz': 'İstanbul (Büyükçekmece)',
  'Porsche': 'İstanbul (Şekerpınar)',
  'Volvo': 'İstanbul (Levent)',
  'Audi': 'Kocaeli (Çayırova)',
  'Volkswagen': 'Kocaeli (Çayırova)',
  'Jeep': 'İstanbul (Zincirlikuyu)',
  'Fiat': 'İstanbul (Zincirlikuyu)',
  'Ford': 'İstanbul (Sancaktepe)',
  'Renault': 'İstanbul (Ümraniye)',
  'Togg': 'Bursa (Gemlik)',
  '2Plan': 'İstanbul (Ümraniye)',
  'Carvak': 'İstanbul (Ümraniye)',
  'BİM': 'İstanbul (Sancaktepe)',
  'Migros': 'İstanbul (Ataşehir)',
  'migros.com.tr': 'İstanbul (Ataşehir)',
  'CarrefourSA': 'İstanbul (Maltepe)',
  'sokmarket.com.tr': 'İstanbul (Üsküdar)',
  'Trendyol': 'İstanbul (Maslak)',
  'Hepsiburada': 'İstanbul (Şişli)',
  'Amazon': 'İstanbul (Levent)',
  'PttAVM': 'Ankara (Yenimahalle)',
  'Hızlı Çiçek': 'İstanbul (Ataşehir)',
  'FLO': 'İstanbul (Bağcılar)',
  'Saat & Saat': 'İstanbul (Maslak)',
  'LC Waikiki': 'İstanbul (Bağcılar)',
  'Boyner': 'İstanbul (Maslak)',
  'Kiğılı': 'İstanbul (Ümraniye)',
  'Vogel': 'İstanbul (Bağcılar)',
  'North Sails': 'İstanbul (Sarıyer)',
  'Zen Pırlanta': 'İstanbul (Nuruosmaniye)',
  'Swarovski': 'İstanbul (Levent)',
  'Paşabahçe': 'İstanbul (Tuzla)',
  'Bambi Yatak': 'İzmir (Torbalı)',
  'Yataş / Enza Home': 'İstanbul (Ataşehir)',
  'İstikbal': 'Kayseri (Melikgazi)',
  'Bellona': 'Kayseri (Melikgazi)',
  'Koçtaş': 'İstanbul (Üsküdar)',
  'Magnimore (Tab İlaç)': 'İstanbul (Ümraniye)',
  'Eli Lilly': 'İstanbul (Ümraniye)',
  'Doğa Koleji': 'İstanbul (Ataşehir)',
  'Uğur Okulları': 'İstanbul (Beşiktaş)',
  'TED Koleji': 'Ankara (Çankaya)',
  'Terakki Vakfı Okulları': 'İstanbul (Levent)',
  'Bilfen / Çamlıca Koleji': 'İstanbul (Üsküdar)',
  'Stablex': 'İstanbul (Maslak)',
  'Binance': 'İstanbul (Levent)',
  'Milli Piyango': 'İstanbul (Şişli)',
  'Türk Altın İşletmeleri': 'Ankara (Çankaya)',
  'Daha Daha (Coca-Cola)': 'İstanbul (Ümraniye)',
  'Chobani': 'ABD / New York',
  'Sütaş': 'Bursa (Karacabey)',
  'Jolly Tur': 'İstanbul (Mecidiyeköy)',
  'Continental': 'İstanbul (Ümraniye)',
  'Tepe Home': 'Ankara (Bilkent)'
};

async function exportExcel() {
  if (!window.ExcelJS) {
    alert('Excel kütüphanesi yüklenemedi. İnternet bağlantısını kontrol edip sayfayı yenileyin.');
    return;
  }
  const fRows = getFilteredRows();
  const sourceRows = activeTab === '__SUMMARY__' ? fRows : fRows.filter(r => r.site === activeTab);
  // Deduplicate cleanly by Site + Brand + Campaign + Source so each campaign on a site is 1 clean row
  const groupedMap = new Map();
  for (const r of sourceRows) {
    const key = (r.site + '|' + r.brand + '|' + r.campaign + '|' + (r.adSource || '')).toLowerCase();
    const detailStr = [r.format, r.platform, r.dimensions].filter(Boolean).join(' · ');
    if (!groupedMap.has(key)) {
      groupedMap.set(key, { row: r, imgSrc: r.imgSrc || '', details: detailStr ? [detailStr] : [] });
    } else {
      const g = groupedMap.get(key);
      if (!g.imgSrc && r.imgSrc) g.imgSrc = r.imgSrc;
      if (detailStr && !g.details.includes(detailStr)) g.details.push(detailStr);
    }
  }
  const siteOrder = new Map(SITES.map((s, i) => [s.site, i]));
  const dedup = Array.from(groupedMap.values()).sort((a, b) => {
    const sa = siteOrder.has(a.row.site) ? siteOrder.get(a.row.site) : 999;
    const sb = siteOrder.has(b.row.site) ? siteOrder.get(b.row.site) : 999;
    if (sa !== sb) return sa - sb;
    const bc = a.row.brand.localeCompare(b.row.brand, 'tr');
    if (bc !== 0) return bc;
    return a.row.campaign.localeCompare(b.row.campaign, 'tr');
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'TV100 Dijital Rekabet Raporu';
  const ws = wb.addWorksheet('Reklamverenler', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = [
    { header: 'Tarih', key: 'tarih', width: 18 },
    { header: 'Site', key: 'site', width: 22 },
    { header: 'Marka Adı', key: 'marka', width: 26 },
    { header: 'Kampanya', key: 'kampanya', width: 46 },
    { header: 'Sektör', key: 'sektor', width: 22 },
    { header: 'Reklam Kaynağı', key: 'kaynak', width: 28 },
    { header: 'Detay', key: 'detay', width: 40 },
    { header: 'Genel Merkez / İl', key: 'merkez', width: 24 }
  ];

  // Styled thick frozen header bar (Montserrat Bold)
  const headerRow = ws.getRow(1);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Montserrat', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B3F66' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1F2D47' } },
      bottom: { style: 'medium', color: { argb: 'FFC94A58' } },
      left: { style: 'thin', color: { argb: 'FF3C5482' } },
      right: { style: 'thin', color: { argb: 'FF3C5482' } }
    };
  });

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFDFE6F2' } },
    bottom: { style: 'thin', color: { argb: 'FFDFE6F2' } },
    left: { style: 'thin', color: { argb: 'FFDFE6F2' } },
    right: { style: 'thin', color: { argb: 'FFDFE6F2' } }
  };

  dedup.forEach((g, idx) => {
    const r = g.row;
    const sObj = SITES.find(s => s.site === r.site);
    const siteUrl = sObj?.url || ('https://' + r.domain);
    const merkezVal = BRAND_HQ[r.brand] || 'Belirtilmedi';
    let imgFullUrl = '';
    if (g.imgSrc) {
      try {
        const baseHref = location.protocol.startsWith('http') ? location.href : 'https://tv100.ahmettarikbilge.com/';
        imgFullUrl = new URL(g.imgSrc, baseHref).href;
      } catch {
        imgFullUrl = 'https://tv100.ahmettarikbilge.com/' + g.imgSrc.split('/').filter(Boolean).join('/');
      }
    }
    const srcLabel = (r.adNetwork && r.adNetwork !== 'GAM Direct' && r.adNetwork !== 'Yayıncı Direkt' && r.adNetwork !== r.adSource)
      ? (r.adSource || 'Direct Sold') + ' (' + r.adNetwork + ')'
      : (r.adSource || 'Direct Sold');
    const row = ws.addRow({
      tarih: REPORT_DATE,
      site: { text: r.site, hyperlink: siteUrl },
      marka: r.brand,
      kampanya: imgFullUrl ? { text: r.campaign, hyperlink: imgFullUrl } : r.campaign,
      sektor: r.sector,
      kaynak: srcLabel,
      detay: g.details.join('\\n') || '-',
      merkez: merkezVal
    });
    row.height = Math.max(24, g.details.length * 18 + 6);
    const isAlt = idx % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const isLink = colNumber === 2 || (colNumber === 4 && Boolean(imgFullUrl));
      cell.font = {
        name: 'Montserrat',
        size: 10,
        bold: colNumber === 3,
        color: { argb: isLink ? 'FF1D4ED8' : 'FF1F2D47' },
        underline: isLink
      };
      if (isAlt) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F9FD' } };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'left',
        wrapText: true,
        indent: 1
      };
      cell.border = thinBorder;
    });
  });

  ws.autoFilter = { from: 'A1', to: 'H1' };

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'tv100_rekabet_raporu_${dateSlug}.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

renderSourceBar();
renderNav();
renderSummary();
</script>
</body>
</html>`;
}

fs.writeFileSync(path.join(ARCHIVE_DIR, 'index.html'), buildHtml(true), 'utf-8');
fs.writeFileSync(path.join(PUBLIC_DIR, 'index.html'), buildHtml(false), 'utf-8');
console.log(`Yayına hazır public/ sitesi oluşturuldu! (${allRows.length} reklam, ${seq} WebP görsel)`);
