// lib.mjs: pure helpers for the Kriptolia FLOP Agent (no network, no chain), so they can be tested alone.

export const UNIT = 10n ** 18n;
export const TESTNET_GENESIS = "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";
const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

/** "0.05" (or "0,05") -> 50000000000000000n (18 decimals). Throws on anything else. */
export function parseFlop(text, label = "amount") {
  let s = String(text ?? "").trim();
  if (/^\d+,\d+$/.test(s)) s = s.replace(",", "."); // Turkish decimal comma

  const m = /^(\d+)(?:\.(\d{1,18}))?$/.exec(s);
  if (m === null) throw new Error(`${label}: expected a FLOP amount like 0.05, got "${s}"`);
  const whole = BigInt(m[1]) * UNIT;
  const frac = m[2] === undefined ? 0n : BigInt(m[2].padEnd(18, "0"));
  return whole + frac;
}

/** 50000000000000000n -> "0.050000" (6 decimals, rounded down). */
export function formatFlop(base, decimals = 6) {
  const v = BigInt(base);
  const sign = v < 0n ? "-" : "";
  const abs = v < 0n ? -v : v;
  const whole = abs / UNIT;
  const frac = (abs % UNIT).toString().padStart(18, "0").slice(0, decimals);
  return `${sign}${whole}.${frac}`;
}

export const maxBig = (...xs) => xs.reduce((a, b) => (b > a ? b : a));
export const minBig = (...xs) => xs.reduce((a, b) => (b < a ? b : a));

/** An option name as typed, with a single hyphen or a dash an editor auto-corrected (— –), as "--name". */
const normalizeOption = (a) => a.replace(/^[-\u2010-\u2015\u2212]{1,2}(?=[A-Za-z])/, "--");

/** Minimal --key value / --flag parser. Returns { command, opts, rest }. */
export function parseArgs(argv) {
  const opts = {};
  const rest = [];
  let command;
  for (let i = 0; i < argv.length; i++) {
    const a = normalizeOption(argv[i]);
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 2) { opts[a.slice(2, eq).toLowerCase()] = a.slice(eq + 1); continue; }
      const key = a.slice(2).toLowerCase();
      const next = argv[i + 1] === undefined ? undefined : normalizeOption(argv[i + 1]);
      if (next === undefined || next.startsWith("--")) opts[key] = true;
      else { opts[key] = argv[i + 1]; i++; }
    } else if (command === undefined) command = a.toLowerCase();
    else rest.push(a);
  }
  return { command, opts, rest };
}

export const KNOWN_OPTIONS = [
  "keystore", "budget", "per-session", "max-per-session", "sessions", "model", "prompt", "max-tokens", "claim",
  "allow-unproven", "no-wait", "no-github", "send", "wait", "yes", "lang", "rpc", "limit", "pause", "help", "version", "all", "retry-minutes",
  "ignore-fees", "max-fee-multiplier", "input-tokens", "ignore-busy",
];

/** True when version `a` (x.y.z) is newer than `b`. */
export function newerVersion(a, b) {
  const parts = (v) => String(v).split(".").map((x) => Number.parseInt(x, 10));
  const [x, y] = [parts(a), parts(b)];
  if (x.length !== 3 || y.length !== 3 || [...x, ...y].some((n) => Number.isInteger(n) === false)) return false;
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

/** A chain fee multiplier (FixedU128, 1e18 = 1x) as text, e.g. "62.3x"; "?" when it is missing. */
export function multiplierText(raw) {
  if (typeof raw !== "bigint" || raw < 0n) return "?";
  return `${Number((raw + 5n * 10n ** 16n) / 10n ** 17n) / 10}x`;
}

/** Option names the tool does not know (usually a typo), each as "--name". */
export function unknownOptions(opts) {
  return Object.keys(opts).filter((k) => KNOWN_OPTIONS.includes(k) === false).map((k) => `--${k}`);
}

/** A positive whole number from an option, or the default. Throws with the option name. */
export function positiveInt(value, name, fallback) {
  if (value === undefined) return fallback;
  const s = String(value).trim();
  const m = /^([1-9]\d{0,6})(?:[.,]0+)?$/.exec(s); // "3", "3.0" and "3,0" are all 3
  if (m === null) throw new Error(`--${name}: expected a positive whole number, got "${s}"`);
  return Number(m[1]);
}

/** Pull (SS58, https endpoint) pairs out of free text such as GitHub comments. */
export function extractMinerPairs(text) {
  const found = new Map();
  const add = (address, endpoint) => {
    const url = endpoint.replace(/[).,;'"`\]]+$/, "").replace(/\/+$/, "").toLowerCase();
    if (SS58.test(address) === false) return;
    if (/github|flop\.network|flop\.finance|flopscan|githubusercontent|x\.com|twitter/.test(url)) return;
    if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(url) === false) return;
    if (found.has(address) === false) found.set(address, url);
  };
  const a = /(5[1-9A-HJ-NP-Za-km-z]{47})[^\n]{0,240}?(https:\/\/[A-Za-z0-9.-]+(?::\d+)?)/g;
  const b = /(https:\/\/[A-Za-z0-9.-]+(?::\d+)?)[^\n]{0,240}?(5[1-9A-HJ-NP-Za-km-z]{47})/g;
  let m;
  while ((m = a.exec(text)) !== null) add(m[1], m[2]);
  while ((m = b.exec(text)) !== null) add(m[2], m[1]);
  return [...found].map(([address, endpoint]) => ({ address, endpoint }));
}

/** Condense a FLOPScan /api/miners/<ss58> record into the numbers the ranking needs. */
export function summarizeFlopscan(record, nowMs) {
  const work = record?.work ?? {};
  const sessions = Array.isArray(work.recentSessions) ? work.recentSessions : [];
  const within2h = (s) => nowMs - Number(s.updatedAt) < 2 * 3600e3;
  const paid = sessions.filter((s) => s.paymentStatus === "PAID" && within2h(s));
  const paidEscrows = paid.map((s) => BigInt(s.escrow));
  const minPaid = paidEscrows.length > 0 ? minBig(...paidEscrows) : null;
  // A refund below the smallest escrow the miner was paid for is usually an agent paying under the
  // miner's minimum, not the miner failing; only refunds at a paying escrow count against it.
  const refunded = sessions.filter((s) => s.paymentStatus === "REFUNDED" && within2h(s)
    && (minPaid === null || BigInt(s.escrow) >= minPaid));
  // A channel still open 20 minutes after it opened has missed its turn: most end in a refund when they expire.
  // Counted like a refund (and only at a paying escrow, for the same reason).
  const stuck20 = sessions.filter((s) => s.status === "open" && nowMs - Number(s.openedAt) > 20 * 60e3
    && nowMs - Number(s.openedAt) < 2 * 3600e3 && (minPaid === null || BigInt(s.escrow ?? 0) >= minPaid)).length;
  const lastPaid = paid.length > 0 ? Math.max(...paid.map((s) => Number(s.updatedAt))) : null;
  const stuck = sessions.filter((s) => s.status === "open" && nowMs - Number(s.openedAt) > 30 * 60e3).length;
  // A channel the miner acknowledged with no free capacity gets a zero cap: it can neither be served nor paid, and is
  // refunded only when it expires. A miner opening many such channels is overbooked right now.
  const lastHour = sessions.filter((s) => nowMs - Number(s.openedAt) < 3600e3 && s.capGflopsPerSec !== undefined && s.capGflopsPerSec !== null);
  const zeroCap = lastHour.filter((s) => Number(s.capGflopsPerSec) === 0).length;
  return {
    active: record?.isActive === true,
    blacklisted: record?.blacklisted === true,
    lease: record?.calibration?.leaseState ?? null,
    availability: record?.availability ?? null,
    settled: Number(work.settled ?? 0),
    inFlight: Number(work.inFlight ?? 0),
    paid2h: paid.length,
    refunded2h: refunded.length,
    agents2h: new Set(paid.map((s) => s.agent).filter(Boolean)).size,
    lastPaidMin: lastPaid === null ? null : Math.max(0, Math.round((nowMs - lastPaid) / 60000)),
    minPaidEscrow: minPaid,
    stuck30m: stuck,
    zeroCap1h: zeroCap,
    stuck20m: stuck20,
    openNow: sessions.filter((s) => s.status === "open").length,
    recentCount: sessions.length,
    opened1h: lastHour.length,
    worker: record?.workerBuild?.version ?? null,
    cached: false,
  };
}

/**
 * What FLOPScan alone rules out. No record means no evidence that the miner serves, so it is not
 * paid unless the user allows unproven miners; a miner whose refunds match or beat its payments in
 * the last 2 hours is never paid.
 */
export function flopscanGate(f, { allowUnproven = false } = {}) {
  if (f === null) return allowUnproven ? null : "no_flopscan";
  if (f.active === false) return "inactive";
  if (f.blacklisted) return "blacklisted";
  if (f.lease !== "active") return "no_calibration";
  if (f.availability === "unavailable") return "unavailable";
  const failed2h = f.refunded2h + (f.stuck20m ?? 0);
  if (failed2h > 0 && failed2h >= f.paid2h) return `mostly_refunded:${f.paid2h}/${failed2h}`;
  if ((f.zeroCap1h ?? 0) >= 2 && f.zeroCap1h * 4 >= (f.opened1h ?? 0)) return `overbooked:${f.zeroCap1h}/${f.opened1h}`;
  // Half or more of its latest channels still open: the miner is far behind (and a force-open waits for its
  // acknowledgement, which FLOPScan does not even list), so a new session would most likely wait and fail.
  if ((f.recentCount ?? 0) >= 20 && f.openNow * 2 >= f.recentCount) return `swamped:${f.openNow}/${f.recentCount}`;
  if (f.paid2h === 0 && allowUnproven === false) return "no_recent_paid";
  return null;
}

/** Why a miner must not be paid now, or null when it may be: its own proof, chain capacity, FLOPScan, escrow. */
export function exclusionReason(c, options = {}) {
  if (c.proof?.ok !== true) return c.proof?.reason ?? "no_proof";
  if (c.capacity && c.capacity.fits === false) return c.capacity.reason ?? "no_capacity";
  const gate = flopscanGate(c.flopscan, options);
  if (gate !== null) return gate;
  if (c.escrow === null) return c.escrowReason ?? "escrow";
  return null;
}

/**
 * The minimum a miner names when it refuses a session, e.g. "escrow of at least 0.9 FLOP per turn
 * (0.9 FLOP for 1 turn(s))" -> 0.9 FLOP in base units; null when the text names none.
 */
export function parseMinimumEscrow(text) {
  const s = String(text ?? "");
  const total = /\((\d+(?:\.\d{1,18})?) FLOP for 1 turn/.exec(s);
  const perTurn = /escrow of at least (\d+(?:\.\d{1,18})?) FLOP/.exec(s);
  const m = total ?? perTurn;
  return m === null ? null : parseFlop(m[1]);
}

/**
 * Higher is better. Recent paid work proves the miner serves (evidence saturates at 5 sessions),
 * refunds take it back, then a short queue, no stuck channels and free capacity decide: the least
 * busy working miner.
 */
export function scoreMiner(c) {
  const f = c.flopscan;
  let s = 0;
  if (f === null) s -= 10;
  else {
    s += 4 * Math.min(f.paid2h, 5);
    if (f.lastPaidMin !== null && f.lastPaidMin <= 15) s += 10;
    else if (f.lastPaidMin !== null && f.lastPaidMin <= 60) s += 5;
    const done = f.paid2h + (f.refunded2h ?? 0);
    if (done > 0) s -= Math.round((30 * (f.refunded2h ?? 0)) / done);
    s -= 2 * f.inFlight;
    s -= 5 * f.stuck30m;
    if (f.cached) s -= 5;
  }
  if (c.capacity && c.capacity.cap > 0n) s += Number((c.capacity.free * 10n) / c.capacity.cap);
  return s;
}

export function rankCandidates(candidates, options = {}) {
  const ok = [];
  const skipped = [];
  for (const c of candidates) {
    const reason = exclusionReason(c, options);
    if (reason === null) ok.push({ ...c, score: scoreMiner(c) });
    else skipped.push({ ...c, reason });
  }
  const inFlight = (c) => (c.flopscan === null ? 1e9 : c.flopscan.inFlight);
  ok.sort((x, y) => y.score - x.score || inFlight(x) - inFlight(y));
  return { ok, skipped };
}

/**
 * Escrow for one session: what the user wants to spend per session, raised to the miner's
 * force-open floor, to twice the worst turn tariff and to the smallest escrow the miner serves
 * (from its refusals, or the smallest it was recently paid for). { escrow } or { escrow: null, reason }.
 */
export function sizeEscrow({ perSession, floor, worstTurn, maxPerSession, remaining, available, minEscrow = 0n }) {
  const need = maxBig(perSession, (floor * 102n) / 100n, worstTurn * 2n, minEscrow);
  if (need > maxPerSession) return { escrow: null, need, reason: "escrow_above_cap" };
  if (need > remaining) return { escrow: null, need, reason: "over_budget" };
  if (need > available) return { escrow: null, need, reason: "low_balance" };
  return { escrow: need, need };
}

/**
 * What recovery can do for a journaled channel at a finalized block. `young` marks an entry whose
 * open transaction may still be in flight, so a channel missing from storage is not yet "done".
 */
export function recoveryAction({ state, block, end, ackDeadline = null, challengeEnd = null, young = false }) {
  if (state === null) return young ? { action: "wait", until: null } : { action: "done" };
  if (state === "Closed") return { action: "done" };
  if (state === "Open") return block > end ? { action: "timeout" } : { action: "wait", until: end + 1n };
  if (state === "PendingAck") {
    if (ackDeadline === null) return block > end ? { action: "expireForceOpen" } : { action: "wait", until: end + 1n };
    return block > ackDeadline ? { action: "expireForceOpen" } : { action: "wait", until: ackDeadline + 1n };
  }
  if (state === "Settling") {
    if (challengeEnd === null) return { action: "unknown" };
    return block >= challengeEnd ? { action: "finalize" } : { action: "wait", until: challengeEnd };
  }
  return { action: "unknown" };
}

/** Qwen3 models think aloud by default; "/no_think" asks for the answer only. */
export function promptFor(model, prompt) {
  return /qwen3/i.test(model) && prompt.includes("/no_think") === false ? `${prompt} /no_think` : prompt;
}

/** Reply text for display: reasoning blocks removed, whitespace collapsed. */
export function cleanReply(text) {
  let s = String(text ?? "").replace(/<think>[\s\S]*?<\/think>/g, " ");
  const open = s.indexOf("<think>");
  if (open !== -1) s = s.slice(0, open);
  // Some miners leak the chat template's role line ("assistant" on its own line, or "Assistant:") before the answer.
  s = s.replace(/^\s*(?:<\|im_start\|>)?assistant\s*(?::|\r?\n)\s*/i, "");
  // Small Qwen3 models sometimes echo switch words such as "/yes" before the answer.
  return s.replace(/\s+/g, " ").trim().replace(/^(?:\/[A-Za-z_]+\s*)+/, "").trim();
}

export const PROMPTS = {
  // Since runtime 1014057 (16 Dec; announced 17 Dec) an agent's vouchers follow the compute it buys (processed G_n × a fixed price,
  // capped at what it paid), not the payment: real questions that need a thorough answer, kept short themselves.
  tr: [
    "Güneş panelleri elektriği nasıl üretir? Çalışma ilkesini, verimi etkileyen etkenleri, panel türlerini ve evde kullanırken dikkat edilecekleri ayrıntılı anlat.",
    "Blokzincir nasıl çalışır? Blokları, hash'i, mutabakat yöntemlerini, avantajlarını ve sınırlarını örneklerle ayrıntılı açıkla.",
    "Yapay zeka ajanı nedir? Nasıl karar verir, hangi araçları kullanır, nerelerde işe yarar ve riskleri nelerdir? Ayrıntılı anlat.",
    "Verimli çalışmak için uygulanabilir on öneri ver ve her birini kısa bir örnekle açıkla.",
    "GPU ile CPU'yu mimari, paralellik, kullanım alanları ve yapay zeka iş yükleri açısından ayrıntılı karşılaştır.",
    "İnternet bir web sayfasını nasıl getirir? DNS, TCP/IP, HTTPS ve tarayıcının adımlarını sırayla ayrıntılı açıkla.",
    "Bir mobil uygulama fikrini hayata geçirmenin adımlarını araştırma, tasarım, geliştirme, test ve yayın olarak ayrıntılı anlat.",
    "İklim değişikliğinin nedenlerini, etkilerini ve bireylerin alabileceği önlemleri ayrıntılı anlat.",
  ],
  en: [
    "How do solar panels make electricity? Explain the working principle, what affects efficiency, the panel types and what to watch for at home, in detail.",
    "How does a blockchain work? Explain blocks, hashes, consensus methods, advantages and limits in detail, with examples.",
    "What is an AI agent? How does it decide, which tools does it use, where is it useful and what are the risks? Explain in detail.",
    "Give ten practical tips for focused work and explain each with a short example.",
    "Compare GPUs and CPUs in detail: architecture, parallelism, uses and AI workloads.",
    "How does the internet fetch a web page? Explain DNS, TCP/IP, HTTPS and the browser's steps in order, in detail.",
    "Explain in detail the steps to turn a mobile app idea into a product: research, design, development, testing and launch.",
    "Explain the causes and effects of climate change and what individuals can do, in detail.",
  ],
};

/** A small seeded generator (mulberry32): the same seed gives the same table. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export const DATA_QUESTION = {
  tr: "Aşağıda bir hava istasyonunun günlük ölçümleri var (CSV: tarih, sıcaklık °C, nem %, basınç hPa, rüzgâr km/sa, yağış mm). Tablonun tamamını incele ve ayrıntılı bir rapor yaz: mevsimsel eğilimler, en sıcak ve en soğuk dönemler, en yağışlı aylar, aykırı değerler, değişkenler arasındaki ilişkiler ve kısa bir aylık özet tablo.",
  en: "Below are a weather station's daily readings (CSV: date, temperature °C, humidity %, pressure hPa, wind km/h, rain mm). Go through the whole table and write a detailed report: seasonal trends, the warmest and coldest periods, the wettest months, outliers, relationships between the variables and a short monthly summary table.",
};

/**
 * The long input of a session. Since runtime 1014057 vouchers follow processed compute, and the miner spends as much
 * compute on a prompt token as on a reply token (2·P per token, plus attention) while it reads prompts far faster than
 * it writes. So each session sends a table of daily weather readings (made up, different every session) and asks for
 * an analysis: most of the compute is reading the table. Qwen's tokenizer reads digits one by one, so the table's
 * length in characters is close to its length in tokens.
 */
export function dataPrompt(lang, tokens, seed) {
  const r = seeded(seed);
  const header = "date,temp_c,humidity_pct,pressure_hpa,wind_kmh,rain_mm";
  const start = Date.UTC(2023, 0, 1) + Math.floor(r() * 700) * 86400e3;
  const base = 8 + r() * 10;
  const swing = 6 + r() * 8;
  const rows = [];
  let chars = header.length + 1;
  for (let i = 0; chars < tokens; i++) {
    const day = new Date(start + i * 86400e3);
    const doy = Math.floor((day - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86400e3);
    const season = -Math.cos((2 * Math.PI * (doy - 15)) / 365);
    const temp = base + swing * season + (r() - 0.5) * 6;
    const wet = r() < 0.28 ? Math.pow(r(), 2) * 38 : 0;
    const hum = Math.min(99, Math.max(18, Math.round(70 - season * 12 + (wet > 0 ? 15 : 0) + (r() - 0.5) * 20)));
    const pres = 1013 + (r() - 0.5) * 26 - (wet > 0 ? 6 : 0);
    const wind = Math.max(0, 9 + (r() - 0.3) * 18 + (wet > 0 ? 6 : 0));
    const row = `${day.toISOString().slice(0, 10)},${temp.toFixed(1)},${hum},${pres.toFixed(1)},${wind.toFixed(1)},${wet.toFixed(1)}`;
    rows.push(row);
    chars += row.length + 1;
  }
  return `${DATA_QUESTION[lang] ?? DATA_QUESTION.tr}\n\n${header}\n${rows.join("\n")}`;
}

const MESSAGES = {
  tr: {
    usage: `Kriptolia FLOP Agent {version}: FLOP Testnet'te kendi cüzdanınla doğrulanmış inference satın alır.
Kullanım: node kfa.mjs <komut> [seçenekler]

Komutlar:
  miners   Miner'ları kontrol edip sıralar (para harcamaz, cüzdan gerekmez)
  status   Bakiye, kayıt defteri ve bekleyen kanallar
  claim    Faucet'ten agent hibesi ister (ilk seferde başlangıç hibesi; sonra son hibeden beri ödediğinin 2 katı, en az 10 FLOP; arada ödemesi kesinleşmiş bir oturum gerekir)
  spend    En uygun miner'la ödemeli oturumlar açar; takılan kanalı kendisi iade eder
  recover  Bekleyen kanalları kontrol eder; süresi dolanı iade eder

Seçenekler:
  --keystore <dosya>        DID Studio'dan indirilen flop-wallet-*.json (miners dışında gerekli)
  --budget <FLOP>           spend: miner'lara ödenecek toplam üst sınır (varsayılan 0.2)
  --per-session <FLOP>      spend: oturum başına ödeme (varsayılan 0.05)
  --max-per-session <FLOP>  oturum başına en çok; miner'ın istediği tutar bunu aşarsa atlanır (varsayılan 0.5; en az --per-session kadar)
  --sessions <n>            spend: en çok oturum (varsayılan 10)
  --model <slug>            yalnız bu modeli sunan miner'lar (ör. qwen/qwen3-8b)
  --input-tokens <n>        spend: her oturumda gönderilen ölçüm tablosunun yaklaşık uzunluğu (token); hesaplamanın, yani voucher'ın çoğu buradan gelir (varsayılan 16000, en çok 30000; 0 = tablo yok)
  --prompt "<metin>"        spend: kendi sorun (tablo gönderilmez)
  --max-tokens <n>          spend: yanıt uzunluğu (varsayılan 1024)
  --claim                   spend: bakiye azalınca faucet'ten iste
  --allow-unproven          FLOPScan verisi olmayan ya da son 2 saatte ödeme almamış miner'ları da dene
  --all                     elenen miner'ları tek tek göster
  --retry-minutes <dk>      claim: faucet meşgul ya da boşken bu kadar dakika boyunca tekrar dener (en çok 720)
  --no-wait                 spend: takılan kanalın iadesini bekleme (sonra recover)
  --ignore-fees             spend: ağ ücretleri yüksekken de harca (normalde --yes ile başlamaz)
  --ignore-busy             spend: ağ çok yoğunken de başla (oturumların çoğu iadeyle biterken; normalde --yes ile başlamaz)
  --max-fee-multiplier <x>  spend: SDK'nın ücret çarpanı sınırı (varsayılan 50, en çok 100); yüksek ücreti kabul ediyorsan yükselt
  --send                    recover: iadeyi gönder (yoksa yalnız gösterir)
  --wait                    recover: süre dolana kadar bekleyip iadeyi gönder
  --yes                     onay sormadan başla
  --lang en                 İngilizce çıktı
İşlem ücretleri bütçeye dahil değildir ve ağın yoğunluğuna göre değişir; spend başlamadan kanal açma ve iade ücretini gösterir.
Yeni sürüm çıkınca araç haber verir (GitHub'a 6 saatte bir bakar; kapatmak için KFA_NO_UPDATE_CHECK=1).
Parola sorulduğunda yazarken görünmez (ya da FLOP_KEY_PASSWORD ortam değişkeni).`,
    connecting: "Ağa bağlanılıyor: {rpc}",
    wallet: "Cüzdan: {address}",
    balance: "Bakiye: {free} FLOP (kullanılabilir)",
    loadingMiners: "{count} miner kontrol ediliyor (FLOPScan, uç nokta, zincir kapasitesi); 1–2 dakika sürebilir...",
    githubFound: "GitHub'dan {count} miner adresi okundu.",
    githubFail: "GitHub okunamadı ({error}); paketteki liste kullanılıyor.",
    rankHeader: "Uygun miner'lar (en iyi önce):",
    rankRow: "{i}. {host}  {model}  PAID(2sa) {paid}  iade {refunded}  son ödeme {last}  kuyruk {inflight}  ödeme {escrow} FLOP  puan {score}{note}",
    cachedNote: " (FLOPScan önbelleği)",
    flopscanDown: "FLOPScan şu an yanıt vermiyor; son 30 dakikanın önbelleği kullanılıyor, verisi olmayan miner'a ödeme yapılmıyor.",
    finalityWait: "Ağ blokları geç kesinleştiriyor (fark {lag} blok); kanal açmadan önce bekleniyor...",
    finalityStuck: "Ağ {min} dakikadır blokları kesinleştirmiyor; güvenlik için yeni kanal açılmadı. Biraz sonra tekrar deneyin.",
    minutesAgo: "{n} dk önce",
    skippedHeader: "Elenenler:",
    skippedRow: "  {host}: {reason}",
    skippedSummary: "Elenen {n} miner: {parts}. Tek tek görmek için komutun sonuna --all ekle.",
    group_cap: "oturum sınırının üstünde",
    group_budget: "bütçe ya da bakiye yetmiyor",
    group_record: "son 2 saatte ödeme yok ya da çok iade",
    group_busy: "dolu ya da müsait değil",
    group_not_ready: "hazır değil",
    group_unreachable: "ulaşılamıyor",
    group_no_data: "FLOPScan verisi yok",
    group_model: "başka model",
    group_other: "diğer",
    noMiner: "Şu an ödeme yapılabilecek uygun miner yok.",
    noMinerRetry: "Uygun miner yok; {sec} sn sonra tekrar bakılacak...",
    plan: "Plan: miner'lara en çok {budget} FLOP, oturum başı {per}–{max} FLOP (miner'ın istediği kadar), en çok {sessions} oturum (ücretler ayrı). Başlansın mı? (e/h) ",
    aborted: "İptal edildi.",
    feeAbove: "Ağ ücreti çarpanı şu an {now}. 50 katın üstünde harcamayı tavsiye etmiyoruz: şu an her oturumda kanal açma ~{open} FLOP, oturum olmazsa iade ~{refund} FLOP daha ücret ödenir (ödemeye ek; ücret voucher'a da faucet hibesine de sayılmaz).",
    feeAboveAsk: "Yine de devam edilsin mi? (e/h) ",
    feeAboveYes: "--yes ile çalışırken araç 50 katın üstünde harcamaz. Yine de harcamak için komutun sonuna --max-fee-multiplier {max} ekle.",
    sessionStart: "[{n}] {host} · {model} · ödeme {escrow} FLOP\n     Soru: {prompt}",
    heartbeat: "     … {min} dk; kanal: {state} (blok {block})",
    sessionOk: "[{n}] Tamam ✓ ödeme kesinleşti (miner'a {paid} FLOP; işlenen hesaplama {gn} G_n, voucher ≈ {voucher}). Kanal {channel}",
    sessionPosted: "[{n}] Yanıt doğrulandı; ödeme itiraz süresinde (blok {until}). Sonra: recover --wait",
    reply: "     Yanıt: {reply}",
    sessionFail: "[{n}] Oturum olmadı: {error}",
    sdkRecovery: "     SDK kurtarma: {code} ({outcome})",
    openUnknown: "     Ağ kanal açılışını zamanında kesinleştirmedi; kanal yine de açılmış olabilir. Araç izleyip süresi dolunca iade edecek.",
    minLearned: "     Bu miner oturum başına en az {min} FLOP istiyor; araç bunu 24 saat hatırlayacak.",
    paymentPending: "     Miner yanıt verdi ama ödemeyi zincire yazdığı doğrulanamadı. Kanal izleniyor: miner öderse sayılır, ödemezse süre sonunda iade edilir.",
    paymentLanded: "     Miner ödemeyi zincire yazdı ✓ (miner'a {paid} FLOP). Oturum tamam sayıldı.",
    cheapestHint: "Oturum sınırının ({cap} FLOP) altında uygun miner yok. En uygunu {host}: {need} FLOP. Bunu denemek için: --max-per-session {need}",
    channelSaved: "     Kanal kayıtta: {channel}",
    waitRefund: "     İade için bekleniyor: blok {block} / {until} (~{min} dk). Kapatmayın; kapatırsanız sonra recover çalıştırın.",
    waitChain: "     Kanal zincirde henüz görünmüyor; birkaç dakika izleniyor...",
    channelClosed: "     Kanal kapalı; kilitli para kalmadı.",
    paymentUnclear: "     Kanal kapandı, kilitli para kalmadı; ödemenin miner'a gidip gitmediği FLOPScan'de henüz görünmüyor. Sonradan görünürse araç bir sonraki status, claim ya da spend'de oturumu tamam sayar.",
    paymentLandedLater: "Önceki bir oturumun ödemesi FLOPScan'de göründü ✓ (kanal {channel}, miner'a {paid} FLOP); tamam sayıldı.",
    longReply: "Not: --max-tokens {n} çok uzun bir yanıt ister. SDK miner'ın yanıtını en fazla ~4 dk (255 sn) bekler; yavaş miner'larda oturum zaman aşımına düşebilir. 4096 ve altı daha güvenli.",
    refunded: "     İade edildi: {amount} FLOP (işlem {tx})",
    finalized: "     Ödeme kesinleştirildi: miner'a {paid} FLOP (işlem {tx})",
    refundLater: "     İade daha sonra: node kfa.mjs recover --keystore <dosya> --wait",
    rpcError: "     Ağ hatası: {error} (tekrar denenecek)",
    lowBalance: "Bakiye yetersiz: {free} FLOP; bir oturum için ~{need} FLOP gerekir. Faucet için: --claim",
    budgetDone: "Bütçe doldu: {spent} / {budget} FLOP.",
    claiming: "Faucet'ten agent hibesi isteniyor...",
    faucetBusy: "     Faucet meşgul (hiçbir şey ödenmedi); {sec} sn sonra yeni bir talep numarasıyla tekrar deneniyor ({attempt}/{max})...",
    faucetRetry: "     Faucet yanıt veremedi; {sec} sn sonra aynı istek tekrar gönderiliyor ({attempt}/{max})...",
    faucetBusyFinal: "Faucet şu an meşgul ({detail}); hiçbir şey ödenmedi. Birkaç saat sonra claim'i yeniden çalıştır ya da daha uzun denemesi için komutun sonuna --retry-minutes 180 ekle.",
    faucetBusyFinalPatient: "{n} denemede faucet'te yer açılmadı ({detail}); hiçbir şey ödenmedi. Birkaç saat sonra yeniden dene.",
    claimingPatient: "Faucet'ten agent hibesi isteniyor; meşgulse {min} dakika boyunca tekrar denenecek (durdurmak için Ctrl+C)...",
    claimPatientProgress: "     … {n}. deneme: faucet meşgul ({detail}); yaklaşık {left} dk daha denenecek...",
    queueFull: "kuyruk dolu",
    capacityFull: "kapasite dolu",
    faucetFullRetry: "     Faucet'in kapasitesi dolu, talep içeri girmedi (hiçbir şey ödenmedi); {sec} sn sonra aynı talep yeniden gönderiliyor ({attempt}/{max})...",
    claimQueuedRetry: "     Talep faucet'in sırasında, hibe henüz gönderilmedi; {sec} sn sonra aynı talep yeniden soruluyor ({attempt}/{max}; iki kez ödenmez)...",
    claimQueuedPatient: "     … {n}. deneme: talep faucet'in sırasında, hibe henüz gönderilmedi; aynı talep yeniden sorulacak (yaklaşık {left} dk daha)...",
    claimQueued: "Talep faucet'in sırasında; hibe sırası gelince bu cüzdana gönderilir. Birkaç dakika sonra claim'i yeniden çalıştır: araç aynı talebi sorup sonucu gösterir (iki kez ödenmez).",
    transferFailedRetry: "     Faucet hibeyi gönderemedi (hiçbir şey ödenmedi); {sec} sn sonra yeni bir talep numarasıyla tekrar deneniyor ({attempt}/{max})...",
    transferFailed: "Faucet hibeyi gönderemedi; hiçbir şey ödenmedi. Birkaç dakika sonra claim'i yeniden çalıştır.",
    signingHeld: "Faucet şu an hibe imzalamıyor; hiçbir şey ödenmedi. Birkaç saat sonra claim'i yeniden çalıştır.",
    nonceRaised: "     Faucet daha büyük bir talep numarası istedi; yeni numarayla tekrar deneniyor...",
    rateLimitedPause: "     Faucet çok sık istek uyarısı verdi (HTTP 429); {min} dakika bekleyip aynı talebi yeniden göndereceğim...",
    faucetUnreachableRetry: "     Faucet'e ulaşılamadı ({detail}); {sec} sn sonra yeniden denenecek...",
    faucetUnknownRetry: "     Faucet'in cevabı belirsiz ({detail}); aynı talep {sec} sn sonra yeniden gönderilecek (iki kez ödenmez)...",
    claimUnreachable: "Faucet'e ulaşılamadı ({detail}); talep gitmedi, hiçbir şey ödenmedi. İnternet bağlantını kontrol et ve claim'i yeniden çalıştır.",
    keepAwake: "     Mac bu deneme bitene kadar uykuya geçmeyecek; kapağı kapatma.",
    spendNotFinal: "Dikkat: {n} oturumun ödemesi henüz kesinleşmedi (itiraz süresi sürüyor). Faucet'in 10 FLOP'u kesinleşmiş ödeme ister; süre dolunca bir sonraki claim ya da spend bunu kendisi kesinleştirir (hemen beklemek için: recover --wait).",
    needFinalSpend: "Faucet hibe vermedi: son hibeden sonra bağımsız miner'lara en az 0,425 FLOP kesinleşmiş ödeme görünmüyor. Önce spend ile bir oturum tamamla (yarım kalan varsa recover --wait), birkaç dakika sonra claim'i yeniden çalıştır.",
    walletCap: "Bu cüzdan faucet'in 24 saatlik hibe sınırına ulaştı. Bir sonraki talep: {at} (bilgisayarının saatiyle).",
    faucetDailyCap: "Faucet'in herkes için ortak günlük sınırı doldu; hiçbir şey ödenmedi. {at} sonrasında claim'i yeniden çalıştır (bilgisayarının saatiyle); araç aynı talebi gönderir.",
    faucetBlocked: "Faucet'in önündeki Cloudflare bu bağlantıyı engelledi ({detail}); talep faucet'e ulaşmadı. Tekrar tekrar denemek işe yaramaz: birkaç saat sonra bir kez dene; sürerse FLOP'un düzeltmesi gerekir (flop-labs/network #2203).",
    locale: "tr-TR",
    rpcUnreachable: "FLOP ağına bağlanılamadı ({rpc}): ağ şu an çok yavaş ya da yanıt vermiyor. Birkaç dakika sonra tekrar dene.",
    rpcWait: "     FLOP ağıyla bağlantı koptu; yeniden bağlanması bekleniyor (en çok {min} dk)...",
    connectRetry: "     Ağa bağlanılamadı; {sec} sn sonra tekrar denenecek (en çok ~{min} dk)...",
    rpcNoise: "     (FLOP ağıyla bağlantı koptu; araç kendisi yeniden bağlanıyor)",
    faucetEmptyRetry: "     Faucet'in kasası boş (FLOP operatörü dolduracak); aynı talep {min} dk sonra yeniden gönderilecek, iki kez ödenmez (yaklaşık {left} dk daha denenecek)...",
    faucetEmpty: "Faucet'in kasası şu an boş; FLOP operatörü doldurunca yeniden hibe veriyor (bu günlük sınır değil). Aynı talep saklandı. Beklerken otomatik denemek için: claim --retry-minutes 720 (iki kez ödenmez).",
    ipCapWait: "     Bu internet bağlantısı (IP) 24 saatte 3 hibe sınırına ulaştı; ilk hak {at} civarı açılıyor. O zamana kadar bekleyip aynı talebi göndereceğim...",
    ipCap: "Bu internet bağlantısı (IP) 24 saatte 3 hibe sınırına ulaştı (aynı bağlantıdaki tüm cüzdanlar sayılır). İlk hak {at} civarı açılır; o zaman claim'i çalıştır ya da --retry-minutes ile bekleyerek dene. Aynı talep saklandı.",
    ipCapWaitRetry: "     Bu internet bağlantısı (IP) 24 saatte 3 hibe sınırına ulaştı; aynı talebi {min} dk sonra yeniden göndereceğim...",
    ipCapLater: "Bu internet bağlantısı (IP) 24 saatte 3 hibe sınırına ulaştı (aynı bağlantıdaki tüm cüzdanlar sayılır). Birkaç saat sonra claim'i çalıştır ya da --retry-minutes ile bekleyerek dene. Aynı talep saklandı.",
    minerCooledDown: "     {host} kanalı onaylamadı; 6 saat boyunca seçilmeyecek.",
    minerCooledDownSlow: "     {host} kanalı geç onayladı ya da hazır değildi; 6 saat boyunca seçilmeyecek.",
    minersCooling: "Son 6 saatte kanal onaylamayan miner'lar ve aynı sunucudakiler: {n} miner atlanıyor.",
    promptData: "{question} (+ ~{tokens} token'lık ölçüm tablosu)",
    capacityGone: "     {host} kanal açılmadan doldu (zincirde boş kapasitesi kalmadı); hiçbir şey ödenmeden sıradaki miner'a geçiliyor.",
    errorDetail: "     Ayrıntı ({stage}): {detail}",
    badInputTokens: "--input-tokens en çok {max} olabilir (yazılan: {value}).",
    reason_overbooked: "kapasitesi aşırı dolu (son 1 saatte {detail} kanal kapasitesiz açıldı)",
    reason_swamped: "aşırı yüklü (son kanallarından {detail} hâlâ açık)",
    operatorCooledDown: "     Aynı sunucudaki {n} miner de 6 saat seçilmeyecek.",
    walletBusy: "Bu cüzdanla başka bir kfa komutu çalışıyor ({command}, PID {pid}). İkisi aynı anda kayıt defterine yazarsa kayıtlar silinebilir; o komut bitince yeniden çalıştır (ya da önce o pencerede Ctrl+C).",
    walletBusyStatus: "Not: bu cüzdanla şu an başka bir komut çalışıyor ({command}, PID {pid}); bilgiler yalnız okunuyor.",
    claimLanded: "Hibe cüzdana geldi: +{amount} FLOP (talep sıradaydı; faucet'in cevabı beklenmeden bakiyeden görüldü).",
    claimAlreadyPaid: "Bu talebin hibesi daha önce gelmiş (bakiye değişmedi); son harcama için yeni bir talep gönderiliyor...",
    rpcLost: "FLOP ağıyla bağlantı uzun süredir yok ({rpc}). Ağ düzelince komutu yeniden çalıştır; yarım kalan kanal varsa önce recover --wait.",
    badFeeCeiling: "--max-fee-multiplier için 1 ile {max} arasında bir sayı yaz, ör. 100 (yazılan: \"{value}\").",
    feeCapHint: "Yine de harcamak istersen komutun sonuna --max-fee-multiplier {max} ekle; ücret şu an oturum başına ~{session} FLOP (ödemeye ek).",
    feeCapHintPlain: "Yine de harcamak istersen komutun sonuna --max-fee-multiplier {max} ekle (ücretler yüksek; ödemeye ek).",
    faucetLimitedFor: "Faucet bu internet bağlantısını kısa süreliğine sınırladı (HTTP 429, çok sık istek). {min} dakika sonra claim'i bir kez çalıştır; araç aynı talebi gönderir.",
    faucetLimited: "Faucet bu internet bağlantısını kısa süreliğine sınırladı (HTTP 429, çok sık istek). 15–30 dakika bekle, sonra claim'i bir kez çalıştır; araç aynı talebi gönderir.",
    claimOk: "Faucet kabul etti: {amount} FLOP (işlem {tx})",
    claimFail: "Faucet vermedi: {error}",
    claimUnknown: "Faucet sonucu belirsiz ({detail}). Aynı istek (nonce {nonce}) bir sonraki claim'de tekrar gönderilir; birkaç saat sonra claim'i yeniden çalıştır.",
    tooManyFails: "Üst üste {n} oturum olmadı; ağ ya da miner'lar şu an çok yoğun olabilir. Ücret boşa gitmesin diye durduruldu; 30–60 dakika sonra tekrar dene.",
    congested: "Ağ şu an çok yoğun: son 2 saatte miner'lara açılan kanalların yalnız %{pct}'i ödendi ({paid} ödendi, {bad} olmadı; FLOPScan). Böyle zamanlarda oturumların çoğu iadeyle biter ve ağ ücreti boşa gider; 30–60 dakika sonra denemeni öneririz.",
    congestedAsk: "Yine de devam edilsin mi? (e/h)",
    congestedYes: "--yes ile çalışırken ağ bu kadar yoğunken başlamıyor (yine de denemek için --ignore-busy).",
    summary: "Özet: {ok} oturum tamam, {fail} olmadı. Harcanan: {spent} FLOP. Ağ ücretleri: ~{fees} FLOP. Bakiye: {before} → {after} FLOP.",
    summaryCompute: "İşlenen hesaplama: {gn} G_n, voucher ≈ {voucher}. Voucher işlenen hesaplamaya göre yazılır, ödediğin tutara göre değil (16 Aralık'taki ağ yükseltmesinden beri); faucet hibesi ise ödemenin 2 katı.",
    recoverNone: "Bekleyen kanal yok.",
    recoverRow: "{channel} ({status}): {action}",
    recoverDryRun: "     Gönderilebilir. Göndermek için: --send",
    interrupted: "Durduruldu. Açık kanal varsa kayıtta: node kfa.mjs recover --keystore <dosya> --wait",
    journal: "Kayıt: {settled} tamamlanmış oturum (toplam {spent} FLOP), {open} bekleyen kanal.",
    pendingRow: "  {channel} · {status} · {host} · {at}",
    faucetPending: "Faucet: sonucu belirsiz bir istek var (nonce {nonce}); claim aynı isteği tekrarlar.",
    needKeystore: "--keystore gerekli: DID Studio'dan indirilen flop-wallet-*.json dosyası.",
    errorPrefix: "Hata: ",
    runtimeIncompatible: "FLOP ağı güncellendi ve aracın bu sürümü ({version}) yeni ağla çalışamıyor. Aracı güncelle (rehberde 9. adım): https://github.com/kriptolia/flop-agent/blob/main/REHBER.md#9-güncelleme",
    updateAvailable: "Yeni sürüm var: {latest} (sende {current}). Güncellemek için rehberde 9. adım: https://github.com/kriptolia/flop-agent/blob/main/REHBER.md#9-güncelleme",
    feeNow: "Ağ ücreti şu an: kanal açma ~{open} FLOP (her oturumda), oturum olmazsa iade ~{refund} FLOP daha (ödemeye ek).",
    feeHigh: "Ağ ücretleri şu an çok yüksek: bir oturumun ücreti ödemesinin dörtte birinden fazla. Ücretler düşünce harcamak daha iyi.",
    feeHighYes: "--yes ile çalışırken ücretler bu kadar yüksekken harcama başlatılmadı. Yine de harcamak için komutun sonuna --ignore-fees ekle.",
    feeRose: "Ağ ücretleri yükseldi (oturum başına ~{session} FLOP); harcama durduruldu. Ücretler düşünce yeniden çalıştır (ya da --ignore-fees ekle).",
    feeCap: "Ağ ücreti çarpanı şu an {now}; FLOP'un SDK'sı {max} üstünde yeni oturum açmıyor. Oturum açılmadı, para gitmedi. Ücretler düşünce yeniden çalıştır.",
    badOption: "Anlaşılmayan seçenek: {names}. Yazımı kontrol et; seçenek adı iki tireyle başlar (ör. --max-per-session 3). Tüm seçenekler: node kfa.mjs --help",
    badExtra: "Komutta anlaşılmayan kelime var: {words}. Her seçenek adı iki tireyle başlar ve tek değer alır (ör. --budget 5); --prompt metnini tırnak içine yaz.",
    badAmount: "{name} için bir FLOP tutarı yaz, ör. 3 ya da 0.9 (yazılan: \"{value}\").",
    badInt: "{name} için pozitif bir tam sayı yaz, ör. 5 (yazılan: \"{value}\").",
    passwordPrompt: "Cüzdan (DID) parolası (yazarken görünmez): ",
    badPassword: "Cüzdan açılamadı: parola yanlış ya da dosya bozuk.",
    walletMissing: "Cüzdan dosyası bulunamadı: {path}. Komuttaki flop-wallet-XXXX.json yerine kendi dosyanın adını yaz. En kolayı: dosyayı terminal penceresine sürükleyip bırak, tam yolu kendisi yazar.",
    walletNotKeystore: "Bu dosya bir FLOP cüzdan dosyası değil: {path}. DID Studio'nun 2. adımındaki \"Cüzdan dosyasını indir\" ile gelen flop-wallet-….json dosyasını kullan (technocore-identity-….json yedek dosyası değil).",
    action_wait: "bekleniyor (blok {until})",
    action_wait_chain: "zincirde henüz görünmüyor, bekleniyor",
    action_timeout: "iade edilebilir (timeout)",
    action_expireForceOpen: "iade edilebilir (expireForceOpen)",
    action_finalize: "ödeme kesinleştirilebilir (finalize)",
    action_done: "kapalı",
    action_unknown: "bilinmeyen durum, elle bakılmalı",
    state_Open: "açık",
    state_PendingAck: "miner onayı bekleniyor",
    state_Settling: "ödeme işleniyor",
    state_Closed: "kapalı",
    state_none: "zincirde yok",
    state_unknown: "hazırlanıyor",
    reason_inactive: "pasif",
    reason_blacklisted: "kara listede",
    reason_no_calibration: "kalibrasyonu yok",
    reason_unavailable: "müsait değil",
    reason_no_flopscan: "FLOPScan verisi alınamadı",
    reason_mostly_refunded: "son 2 saatte ödenen/olmayan oturum {detail}",
    reason_no_proof: "kanıt yok",
    reason_timeout: "yanıt vermedi (zaman aşımı)",
    reason_unreachable: "ulaşılamıyor",
    reason_proof_http: "uç nokta HTTP {detail} döndü",
    reason_proof_too_large: "uç nokta yanıtı çok büyük",
    reason_bad_proof: "uç nokta yanıtı okunamadı",
    reason_wrong_network: "başka ağda",
    reason_endpoint_of_another_account: "uç nokta başka hesaba ait",
    reason_not_ready: "hazır değil",
    reason_no_model: "model bildirmiyor",
    reason_other_model: "başka model sunuyor ({detail})",
    reason_no_cap: "kapasitesi yok",
    reason_fully_reserved: "kapasitesi dolu",
    reason_too_many_reservations: "çok fazla açık rezervasyon",
    reason_no_capacity: "kapasite yetersiz",
    reason_escrow_above_cap: "en az {detail} FLOP gerekiyor (oturum sınırının üstünde)",
    reason_over_budget: "kalan bütçeyi aşıyor ({detail} FLOP)",
    reason_low_balance: "bakiye yetmiyor ({detail} FLOP)",
    reason_no_recent_paid: "son 2 saatte hiç ödeme almamış",
  },
  en: {
    usage: `Kriptolia FLOP Agent {version}: buys verified inference on FLOP Testnet from your own wallet.
Usage: node kfa.mjs <command> [options]

Commands:
  miners   Check and rank miners (spends nothing, no wallet needed)
  status   Balance, journal and pending channels
  claim    Ask the faucet for the agent grant (the starter grant first; then twice what you paid since the last grant, at least 10 FLOP; a settled session in between)
  spend    Open paid sessions with the best miner; refunds a stuck channel by itself
  recover  Check pending channels; refund the expired ones

Options:
  --keystore <file>         flop-wallet-*.json from DID Studio (needed except for miners)
  --budget <FLOP>           spend: most to pay miners in this run (default 0.2)
  --per-session <FLOP>      spend: payment per session (default 0.05)
  --max-per-session <FLOP>  most per session; a miner asking more is skipped (default 0.5, at least --per-session)
  --sessions <n>            spend: most sessions (default 10)
  --model <slug>            only miners serving this model (e.g. qwen/qwen3-8b)
  --input-tokens <n>        spend: rough length of the readings table sent in every session (tokens); most of the compute, so most of the vouchers, comes from it (default 16000, at most 30000; 0 = no table)
  --prompt "<text>"         spend: your own prompt (no table is sent)
  --max-tokens <n>          spend: reply length (default 1024)
  --claim                   spend: ask the faucet when the balance runs low
  --allow-unproven          also try miners with no FLOPScan data or no paid session in the last 2 hours
  --all                     show every skipped miner
  --retry-minutes <min>     claim: while the faucet is busy or empty, keep trying for this many minutes (at most 720)
  --no-wait                 spend: do not wait to refund a stuck channel (run recover later)
  --ignore-fees             spend: spend even while network fees are high (otherwise --yes does not start)
  --ignore-busy             spend: start even while the network is very busy (most sessions ending in refunds; by default it does not start under --yes)
  --max-fee-multiplier <x>  spend: the SDK's fee multiplier ceiling (default 50; at most 100), if you accept high fees
  --send                    recover: submit (otherwise only shows)
  --wait                    recover: wait until refundable, then submit
  --yes                     start without asking
  --lang tr                 Turkish output
Transaction fees are not part of the budget and change with network load; spend shows the channel open and refund fees before it starts.
The tool tells you when a new version is out (it asks GitHub every 6 hours; KFA_NO_UPDATE_CHECK=1 turns this off).
The password prompt hides what you type (or use the FLOP_KEY_PASSWORD environment variable).`,
    connecting: "Connecting: {rpc}",
    wallet: "Wallet: {address}",
    balance: "Balance: {free} FLOP (available)",
    loadingMiners: "Checking {count} miners (FLOPScan, endpoint, chain capacity); this can take 1–2 minutes...",
    githubFound: "Read {count} miner endpoints from GitHub.",
    githubFail: "GitHub could not be read ({error}); using the bundled list.",
    rankHeader: "Usable miners (best first):",
    rankRow: "{i}. {host}  {model}  paid(2h) {paid}  refunded {refunded}  last paid {last}  queue {inflight}  pays {escrow} FLOP  score {score}{note}",
    cachedNote: " (cached FLOPScan)",
    flopscanDown: "FLOPScan is not answering; using its last 30 minutes of cache, and miners without data are not paid.",
    finalityWait: "The network is finalizing blocks late (lag {lag} blocks); waiting before opening a channel...",
    finalityStuck: "The network has not finalized blocks for {min} minutes; no new channel was opened, to be safe. Try again a bit later.",
    minutesAgo: "{n} min ago",
    skippedHeader: "Skipped:",
    skippedRow: "  {host}: {reason}",
    skippedSummary: "{n} miners skipped: {parts}. To see each one, add --all to the command.",
    group_cap: "above the per-session cap",
    group_budget: "over the budget or balance",
    group_record: "no payment or many refunds in the last 2 hours",
    group_busy: "full or unavailable",
    group_not_ready: "not ready",
    group_unreachable: "unreachable",
    group_no_data: "no FLOPScan data",
    group_model: "another model",
    group_other: "other",
    noMiner: "No suitable miner to pay right now.",
    noMinerRetry: "No suitable miner; checking again in {sec} s...",
    plan: "Plan: at most {budget} FLOP to miners, {per}–{max} FLOP per session (what the miner asks), at most {sessions} sessions (fees extra). Start? (y/n) ",
    aborted: "Cancelled.",
    feeAbove: "The network fee multiplier is {now} right now. We do not recommend spending above 50x: every session now pays ~{open} FLOP to open its channel, and ~{refund} FLOP more for the refund if it fails (on top of the payment; fees earn no vouchers and do not count toward the faucet grant).",
    feeAboveAsk: "Continue anyway? (y/n) ",
    feeAboveYes: "With --yes the tool does not spend above 50x. To spend anyway, add --max-fee-multiplier {max} to the command.",
    sessionStart: "[{n}] {host} · {model} · paying {escrow} FLOP\n     Prompt: {prompt}",
    heartbeat: "     … {min} min; channel: {state} (block {block})",
    sessionOk: "[{n}] Done ✓ payment settled ({paid} FLOP to the miner; compute processed {gn} G_n, vouchers ≈ {voucher}). Channel {channel}",
    sessionPosted: "[{n}] Reply verified; payment is in its challenge window (block {until}). Then: recover --wait",
    reply: "     Reply: {reply}",
    sessionFail: "[{n}] Session failed: {error}",
    sdkRecovery: "     SDK recovery: {code} ({outcome})",
    openUnknown: "     The network did not finalize the channel open in time; the channel may still have opened. The tool watches it and refunds it when it expires.",
    minLearned: "     This miner asks at least {min} FLOP per session; the tool remembers that for 24 hours.",
    paymentPending: "     The miner replied, but its payment on chain could not be confirmed. Watching the channel: if the miner settles it counts, otherwise it is refunded when it expires.",
    paymentLanded: "     The miner settled the payment on chain ✓ ({paid} FLOP to the miner). Counted as done.",
    cheapestHint: "No suitable miner under the per-session cap ({cap} FLOP). The cheapest is {host}: {need} FLOP. To try it: --max-per-session {need}",
    channelSaved: "     Channel journaled: {channel}",
    waitRefund: "     Waiting to refund: block {block} / {until} (~{min} min). Keep this open; if you close it, run recover later.",
    waitChain: "     The channel is not on chain yet; watching for a few minutes...",
    channelClosed: "     Channel closed; nothing left locked.",
    paymentUnclear: "     Channel closed, nothing left locked; FLOPScan does not show yet whether the miner was paid. If it shows up later, the tool counts the session at the next status, claim or spend.",
    paymentLandedLater: "An earlier session's payment showed up on FLOPScan ✓ (channel {channel}, {paid} FLOP to the miner); counted as done.",
    longReply: "Note: --max-tokens {n} asks for a very long reply. The SDK waits up to ~4 min (255 s) for the miner's reply; on slow miners the session can time out. 4096 or less is safer.",
    refunded: "     Refunded: {amount} FLOP (tx {tx})",
    finalized: "     Payment finalized: {paid} FLOP to the miner (tx {tx})",
    refundLater: "     Refund later: node kfa.mjs recover --keystore <file> --wait",
    rpcError: "     Network error: {error} (retrying)",
    lowBalance: "Balance too low: {free} FLOP; one session needs ~{need} FLOP. For the faucet: --claim",
    budgetDone: "Budget reached: {spent} / {budget} FLOP.",
    claiming: "Asking the faucet for the agent grant...",
    faucetBusy: "     The faucet is busy (nothing was paid); trying again with a new claim number in {sec} s ({attempt}/{max})...",
    faucetRetry: "     The faucet could not answer; sending the same request again in {sec} s ({attempt}/{max})...",
    faucetBusyFinal: "The faucet is busy right now ({detail}); nothing was paid. Run claim again in a few hours, or add --retry-minutes 180 to the command to keep trying longer.",
    faucetBusyFinalPatient: "No room at the faucet after {n} tries ({detail}); nothing was paid. Try again in a few hours.",
    claimingPatient: "Asking the faucet for the agent grant; while it is busy, trying again for {min} minutes (Ctrl+C stops)...",
    claimPatientProgress: "     … try {n}: the faucet is busy ({detail}); about {left} more minutes...",
    queueFull: "queue full",
    capacityFull: "capacity full",
    faucetFullRetry: "     The faucet is at capacity and the claim did not get in (nothing was paid); sending the same request again in {sec} s ({attempt}/{max})...",
    claimQueuedRetry: "     The claim is in the faucet's queue and the grant is not sent yet; asking again with the same request in {sec} s ({attempt}/{max}; it is never paid twice)...",
    claimQueuedPatient: "     … try {n}: the claim is in the faucet's queue and the grant is not sent yet; asking again with the same request (about {left} more minutes)...",
    claimQueued: "The claim is in the faucet's queue; the grant is sent to this wallet when its turn comes. Run claim again in a few minutes: the tool asks with the same request and shows the result (it is never paid twice).",
    transferFailedRetry: "     The faucet could not send the grant (nothing was paid); trying again with a new claim number in {sec} s ({attempt}/{max})...",
    transferFailed: "The faucet could not send the grant; nothing was paid. Run claim again in a few minutes.",
    signingHeld: "The faucet is not signing grants right now; nothing was paid. Run claim again in a few hours.",
    nonceRaised: "     The faucet asked for a higher claim number; trying again with a new one...",
    rateLimitedPause: "     The faucet asked us to slow down (HTTP 429); waiting {min} minutes, then sending the same request again...",
    faucetUnreachableRetry: "     Could not reach the faucet ({detail}); trying again in {sec} s...",
    faucetUnknownRetry: "     The faucet's answer is unclear ({detail}); sending the same request again in {sec} s (it is never paid twice)...",
    claimUnreachable: "Could not reach the faucet ({detail}); the claim was not sent and nothing was paid. Check your internet connection and run claim again.",
    keepAwake: "     The Mac will not sleep until this finishes; keep the lid open.",
    spendNotFinal: "Note: {n} session payment(s) are not final yet (the challenge window is still open). The faucet's 10 FLOP needs a settled payment; when the window ends, the next claim or spend finalizes it by itself (to wait now: recover --wait).",
    needFinalSpend: "No grant: the faucet sees less than 0.425 FLOP of settled payments to independent miners since your last grant. Finish a session with spend first (recover --wait for a half-done one), then run claim again in a few minutes.",
    walletCap: "This wallet has reached the faucet's 24-hour grant limit. Next claim: {at} (your computer's clock).",
    faucetDailyCap: "The faucet's shared daily limit is used up; nothing was paid. Run claim again after {at} (your computer's clock); the tool sends the same request.",
    faucetBlocked: "Cloudflare in front of the faucet blocked this connection ({detail}); the claim did not reach the faucet. Retrying does not help: try once a few hours later; if it persists, FLOP has to fix it (flop-labs/network #2203).",
    locale: "en-GB",
    rpcUnreachable: "Could not connect to the FLOP network ({rpc}): it is very slow or not answering right now. Try again in a few minutes.",
    rpcWait: "     The connection to the FLOP network dropped; waiting for it to come back (up to {min} min)...",
    connectRetry: "     Could not connect; trying again in {sec} s (for up to ~{min} min)...",
    rpcNoise: "     (The connection to the FLOP network dropped; the tool reconnects by itself)",
    faucetEmptyRetry: "     The faucet is out of funds (FLOP's operator refills it); sending the same request again in {min} min, it is never paid twice (about {left} more minutes)...",
    faucetEmpty: "The faucet is out of funds right now; it pays again once FLOP's operator refills it (this is not the daily limit). The same request is kept. To keep trying while you wait: claim --retry-minutes 720 (it is never paid twice).",
    ipCapWait: "     This connection (IP) reached its limit of 3 grants per 24 hours; the first slot frees up around {at}. Waiting until then, then sending the same request...",
    ipCap: "This connection (IP) reached its limit of 3 grants per 24 hours (every wallet on the connection counts). The first slot frees up around {at}; run claim then, or wait with --retry-minutes. The same request is kept.",
    ipCapWaitRetry: "     This connection (IP) reached its limit of 3 grants per 24 hours; sending the same request again in {min} min...",
    ipCapLater: "This connection (IP) reached its limit of 3 grants per 24 hours (every wallet on the connection counts). Run claim again in a few hours, or wait with --retry-minutes. The same request is kept.",
    minerCooledDown: "     {host} did not acknowledge the channel; it is skipped for 6 hours.",
    minerCooledDownSlow: "     {host} acknowledged late or was not ready; it is skipped for 6 hours.",
    minersCooling: "Skipping {n} miner(s) that left a channel unacknowledged in the last 6 hours, or share a server with one.",
    promptData: "{question} (+ a table of ~{tokens} tokens)",
    capacityGone: "     {host} filled up before the open (no free capacity left on chain); moving to the next miner, nothing paid.",
    errorDetail: "     Detail ({stage}): {detail}",
    badInputTokens: "--input-tokens can be at most {max} (given: {value}).",
    reason_overbooked: "overbooked (in the last hour {detail} channels opened with no capacity)",
    reason_swamped: "swamped ({detail} of its latest channels still open)",
    operatorCooledDown: "     The {n} other miner(s) on the same server are skipped for 6 hours too.",
    walletBusy: "Another kfa command is running with this wallet ({command}, PID {pid}). If both write the journal at once, records can be lost; run this again once it ends (or press Ctrl+C in that window first).",
    walletBusyStatus: "Note: another command is running with this wallet right now ({command}, PID {pid}); this only reads.",
    claimLanded: "The grant reached this wallet: +{amount} FLOP (the claim was queued; seen in the balance without waiting for the faucet's answer).",
    claimAlreadyPaid: "This request's grant arrived earlier (the balance did not change); sending a new request for the latest spending...",
    rpcLost: "No connection to the FLOP network for a long time ({rpc}). Run the command again once it is back; for a half-done channel run recover --wait first.",
    badFeeCeiling: "--max-fee-multiplier needs a number from 1 to {max}, e.g. 100 (given: \"{value}\").",
    feeCapHint: "To spend anyway, add --max-fee-multiplier {max} to the command; fees are now ~{session} FLOP per session (on top of the payment).",
    feeCapHintPlain: "To spend anyway, add --max-fee-multiplier {max} to the command (fees are high; on top of the payment).",
    faucetLimitedFor: "The faucet briefly rate-limited this connection (HTTP 429, too many requests). Run claim once in {min} minutes; the tool sends the same request.",
    faucetLimited: "The faucet briefly rate-limited this connection (HTTP 429, too many requests). Wait 15–30 minutes, then run claim once; the tool sends the same request.",
    claimOk: "Faucet accepted: {amount} FLOP (tx {tx})",
    claimFail: "Faucet refused: {error}",
    claimUnknown: "Faucet outcome unknown ({detail}). The same request (nonce {nonce}) is sent again on the next claim; run claim again in a few hours.",
    tooManyFails: "{n} failed sessions in a row; the network or the miners may be very busy right now. Stopped so fees are not wasted; try again in 30–60 minutes.",
    congested: "The network is very busy right now: only {pct}% of the channels opened to miners in the last 2 hours were paid ({paid} paid, {bad} failed; FLOPScan). At such times most sessions end in a refund and the network fees are lost; we suggest trying again in 30–60 minutes.",
    congestedAsk: "Continue anyway? (y/n)",
    congestedYes: "With --yes it does not start while the network is this busy (to try anyway, add --ignore-busy).",
    summary: "Summary: {ok} sessions done, {fail} failed. Spent: {spent} FLOP. Network fees: ~{fees} FLOP. Balance: {before} → {after} FLOP.",
    summaryCompute: "Compute processed: {gn} G_n, vouchers ≈ {voucher}. Vouchers follow the compute processed, not the amount paid (since the network upgrade of 16 December); the faucet grant is twice the payment.",
    recoverNone: "No pending channel.",
    recoverRow: "{channel} ({status}): {action}",
    recoverDryRun: "     Ready to submit. To submit: --send",
    interrupted: "Stopped. Any open channel is journaled: node kfa.mjs recover --keystore <file> --wait",
    journal: "Journal: {settled} sessions done (total {spent} FLOP), {open} pending channels.",
    pendingRow: "  {channel} · {status} · {host} · {at}",
    faucetPending: "Faucet: a request with an unknown outcome exists (nonce {nonce}); claim repeats it.",
    needKeystore: "--keystore is required: the flop-wallet-*.json file from DID Studio.",
    errorPrefix: "error: ",
    runtimeIncompatible: "FLOP upgraded the network and this version of the tool ({version}) cannot work with it. Update the tool (step 9 of the guide): https://github.com/kriptolia/flop-agent/blob/main/GUIDE.md#9-updating",
    updateAvailable: "A new version is out: {latest} (you have {current}). To update, see step 9 of the guide: https://github.com/kriptolia/flop-agent/blob/main/GUIDE.md#9-updating",
    feeNow: "Network fees right now: ~{open} FLOP to open a channel (every session), ~{refund} FLOP more for the refund if a session fails (on top of the payment).",
    feeHigh: "Network fees are very high right now: one session's fees exceed a quarter of its payment. It is better to spend once fees fall.",
    feeHighYes: "With --yes, no spending was started while fees are this high. To spend anyway, add --ignore-fees to the command.",
    feeRose: "Network fees rose (~{session} FLOP per session); spending stopped. Run again once fees fall (or add --ignore-fees).",
    feeCap: "The network fee multiplier is {now} right now; FLOP's SDK opens no new session above {max}. No session was opened and nothing was paid. Run again once fees fall.",
    badOption: "Unknown option: {names}. Check the spelling; option names start with two dashes (e.g. --max-per-session 3). All options: node kfa.mjs --help --lang en",
    badExtra: "The command has words the tool does not understand: {words}. Each option name starts with two dashes and takes one value (e.g. --budget 5); put the --prompt text in quotes.",
    badAmount: "Write a FLOP amount for {name}, e.g. 3 or 0.9 (got \"{value}\").",
    badInt: "Write a positive whole number for {name}, e.g. 5 (got \"{value}\").",
    passwordPrompt: "Wallet (DID) password (hidden): ",
    badPassword: "Could not open the wallet: wrong password or a damaged file.",
    walletMissing: "Wallet file not found: {path}. Replace flop-wallet-XXXX.json in the command with your own file name. Easiest: drag the file into the terminal window; it writes the full path for you.",
    walletNotKeystore: "This is not a FLOP wallet file: {path}. Use the flop-wallet-….json file from \"Download wallet file\" in step 2 of DID Studio (not the technocore-identity-….json backup).",
    action_wait: "waiting (block {until})",
    action_wait_chain: "not on chain yet, waiting",
    action_timeout: "refundable (timeout)",
    action_expireForceOpen: "refundable (expireForceOpen)",
    action_finalize: "payment can be finalized (finalize)",
    action_done: "closed",
    action_unknown: "unknown state, check by hand",
    state_Open: "open",
    state_PendingAck: "waiting for the miner's acknowledgement",
    state_Settling: "payment settling",
    state_Closed: "closed",
    state_none: "not on chain",
    state_unknown: "preparing",
    reason_inactive: "inactive",
    reason_blacklisted: "blacklisted",
    reason_no_calibration: "no calibration",
    reason_unavailable: "unavailable",
    reason_no_flopscan: "no FLOPScan data",
    reason_mostly_refunded: "paid/failed sessions in the last 2 hours {detail}",
    reason_no_proof: "no proof",
    reason_timeout: "no answer (timeout)",
    reason_unreachable: "unreachable",
    reason_proof_http: "endpoint answered HTTP {detail}",
    reason_proof_too_large: "endpoint answer too large",
    reason_bad_proof: "endpoint answer unreadable",
    reason_wrong_network: "another network",
    reason_endpoint_of_another_account: "endpoint belongs to another account",
    reason_not_ready: "not ready",
    reason_no_model: "reports no model",
    reason_other_model: "serves another model ({detail})",
    reason_no_cap: "no capacity",
    reason_fully_reserved: "capacity fully reserved",
    reason_too_many_reservations: "too many open reservations",
    reason_no_capacity: "not enough capacity",
    reason_escrow_above_cap: "needs at least {detail} FLOP (above the per-session cap)",
    reason_over_budget: "above the remaining budget ({detail} FLOP)",
    reason_low_balance: "balance too low ({detail} FLOP)",
    reason_no_recent_paid: "no paid session in the last 2 hours",
  },
};

export function makeT(lang) {
  const table = MESSAGES[lang] ?? MESSAGES.tr;
  return (key, vars = {}) => String(table[key] ?? MESSAGES.en[key] ?? key)
    .replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : String(vars[k])));
}

/** "proof_http:503" -> the reason sentence with its detail; unknown codes stay as they are. */
export function reasonText(t, reason) {
  const i = reason.indexOf(":");
  const code = i === -1 ? reason : reason.slice(0, i);
  const detail = i === -1 ? "" : reason.slice(i + 1);
  const text = t(`reason_${code}`, { detail });
  return text === `reason_${code}` ? reason : text;
}

const REASON_GROUPS = {
  escrow_above_cap: "cap",
  over_budget: "budget", low_balance: "budget",
  no_recent_paid: "record", mostly_refunded: "record", overbooked: "busy", swamped: "busy",
  fully_reserved: "busy", too_many_reservations: "busy", no_capacity: "busy", no_cap: "busy", unavailable: "busy",
  not_ready: "not_ready",
  timeout: "unreachable", unreachable: "unreachable", proof_http: "unreachable", proof_too_large: "unreachable", bad_proof: "unreachable",
  no_flopscan: "no_data",
  other_model: "model", no_model: "model",
};
const GROUP_ORDER = ["cap", "budget", "record", "busy", "not_ready", "unreachable", "no_data", "model", "other"];

/**
 * A faucet claim nonce: the nanosecond clock, as DID Studio signs it, and above `floor` (the address's
 * previous nonce). The faucet wants each claim's nonce above the previous one, so a millisecond nonce
 * after a DID Studio claim is refused as already used.
 */
export function nextClaimNonce(nowMs, floor = 0n) {
  const ns = BigInt(Math.floor(nowMs)) * 1000000n;
  return (ns > floor ? ns : floor + 1n).toString();
}

/**
 * A fetch that answers repeated GET requests for a faucet's /chain from the first good answer, for
 * `ttlMs`. The SDK reads /chain before every claim; the answer (network and genesis) cannot change
 * within a run, and every request counts toward the faucet's edge rate limit.
 */
export function chainCachingFetch(inner, ttlMs = 30 * 60e3, now = () => Date.now()) {
  let hit = null;
  return async (input, init) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : String(input?.url ?? "");
    const method = String(init?.method ?? (typeof input === "object" && input !== null && "method" in input ? input.method : "GET")).toUpperCase();
    let key = null;
    try {
      const u = new URL(href);
      if (method === "GET" && u.hostname.startsWith("faucet.") && u.pathname === "/chain") key = u.origin + u.pathname;
    } catch { /* not a URL: pass it through */ }
    if (key === null) return inner(input, init);
    if (hit !== null && hit.key === key && now() - hit.at < ttlMs) {
      return new Response(hit.body, { status: 200, headers: { "content-type": "application/json" } });
    }
    const res = await inner(input, init);
    if (res.ok) hit = { key, at: now(), body: await res.clone().text() };
    return res;
  };
}

/** The floor in the faucet's 409 answer ("sign a nonce greater than N"), or null. */
export function nonceFloorFrom(text) {
  const m = /greater than (\d{1,19})\b/i.exec(String(text ?? ""));
  return m === null ? null : BigInt(m[1]);
}

/** Skipped miners counted by kind of reason, most common first: [[group, count], ...]. */
export function summarizeSkipped(skipped) {
  const counts = new Map();
  for (const c of skipped) {
    const group = REASON_GROUPS[String(c.reason).split(":")[0]] ?? "other";
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
}
