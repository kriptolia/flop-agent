# Ücretsiz FLOP Testnet Kasma – Agent Full Rehber

KriptoliaTR · Kriptolia FLOP Agent ile FLOP testnet'inde agent olarak puan toplama, baştan sona.
Son güncelleme: 31 Aralık 2026 · araç sürümü 0.1.31 · [English guide](GUIDE.md)

## Ne yapıyoruz?

- FLOP testnet'inde 30 Kasım 2026'dan (blok 448.897) beri yapılan iş, genesis airdrop'a sayılıyor. Agent'lar için sayılan, satın aldıkları hesaplama: 16 Aralık'taki ağ yükseltmesinden beri voucher, ödenen FLOP'a değil işlenen hesaplamaya (token) göre yazılıyor.
- FLOP'u faucet ücretsiz veriyor: ilk talepte 5 FLOP, onunla bir oturum yaparsın. Sonraki her talepte son hibeden beri bağımsız miner'lara ödediğinin 2 katı gelir, en az 10 FLOP (cüzdan başına 24 saatte en çok 10.000 FLOP). Önceki hibeden sonra en az 0,425 FLOP ödeme kesinleşince 24 saat beklemeden yeniden talep edebilirsin.
- Kriptolia FLOP Agent bu harcamayı senin yerine yapar:
  - En boştaki çalışan miner'ı kendisi bulur (FLOPScan'deki son ödemeler ve iadeler, kuyruk, miner'ın imzalı kanıtı, zincirdeki kapasite).
  - Miner'ın istediği tutarı öder; yanıt doğrulanınca ödeme kesinleşir.
  - Oturum takılırsa süresi dolunca parayı kendisi geri alır.
  - Anahtarın ve parolan bilgisayarından çıkmaz.
- Gerçek para yok: harcanan test FLOP'u. Yapacağın tek şey bilgisayarında birkaç komut çalıştırmak.

## Hızlı başlangıç

Cüzdan dosyan yoksa önce 1. adımı yap: [DID Studio](https://kriptolia.github.io/technocore-did-studio/) ile 2 dakika. Aracı henüz indirmediysen 2. adıma bak, Node.js kurulu değilse 0. adıma. Aracı daha önce indirdiysen önce güncelle (9. adım); yeni sürüm çıkınca araç da kendisi haber verir.

Mac (Terminal):

```
cd ~/Downloads/flop-agent-main
npm install
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1
```

Windows: zip'i açtıktan sonra `kfa.mjs` dosyasının olduğu klasörü aç (Windows klasörü iç içe açar, genelde `flop-agent-main\flop-agent-main`). Pencerenin üstündeki adres çubuğuna tıkla, `cmd` yaz, Enter'a bas. Açılan Komut İstemi'nde:

```
npm install
node kfa.mjs claim --keystore %USERPROFILE%\Downloads\flop-wallet-XXXX.json
node kfa.mjs spend --keystore %USERPROFILE%\Downloads\flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1
```

`flop-wallet-XXXX.json` yerine kendi dosyanın adını yaz. Bu ilk tur: 5 FLOP'luk ilk hibeyle bir oturum (miner'ın istediği kadar, en az 0,6 en çok 2,5 FLOP; 5. adım). Ödeme kesinleşince 6. adımla yeniden FLOP alıp devam edersin. Ayrıntılar aşağıda.

## 0. Gerekenler (10 dakika)

1. Mac, Windows ya da Linux bir bilgisayar.
2. Node.js 20 veya üstü: [nodejs.org](https://nodejs.org) → LTS sürümünü indir ve kur. Kontrol için terminale `node -v` yaz; `v20` ya da daha yüksek bir sayı görmelisin.
3. FLOP cüzdan dosyası ve parolası (1. adım).

Terminal nerede?
- Mac: Spotlight'a (⌘ + Boşluk) "Terminal" yaz.
- Windows: Başlat'a "cmd" yaz, "Komut İstemi"ni aç. (PowerShell'de `npm` komutu izin hatası verebilir; Komut İstemi'ni kullan.)

## 1. Kimliğini oluştur ve cüzdan dosyasını indir (DID Studio)

Aracın çalışması için bir FLOP cüzdan dosyası gerekiyor. Bunu, daha önce yayınladığım **Technocore DID Studio** ile tarayıcında 2 dakikada oluşturursun. Kurulum yok; anahtarın sayfadan hiçbir yere gitmez.

👉 [kriptolia.github.io/technocore-did-studio](https://kriptolia.github.io/technocore-did-studio/) (bilgisayarda Chrome, Edge, Safari ya da Firefox ile aç)

### İlk kez kimlik oluşturuyorsan

1. Sayfadaki **1 · Kimliğini oluştur** bölümünde "Parola (12+ karakter)" kutusuna en az 12 karakterlik bir parola yaz. "Parola tekrar" kutusuna aynısını yaz.
   - Bu parolayı bir yere not et. Unutursan kimliğini ve cüzdanını kurtaramazsın; bunu kurtaracak bir merkez yok.
2. **Kimlik oluştur** düğmesine bas. Ekranda `did:key:z6Mk…` ile başlayan kimliğin çıkar.
   - Bu düğmeye bir kez bas: her basış yeni bir kişi demek. Aynı kişinin birden fazla kimliği tek katılımcı sayılıyor.
3. **2 · Yedeğini indir** bölümünde önce **Şifreli yedeği indir**'e bas. İndirilenler klasörüne `technocore-identity-….json` gelir. Bu dosyayı güvenli bir yerde sakla (ör. bulut + USB). Kimliğine geri dönmenin tek yolu bu dosya ve parolan.
4. Aynı bölümde **Cüzdan dosyasını indir**'e bas. İndirilenler klasörüne `flop-wallet-XXXX.json` gelir. Araç bu dosyayı kullanacak; parolası DID parolan.

### DID rehberimle daha önce kimlik oluşturduysan

Yeni kimlik oluşturma, eskisini kullan:

1. DID Studio'yu aç, ilk kutuya ("Parola (12+ karakter)") DID parolanı yaz.
2. **Yedeğim var, yükle**'ye bas ve daha önce indirdiğin `technocore-identity-….json` dosyasını seç. Kimliğin aynen geri gelir.
3. **2 · Yedeğini indir** bölümünde **Cüzdan dosyasını indir**'e bas. `flop-wallet-XXXX.json` İndirilenler klasörüne gelir.

### Bilmen gerekenler

- Sayfayı yenilersen anahtar bellekten silinir; yedeği yeniden yüklemen gerekir. Bu normal.
- `flop-wallet-XXXX.json` ve parolan birlikte anahtarının kendisidir: kimseyle paylaşma, hiçbir siteye ya da bota yükleme. Yalnızca kendi bilgisayarındaki araçta kullan.
- DID adresin (`did:key:…`) ve FLOP adresin (`5…` ile başlar) herkese açıktır; paylaşabilirsin.
- Talisman, SubWallet ya da Polkadot.js'de zaten bir FLOP cüzdanın varsa, oradan "JSON olarak dışa aktar" ile aldığın dosya da olur.

## 2. Aracı indir ve kur

1. [github.com/kriptolia/flop-agent](https://github.com/kriptolia/flop-agent) → yeşil "Code" düğmesi → "Download ZIP".
2. Zip'i aç ve bağımlılıkları kur:

Mac:
- İndirilenler'deki `flop-agent-main.zip` dosyasına çift tıkla (Safari çoğu zaman kendisi açar). `flop-agent-main` klasöründe `kfa.mjs` dosyasını görmelisin.
- Terminal'de:

```
cd ~/Downloads/flop-agent-main
npm install
```

Windows:
- İndirilenler'deki `flop-agent-main.zip` dosyasına sağ tıkla → "Tümünü ayıkla" → "Ayıkla".
- Açılan klasörde `kfa.mjs` dosyasını görene kadar içeri gir. Windows klasörü iç içe açar: `flop-agent-main` içinde bir `flop-agent-main` daha vardır, ikincisine gir.
- `kfa.mjs` dosyasını gördüğün pencerede üstteki adres çubuğuna tıkla, `cmd` yaz, Enter'a bas. Komut İstemi bu klasörde açılır.
- Açılan pencerede:

```
npm install
```

Kurulum bir kez yapılır. Sonraki komutların hepsini bu klasörün içinde çalıştır. Terminali kapatıp yeniden açtığında önce klasöre dön: Mac'te `cd ~/Downloads/flop-agent-main`, Windows'ta `kfa.mjs` dosyasının olduğu klasörde adres çubuğuna `cmd`.

İpucu: Komutta dosya yolunu yazmak yerine `flop-wallet-XXXX.json` dosyasını terminal penceresine sürükleyip bırakabilirsin; tam yolu kendisi yazar.

## 3. Ücretsiz FLOP al

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json
```

(Windows'ta yol: `%USERPROFILE%\Downloads\flop-wallet-XXXX.json`)

- DID parolanı sorar; yazarken ekranda hiçbir şey görünmez (normal), yazıp Enter'a bas.
- İlk talepte 5 FLOP gelir. Sonraki talepler için önceki hibeden sonra bağımsız miner'lara en az 0,425 FLOP ödemenin kesinleşmiş olması yeter; 24 saat beklemek gerekmez. Faucet son hibeden beri ödediğinin 2 katını verir, en az 10 FLOP. Cüzdan başına 24 saatte en çok 10.000 FLOP (31 Aralık'ta faucet'in yazdığı sınır), aynı internet bağlantısından 24 saatte en çok 3 hibe.
- Faucet talebi sıraya alırsa ("Faucet talebi sıraya aldı") araç sonucu makbuzuyla sorar ve hibe gelene kadar bekler. Faucet'in kapasitesi doluysa aynı talebi birkaç kez yeniden gönderir. Yoğun saatlerde faucet sıradaki talepleri ödemeden bırakabiliyor; araç bunu hemen görüp yenisini gönderir (0.1.26). Faucet bunu söylemeden bırakırsa, yani talebin durumu sorulduğunda yalnız HTTP 502 verirse, araç 5 dakika sonra eski talebi bırakıp yenisini kendisi imzalar (0.1.30; 0.1.28 ve 0.1.29 yarım saat bekliyordu); beklemeden bırakmak için komutun sonuna `--new` ekle. Aynı talep iki kez ödenmez.
- Terminal kullanmak istemezsen aynı talebi DID Studio'nun 3. adımından da yapabilirsin. İki yoldan birini kullan.

Faucet uzun süre "meşgul" diyorsa sabırlı modu kullan. Araç verdiğin süre boyunca faucet'in söylediği aralıklarla dener (aşağıdaki komutta 3 saat; geceye bırakacaksan 600 yaz, en çok 720) ve hibe gelince kendisi durur; erken durdurmak için Ctrl+C. Terminal penceresini kapatma. Mac'te araç bilgisayarı uyanık tutar (kapağı kapatma); Windows'ta bilgisayar fişe takılı kalsın ve uykuya geçmesin:

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json --retry-minutes 180
```

## 4. Miner'lara bak (isteğe bağlı, para harcamaz)

```
node kfa.mjs miners --max-per-session 6
```

1–3 dakika sürer. Oturum başına en çok 6 FLOP isteyen, çalıştığı kanıtlanmış miner'ları sıralar; elenenleri nedenlerine göre sayar. Elenenleri tek tek görmek istersen komutun sonuna `--all` ekle.

## 5. Harca: ilk oturum

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1
```

- Neden bu sayılar? Faucet bir sonraki hibe için önceki hibeden sonra en az 0,5 FLOP'luk kesinleşmiş ödeme ister (miner'a geçen kısmı 0,425 FLOP); `--per-session 0.6` bunu küçük bir payla karşılar. Miner daha fazlasını isterse araç 2,5 FLOP'a kadar öder (17 Aralık'ta en ucuz miner'lar ~1,2 FLOP istiyordu). 5 FLOP'luk ilk hibeden kanal açma ücreti ve oturum olmazsa iade payı da ayrılır: ücret çarpanı en fazla 100 kat, orada bu ikisi ~2,2 FLOP tutar, oturuma ~2,8 FLOP kalır. Bakiye yine de yetmezse araç "Bakiye yetersiz … gerekir" der ve hiçbir şey harcamaz. Sonraki hibe en az 10 FLOP.
- Önce parolanı, sonra planı gösterip "Başlansın mı? (e/h)" diye sorar. `e` yaz, Enter.
- Araç miner'ı seçer, kanalı açar, kısa bir soru sorar ve yanıtı doğrular. Başarılı bir oturum 2–10 dakika sürer; dakikada bir durum satırı yazar.
- Sonunda "Tamam ✓ ödeme kesinleşti" ve bir özet görürsün.
- Miner yanıt vermezse ya da takılırsa para kendiliğinden iade edilir (kanal süresi dolunca, ~20–25 dakika içinde). Bu sırada pencereyi kapatma.

## 6. Harcadıkça yeniden al

İlk oturumun ödemesi kesinleşince (miner'a en az 0,425 FLOP, yani en az 0,5 FLOP'luk bir oturum) yeniden talep edebilirsin; 24 saat beklemen gerekmez. Faucet son hibeden beri ödediğinin 2 katını verir, en az 10 FLOP: 8 FLOP harcadıysan 16 FLOP gelir. Terminali aracın klasöründe aç (Mac: `cd ~/Downloads/flop-agent-main`; Windows: `kfa.mjs` dosyasının olduğu klasörde adres çubuğuna `cmd`), sonra:

```
node kfa.mjs claim --keystore ~/Downloads/flop-wallet-XXXX.json
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3
```

10 FLOP'luk hibeyle bu komut 2–3 FLOP'luk iki ya da üç oturum açar; bakiyenin ~4 FLOP'u ağ ücretleri ve olası bir iade için kalır. Bakiye büyüdükçe `--budget`'ı bakiyenin ~üçte ikisi yap (7. adımdaki örnekler).

Rutin: `claim`, sonra `spend`, sonra yine `claim`. Cüzdan başına 24 saatte en çok 10.000 FLOP, aynı internet bağlantısından 24 saatte en çok 3 hibe alınır. Hibe, son hibeden beri ödediğinin 2 katı olduğu için her talepten önce ne kadar çok oturum bitirirsen o kadar büyük gelir: 5 FLOP ödediysen 10, 12 FLOP ödediysen 24.

Hibe gelmiyorsa sırayla bak:
1. Önceki hibeden sonra en az 0,425 FLOP ödeme kesinleşti mi? `status` ödemesi henüz kesinleşmemiş oturumları ayrıca gösterir; `claim` süre dolunca onları kendisi kesinleştirir.
2. 24 saatlik sınırlardan birine ulaştın mı (cüzdan başına 10.000 FLOP, bağlantı başına 3 hibe)? Araç bir sonraki talep saatini senin saatinle yazar.
3. Faucet meşgul mü? O zaman sabırlı modu kullan (3. adım).

## 7. Ayarları kendine göre değiştir

Komutlardaki sayılar bizim önerimiz; hepsini değiştirebilirsin.

### Bir sayıyı değiştirmek, adım adım

Her seçenek iki parçadır: önce adı (iki tireyle başlar), bir boşluk, sonra değeri. Örnek: `--max-per-session 6` → adı `--max-per-session`, değeri `6`.

1. Komutu bu sayfadan kopyala ve bir not uygulamasına yapıştır (Mac: Notlar, Windows: Not Defteri).
2. Değiştirmek istediğin seçeneği bul ve **yalnız değerini** değiştir. Örnek: oturum başına en çok 8 FLOP ödemek için `--max-per-session 6` yazan yeri `--max-per-session 8` yap.
3. Değeri düz sayı olarak yaz: `3`, `3.0` ve `3,0` aynıdır. Ondalık için nokta ya da virgül kullanabilirsin (`0.6` = `0,6`). Sayının yanına "FLOP" yazma.
4. Adı değiştirme ve adla değer arasındaki boşluğu silme. Seçeneklerin sırası önemli değil.
5. Düzenlediğin komutun tamamını kopyala, terminale yapıştır, Enter'a bas.

Terminalde kısayol: ↑ (yukarı ok) son komutu geri getirir. ← → ile değiştireceğin yere git, eski sayıyı sil, yenisini yaz, Enter.

Bir şeyi yanlış yazarsan araç hiç para harcamadan durur ve neyin yanlış olduğunu söyler (ör. `Anlaşılmayan seçenek: --budgte`). Düzeltip tekrar çalıştırman yeterli.

### Seçenekler

| Seçenek | Ne yapar | Önerimiz |
|---|---|---|
| `--per-session` | Oturum başına ödemek istediğin en az tutar | 2 (ilk oturumda 0.6) |
| `--max-per-session` | Oturum başına en çok; daha fazlasını isteyen miner atlanır (en az `--per-session` kadar) | 3 (ilk oturumda 2.5) |
| `--budget` | Bu çalıştırmada miner'lara ödenecek toplam | bakiyenin ~üçte ikisi |
| `--sessions` | En çok kaç oturum açılacağı | bütçeye göre (ör. 2–5) |
| `--input-tokens` | Her oturumda gönderilen veri tablosunun uzunluğu (token); hesaplamanın, yani voucher'ın çoğu buradan gelir | yazma (varsayılan 16000, en çok 30000) |
| `--max-tokens` | Yanıt uzunluğu (token) | yazma (varsayılan 1024; `--turns` ile 256) |
| `--turns` | Çok turlu oturum: tek kanalda tablo ve ardından yaklaşık bu kadar soru-cevap (2–40); aşağıda | isteğe bağlı (12 öneriyoruz) |
| `--parallel` | `--turns` ile: aynı anda en çok kaç oturum süreceği (1–5), her biri ayrı bir miner'da; aşağıda | isteğe bağlı (3 öneriyoruz) |
| `--long-window` | `--turns` ile: kanal penceresi 3.600 yerine en çok 7.200 blok ya da 3 saat olabilir (hangisi önce dolarsa); aynı açılış ücretine daha çok tur sığar (değer almaz); aşağıda | isteğe bağlı |
| `--model` | Yalnız bu modeli sunan miner'lar (ör. `qwen/qwen3-14b`); büyük model token başına daha çok hesaplama | isteğe bağlı |
| `--claim` | Bakiye azalınca faucet'ten kendisi ister (değer almaz) | isteğe bağlı |
| `--yes` | "Başlansın mı?" diye sormadan başlar (değer almaz) | isteğe bağlı |
| `--ignore-fees` | Ağ ücretleri yüksekken de harcar (değer almaz) | kullanma |
| `--tip` | Kanal açma işlemine eklenen bahşiş (FLOP). Bloklar doluyken bahşişsiz işlem bloğa giremiyor; yüksek bahşiş sırayı öne alır, 0,1 çoğu zaman yeter. `--tip 0` kapatır, en çok 1. İadeye bunun iki katı, en çok 0,2 eklenir | yazma (varsayılan 0.1) |
| `--ignore-busy` | Ağ çok yoğunken, yani oturumların çoğu iadeyle biterken de başlar (değer almaz) | kullanma |
| `--rpc` | Bağlanılacak RPC ucu. Yazmazsan araç resmî ucu (wss://testnet.flop.network) dener, yanıt vermezse topluluk uçlarına (PublicNode, RubyNodes) geçer; yazarsan yalnız o kullanılır | yazma |
| `--skip-miner` | Adresini yazdığın miner bu çalıştırmada hiç seçilmez (virgülle birkaç adres). Kalıcı liste için `skip --add`; aşağıda | kendi madencin varsa |
| `--lang en` | İngilizce çıktı | — |

Nasıl birlikte çalışırlar: Araç her miner'ın istediği tutarı öğrenir. İstenen tutar `--per-session`'dan azsa yine `--per-session` kadar öder; fazlaysa `--max-per-session`'a kadar öder; daha fazlasını isteyen miner'ı atlar. `--max-per-session` yazmazsan ya da `--per-session`'dan küçük yazarsan sınır `--per-session` olur (`--per-session 2` tek başına 2 FLOP'luk oturum demek). `--budget` dolunca ya da `--sessions` sayısına ulaşınca durur.

### Hazır örnekler

Dosya adını kendi dosyanla değiştirip olduğu gibi kullan (Windows'ta yol `%USERPROFILE%\Downloads\flop-wallet-XXXX.json`).

Yeni cüzdan, ilk oturum (5 FLOP'luk ilk hibe, 5. adım):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1
```

Önerilen, ~10 FLOP bakiye: 2–3 FLOP'luk oturumlar, toplam 6 FLOP:

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3
```

~30 FLOP bakiye: 2–3 FLOP'luk on oturum, toplam 20 FLOP:

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 20 --sessions 10
```

Yalnız 14B miner'ları (token başına daha çok hesaplama; uygun miner yoksa `--model` kısmını sil):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 20 --sessions 10 --model qwen/qwen3-14b
```

Sormadan başla ve ücret 50 katın üstündeyken de harca (ücreti bilerek kabul ediyorsan):

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3 --yes --max-fee-multiplier 100
```

- Voucher nasıl yazılıyor? 16 Aralık'taki ağ yükseltmesinden beri (FLOP 17 Aralık'ta duyurdu) voucher, işlenen hesaplamaya göre: işlenen G_n × sabit fiyat (0,00000002), en fazla ödediğin tutar kadar. Örnek: 16 Aralık akşamı, yükseltmeden sonra 3 FLOP'luk, kısa yanıtlı bir oturum 2.809 G_n işledi ve 0,000056 voucher yazdı. Oturum tutarını büyütmek voucher'ı artırmaz, yalnız faucet hibesini büyütür (ödemenin 2 katı, günde en çok 10.000 FLOP). Voucher'ı artıran: daha çok oturum, uzun girdi ve daha büyük model (token başına 14B ~30, 8B ~17, 4B ~9 G_n). Miner'ın okuduğu (girdi) token da yazdığı token kadar hesaplama sayılır ve çok daha hızlı işlenir. FLOP, eski voucher'ları da bu formüle göre yeniden hesaplayacağını duyurdu. Araç her oturumda ve özette işlenen hesaplamayı ve yaklaşık voucher'ı yazar.
- Neden 2 FLOP? Kanal açma ücreti her oturumda aynı (17 Aralık'ta ~0,65 FLOP). Faucet ödediğinin 2 katını verdiği için 2 FLOP'luk oturum hibeyle kendi ücretini karşılar ve FLOP kazandırır; daha küçük tutarı miner'ların çoğu kabul etmiyor (17 Aralık'ta en ucuzları ~1,2 FLOP istiyordu). Günde en çok 3 hibe alındığı için her talepten önce birkaç oturum bitirmek daha çok FLOP getirir.
- Uzun girdi (0.1.21): araç her oturumda ~16 bin token'lık bir veri tablosu (uydurma veri) gönderir ve ayrıntılı bir analiz ister; yanıt en çok 1024 token. 0.1.26'ten beri 100 farklı görev var (kripto mumları, likidite havuzları, mağaza satışları, güneş santrali, kurye teslimatları, maç istatistikleri, sınav sonuçları, yıldız parlaklığı gibi): her oturum sıradaki görevi alır, tablosu da her seferinde yeniden üretilir; cüzdanlar listeye farklı yerden başlar. Böylece hep aynı soru gönderilmez. Fikir ve görevlerin 19'u malto'nun (@maltokripto) katkısı. 17 Aralık'ta 14B miner'larda iki oturum 2'şer FLOP'la 623 ve 624 bin G_n işledi (~0,0125 voucher); kısa soruyla bu 3–30 bin G_n'di. Tablo, miner'ın kanal hızına ve modelin bağlam sınırına göre kısalabilir (ekranda yazar). Değiştirmek için `--input-tokens` (0 = tablo yok, kısa soru). `--prompt "…"` ile kendi sorunu verirsen tablo gönderilmez.
- Araç senin sınırını aşmaz; miner daha azını isterse yine `--per-session` kadar öder. Sınırın altında uygun miner yoksa araç en ucuzunu ve gereken sınırı yazar (`miners` da gösterir).
- İşlem ücretleri bütçeye dahil değildir ve ağın yoğunluğuna göre değişir: sakin zamanda oturum başına ~0,01–0,05 FLOP, yoğunlukta 1 FLOP'u geçebilir (4 Aralık'ta işlem başına ~1 FLOP'a çıktı). FLOP 7 Aralık'ta ücretleri düzelten ağ yükseltmesini (1014049) yaptı: ücret çarpanı artık en fazla 100 kat. 12 Aralık'tan beri çarpan gün içinde sık sık 50 katı geçiyor; 14–16 Aralık'ta çoğunlukla 95–100 kattaydı. Ücretin büyük kısmı kanal açma işleminden gelir; bu işlem ağırdır: 14 Aralık'ta 85–99 katta her oturumda ~0,73–0,84 FLOP tuttu, oturum olmazsa iade işlemi ~0,66–1,35 FLOP daha (kapanışı miner gönderir). Araç harcamaya başlamadan bu iki ücreti yazar, özet satırında da o çalıştırmada ödenen ağ ücretini gösterir. 50 katın üstünde harcamayı tavsiye etmiyoruz: araç o zaman kanal açma ve iade ücretini yazar ve "Yine de devam edilsin mi?" diye sorar; `e` dersen o çalıştırmada 100 kata kadar harcar. `--yes` ile çalışırken 50 katın üstünde harcamaz; yine de harcamak için komutun sonuna `--max-fee-multiplier 100` ekle. Ücret voucher'a da faucet hibesine de sayılmaz. Kanal açma ücreti ödemenin dörtte birini geçerse araç uyarır; `--yes` ile çalışırken o zaman harcamaya başlamaz (yine de harcamak için `--ignore-fees`). Ücretler yüksekken beklemek daha iyi.
- Bir oturuma ödediğin tutarın ~%85'i miner'a, kalanı ağın validator ve denetim ücretlerine gider. Araç özette ödediğin tutarın tamamını "Harcanan" diye gösterir.

### Çok turlu oturum (`--turns`, 0.1.24)

Tek sorulu oturumda kanalın ödediğin hesaplama hakkının ancak küçük bir kısmı kullanılıyor. Çok turlu oturumda araç tek kanal açar, önce kısa bir selam, sonra o oturumun görevini (veri tablosu ve sorusu) ve ardından aynı tablo hakkında art arda sorular gönderir (tablonun türüne göre 70 sorudan seçilir; 8 turdan sonra sıradaki göreve geçer). `--turns` kadar turdan sonra kanalı kapatıp işi ödetir; daha çok iş için `--sessions`'ı artır.

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 12 --max-per-session 2 --budget 8 --sessions 5
```

- Neden 12 tur? Kanal açma ücreti (100 katta ~0,94 FLOP) oturum başına bir kez ödenir ve miner'ların asgarisi çoğu zaman 5 turun ödemesinden yüksektir. 12 tur, aynı açılış ücreti ve benzer ödemeyle 5 turun iki katından fazla hesaplama yapar (22 Aralık'ta ölçtük: 0,997 FLOP'a 17 milyon G_n, ~0,34 voucher; aynı gün 5 tur 0,90 FLOP'a 6,9 milyon G_n, ~0,14 voucher). Karşılığında oturum uzar ve bir tur miner tarafında kesilirse o oturumun bütün işi ödenmeden kalabilir (aşağıda "Risk"). Ağ çok yoğunken (20 Aralık'ta kabaca her 7 turdan biri kesildi) `--turns 5` daha güvenli: iş daha sık ödetilir.
- Miner seçimi (0.1.26): araç GitHub'daki miner listesinin tamamına ve topluluğun miner rehberine (hayesfloptribe.com) bakar; her miner'ı kendi imzalı kanıtı, zincirdeki boş yeri ve FLOPScan'deki son 2 saatiyle doğrular. Şu an ödeme alan, oturumlarının çoğu tamamlanan ve boş yeri olan miner'lar arasından ödeme, ağ ücreti ve süreye göre en çok voucher getireni seçer; aynı işi daha kısa sürede bitiren öne geçer. Bizimki kadar ödeyen son oturumların orada ne kadar iş bitirdiği de hesaba girer (0.1.27): ödemesi hep yapılan ama turları dakikalarca süren miner'lar sona kalır. Eşit derecede iyi olanlar arasından rastgele birini alır (0.1.27): herkes aynı anda aynı listeye baktığı için araç kullanıcıları ilk sıradaki miner'a yığılıyordu. Çok açık kanalı olmak artık elenme sebebi değil; yoğun ama çalışan miner'lar çoğu zaman en hızlıları. Bizim tutarımızla açılan kanalları geri çeviren miner'lar elenir (0.1.27): 23 Aralık'ta bir işletmecinin 74 miner'ı bir anda ~1,18 FLOP'luk kanallara hizmet vermeyi kesti (en az 23,70 FLOP istedi) ve iki saatte 346 kanal orada yandı, biri bizimdi. Araç, daha önce hizmet almış cüzdanların bu tutarla açtığı son kanallara bakar: miner'ın son üçünden ikisi ya da işletmecinin son onundan altısı geri çevrildiyse oraya gitmez. Listeyi görmek için: `node kfa.mjs miners --turns 12 --max-per-session 2` (her satırda tur, süre ve voucher tahmini yazar).

- Dolu görünen miner'lar (0.1.29): topluluk rehberi bir miner için "boş yeri yok" dediğinde araç o miner'ı aday listesine almıyordu. 26 Aralık'ta rehberdeki 14B ve üstü 1.399 miner'ın 631'i hazır, 433'ü dolu görünüyordu; dolu görünenler daha çok iş kapatan ve işini daha çok tamamlayan miner'lardı (24 saatte kapanan oturum ortancası 366'ya karşı 268, tamamlanma oranı ortancası %88'e karşı %78). Bu "dolu" sayımına miner'ın dağıttığı ama henüz kullanılmamış teklifler de giriyor; zincirde ise yeri olabiliyor. Araç kanalı açmadan önce zincirdeki boş yere kendisi bakar. 0.1.29'dan beri son 6 saatte ödeme almış "dolu" miner'lar da aday. Her biri yine kendi imzalı kanıtı, zincirdeki boş yeri ve FLOPScan'deki son 2 saatiyle doğrulanır. Aday sayısı arttığı için ilk tarama biraz uzar.

- Model fiyatı (0.1.29): bir turun kaç G_n ettiği modele bağlıdır (token başına 4B 9, 8B 17, 14B 30, 32B 66 G_n). Araç bu rakamı gateway'in fiyat listesinden okur; listede adı geçmeyen miner'ı önceki sürümler 14B sayıyordu. 4B bir miner'ın voucher tahmini bu yüzden iki kat fazla çıkıyor, penceresi ve çoğu zaman ödemesi de turlarının ihtiyacından büyük oluyordu. Artık her miner kendi modelinin rakamıyla planlanıyor; 14B miner'larda bir şey değişmedi.

- Ödeme ne kadar? Bu kanalın ödemesi miner'ın kanal hızına ve pencereye göre zincirde hesaplanır (kanal hızı × pencere × tarife) ve oturum kapanınca tamamı ödenir. Araç pencereyi istediğin tur sayısına göre seçer: 14B miner'larda tur başına ~0,06–0,07 FLOP, oturum başına da kanal hızına göre ~0,1–0,4 FLOP pay (hesap); 12 tur çoğu miner'da ~0,9–1,3 FLOP. `--max-per-session`'ı geçmez; geçecekse turları azaltır. `--per-session` bu modda kullanılmaz. Ağ ücreti buna ek: çok turlu kanalı açma işlemi tek sorulu oturumunkinden biraz pahalı (22 Aralık'ta 100 katta ~0,94 FLOP; araç başlarken yazar).
- Miner'ın asgarisi: miner'lar kanal başına asgari ödemeyi ağ ücretine göre yükseltiyor (20 Aralık'ta 100 katta bir miner en az 1,5 FLOP istedi). Araç asgariyi miner'ın reddinden ya da FLOPScan'de ödeme aldığı en küçük tutardan öğrenir. Asgari pencerenin ödemesinden yüksekse araç asgariyi öder (turlar yine `--turns` kadar). Asgari `--max-per-session`'ın üstündeyse miner atlanır; araç gereken sınırı yazar. Ücret 100 kattayken `--max-per-session 2` öneriyoruz.
- Ne kazandırır? Her tur ~1,4 milyon G_n işler (14B, tablo dolu bağlamla; 20 Aralık'ta bir 14B miner'da ilk tur 1,43 milyon G_n, 34 sn). Yanıtlar kısa tutulur (varsayılan 256 token, sorular da kısa yanıt ister): hesaplamanın neredeyse tamamı miner'ın okuduğu tablodan gelir, uzun yanıt ise turu yavaşlatır ve yoğun bir miner'ın kendi süre sınırına takılabilir. Voucher işlenen hesaplamaya göre yazılır (G_n × 0,00000002, en çok ödeme kadar). 20 Aralık ölçümü (ücret 100 kat): 5 turluk oturumlar 8B miner'da 1,0 FLOP'a 4.313.612 G_n (~0,086 voucher), 4B miner'da 0,25 FLOP'a 2.936.313 G_n (~0,059 voucher) işledi; aynı gün tek sorulu 14B oturumları ~1,15 FLOP'a ~1,38 milyon G_n (~0,028 voucher). 21 Aralık'ta bir 14B miner'da 5 tur 1,15 FLOP'a 7.105.473 G_n (~0,142 voucher) işledi; 22 Aralık'ta (0.1.26) 14B miner'larda 5'er turluk üç oturum 0,50 / 0,895 / 0,90 FLOP'a 7,08 / 7,07 / 6,89 milyon G_n işledi (her biri ~0,14 voucher, 32–47 dakika), aynı akşam 12 turluk bir oturum 0,997 FLOP'a 17.016.093 G_n (~0,34 voucher, 36 dakika). Miner'lar asgariyi ücretle yükselttiği için voucher şimdilik ödemenin %9–34'ü kadar (hesapça ~%40'a kadar çıkabilir).
- Ne kadar sürer? Kanal hesaplama hakkını zamanla açar: işlenen hesaplamayı ancak süresi geldikçe öder. İlk tablo kanal açılır açılmaz gider; sonraki her tur, kanal ondan önceki işi ödeyebilecek duruma gelince. Turlar bitince araç son turun işi de ödenebilir olana kadar birkaç dakika bekler ve kanalı kapatır. Kanal hızı orta (ör. 5438) olan bir 14B miner'da turlar ~8 dakika arayla gider; 5 turluk oturum ~45 dakika sürer (20 Aralık'ta bir 8B miner'da ~30 dakika). 12 tur, kanal hızı ~15 bin olan bir miner'da 36 dakika sürdü (22 Aralık); orta hızda (5–7 bin) hesapça ~70 dakika, en uzun ~1,5 saat. Araç başlarken beklenen süreyi yazar. Pencere açık kalsın, bilgisayar uyumasın.
- Oturum başına tek kanal (0.1.26): kanal bir turu daha ödeyemeyecek duruma gelirse araç oturumu orada bitirip kanalı kapatır, aynı miner'da ikinci kanal açtırmaz. Miner'ın boş yerini kanalı açmadan hemen önce bir daha okur; dolmuşsa ücret ödemeden sıradakine geçer, az yeri kalan yerine boş yeri bol olanı seçer. Yine de son saniyede dolan miner'da açma işlemi zincirde başarısız olabilir ve ücreti gider; bu üst üste iki kez olursa araç durur.
- Boş duran kanal: miner'lar iş gelmeyen kanala ayırdıkları kapasiteyi geri alabiliyor; böyle bir kanal artık ödeme yapamaz. 22 Aralık'ta iki oturumumuz ilk büyük turu 5–8 dakika beklerken böyle yandı. O gün baktığımız 50 miner'da geri alınan 589 kanalın 570'inde hiç iş yoktu, 15'inde tek tur vardı; bu yüzden 0.1.26 ilk tabloyu bekletmeden gönderir. Yine de olursa araç bunu hemen görür, oturumu bitirir ve o miner'ı 6 saat seçmez; kilitli tutar pencere bitince iade edilir.
- Miner kısa süre yanıt vermezse (0.1.26): araç en çok 15 dakika bekler ve aynı turu yeniden gönderir; kısa internet kesintisinde de öyle. 22 Aralık'ta bir miner 3. turda "şu an ulaşılamıyorum" dedi, 3 dakika içinde geri geldi; önceki sürümlerde bu, oturumun bütün işini ödenmeden bırakıyordu. Turun yanıtı gelip onayı miner'a ulaşmazsa ya da miner o an zinciri okuyamadığı için geri çevirirse (401) araç onayı saklar ve yeniden gönderir. Miner geri gelmezse ya da kanala yeni tur almıyorsa araç o ana kadarki işi ödetmek için kanalı kapatmayı dener.
- Miner'ın kapasitesi oturum sırasında zincirden düşerse (21 Aralık'tan beri GPU ölçümüyle yenileniyor) kanal o an ödeme yapamaz; araç geri gelmesini en çok 15 dakika bekler.
- Araç başlarken her miner için planı yazar: tur sayısı, pencere (dakika), ödeme, hedef G_n ve görev. Turlar bitince ya da pencere dolunca kanalı işbirliğiyle kapatır; sonunda "Tamam ✓ çok turlu oturum kapandı" ve işlenen hesaplamayı yazar.
- Durdurmak: Ctrl+C'ye bir kez basarsan süren tur bitince kanal kapatılır ve o ana kadarki iş ödenir (en çok ~10 dakika: kanalın o işi ödeyebilir duruma gelmesi beklenir). İki kez basarsan hemen çıkar; kanal sonra `recover --send` ile iade edilir.
- Risk: Bir tur miner tarafında yarıda kalırsa (yoğun miner turu kendi süre sınırında, ~4 dakikada kesebiliyor) SDK kanalı ortak kapanışla kapatmaz. O ana kadarki iş için ödemeyi miner talep edebilir ama 20 Aralık'ta talep eden olmadı: 12 tur, 17,65 milyon G_n işlendi, 13. tur kesildi ve iş ödenmedi (voucher da yazılmaz). Bu yüzden araç işi `--turns` turda bir ödetir; bir tur miner'ı 2,5 dakikadan uzun meşgul ederse de sonraki turları yaklaşık yarı boy bir tabloyla sürdürür (0.1.27); bu ikinci kez olursa ya da tur 200 saniyeyi geçerse kanalı kapatıp o ana kadarki işi ödetir. Turu kesen ya da çok yavaş miner 6 saat seçilmez. Miner kanal açıldıktan sonra hiç hizmet vermezse (asgariyi istemesi dahil) ya da bir tur kesilirse ödeme kanalda kilitli kalır; pencere bitince (en çok ~1,5 saat) `recover --send` ya da bir sonraki `spend` iade eder. İade işleminin ücreti (100 katta ~0,7–1,4 FLOP) kanaldaki tutara yakın ya da ondan fazlaysa araç iadeyi göndermez; para kanalda bekler, ücret düşünce alınır.
- Faucet: sonraki hibe için son hibeden beri miner'lara en az 0,425 FLOP geçmeli. Oturum ödemesi ~0,5 FLOP'un altındaysa (az tur ya da yavaş miner) bir oturum yetmeyebilir; iki oturum yeter.
- Ölçümler yukarıda (20–22 Aralık). Sorun çıkarsa `--turns`'ü kaldırman yeterli; araç tek sorulu oturumla devam eder.

### Aynı anda birkaç oturum (`--parallel`, 0.1.27)

Çok turlu oturumun süresinin çoğu beklemekle geçer: kanal, hesaplama hakkını zamanla açar. `--parallel 3` ile araç aynı cüzdanla aynı anda üç oturum sürdürür ve aynı sürede üç katı iş yapar. 23 Aralık'ta ölçtük: yan yana üç oturum 27 dakikada 51,3 milyon G_n işledi (voucher ≈ 1,03; 3,11 FLOP ödeme, ücret çarpanı 100 katken 2,83 FLOP ağ ücreti); tek oturum aynı sürede 17,1 milyon G_n işler. Miner'lar yavaşsa ya da bir oturum olmazsa kazanç düşer: aynı gün altışar oturumluk iki denememiz 56 dakikada 86,9 ve 49 dakikada 57,4 milyon G_n işledi. Oturum başına ödeme ve ağ ücreti değişmez; FLOP'un da o kadar hızlı harcanır.

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 12 --max-per-session 2 --budget 8 --sessions 6 --parallel 3
```

- Her oturum ayrı bir miner'a gider (adresinden belli oluyorsa ayrı bir sunucuya da) ve listeden kendi görevini alır.
- Kanallar birer birer açılır: araç sıradaki oturumun miner'ını, öncekinin kanalı açılınca aynı taramadan seçer; üçünün birden başlaması birkaç dakika sürer. Tarama 5 dakikadan eskiyse yalnız en iyi 40 miner'ı yeniden kontrol eder (yarım dakika kadar), hepsine en çok 90 dakikada bir bakar. Biri bitince yerine yenisi başlar, toplam `--sessions` kadar.
- Satır başındaki [1], [2], [3] oturumun numarasıdır; satırlar karışık gelir, normal.
- `--budget` ve `--sessions` toplam içindir; süren oturumların ödemesi de bütçeden sayılır.
- Bakiye: ağ ücreti 100 kattayken bir oturum toplam ~2 FLOP (ödeme ~1, kanal açma ~0,94). Üç oturum için en az ~7 FLOP olsun; yetmezse araç açabildiği kadarını sürdürür.
- Bir oturumun olmaması ötekileri etkilemez. Üst üste iki oturum olmazsa araç yeni oturum açmaz, sürenleri bitirip ödetir.
- Durdurmak: Ctrl+C'ye bir kez basarsan süren oturumların her biri turunu bitirip kapanır ve ödenir; iki kez basarsan hemen çıkar, kanallar sonra `recover --send` ile iade edilir.
- Neden 3? Hibe harcadığının 2 katı olduğu için FLOP'u hızlı harcamak bir sonraki hibeyi öne alır; yan yana 3 oturum bunu 3 kat kısaltır. En çok 5 yazabilirsin.
- Aynı cüzdanla iki pencerede iki `spend` çalıştırma: araç ikincisini başlatmaz. Aynı anda birden çok oturumun yolu `--parallel`.

### Daha uzun oturum (`--long-window`, 0.1.29)

Çok turlu oturumda araç kanalın penceresini en çok 3.600 blok seçer (yaklaşık 1,5–2 saat). `--long-window` ile bu sınır 7.200 bloğa çıkar. Araç bir oturumu yine en çok 3 saatle sınırlar: blok süresi 1,5 saniyenin üstündeyse pencere 7.200 bloktan kısa kalır (1,75 saniyede ~6.170 blok).

```
node kfa.mjs spend --keystore ~/Downloads/flop-wallet-XXXX.json --turns 30 --max-per-session 3 --budget 9 --sessions 3 --long-window
```

- Ne kazandırır? Kanal açma ücreti oturum başına bir kez ödenir (100 katta ~0,94 FLOP ve bahşiş); miner'ın asgari ödemesi de pencereyle değişmez. Pencere uzayınca aynı ücrete, çoğu zaman da aynı asgariye daha çok tur sığar. Aracın kendi planına göre (ücret 100 kat, 14B model, kanal hızı ~8 bin): kısa pencerede 16 tur, ~1,16 FLOP ödeme, ~0,51 voucher; uzun pencerede 27–34 tur, ~1,9–2,3 FLOP ödeme, ~0,85–1,07 voucher. Aralık, 3 saate kaç blok sığdığına bağlı: blok süresi 1,9 saniyeyken 27, 1,5 saniyeyken 34 tur. Açılış ücreti ve bahşişle birlikte FLOP başına voucher %27–38 artar. Asgari ödemesi yüksek bir miner'da (ör. 5 FLOP) aynı ödemeyle 1,7–2,1 kat iş alınır. Hızlı kanallarda fark küçülür: hız ~16 binde 33 yerine 40 tur (FLOP başına ~%7), 32 bin ve üstünde fark yok; 40 tur sınırı pencereden önce dolar. Bunlar plan rakamı: gerçekleşen iş miner'a ve ağa göre daha az olabilir.
- Gördüğümüz örnek: 26 Aralık'ta bir A6000 miner'ında başka bir ajanın 7.200 blokluk kanalı tek oturumda 39 tur, 51.991.469 G_n işleyip kapandı (5,35 FLOP ödeme, voucher ≈ 1,04). Aynı ödeme o miner'da 3.600 blokla en çok ~29 milyon G_n alır. Bu seçenekle kendi ölçümlerimiz geldikçe buraya yazacağız.
- `--turns`'ü de büyüt (25–40): pencereyi tur sayısı belirler; 12 turluk oturum çoğu miner'da zaten 3.600 bloğa sığar ve o zaman seçenek bir şey değiştirmez (yavaş kanallarda 12 tura yer açar).
- Bedeli: oturum daha uzun sürer (bilgisayar o süre açık ve uyanık kalmalı), ödeme büyür (`--max-per-session` yetmeli), bir tur miner tarafında kesilirse ödenmeden kalabilecek iş de büyür ("Risk", yukarıda). Ağ çok yoğunken kullanma. Yazmazsan her şey eskisi gibi.
- Zincir daha kısa bir üst sınır koyarsa araç ona uyar; başlarken "Uzun pencere açık: bir oturumun kanalı en çok … blok (~… saat) açık kalabilir" diye yazar.
- Para harcamadan planları görmek için: `node kfa.mjs miners --turns 30 --max-per-session 3 --long-window`.

### Kendi madencin varsa: atlama listesi (`skip`, 0.1.29)

Hem miner çalıştırıyor hem bu aracı kullanıyorsan ajan cüzdanının kendi madencine ödeme yapmasını istemezsin: FLOP'un airdrop taslağı "yapay etkinlik" diye işaretlenen hesapları dışarıda bırakıyor ve kendi madencine kendi ajanından iş göndermek böyle görünebilir (kesin kural yayımlanmadı; biz uzak duruyoruz). Madencinin adresini bir kez listeye ekle:

```
node kfa.mjs skip --add 5MADENCI_ADRESIN
```

- Araç listedeki miner'a istek göndermez, onu sıralamaya almaz ve ona ödeme yapmaz (`miners` ve `spend`). Her çalıştırmanın başında "İsteğinle atlanan miner: 1 adres (1 tanesi aday listesindeydi)…" diye yazar.
- Listeyi görmek: `node kfa.mjs skip` · listeden çıkarmak: `node kfa.mjs skip --remove <adres>` · yalnız bir çalıştırma için: komutun sonuna `--skip-miner <adres>` (virgülle birkaç adres yazılabilir).
- Adresin tamamını yaz (5 ile başlayan 48 karakter). Araç adresin sağlamasını denetler; tek harfi yanlış adresi kabul etmez.
- Liste bu bilgisayarda, kayıt defterinin yanında durur (`~/.kriptolia-flop-agent/skip-miners.json`); güncelleme ona dokunmaz, başka bilgisayarda yeniden eklemen gerekir. Dosya bozulursa araç miner seçmeden durur ve ne yapacağını yazar.

## 8. Durum ve kurtarma

```
node kfa.mjs status  --keystore ~/Downloads/flop-wallet-XXXX.json
node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait
```

- `status`: bakiye, tamamlanan oturumlar, ödemesi henüz kesinleşmemiş oturumlar, bekleyen kanallar.
- `recover --wait`: pencereyi erken kapattıysan bekleyen kanalı izler, süresi dolunca parayı geri alır.

Araç her kanalı açmadan önce bilgisayarındaki bir kayıt defterine yazar (`~/.kriptolia-flop-agent`), böylece hiçbir kanal unutulmaz. Bu klasörü paylaşma.

## 9. Güncelleme

Yeni sürüm çıkınca araç komutun sonunda "Yeni sürüm var" diye yazar. FLOP ağı güncellenip aracın eski sürümü çalışamazsa da "FLOP ağı güncellendi … Aracı güncelle" der. İkisinde de:

**31 Aralık: FLOP ağı yeni sürüme geçti (runtime 1014062, TSİ 06:34). 0.1.30 ve önceki sürümler artık işlem yapamaz ("FLOP ağı güncellendi … Aracı güncelle" yazar); 0.1.31'e geçmen gerekiyor.** 0.1.31 FLOP'un yeni SDK'sıyla (0.20.0) çalışır. Yeni ağda yüksek bahşiş sırayı öne alıyor; açılışlar üst üste bloğa giremezse araç hangi `--tip`'i yazacağını söyler.

28 Aralık: 0.1.30 yalnız `claim`'i değiştirdi: faucet'in ödemeden düşürdüğü talep yarım saat yerine 5 dakikada bırakılır.

27 Aralık: 0.1.29 FLOP'un SDK 0.19.0 sürümüyle çalışır ve kanal işlemlerini 32 blok ömürle imzalar (ağ yavaşken açılışların doğrulanamaması yüzünden; aşağıda "Sık karşılaşılanlar").

21 Aralık: ağ yeni sürüme (runtime 1014058) geçti; 0.1.24 öncesi sürümler artık işlem yapamıyor ("FLOP ağı güncellendi … Aracı güncelle" yazar). 0.1.24 FLOP'un yeni SDK'sıyla (0.18.0) çalışır.

16 Aralık: ağ yeni sürüme (runtime 1014057) geçti; 0.1.18 ve öncesi çalışmıyor. Bu sürümle voucher işlenen hesaplamaya göre yazılmaya başladı (FLOP 17 Aralık'ta duyurdu); 0.1.21 her oturumda uzun bir ölçüm tablosu göndererek çok daha fazla hesaplama alır.

Mac (Terminal), tek komut:

```
cd ~/Downloads && curl -fsSL -o flop-agent-main.zip https://github.com/kriptolia/flop-agent/archive/refs/heads/main.zip && unzip -oq flop-agent-main.zip && cd flop-agent-main && npm install && node kfa.mjs --version
```

Son satırda yeni sürüm numarasını görmelisin. Komut aracı `~/Downloads/flop-agent-main` klasörünün üstüne yazar; ilk kurulumda başka bir klasör kullandıysan bundan sonra bu klasörü kullan.

Windows:

1. [github.com/kriptolia/flop-agent](https://github.com/kriptolia/flop-agent) → "Code" → "Download ZIP".
2. Zip'e sağ tıkla → "Tümünü ayıkla" → hedef olarak eski klasörü seç (genelde `İndirilenler\flop-agent-main`) → "Ayıkla". Aynı adlı dosyalar sorulursa "Hedefteki dosyaları değiştir".
3. `kfa.mjs` dosyasının olduğu klasörde adres çubuğuna `cmd` yaz, Enter, sonra:

```
npm install
node kfa.mjs --version
```

- Cüzdan dosyan (`flop-wallet-….json`) ve kayıt defterin (`~/.kriptolia-flop-agent`) araç klasörünün dışında durur; güncelleme onlara dokunmaz.
- Eski klasörü silmene gerek yok, üzerine yazmak yeterli. Cüzdan dosyanı araç klasörünün içine koyduysan klasörü hiç silme.
- Araç yeni sürümü 6 saatte bir GitHub'a bakarak öğrenir. Bunu kapatmak istersen `KFA_NO_UPDATE_CHECK=1` ortam değişkenini kullan.

## Sık karşılaşılanlar

- **"FLOP ağı güncellendi ve aracın bu sürümü yeni ağla çalışamıyor"**: FLOP ağın çalışma sürümünü yükseltti; aracın eski sürümü yeni ağı tanımıyor. Aracı güncelle (9. adım), sonra komutu yeniden çalıştır. Kanallardaki paran güvende; yarım kalan kanal varsa güncel sürümle `recover --wait` çalıştır.
- **"Yeni sürüm var"**: aracın yeni sürümü yayında. 9. adımla güncelle.
- **"Ağ ücretleri şu an çok yüksek"**: ağ yoğun; bir oturumun işlem ücreti ödemesinin dörtte birini geçiyor. Birkaç saat sonra tekrar dene. Yine de harcamak istersen "Başlansın mı?" sorusuna e yaz; `--yes` ile çalışıyorsan komutun sonuna `--ignore-fees` ekle.
- **"Ağ ücreti çarpanı şu an …x. 50 katın üstünde harcamayı tavsiye etmiyoruz"**: ağ çok yoğun; kanal açma ve iade ücreti aynı satırda yazar. Beklemek daha iyi; yine de harcamak istersen "Yine de devam edilsin mi?" sorusuna `e` yaz (`--yes` ile çalışıyorsan komutun sonuna `--max-fee-multiplier 100` ekle).
- **"Ağ ücreti çarpanı şu an …; FLOP'un SDK'sı 50x üstünde yeni oturum açmıyor"**: oturum açılmadı, hiçbir şey ödenmedi. Bir süre sonra tekrar dene ya da yukarıdaki gibi `--max-fee-multiplier 100` ekle.
- **"Şu an ödeme yapılabilecek uygun miner yok"**: birkaç dakika sonra tekrar dene. Sınırın düşükse ekranda yazan `--max-per-session` değerini kullan.
- **"FLOPScan şu an yanıt vermiyor"**: explorer geçici olarak kapalı; araç veri olmadan ödeme yapmaz. Biraz sonra tekrar dene.
- **"Ağ blokları geç kesinleştiriyor"**: zincir yavaş; araç kendisi bekler.
- **"İade için bekleniyor"**: miner yanıt vermedi; araç süre dolunca parayı geri alır. Pencereyi kapatma.
- **"… tur için ~… dk bekleniyor: kanal hesaplama hakkını zamanla açıyor"** ve **"Kapatmadan önce ~… dk bekleniyor"** (`--turns`): normal; kanal yapılan işi ancak süresi geldikçe ödeyebilir. Pencereyi kapatma.
- **"Miner şu an yanıt vermiyor (…)"** (`--turns`): miner'ın sunucusu ya da bağlantı kısa süre kesildi. Tur işlenmedi, bir şey kaybolmadı; araç en çok 15 dakika bekler ve aynı turu yeniden gönderir. Pencereyi kapatma.
- **"Miner bu kanala ayırdığı kapasiteyi geri almış"** (`--turns`): kanal artık ödeme yapamaz; o oturumun işi ödenmez, kilitli tutar pencere bitince iade edilir. Araç o miner'ı 6 saat seçmez ve sıradakine geçer.
- **"Miner bu kanala yeni tur almıyor"** (`--turns`): araç kanalı o ana kadarki iş için kapatıp ödetir.
- **"Miner'ın zincirdeki kapasitesi şu an görünmüyor"** (`--turns`): miner'ın kapasitesi yeniden ölçülüyor olabilir; kanal o gelmeden ödeme yapamaz. Araç en çok 15 dakika bekler; gelirse devam eder ya da kanalı kapatıp ödetir, gelmezse kilitli tutar pencere bitince iade edilir. Pencereyi kapatma.
- **"FLOP SDK'sının oturum kaydında, aracın kaydında olmayan bir kanal bulundu"**: 0.1.24'te kanal bir turu daha ödeyemez duruma gelince SDK aynı miner'da ikinci bir kanal açabiliyordu ve araç bunu görmüyordu. 0.1.26 böyle kanalları bulup bekleyenlere ekler; süresi dolunca diğerleri gibi iade edilir. Bir şey yapman gerekmez.
- **"Kanal kapanışı doğrulanamadı"** (`--turns`): bir tur yarıda kaldı ya da miner kapanışı imzalamadı. Kilitli tutar pencere bitince iade edilir: `recover --send` ya da sonraki `spend`.
- **"Miner yanıt verdi ama ödemeyi zincire yazdığı doğrulanamadı"**: araç kanalı izler; miner öderse oturum sayılır, ödemezse para iade edilir. Kanal kapanıp ödeme FLOPScan'de henüz görünmüyorsa araç bunu yazar; ödeme sonradan görünürse bir sonraki `status`, `claim` ya da `spend` oturumu tamam sayar.
- **"Faucet vermedi"**: önceki hibeden sonra en az 0,425 FLOP ödeme kesinleşmemiş ya da 24 saatlik sınırlardan birine ulaşılmış olabilir. Bir oturum tamamla, sonra yeniden dene.
- **"Bu cüzdan faucet'in 24 saatlik hibe sınırına ulaştı"**: bu cüzdan son 24 saatin hibe sınırına ulaştı (31 Aralık'ta 10.000 FLOP; 17 Aralık'ta 100'dü). Araç bir sonraki talep saatini senin saatinle yazar; o saatten sonra `claim`'i yeniden çalıştır.
- **"Faucet hibe vermedi: … en az 0,425 FLOP kesinleşmiş ödeme görünmüyor"**: önceki hibeden sonra yeterli kesinleşmiş ödeme yok. Önce `spend` ile bir oturum tamamla (yarım kalan varsa `recover --wait`), sonra `claim`.
- **"… oturumun ödemesi henüz kesinleşmedi"**: miner kapanışı imzalamadığı için ödeme itiraz süresinde bekliyor. Süre dolunca bir sonraki `claim` ya da `spend` bunu kendisi kesinleştirir; beklemek istersen `recover --wait`.
- **"Faucet'in herkes için ortak günlük sınırı doldu"**: faucet'in toplam günlük bütçesi bitti; senin cüzdanınla ilgisi yok. Yazılan saatten sonra `claim`'i yeniden çalıştır; araç aynı talebi gönderir.
- **"Faucet'in önündeki Cloudflare bu bağlantıyı engelledi"** (HTTP 403): istekler faucet'e ulaşmadan engelleniyor. Tekrar tekrar denemek işe yaramaz; birkaç saat sonra bir kez dene, sürerse FLOP'un düzeltmesi gerekir.
- **"Faucet'in kapasitesi dolu" / "Faucet meşgul"**: faucet yoğun saatlerde bu cevabı sık veriyor; hiçbir şey ödenmemiştir. Kapasite doluysa araç aynı talebi yeniden gönderir, faucet'in kuyruğu doluysa yeni bir talep numarasıyla dener (FLOP'un tarifi). Daha uzun denemesi için komutun sonuna `--retry-minutes 180` ekle (3. adım; geceye bırakacaksan 600). Olmazsa birkaç saat sonra tekrar dene. Önceki hibenin tamamını harcaman gerekmiyor; bir ücretli oturum yeterli.
- **"Talep faucet'in sırasında"**: faucet talebini aldı ve sıraya koydu; hibe sırası gelince cüzdana gönderilir. Araç birkaç dakika bekler; o arada gelmezse birkaç dakika sonra `claim`'i yeniden çalıştır: araç aynı talebi sorar ve sonucu gösterir. Çift hibe olmaz. Faucet talebi ödemeden sıradan düşürürse ("Faucet hibeyi gönderemedi, hiçbir şey ödenmedi") araç bunu yazar ve yeni bir numarayla yeniden ister; yoğun saatlerde bu birkaç kez olabilir. En kolayı `--retry-minutes 180`: araç hibe gelene kadar kendisi sürdürür.
- **"Faucet … dakikadır bu talebin durumuna HTTP 502 veriyor"** (0.1.28): faucet talebi sıraya almış ama ödemeden düşürmüş, bunu da aracın okuyabileceği bir cevapla söylemiyor: talebin durumu sorulduğunda yalnızca HTTP 502 geliyor. 24–25 Aralık'taki faucet kesintisinde bir talep bütün gece böyle "sırada" göründü; yeni imzalanan talep ilk çalıştırmada ödendi. FLOP'un rehberinde bu uçtaki 502 "hibe gönderilemedi, yeni talep imzala" demek. 27–28 Aralık'ta bir cüzdanda 13,7 saatte 8 talep sıraya alındı, hiçbiri ödenmedi; faucet yoğunken bu sık oluyor. Araç bu cevabı en az 5 dakika boyunca ve en az beş kez alır (0.1.30; öncesinde yarım saat), arada "sırada" ya da "ödendi" cevabı hiç gelmezse eski talebi bırakır ve yenisini kendisi imzalar; `claim`'i yeniden çalıştırman ya da `--retry-minutes` ile açık bırakman yeter. Beklemek istemezsen komutun sonuna `--new` ekle: kayıtlı talebi hemen bırakır. Eski talep ödendiyse hibesi zaten cüzdanındadır; bırakmak onu geri almaz. Geç ödenirse de araç bunu bakiyeden görür. 0.1.27 ve öncesi bu takılmadan kendiliğinden çıkamaz; aracı güncelle.
- **"Faucet sonucu belirsiz"**: talebin kayıtlı kalır ve bir sonraki `claim`'de aynen gönderilir; çift hibe olmaz.
- **"Faucet şu an kimseye hibe göndermiyor"**: faucet ödemeleri bir süre durdurmuş (22 Aralık'ta birkaç dakika sürdü); hiçbir şey ödenmedi. `--retry-minutes 180` ile araç bekleyip kendisi sürdürür.
- **"Hibe cüzdana geldi … (talep sıradaydı)"**: faucet talebini sıraya almıştı; sonraki cevaplar "kapasite dolu" olsa da hibe bakiyeye geldi, araç bunu görüp durdu.
- **"Bu talebin hibesi daha önce gelmiş"**: kayıttaki talep önceki bir çalıştırmada ödenmiş; araç son harcaman için hemen yeni bir talep gönderir.
- **"Bu cüzdanla başka bir kfa komutu çalışıyor"**: aynı cüzdanla iki komut aynı anda kayıt defterine yazarsa kayıtlar silinebilir; araç ikincisini başlatmaz. Öbür komut bitince yeniden çalıştır ya da önce o pencerede Ctrl+C. `status` bu sırada da çalışır, yalnız okur.
- **"… kanal açılmadan doldu (zincirde boş kapasitesi kalmadı)"**: miner o arada başka agent'larla doldu; araç kanalı açmadan, hiçbir şey ödemeden sıradaki miner'a geçer.
- **"Ağ şu an çok yoğun: son 2 saatte miner'lara açılan kanalların yalnız %… ödendi"**: araç kanal açmadan önce FLOPScan'den ağın son 2 saatine bakar; oturumların çoğu iadeyle bitiyorsa senin oturumların da büyük ihtimalle olmaz ve kanal açma ücreti boşa gider. 30–60 dakika sonra tekrar dene. Yine de denemek istersen soruya e yaz (`--yes` ile çalışıyorsan `--ignore-busy` ekle).
- **"Üst üste 2 oturum olmadı; ağ ya da miner'lar şu an çok yoğun olabilir"**: kanal açılıp olmayan iki oturumdan sonra araç durur ki ücret boşa gitmesin. Paran iade edilir; 30–60 dakika sonra yeniden çalıştır.
- **"İsteğinle atlanan miner: … adres (… tanesi aday listesindeydi)"** (0.1.29): atlama listendeki ya da `--skip-miner` ile yazdığın miner'lar; araç onlara istek göndermez, ödeme yapmaz. İkinci sayı 0 ise o adres aracın baktığı listelerin hiçbirinde yok (zaten seçilmezdi; adresi yine de bir kontrol et). Ayrıntı: 7. adımda "Kendi madencin varsa".
- **"Atlama listesi okunamadı"** (0.1.29): `~/.kriptolia-flop-agent/skip-miners.json` bozulmuş. Araç, atlamasını istediğin miner'ı yanlışlıkla seçmemek için miner seçmeden durur. Dosyayı sil ve miner'ları `skip --add` ile yeniden ekle.
- **"Uzun pencere açık: …"** (0.1.29): komutta `--long-window` var; oturumların kanalı 7.200 bloğa ya da 3 saate kadar açık kalabilir ve oturum daha uzun sürer. Ayrıntı: 7. adımda "Daha uzun oturum".
- **"Bahşiş: kanal açma işlemine 0.1000 FLOP eklenir"** (0.1.28): ağ yoğunken bloklar bahşişli işlemlerle doluyor, bahşişsiz bir işlem iki dakikalık süresinde sıra bulamayıp düşüyor (24 Aralık'ta 14 bloğa giren 2.860 işlemin 2.859'u bahşişliydi). Araç bu yüzden kanal açma işlemine 0,1 FLOP bahşiş ekler; bahşiş ağ ücretine ektir, yalnız işlem bloğa girerse ödenir ve özet satırında "Ağ ücretleri"nin içindedir. 31 Aralık'taki ağ güncellemesinden beri daha yüksek bahşiş sırayı öne alıyor, ama 0,1 çoğu zaman yetiyor: o sabah 61 blokta 0,09–0,11 FLOP bahşişli açılışlar ortanca 7 blokta (yaklaşık 14 saniye), 0,2–0,5'lik olanlar 5 blokta girdi. Başka bir tutar için komutun sonuna `--tip 0.2`, kapatmak için `--tip 0` ekle.
- **"Üst üste 4 kanal açılamadı; hiçbirinde ödeme ya da ücret çıkmadı"** (0.1.28): kanal açma işlemleri bloğa giremiyor. Hiçbir şey ödenmedi, iade edilecek bir şey de yok. Mesajın devamı nedenini söyler: **"bahşişin bloğa girmeye yetmiyor"** diyorsa aracın yazdığı tutarı kullan (ör. `--tip 0.2`); araç her seferinde bir öncekinin iki katını önerir, en çok 0,5. **"bahşişin zaten yüksek"** diyorsa ağ çok sıkışık: 30–60 dakika sonra yeniden çalıştır ya da aracın yazdığı `--rpc` ucunu dene.
- **"Kanal açılmadı (4003: Client error: … State already discarded …)"** (0.1.27 ve öncesi) / **"Kanal açılmadı: önceki bir işlemin kaydı kapatılamadı, çünkü bağlanılan düğüm o saatin bloklarını artık tutmuyor"** (0.1.28): önceki bir çalıştırmada kanal açma işlemin bloğa giremedi ve kaydı açık kaldı; FLOP o kayıt kapanmadan yeni kanal açtırmıyor, kapatmak için gereken eski blokları da resmî düğüm tutmuyor. Hiçbir şey ödenmedi. Komutun sonuna `--rpc wss://flop-testnet-rpc.publicnode.com` ekleyip bir kez çalıştır: o uç eski blokları tutuyor, kayıt kapanır, sonraki çalıştırmalar eskisi gibi gider. 0.1.28 bu kaydı çoğu zaman kendisi kapatır ve "Önceki çalıştırmadan kalan bir kanal açma kaydı kapatıldı" yazar.
- **"Üst üste 4 kanal açılamadı; hiçbiri ağa gönderilemedi"** (0.1.28): açılışların hiçbiri gönderilmeden durdu (satırlarında nedeni yazar): sorun bahşişte değil, bağlanılan düğümde ya da miner'larda. Hiçbir şey ödenmedi. Birkaç dakika sonra yeniden çalıştır; sürerse aracın yazdığı `--rpc` ucunu ekle.
- **"… kanalı geç onayladı ya da hazır değildi; 6 saat boyunca seçilmeyecek"**: miner kanalı çok geç onayladı ya da onaydan sonra "hazır değilim" dedi; araç onu 6 saat seçmez.
- **"Aynı sunucudaki … miner de 6 saat seçilmeyecek"**: aynı operatörün aynı sunucudaki miner'ları birlikte tıkanır; biri kanalı onaylamayınca araç komşularını da 6 saat seçmez.
- **Miner listesinde "aşırı yüklü (son kanallarından … hâlâ açık)"**: miner'ın son kanallarının yarısından fazlası hâlâ açık, yani işini yetiştiremiyor; yeni oturum büyük ihtimalle bekleyip olmaz. Araç onu o sırada seçmez (çok turlu oturumda bu tek başına elenme sebebi değildir).
- **Miner listesinde "işi durmuş görünüyor"** (`--turns`): miner'ın en az 10 kanalı açık ama 15 dakikadan uzun süredir hiç ödeme almamış; yeni oturum büyük ihtimalle olmaz. Araç onu o sırada seçmez.
- **"Yeni oturum açılmayacak; süren … oturum bitirilip ödeniyor"** (`--parallel`): bütçe ya da bakiye bitti, üst üste oturum olmadı ya da bir hata çıktı (nedeni bir üst satırda ya da sonda yazar). Süren oturumların işi yanmaz; pencereyi kapatma.
- **"İade gönderildi ama … sonucu görülemedi"**: ağ blokları geç kesinleştiriyor. İade büyük ihtimalle gelir; araç sonraki komutta yeniden bakar.
- **"… eski kanalda toplam … FLOP bekliyor: iade ücreti şu an her birindeki tutara göre çok yüksek"**: yarım kalmış kanallarındaki para duruyor, ama iade işleminin ağ ücreti geri gelecek tutara yakın ya da ondan yüksek (ücret işlem bloğa girene kadar da artabiliyor); araç göndermez. Ücret düşünce `recover --send` ya da bir sonraki `spend` / `claim` geri alır.
- **Miner listesinde "kapasitesi aşırı dolu"**: bu miner'ın son bir saatteki kanallarının en az dörtte birinde kapasite yok (yer ayıramamış ya da geri almış); böyle kanallar ne yanıt alır ne ödenir, süre dolunca iade olur. Araç onu o sırada seçmez.
- **Miner listesinde "bu tutarda ödemeyle açılan son kanalları geri çevirmiş"** (`--turns`): daha önce hizmet almış cüzdanların bu tutarla açtığı son kanallara bu miner (ya da işletmecisinin öteki miner'ları) hizmet vermemiş. Araç oraya kanal açmaz; miner yeniden hizmet vermeye başlayınca listeye kendisi döner.
- **"Miner bu ödemeyle hizmet vermiyor: kanal başına en az … FLOP istiyor"** (`--turns`): miner kanalı az bulup geri çevirdi. Tutar kanalda kilitlidir, pencere bitince iade edilebilir. Araç istenen tutarı işletmecinin bütün miner'ları için 24 saat hatırlar ve `--max-per-session` değerini aşıyorsa oraya gitmez.
- **"Ayrıntı (…)"**: oturum olmayınca SDK'nın altta yatan hata mesajı. Sorun bildirirken bu satırı da ekle.
- **"İşlenen hesaplama: … (FLOPScan kaydından)"**: FLOP'un SDK'sı bazen miner'ın ödemesini yeni ağda kendisi doğrulayamıyor ("cooperative settlement outcome unknown"); araç ödemeyi ve işlenen hesaplamayı FLOPScan'deki kanal kaydından okur. Oturum tamam sayılır.
- **"Faucet'in kasası şu an boş"**: FLOP'un faucet'i dağıtacak bakiyesini bitirdi (HTTP 503); senin cüzdanınla ilgisi yok, günlük sınır da değil. FLOP operatörü doldurunca yeniden hibe veriyor. Talebin saklanır; komutun sonuna `--retry-minutes 720` eklersen araç faucet'in istediği gibi 10 dakikada bir aynı talebi gönderir, çift hibe olmaz. Mac açık ve şarjda kalsın.
- **"Bu internet bağlantısı (IP) 24 saatte 3 hibe sınırına ulaştı"**: aynı internet bağlantısından 24 saatte en çok 3 hibe alınır (aynı bağlantıdaki tüm cüzdanlar sayılır). Araç ilk hakkın ne zaman açılacağını yazar; `--retry-minutes` ile çalışıyorsan o saate kadar bekleyip aynı talebi gönderir.
- **"Faucet bu internet bağlantısını kısa süreliğine sınırladı (HTTP 429)"**: kısa sürede çok istek gitti. 15–30 dakika bekle, sonra `claim`'i bir kez çalıştır. Arka arkaya denemek süreyi uzatır. Sabırlı modda (`--retry-minutes`) araç kısa sınırlamalarda kendisi bekleyip devam eder.
- **"Faucet'e ulaşılamadı"**: internet bağlantın bir an koptu ya da faucet cevap vermedi; talep gitmedi, hiçbir şey ödenmedi. Sabırlı modda araç kendisi bekleyip devam eder; normal `claim`'de birkaç dakika sonra yeniden çalıştır.
- **"Ağa bağlanılamadı; … sn sonra tekrar denenecek"**: FLOP'un herkese açık bağlantı noktası bağlantıları zaman zaman düşürüyor (20 Aralık'tan beri sık); araç her denemede resmî ucu ve yedekleri dener, ~5 dakika boyunca kendisi tekrar dener, bir şey yapman gerekmez.
- **"… yanıt vermedi; yedek uç deneniyor" / "Yedek RPC ucuna bağlanıldı"**: resmî bağlantı noktası (wss://testnet.flop.network) yanıt vermedi; araç topluluğun açık uçlarından birine (PublicNode ya da RubyNodes) bağlandı ve zincirin FLOP testnet'i olduğunu doğruladı. İşlemler senin bilgisayarında imzalanır, uç yalnızca iletir; anahtarın ve parolan bilgisayarından çıkmaz. Yalnız resmî ucu kullanmak istersen komutun sonuna `--rpc wss://testnet.flop.network` ekle.
- **"FLOP ağına bağlanılamadı"**: araç resmî ucu ve yedekleri ~5 dakika denedi, hiçbiri yanıt vermedi. Birkaç dakika sonra komutu yeniden çalıştır.
- **"Kanal açılmadı: bağlanılan RPC ucunun zincir görünümü şu an geride …"**: bağlanılan uç son blokları geç kesinleştiriyor (21 Aralık'ta resmî uçta sık oldu); FLOP'un SDK'sı böyle bir durumda işlemi imzalamıyor. Hiçbir şey gönderilmez, ücret ödenmez; araç 30 sn sonra yeniden dener. Üst üste 5 kez olursa durur: birkaç dakika sonra yeniden çalıştır ya da aracın önerdiği `--rpc …` değerini komutun sonuna ekle.
- **Ağ yavaşken işlemlerin ömrü** (0.1.29): yoğun saatlerde zincir bir işlemi ömrünün son bir iki bloğunda alıyor (27 Aralık'ta ölçtüğümüz 683 işlemin hepsi böyleydi). Araç bu yüzden kanal işlemlerini (açılış, iade) 32 blok ömürle imzalar; işlem yaklaşık bir dakikada bloğa girer. Önceki sürümlerde çok turlu açılış 64 blok yaşıyordu (2 saniyelik bloklarla iki dakikadan uzun: FLOP'un SDK'sının 120 saniyelik beklemesinden fazla), tek soruluk açılış ve iade 512 blok (yaklaşık 17 dakika). Eski ömürlere dönmek gerekirse komutun başına `KFA_TX_ERA=0` yaz (16 ve 64 de olur): `KFA_TX_ERA=0 node kfa.mjs spend …`.
- **"Kanal işlemi 120 sn içinde kesinleşmedi … Vazgeçilmedi: işlemin ömrü bitene kadar zincire bakılıyor"** (`--turns`, 0.1.29): ağ yoğun, bloklar yavaş. FLOP'un SDK'sı bir işlemin kesinleşmesini 120 saniye bekleyip vazgeçiyor; araç vazgeçmez, işlemin geçerli olduğu son bloğa kadar kesinleşen blokları okur (en çok bir iki dakika). Pencereyi kapatma. Sonra iki şeyden biri olur: **"İşlem kesinleşti; oturum devam ediyor"** (kanal açıldı, oturum kaldığı yerden sürer) ya da işlem hiçbir bloğa girmediyse aşağıdaki "doğrulanamadı" maddesindeki satırlar (o durumda hiçbir şey ödenmemiştir).
- **"Kanal açma işlemi gönderildi ama … sonucu zamanında doğrulanamadı"** (`--turns`): ağ sıkışık ya da blokları geç kesinleştiriyor; miner'a soru gönderilmedi, miner 6 saat dışarıda tutulmaz. 0.1.29'dan beri seyrek: araç önce işlemin ömrü bitene kadar zincire bakar (üstteki madde), bu satır ancak işlem o sürede hiçbir bloğa girmediyse ya da zincir okunamadıysa çıkar. 0.1.28'den beri araç işin sonunu kendisi bulur: kanal zincirde görünmüyorsa "Açma işleminin süresi dolana kadar bekleniyor" yazar (bir işlem ömrü içinde bloğa giremezse geçersiz olur; 0.1.29'da yaklaşık bir dakika), sonra zincire yeniden bakar. Üç sonuçtan biri çıkar:
  - **"Kesinleşti: açma işlemi bloğa giremedi … Hiçbir şey ödenmedi"**: kanal açılmadı, ne ücret ne ödeme çıktı; araç aynı oturumu sıradaki miner'da dener.
  - **"Kanal açıldı ama onayı geç geldiği için oturum başlayamadı"**: kanal açıldı, ödeme içinde kilitli; pencere bitince iade edilir (`recover --send` ya da sonraki `spend`; iade ücreti tutardan fazlaysa ücret düşünce).
  - **"Kanal açılışı doğrulanamadı … Kanal açıldıysa ödeme kilitli kalır"**: araç o an zincirden kesin cevap alamadı. Özet satırı zincire yeniden bakar; kanal açıldıysa sonraki `spend` ya da `recover` onu bulur.
- **"Kanal açılamadı: açma işlemi süresi içinde bloğa giremedi, ağ çok sıkışık … Hiçbir şey ödenmedi"** (0.1.28): yukarıdakinin kısa hâli; FLOP'un SDK'sı işlemin bloğa girmediğini kendisi saptadı. Ücret de ödeme de çıkmadı.
- **"Tamamlanmayan … kanalda … FLOP kilitli"** (özetin altında, 0.1.28): bu çalıştırmada açılıp oturumu bitmeyen kanallardaki ödeme. Kayıp değil: pencere bitince `recover --send` ya da sonraki `spend` geri alır; iade işleminin ücreti tutardan yüksekse araç ücret düşene kadar bekler. Özetteki "Ağ ücretleri" bu tutarı içermez.
- **"FLOP ağıyla bağlantı koptu; yeniden bağlanması bekleniyor"**: bağlantı çalışırken koptu; araç 15 dakikaya kadar kendisi bekler ve devam eder. Bir kanalın iadesini beklerken bu süre bir saattir; ağ gelince iadeyi kendisi gönderir. Süre dolarsa "bağlantı uzun süredir yok" yazıp durur: ağ düzelince komutu yeniden çalıştır, yarım kalan kanal varsa önce `recover --wait`.
- **"(FLOP ağıyla bağlantı koptu; araç kendisi yeniden bağlanıyor)"**: bağlantı bir an koptu; araç kendisi yeniden bağlanır. Eski sürümlerde bu, ekranda akan İngilizce "API-WS / RPC-CORE" satırlarıydı (görmek istersen komutun başına `KFA_DEBUG=1` ekle). Not uzun süre tekrar edip hiçbir şey ilerlemiyorsa Ctrl+C ile durdur; birkaç dakika sonra `node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait` yarım kalan kanalı bulur ve gerekiyorsa parayı geri alır. Para kaybolmaz; her kanal önceden kayıt defterine yazılır.
- **"(FLOP'un bağlantı noktası şu an çok yoğun; araç biraz bekleyip yeniden soruyor)"** (0.1.27): FLOP'un herkese açık bağlantı noktası çok soru gelince bazılarını geri çeviriyor ("RPC rate limit exceeded"). Araç bekleyip yeniden sorar; süren oturumlar etkilenmez.
- **"(Arka planda beklenmeyen bir hata oldu, araç çalışmaya devam ediyor …)"**: sonucu beklenmeyen bir istek başarısız oldu; süren oturumları etkilemez. Sık görürsen bu satırı bize bildir.
- **"… kanalı onaylamadı; 6 saat boyunca seçilmeyecek"**: miner kanalı açmadı; kilitli para süre dolunca iade edilir (araç ya da SDK yapar). Araç bu miner'ı sonraki çalıştırmalarda da 6 saat seçmez.
- **"Cüzdan dosyası bulunamadı"**: komuttaki `flop-wallet-XXXX.json` yerine kendi dosyanın adını yazmamış olabilirsin. En kolayı: dosyayı terminal penceresine sürükleyip bırak.
- **"Bu dosya bir FLOP cüzdan dosyası değil"**: büyük ihtimalle yedek dosyasını (`technocore-identity-….json`) verdin. DID Studio'nun 2. adımındaki **Cüzdan dosyasını indir** ile gelen `flop-wallet-….json` dosyasını kullan.
- **"Cüzdan açılamadı"**: parola yanlış ya da dosya bozuk. DID parolanı kullan.

## Kurallar ve güvenlik

- Kendi miner'ına yaptığın harcama sayılmaz. Aynı kişinin kontrolündeki cüzdanlar tek katılımcı sayılır; çok cüzdan açmak işe yaramaz.
- İşlem ücretleri sayılmaz; sayılan, miner'a kesinleşen ödeme.
- FLOP hiçbir zaman seed phrase, depozito ya da ödeme istemez. Resmî linkler yalnızca flop.finance/official sayfasında.
- Anahtarın ve parolan bilgisayarından çıkmaz. Araç yalnız şunlarla konuşur: FLOP RPC, FLOPScan, miner uç noktaları, gateway model listesi, GitHub (operatörlerin paylaştığı miner listesi ve 6 saatte bir yeni sürüm kontrolü), çok turlu oturumda topluluğun miner rehberi hayesfloptribe.com (yalnız miner adresleri okunur, sana ait bir bilgi gönderilmez; `--no-github` ikisini de kapatır) ve `claim` sırasında faucet.
- Kod açık: istediğin her satırı okuyabilirsin.

Bu rehber ve araç KriptoliaTR tarafından hazırlandı; FLOP Labs ile bağlantılı değildir. Airdrop garantisi değildir: payı harcaman belirler.
