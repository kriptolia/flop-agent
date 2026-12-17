# Kriptolia FLOP Agent (kfa)

**📘 Adım adım rehber: [Ücretsiz FLOP Testnet Kasma – Agent Full Rehber](REHBER.md) (Türkçe) · [Free FLOP Testnet Farming – Full Agent Guide](GUIDE.md) (English)**

[Türkçe](#türkçe) · [English](#english)

## Türkçe

FLOP Testnet'te kendi cüzdanınla doğrulanmış inference satın alan küçük bir komut satırı aracı. Agent görevini (miner'lara ödeme yaparak harcama) otomatik ve güvenli yapar:

- **En boştaki çalışan miner'ı kendisi bulur.** FLOPScan'deki son ödemeli ve iadeyle biten oturumlar, kuyruk ve takılı kanallar; miner'ın imzalı `/session/info-proof` yanıtı (doğru ağ, doğru hesap, hazır mı, hangi model) ve zincirdeki kapasite birlikte değerlendirilir. Son 2 saatte iadesi ödemesinden fazla olan miner'a ödeme yapılmaz; FLOPScan verisi olmayan miner'a da (FLOPScan çökerse son 30 dakikanın kaydı kullanılır).
- **Ağ yavaşsa beklemeyi bilir.** Zincir blokları geç kesinleştiriyorsa kanal açmadan önce bekler; 10 dakikada düzelmezse yeni kanal açmadan durur.
- **Resmi `@flop-labs/sdk` ile öder.** Doğrudan kanal (force-open) açılır, yanıt doğrulanınca ödeme kesinleşir.
- **Takılırsa parayı kendisi geri alır.** Her kanal gönderilmeden önce kayıt defterine yazılır. Oturum takılırsa süre dolunca iade gönderilir (`timeout` / `expireForceOpen`); itiraz süresindeki ödeme kesinleştirilir (`finalize`).
- **Sınırlarla çalışır.** Bütçe, oturum başı ödeme ve oturum sayısı sınırı; üst üste 3 hatada durur, hata veren miner'ı aynı çalıştırmada bir daha seçmez.
- **Faucet hibesini ister.** İlk seferde 5 FLOP; sonra son hibeden beri ödediğinin 2 katı, en az 10 FLOP (cüzdan başına 24 saatte en çok 100 FLOP) (arada en az 0,425 FLOP ödemenin kesinleşmesi yeter, 24 saat beklemek gerekmez).
- **Voucher için hesaplama satın alır.** 16 Aralık'taki ağ yükseltmesinden beri voucher ödenen tutara değil, miner'ın işlediği hesaplamaya (G_n) göre yazılıyor. Araç her oturumda ayrıntılı yanıt isteyen bir soru sorar (en çok 2048 token) ve işlenen hesaplamayı, yaklaşık voucher'ı her oturumda ve özette yazar.

### Gerekenler

- Node.js 20 veya üstü
- DID Studio'dan indirilen cüzdan dosyası (`flop-wallet-….json`) ve DID parolası
- Cüzdanda FLOP (yoksa `claim`)

### Kurulum

GitHub'da "Code" → "Download ZIP" ile indir, aç ve `kfa.mjs` dosyasının olduğu klasörde çalıştır (Windows'ta "Tümünü ayıkla" klasörü iç içe açar, `flop-agent-main\flop-agent-main`; o klasörün adres çubuğuna `cmd` yazıp Enter'a basınca Komut İstemi orada açılır):

```
npm install
```

ya da `git clone https://github.com/kriptolia/flop-agent && cd flop-agent && npm install`.

Güncellemek için [rehberde 9. adım](REHBER.md#9-güncelleme) (Mac'te tek komut). Yeni sürüm çıkınca araç da haber verir. Kayıt defteri `~/.kriptolia-flop-agent` altında durur, silinmez.

### Kullanım

```
node kfa.mjs miners
node kfa.mjs status  --keystore ~/Downloads/flop-wallet-XXXX.json
node kfa.mjs claim   --keystore ~/Downloads/flop-wallet-XXXX.json
node kfa.mjs spend   --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3
node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait
```

- `miners` para harcamaz ve cüzdan istemez; uygun miner'ları sıralar, elenenleri nedenlerine göre sayar (tek tek görmek için `--all`). 1–2 dakika sürer.
- Parola sorulduğunda yazılır, ekranda görünmez. Cüzdan dosyası yalnız senin bilgisayarında açılır.
- Faucet meşgulse `claim` komutunun sonuna `--retry-minutes 180` ekle (geceye bırakacaksan 600, en çok 720): faucet'in söylediği aralıklarla dener, hibe gelince durur. Terminal açık kalsın; Mac'te araç bu sırada bilgisayarı uyanık tutar.
- Ağ ücreti çarpanı 50 katı geçerse harcamayı tavsiye etmiyoruz: `spend` kanal açma ve iade ücretini yazıp "Yine de devam edilsin mi?" diye sorar. `--yes` ile çalışırken 50 katın üstünde harcamaz; yine de harcamak için `--max-fee-multiplier 100`.
- Tüm seçenekler: `node kfa.mjs --help` · İngilizce çıktı: `--lang en`

### Ne kadar harcar?

- `--budget`: bu çalıştırmada miner'lara ödenecek toplam (varsayılan 0.2 FLOP).
- `--per-session`: oturum başına ödeme (varsayılan 0.05). Miner daha fazlasını istiyorsa o kadar ödenir: zincirdeki kanal açma alt sınırı, miner'ın son 2 saatte ödeme aldığı en küçük tutar ya da reddederken söylediği en az tutar (araç bunu 24 saat hatırlar). İstenen tutar `--max-per-session` (varsayılan 0.5, en az `--per-session` kadar) üstündeyse miner atlanır.
- Voucher 16 Aralık'taki ağ yükseltmesinden beri işlenen hesaplamaya göre yazılır: işlenen G_n × 0,00000002, en çok ödenen tutar kadar. Büyük ödeme voucher'ı artırmaz, yalnız faucet hibesini artırır (ödemenin 2 katı). Voucher'ı artıran: daha çok oturum, uzun yanıt (`--max-tokens`, varsayılan 2048) ve büyük model (ör. `--model qwen/qwen3-14b`).
- Kanal açma ücreti oturum başına sabit (17 Aralık'ta ~0,65 FLOP): 2 FLOP'luk oturum hibeyle kendi ücretini karşılar ve artı bırakır (`--per-session 2 --max-per-session 3`). Miner'ların çoğu daha küçük tutarı kabul etmiyor (17 Aralık'ta en ucuzları ~1,2 FLOP istiyordu). Sınırın altında uygun miner yoksa araç en uygun miner'ı ve gereken sınırı yazar (ör. `--max-per-session 7.2`).
- Yeni cüzdan: ilk hibe 5 FLOP; sonraki hibe için önceki hibeden sonra en az 0,5 FLOP'luk kesinleşmiş ödeme gerekir (miner'a geçen 0,425). İlk oturum için `--per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1`: 100 katta bile kanal açma ve iade payından sonra ~2,8 FLOP kalır. Cüzdan başına 24 saatte en çok 100 FLOP hibe alınır; günde ~50 FLOP harcamak (2 FLOP'luk ~25 oturum) bu hakkı doldurur.
- İşlem ücretleri bütçeye dahil değildir ve ağın yoğunluğuna göre değişir (sakin zamanda oturum başına ~0,01–0,05 FLOP; 14–16 Aralık'ta 85–100 katta kanal açma ~0,73–0,85 FLOP, oturum olmazsa iade ~0,66–1,35 FLOP daha). `spend` başlamadan bu iki ücreti yazar, özet satırında ödenen ağ ücretini gösterir; kanal açma ücreti ödemenin dörtte birini geçerse uyarır, `--yes` ile çalışırken o zaman başlamaz (`--ignore-fees` ile geçilir) ve çalışma sırasında ücretler yükselirse sonraki oturumu açmadan durur.

### Kayıt defteri

`~/.kriptolia-flop-agent/journal-<adres>.json` (yalnız senin okuyabileceğin izinle). Açık kanalların kurtarma bilgisi buradadır; kanal kapanınca gizli oturum anahtarı silinir. Bu klasörü paylaşma. Aynı cüzdanla aynı anda tek bir `claim`, `spend` ya da `recover` çalışır; ikincisi başlamaz, kayıt defteri karışmaz (`status` her zaman çalışır, yalnız okur).

### Testnet kuralları

- Kendi miner'ına yaptığın harcama sayılmaz; aynı kişinin kontrolündeki cüzdanlar tek katılımcı sayılır.
- İşlem ücretleri sayılmaz; miner'a kesinleşen ödeme sayılır ve faucet'in bir sonraki hibesini açar.

### Sorun giderme

- **"FLOP ağı güncellendi ve aracın bu sürümü yeni ağla çalışamıyor"**: FLOP ağın çalışma sürümünü yükseltti (4 Aralık'ta 1014047 oldu; 0.1.13 ve öncesi çalışmaz). Aracı güncelle ([rehberde 9. adım](REHBER.md#9-güncelleme)).
- **"Ağ ücretleri şu an çok yüksek"**: bir oturumun işlem ücreti ödemesinin dörtte birini geçiyor; birkaç saat sonra tekrar dene ya da bilerek `--ignore-fees`.
- **"Şu an ödeme yapılabilecek uygun miner yok"**: birkaç dakika sonra tekrar dene; nedenleri `node kfa.mjs miners --all` gösterir. FLOPScan verisi olmayan ya da son 2 saatte ödeme almamış miner'ları da denemek için `--allow-unproven` (önerilmez).
- **"FLOPScan şu an yanıt vermiyor"**: explorer geçici olarak çökmüş; araç veri olmadan ödeme yapmaz. Birkaç dakika sonra tekrar dene.
- **"Ağ blokları geç kesinleştiriyor"**: zincir yavaş; araç kendisi bekler.
- **"Miner yanıt verdi ama ödemeyi zincire yazdığı doğrulanamadı"**: ödemeyi zincire miner gönderir; araç kanalı izler. Miner süre dolmadan öderse oturum tamam sayılır, ödemezse para süre sonunda iade edilir. Ödeme FLOPScan'de geç görünürse bir sonraki `status`, `claim` ya da `spend` oturumu tamam sayar.
- **"Talep faucet'in sırasında"**: faucet talebini sıraya aldı; hibe sırası gelince gelir. Birkaç dakika sonra `claim`'i yeniden çalıştır; araç aynı talebi sorar, çift hibe olmaz.
- **"Hibe cüzdana geldi … (talep sıradaydı)"**: faucet talebini sıraya almıştı; sonraki cevaplar "kapasite dolu" dese de hibe bakiyene geldi, araç bunu görüp durdu.
- **"Bu talebin hibesi daha önce gelmiş"**: saklanan talep önceki bir çalıştırmada ödenmiş; araç son harcaman için hemen yeni bir talep gönderir.
- **"Bu cüzdanla başka bir kfa komutu çalışıyor"**: iki komut kayıt defterine aynı anda yazarsa kayıtlar kaybolabilir, bu yüzden araç ikincisini başlatmaz. Öbürü bitince yeniden çalıştır ya da önce o pencerede Ctrl+C. `status` bu sırada da çalışır; yalnız okur.
- **Oturum takıldı**: araç iadeyi kendisi bekler (~20–25 dk) ve gönderir. Pencereyi kapattıysan sonra `recover --wait` çalıştır.
- **"FLOP ağına bağlanılamadı"**: herkese açık RPC çok yavaş ya da yanıt vermiyor. Araç ~5 dakika boyunca kendisi tekrar dener; yine olmazsa birkaç dakika sonra komutu yeniden çalıştır.
- **Ağ koptu**: araç 15 dakikaya kadar yeniden bağlanmayı bekler ve devam eder (bir kanalın iadesi beklenirken bir saate kadar; ağ gelince iadeyi kendisi gönderir); daha uzun sürerse "bağlantı uzun süredir yok" yazıp durur. Kayıt defteri her şeyi tutar; `status` bekleyen kanalları, `recover` yapılacak işlemi gösterir. Ağ düzelince önce `recover --wait`, sonra yeniden `spend`.
- **"Ağ ücreti çarpanı şu an …x. 50 katın üstünde harcamayı tavsiye etmiyoruz"**: ağ çok yoğun. Beklemek daha iyi; yine de harcamak istersen soruya `e` yaz (`--yes` ile çalışıyorsan `--max-fee-multiplier 100`). Ücret voucher'a da faucet hibesine de sayılmaz.
- **Faucet hibe vermiyor**: araç nedenini yazar: önceki hibeden sonra en az 0,425 FLOP kesinleşmiş ödeme yok (önce bir oturum tamamla), cüzdanın 24 saatlik 100 FLOP sınırı doldu (bir sonraki talep saati, yerel saatle) ya da faucet'in ortak günlük sınırı doldu. Ödemesi itiraz süresinde bekleyen oturumları `status` ayrıca gösterir; `claim` süre dolunca onları kendisi kesinleştirir.

### Güvenlik ve şeffaflık

- Anahtar ve parola hiçbir sunucuya gönderilmez. Araç yalnız şunlarla konuşur: FLOP RPC (`wss://testnet.flop.network`), FLOPScan, miner uç noktaları, gateway model listesi, GitHub (operatörlerin paylaştığı miner listesi; 6 saatte bir yeni sürüm kontrolü, kapatmak için `KFA_NO_UPDATE_CHECK=1` ya da `--no-github`) ve `claim` sırasında faucet. Mac'te `claim --retry-minutes` sürerken bilgisayar uyumasın diye yalnız macOS'un kendi `caffeinate` komutunu çalıştırır; başka program çalıştırmaz.
- Kod açık: `kfa.mjs` (komutlar ve ağ), `lib.mjs` (saf mantık), `test/` (simüle edilmiş uçtan uca testler: `npm test`).

## English

**Step-by-step guide: [GUIDE.md](GUIDE.md)** (wallet file, install, first claim, first session, daily routine).

A small command-line tool that buys verified inference on FLOP Testnet from your own wallet. It does the agent job (spending by paying miners) automatically and safely:

- **Finds the least busy working miner by itself.** It weighs recent paid and refunded sessions, queue and stuck channels on FLOPScan, the miner's signed `/session/info-proof` answer (right network, right account, ready, which model) and its capacity on chain. A miner whose refunds match or beat its payments in the last 2 hours is not paid, and neither is one without FLOPScan data (when FLOPScan is down, records from the last 30 minutes are used).
- **Waits out a slow network.** When the chain finalizes blocks late it waits before opening a channel; if that does not recover within 10 minutes it stops without opening one.
- **Pays with the official `@flop-labs/sdk`.** A direct channel (force-open) is opened and the payment settles once the reply is verified.
- **Gets your money back when a session gets stuck.** Every channel is journaled before it is submitted. A stuck channel is refunded as soon as the chain allows it (`timeout` / `expireForceOpen`); a payment in its challenge window is finalized (`finalize`).
- **Works within limits.** Budget, payment per session and session count; it stops after 3 failures in a row and does not pick a failed miner again in the same run.
- **Asks the faucet for the agent grant.** 5 FLOP on the first claim; then twice what you paid since the last grant, at least 10 FLOP (at most 100 FLOP per wallet in 24 hours) (0.425 FLOP of settled payments in between is enough; no 24-hour wait).
- **Buys compute for vouchers.** Since the network upgrade of 16 December vouchers follow the compute the miner processed (G_n), not the amount paid. The tool asks a question that needs a detailed answer in every session (up to 2048 tokens) and shows the compute processed and the approximate vouchers for each session and in the summary.

### Requirements

- Node.js 20 or later
- The wallet file from DID Studio (`flop-wallet-….json`) and your DID password
- FLOP in the wallet (otherwise `claim`)

### Install

On GitHub use "Code" → "Download ZIP", unzip it and run this in the folder that holds `kfa.mjs` (on Windows, "Extract All" nests it: `flop-agent-main\flop-agent-main`; type `cmd` in that folder's address bar and press Enter to open Command Prompt there):

```
npm install
```

or `git clone https://github.com/kriptolia/flop-agent && cd flop-agent && npm install`.

To update, see [step 9 of the guide](GUIDE.md#9-updating) (one command on a Mac). The tool also tells you when a new version is out. The journal lives in `~/.kriptolia-flop-agent` and stays.

### Use

```
node kfa.mjs miners --lang en
node kfa.mjs status  --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
node kfa.mjs claim   --keystore ~/Downloads/flop-wallet-XXXX.json --lang en
node kfa.mjs spend   --keystore ~/Downloads/flop-wallet-XXXX.json --per-session 2 --max-per-session 3 --budget 6 --sessions 3 --lang en
node kfa.mjs recover --keystore ~/Downloads/flop-wallet-XXXX.json --wait --lang en
```

- `miners` spends nothing and needs no wallet; it ranks the usable miners and counts the skipped ones by reason (`--all` lists each one). It takes 1–2 minutes.
- The password prompt hides what you type. The wallet file is opened only on your computer.
- If the faucet is busy, add `--retry-minutes 180` to `claim` (600 to leave it overnight, at most 720): it keeps trying at the intervals the faucet asks for and stops once the grant arrives. Keep the terminal open; on a Mac the tool keeps the computer awake meanwhile.
- We do not recommend spending while the network fee multiplier is above 50x: `spend` shows the channel open and refund fees and asks "Continue anyway?". With `--yes` it does not spend above 50x; to spend anyway, add `--max-fee-multiplier 100`.
- All options: `node kfa.mjs --help --lang en`

### How much does it spend?

- `--budget`: the most paid to miners in this run (default 0.2 FLOP).
- `--per-session`: payment per session (default 0.05). When a miner asks more, that much is paid: the on-chain force-open floor, the smallest escrow it was paid for in the last 2 hours, or the minimum it named when it refused a session (remembered for 24 hours). A miner asking more than `--max-per-session` (default 0.5, at least `--per-session`) is skipped.
- Since the network upgrade of 16 December vouchers follow the compute processed: G_n processed × 0.00000002, at most what you paid. A bigger payment does not raise vouchers, only the faucet grant (twice the payment). What raises vouchers: more sessions, longer replies (`--max-tokens`, default 2048) and bigger models (e.g. `--model qwen/qwen3-14b`).
- The channel open fee is the same for every session (~0.65 FLOP on 17 December): a 2 FLOP session covers its own fee through the grant and leaves FLOP over (`--per-session 2 --max-per-session 3`). Most miners do not accept less (on 17 December the cheapest asked ~1.2 FLOP). When none fits under the cap, the tool names the cheapest miner and the cap it needs (e.g. `--max-per-session 7.2`).
- New wallet: the first grant is 5 FLOP; the next grant needs at least a 0.5 FLOP settled payment since the previous one (0.425 of it to the miner). For the first session use `--per-session 0.6 --max-per-session 2.5 --budget 2.5 --sessions 1`: even at 100x, ~2.8 FLOP is left after the channel open and the refund reserve. At most 100 FLOP of grants per wallet in 24 hours; spending ~50 FLOP a day (~25 sessions of 2 FLOP) fills that allowance.
- Fees are not part of the budget and change with network load (~0.01–0.05 FLOP per session when calm; on 14–16 December at 85–100x a channel open cost ~0.73–0.85 FLOP, a refund when a session failed ~0.66–1.35 FLOP more). `spend` shows both before it starts and the network fees paid in its summary; if the channel open costs more than a quarter of the payment it warns, does not start under `--yes` (`--ignore-fees` overrides), and stops before the next session if fees rise during a run.

### Journal

`~/.kriptolia-flop-agent/journal-<address>.json` (readable only by you). It holds the recovery data of open channels; the secret session key is deleted once a channel closes. Do not share this folder. Only one `claim`, `spend` or `recover` runs with the same wallet at a time; a second one does not start, so the journal stays intact (`status` always works; it only reads).

### Testnet rules

- Spending on your own miner does not count; wallets under one person's control count as one participant.
- Fees do not count; a settled payment to a miner counts and unlocks the faucet's next grant.

### Troubleshooting

- **"FLOP upgraded the network and this version of the tool cannot work with it"**: FLOP upgraded the network runtime (to 1014047 on 4 December; 0.1.13 and earlier no longer work). Update the tool ([step 9 of the guide](GUIDE.md#9-updating)).
- **"Could not connect to the FLOP network"**: the public RPC is very slow or not answering. The tool tries again by itself for about 5 minutes; if that fails, run the command again a few minutes later.
- **"Network fees are very high right now"**: one session's fees exceed a quarter of its payment; try again a few hours later, or knowingly add `--ignore-fees`.
- **"No suitable miner to pay right now"**: try again in a few minutes; `node kfa.mjs miners --all` shows the reasons. `--allow-unproven` also tries miners with no FLOPScan data or no paid session in the last 2 hours (not recommended).
- **"FLOPScan is not answering"**: the explorer is briefly down; the tool does not pay without data. Try again in a few minutes.
- **"The network is finalizing blocks late"**: the chain is slow; the tool waits by itself.
- **"The miner replied, but its payment on chain could not be confirmed"**: the miner submits the payment; the tool watches the channel. If the miner settles before the deadline the session counts, otherwise the money is refunded at the deadline. If the payment shows up late on FLOPScan, the next `status`, `claim` or `spend` counts the session.
- **"The claim is in the faucet's queue"**: the faucet queued your claim; the grant arrives when its turn comes. Run `claim` again a few minutes later; the tool asks with the same request, never paid twice.
- **"The grant reached this wallet … (the claim was queued)"**: the faucet had queued your claim; even though the later answers said "capacity full", the grant arrived in your balance and the tool saw it and stopped.
- **"This request's grant arrived earlier"**: the saved request was paid in an earlier run; the tool at once sends a new request for your latest spending.
- **"Another kfa command is running with this wallet"**: if two commands write the journal at once, records can be lost, so the tool does not start the second one. Run it again once the other ends, or press Ctrl+C in that window first. `status` still works meanwhile; it only reads.
- **A session got stuck**: the tool waits (~20–25 min) and submits the refund itself. If you closed the window, run `recover --wait` later.
- **The network dropped**: the tool waits up to 15 minutes for the connection to come back and goes on (up to an hour while a channel waits for its refund, which it then sends itself); if it takes longer it says "No connection to the FLOP network for a long time" and stops. The journal keeps everything; `status` lists pending channels, `recover` shows what can be done. Once the network is back, run `recover --wait` first, then `spend` again.
- **"The network fee multiplier is …x right now. We do not recommend spending above 50x"**: the network is very busy. Waiting is better; to spend anyway, answer y (with `--yes`, add `--max-fee-multiplier 100`). Fees earn no vouchers and do not count toward the faucet grant.
- **The faucet gives no grant**: the tool says why: less than 0.425 FLOP of settled payments since the last grant (finish a session first), the wallet's 100 FLOP 24-hour limit is reached (next claim time, in your local time), or the faucet's shared daily cap is used up. `status` shows payments still in their challenge window apart; `claim` finalizes them once the window ends.

### Security and transparency

- Keys and passwords are never sent to any server. The tool talks only to the FLOP RPC (`wss://testnet.flop.network`), FLOPScan, miner endpoints, the gateway model list, GitHub (the miner list operators shared; a new-version check every 6 hours, off with `KFA_NO_UPDATE_CHECK=1` or `--no-github`) and, for `claim`, the faucet. On a Mac, while `claim --retry-minutes` runs, it starts macOS's own `caffeinate` so the computer does not sleep; it runs no other program.
- Open code: `kfa.mjs` (commands and network), `lib.mjs` (pure logic), `test/` (simulated end-to-end tests: `npm test`).

## Sürüm notları / Release notes

- **0.1.20** — FLOP'un 17 Aralık'ta duyurduğu voucher değişikliğine göre: voucher artık ödenen tutara değil, işlenen hesaplamaya (G_n) göre yazılıyor. Araç her oturumda ayrıntılı yanıt isteyen bir soru sorar ve varsayılan olarak 2048 token ister (önceden kısa soru ve 128 token); her oturumda ve özette işlenen hesaplamayı ve yaklaşık voucher'ı yazar. Faucet talebi sıradayken hibe gelirse araç bunu bakiyeden görüp durur (önceden hibe gelmiş olsa bile "talep sırada" deyip bırakıyordu). Saklanan talebin hibesi önceki bir çalıştırmada geldiyse araç bunu fark eder ve son harcama için hemen yeni talep gönderir. Aynı cüzdanla aynı anda iki komut çalışmaz, kayıt defteri karışmaz (`status` her zaman çalışır). Cüzdan sınırı mesajı artık eski sayıyı yazmıyor (sınır 100 FLOP). Rehberdeki önerilen komutlar 2 FLOP'luk oturumlara göre güncellendi. / Follows the voucher change FLOP announced on 17 December: vouchers now follow the compute processed (G_n), not the amount paid. The tool asks a question that needs a detailed answer in every session and asks for 2048 tokens by default (before: a short question and 128 tokens); it shows the compute processed and the approximate vouchers for each session and in the summary. When a queued claim's grant arrives, the tool sees it in the balance and stops (before, it ended with "the claim is in the faucet's queue" even when the grant had arrived). When the saved request was already paid in an earlier run, the tool notices and at once sends a new request for the latest spending. Two commands no longer run with the same wallet at once, so the journal stays intact (`status` always works). The wallet limit message no longer shows the old number (the limit is 100 FLOP). The guide's suggested commands now use sessions of 2 FLOP.
- **0.1.19** — FLOP'un yeni SDK'sı (`@flop-labs/sdk` 0.17.2): ağın yaklaşan güncellemesi (runtime 1014057) gelince 0.1.18 ve öncesi çalışmayı durdurur; 0.1.19 hem bugünkü hem yeni ağla çalışır, geçişten önce güncelleyin. Miner'ın yanıt süresi 60 sn'den ~4 dk'ya çıktı; uzun yanıtlar zaman aşımına daha az düşer. `--per-session` artık oturum sınırını da belirler: `--per-session 3` tek başına 3 FLOP'luk oturum demek (önceden varsayılan 0,5 sınırı yüzünden bütün miner'lar eleniyordu). Ağa ilk bağlanırken RPC cevap vermezse araç ~5 dakika boyunca kendisi tekrar dener. Faucet'in kasası boşsa (HTTP 503) bunu açıkça yazar, aynı talebi saklar ve `--retry-minutes` ile faucet'in istediği gibi 10 dakikada bir sorar. Bağlantı başına 24 saatte 3 hibe sınırına gelince (HTTP 429) ilk hakkın ne zaman açılacağını yazar; `--retry-minutes` ile o saate kadar bekler. Kanalı onaylamayan miner sonraki çalıştırmalarda 6 saat seçilmez. İade beklerken bağlantı koparsa araç bir saate kadar bekler ve ağ gelince iadeyi kendisi gönderir (önceden 15 dakikada bırakıyordu). Ekrana akan "API-WS / RPC-CORE / Failed WS Request" satırları tek kısa nota indi (`KFA_DEBUG=1` hepsini gösterir). / FLOP's new SDK (`@flop-labs/sdk` 0.17.2): once the network's coming upgrade (runtime 1014057) is live, 0.1.18 and older stop working; 0.1.19 works with both today's network and the new one, so update before the switch. The miner's reply time went from 60 s to about 4 minutes; long replies time out less. `--per-session` now also sets the per-session cap: `--per-session 3` alone means sessions of 3 FLOP (before, the default 0.5 cap left every miner out). When the RPC does not answer the first connection, the tool tries again by itself for about 5 minutes. When the faucet is out of funds (HTTP 503) it says so, keeps the same request, and with `--retry-minutes` asks every 10 minutes, as the faucet asks. At the limit of 3 grants per connection in 24 hours (HTTP 429) it says when the first slot frees; with `--retry-minutes` it waits until then. A miner that did not acknowledge a channel is skipped by later runs for 6 hours. If the connection drops while a refund waits, the tool waits up to an hour and sends the refund itself once the network is back (it used to give up after 15 minutes). The scrolling "API-WS / RPC-CORE / Failed WS Request" lines are now one short note (`KFA_DEBUG=1` shows them all).
- **0.1.18** — Ücret tahmini düzeltildi: 0.1.17 ücreti hafif bir örnek işlemle ölçüyordu ve 85 katta oturum başına ~0,3 FLOP gösteriyordu; gerçekte kanal açma işlemi ağır, ~0,73–0,84 FLOP tuttu (oturum olmazsa iade ~0,66–1,35 FLOP daha). Araç artık ücreti gerçek kanal açma ve iade işlemleri üzerinden hesaplar, ikisini ayrı yazar ve özet satırında o çalıştırmada ödenen ağ ücretini gösterir; cüzdanda iade ücreti kadar pay bırakır. / The fee estimate is fixed: 0.1.17 priced fees on a light sample transaction and showed ~0.3 FLOP per session at 85x; the channel open is a heavy transaction and really cost ~0.73–0.84 FLOP (a refund when a session fails ~0.66–1.35 FLOP more). The tool now prices fees on the real channel open and refund calls, shows both, and the summary line shows the network fees the run paid; it keeps a reserve for a refund.
- **0.1.17** — FLOP'un faucet kuralları değişti ve araç ile rehber buna göre güncellendi: sonraki hibe son hibeden beri bağımsız miner'lara ödediğinin 2 katı, en az 10 FLOP; önceki hibeden sonra en az 0,425 FLOP ödeme kesinleşince 24 saat beklemeden yeniden talep edilebilir; cüzdan başına 24 saatte en çok 1000 FLOP, bağlantı başına 3 hibe. Ağ ücreti çarpanı 50 katı geçince `spend` işlem başına güncel ücreti yazar, harcamayı tavsiye etmediğimizi söyler ve "Yine de devam edilsin mi?" diye sorar; `e` denirse o çalıştırmada 100 kata kadar harcar (`--yes` ile çalışırken yalnız yeni `--max-fee-multiplier` seçeneğiyle). Bağlantı koparsa araç 15 dakikaya kadar bekleyip devam eder, sonra açık bir mesajla durur. Sabırlı claim en çok 720 dakika sürebilir ve "kapasite dolu"da faucet'in söylediği süre kadar bekler (en az 10 sn, en çok 1 dk). 14B modelinde anlamsız tekrar üreten soru değişti. / FLOP changed the faucet rules and the tool and guides follow: the next grant is twice what you paid independent miners since the last one, at least 10 FLOP; once at least 0.425 FLOP has settled after the previous grant you can claim again without waiting 24 hours; at most 1000 FLOP per wallet and 3 grants per connection in 24 hours. When the network fee multiplier is above 50x, `spend` shows the current fee per transaction, says we do not recommend spending and asks "Continue anyway?"; on yes it spends up to 100x in that run (with `--yes`, only with the new `--max-fee-multiplier` option). When the connection drops the tool waits up to 15 minutes and goes on, then stops with a plain message. The patient claim can run up to 720 minutes and waits the faucet's own Retry-After at "capacity full" (at least 10 s, at most 1 min). The prompt that made the 14B model loop was replaced.
- **0.1.16** — Faucet artık talepleri sıraya alıyor (async claims). Araç `@flop-labs/sdk` 0.17.1 ile bu yolu kullanıyor: faucet talebi sıraya alınca hibe gelene kadar takip eder; kapasite doluysa aynı imzalı talebi yeniden gönderir (FLOP'un tarifi; önceki sürümler her denemede yeni talep gönderiyordu). Talep sırada kalırsa araç bunu yazar ve bir sonraki `claim` aynı talebi sorar; çift hibe olmaz. Miner'ın ödemesi FLOPScan'de geç görünürse araç birkaç dakika bekler; yine görünmezse bunu yazar ve sonradan görünen ödemeyi bir sonraki `status`, `claim` ya da `spend`'de tamam sayar (önceden "Kanal kapalı" deyip saymıyordu). `--max-tokens` 1500'ün üstündeyse SDK'nın 60 sn yanıt sınırını hatırlatır. / The faucet now queues claims (async claims). The tool uses that lane with `@flop-labs/sdk` 0.17.1: it follows a queued claim until the grant arrives; when the faucet is at capacity it sends the same signed request again (FLOP's procedure; earlier versions sent a new claim each try). If a claim is still queued, the tool says so and the next `claim` asks with the same request; never paid twice. When a miner's payment shows up late on FLOPScan, the tool waits a few minutes; if it still does not show, the tool says so and counts a payment that shows up later at the next `status`, `claim` or `spend` (it used to say "Channel closed" and not count it). Above 1500 `--max-tokens` it notes the SDK's 60 s reply limit.
- **0.1.15** — FLOP 7 Aralık'ta ücretleri düzelten ağ yükseltmesini yaptı (runtime 1014049); 0.1.14 ve öncesi bu ağda çalışmaz ("FLOP ağı güncellendi … aracı güncelle" der). Araç artık `@flop-labs/sdk` 0.16.0 kullanıyor. Ücret çarpanı artık en fazla 100 kat; SDK 50 katın üstünde yeni oturum açmıyor: araç bu durumda başka miner denemeden harcamayı durdurur ve hiçbir şey ödenmediğini yazar. / FLOP upgraded the network on 7 December to fix fees (runtime 1014049); 0.1.14 and earlier do not work there (they say "FLOP upgraded the network … update the tool"). The tool now uses `@flop-labs/sdk` 0.16.0. The fee multiplier is now capped at 100x; the SDK opens no new session above 50x: the tool then stops spending without trying other miners and says nothing was paid.
- **0.1.14** — FLOP 4 Aralık'ta testnet'i yeni çalışma sürümüne (runtime 1014047) geçirdi; 0.1.13 ve öncesi bu ağda claim, spend, status ve recover yapamaz. Araç artık `@flop-labs/sdk` 0.15.0 kullanıyor. Ağ ileride yine değişirse araç ne yapılacağını Türkçe yazar (güncelle). Yeni sürüm çıkınca komutun sonunda haber verir (GitHub'a 6 saatte bir bakar; kapatmak için `KFA_NO_UPDATE_CHECK=1`). `spend` başlamadan güncel ağ ücretini gösterir; bir oturumun ücreti ödemesinin dörtte birini geçerse uyarır, `--yes` ile çalışırken başlamaz (`--ignore-fees` ile geçilir) ve ücretler çalışma sırasında yükselirse sonraki oturumu açmadan durur; cüzdanda ücretlere göre pay bırakır. Rehbere güncelleme adımı (9. adım) eklendi; ücret ve miner tutarı notları güncellendi. / FLOP moved Testnet to a new runtime (1014047) on 4 December; 0.1.13 and earlier can no longer claim, spend, check status or recover there. The tool now uses `@flop-labs/sdk` 0.15.0. If the network changes again, the tool says what to do (update). It tells you at the end of a command when a new version is out (it asks GitHub every 6 hours; `KFA_NO_UPDATE_CHECK=1` turns this off). `spend` shows the current network fee before it starts; if one session's fees exceed a quarter of its payment it warns, does not start under `--yes` (`--ignore-fees` overrides), and stops before the next session when fees rise during a run; it keeps a fee-sized reserve in the wallet. The guides gained an update step (step 9) and current notes on fees and miner minimums.
- **0.1.13** — `claim` önce bekleyen kanalları işler: miner'ın imzalamadığı ve itiraz süresi biten ödemeleri kesinleştirir (faucet'in 10 FLOP'u kesinleşmiş ödeme ister); `status` ve `spend` henüz kesinleşmemiş ödemeleri ayrıca gösterir. Faucet'in kendi retleri açıkça yazılır ve sabırlı modu hemen durdurur: cüzdanın 24 saat sınırı (bir sonraki talep saati, yerel saatle), faucet'in ortak günlük sınırı, önceki hibeden sonra kesinleşmiş ödeme olmaması. Cloudflare engelinde (HTTP 403) araç tekrar denemez. Rehberde sabırlı mod için önerilen süre 180 dakika (1 Aralık'taki hibemiz 115. dakikada geldi). Özetteki "Miner'lara ödenen" satırı "Harcanan" oldu: ödenen tutarın ~%85'i miner'a, kalanı validator ve denetim ücretlerine gider. Sık karşılaşılanlara bağlantı kopmasında (RPC-CORE satırları) ne yapılacağı eklendi. / `claim` handles pending channels first: it finalizes payments whose miner did not co-sign once the challenge window ends (the faucet's 10 FLOP needs a settled payment); `status` and `spend` show unsettled payments apart. The faucet's own refusals are named plainly and end the patient mode at once: the wallet's 24-hour limit (next claim time, in your local time), the faucet's shared daily cap, no settled payment since the last grant. On a Cloudflare block (HTTP 403) the tool does not retry. The guides now suggest 180 minutes for the patient mode (our grant on 1 Dec came at minute 115). The summary line "Paid to miners" is now "Spent": about 85% of the amount goes to the miner, the rest to validator and audit fees. The common messages now say what to do when the connection drops (RPC-CORE lines).
- **0.1.12** — Sabırlı mod dakikada bir dener (1 Aralık'ta hibe alanlar bu tempoyla aldı) ve en çok 180 dakika sürebilir; bağlantı koparsa, faucet'in cevabı belirsizse ya da kısa bir 429 gelirse durmaz, bekleyip devam eder. Faucet'in /chain bilgisi çalıştırma başına bir kez okunur (deneme başına tek istek). Mac'te uzun deneme sırasında bilgisayar uyumaz (caffeinate). Faucet'e ulaşılamazsa bunu açıkça yazar. / The patient mode tries about once a minute (the claims that landed on 1 Dec came at this pace) and can run for up to 180 minutes; a lost connection, an unclear answer or a short 429 no longer ends it. The faucet's /chain is read once per run (one request per try). On a Mac the computer stays awake during a long claim (caffeinate). An unreachable faucet is reported as such.
- **0.1.11** — Sabırlı modda denemeler arası 30 sn (15 sn'de faucet 429 veriyordu); 429'da faucet bekleme süresi bildirirse o yazılır. / The patient mode waits 30 s between tries (15 s drew a 429); on a 429 the faucet's own wait time is shown when it sends one.
- **0.1.10** — `claim --retry-minutes 15`: faucet meşgulse (kuyruk dolu) 15 dakika boyunca ~15 sn arayla, her seferinde yeni numarayla dener; hibe gelince ya da 429'da durur. Faucet'in meşgul açıklaması (ör. "kuyruk dolu") ekrana yazılır. / `claim --retry-minutes 15`: while the faucet is busy (queue full), keep trying every ~15 s for 15 minutes with a new nonce each time; it stops on a grant or a 429. The faucet's busy reason (e.g. "queue full") is shown.
- **0.1.9** — Faucet talep numarası (nonce) artık nanosaniye cinsinden (DID Studio gibi); 409 "Nonce already used" gelirse faucet'in istediği sınırın üstünde bir kez daha dener. "Meşgul" (faucet_busy) cevabında hiçbir şey ödenmemiştir; araç her denemede yeni bir numara kullanır (FLOP CLI 0.10.5 gibi). Ağa bağlanırken 60 sn bekler; bağlanamazsa anlaşılır bir mesaj verir. / The faucet claim nonce is now in nanoseconds (as DID Studio signs it); on 409 "Nonce already used" it tries once more above the faucet's floor. A busy answer (faucet_busy) pays nothing, and each try signs a new nonce (as FLOP CLI 0.10.5 does). It waits 60 s to connect to the network and says so plainly when it cannot.
- **0.1.8** — `miners` artık kısa: uygun miner'lar ve elenenlerin nedene göre sayısı (tek tek liste `--all` ile); kontrolün 1–2 dakika sürdüğü yazılıyor. Rehber: 10 FLOP'luk talep ilk hibeden 24 saat sonra (1. gün 1 FLOP ile bir oturum); iade ~20–25 dakika; Windows'ta iç içe açılan klasör ve adres çubuğundan Komut İstemi. / `miners` is short now: the usable miners and the skipped ones counted by reason (each one with `--all`); it says the check takes 1–2 minutes. Guide: the 10 FLOP claim comes 24 hours after the first grant (day 1: 1 FLOP, one session); refunds take ~20–25 minutes; the nested folder on Windows and Command Prompt from the address bar.
- **0.1.7** — Ondalıkta virgül de olur (`0,9`); tek tire ya da metin düzenleyicinin çevirdiği uzun tire (—) iki tire sayılır; yanlış yazılmış seçenek ya da fazladan kelime varsa araç para harcamadan durup nedenini söyler; tutar hataları Türkçe; tam sayılarda `3.0` da olur; yanlış cüzdan yolu ya da kimlik yedeği verilirse ne yapılacağı yazılır. MIT lisans dosyası. / A decimal comma works too (`0,9`); a single hyphen or an editor's long dash (—) counts as two dashes; a mistyped option or a stray word stops the tool before it spends anything, with the reason; amount errors in the chosen language; whole numbers accept `3.0` too; a wrong wallet path or the identity backup file gets a plain explanation. MIT license file.
- **0.1.6** — Faucet tekrarları yavaşladı (20 sn arayla en çok 4 deneme); 429 (çok sık istek) gelince durur, talebi saklar ve 15–30 dakika beklemeyi söyler; HTML hata sayfası yazdırılmaz. / Faucet repeats are slower (20 s apart, at most 4); on 429 (too many requests) it stops, keeps the request and asks to wait 15–30 minutes; HTML error pages are not printed.
- **0.1.5** — Faucet "meşgul" (503) dediğinde aynı isteği kendisi tekrar gönderir. / When the faucet answers busy (503) it sends the same request again.
- **0.1.4** — Faucet yanıtı belirsiz ya da ret olduğunda nedeni, HTTP durumunu ve ne zaman tekrar denenebileceğini yazar; faucet'e yanıt için 90 sn tanır. / On an unknown or refused faucet answer it prints the reason, HTTP status and when to retry; it gives the faucet 90 s to answer.
- **0.1.3** — Ödemesi doğrulanamayan oturum izlenir; miner süre dolmadan öderse (FLOPScan'den kontrol) tamam sayılır, ödemezse iade edilir; plan satırı oturum başı gerçek aralığı gösterir; yanıtın başındaki "/yes" gibi kalıntılar silinir. / A session whose payment could not be confirmed is watched; if the miner settles before the deadline (checked on FLOPScan) it counts, otherwise it is refunded; the plan line shows the real per-session range; leftovers such as "/yes" are removed from replies.
- **0.1.2** — Tutar miner'ın istediğine göre: zincir alt sınırı, son 2 saatte ödendiği en küçük tutar, reddederken söylediği en az tutar (24 saat hatırlanır); sınırın altında miner yoksa en ucuzu ve gereken sınır yazılır; iade sayımı yalnız ödeme alan tutarlarda; FLOPScan'e daha az ve daha yavaş istek (önce miner'ın kanıtı ve kapasitesi, sonra 3 paralel, gerekirse ikinci tur); ilerleme satırı 5 dakikadan sonra 3 dakikada bir. / The amount follows what the miner asks: the chain floor, the smallest escrow it was paid for in 2 hours, the minimum it named when refusing (remembered 24 hours); when none fits, the cheapest miner and the cap it needs are shown; refunds count only at paying escrows; fewer, slower FLOPScan requests (miner proof and capacity first, then 3 in parallel, a second pass if needed); progress lines every 3 minutes after the first 5.
- **0.1.1** — FLOPScan verisi yoksa ödeme yok (yeniden deneme, 30 dk önbellek); son 2 saatte iadesi ödemesine eşit ya da fazla olan miner elenir, iade oranı puandan düşer; kanal açmadan önce finality kontrolü; açılışı zamanında kesinleşmeyen kanal için açıklama; ilerleme satırında kanal durumu "açık". / No payment without FLOPScan data (retries, 30-minute cache); miners whose refunds match or beat their payments in 2 hours are skipped and refunds lower the score; finality check before opening; a note when an open is not finalized in time; the progress line says "open".
- **0.1.0** — İlk sürüm. / First release.
