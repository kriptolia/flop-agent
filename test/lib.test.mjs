import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFlop, formatFlop, parseArgs, positiveInt, extractMinerPairs, summarizeFlopscan, flopscanGate, exclusionReason, scoreMiner,
  rankCandidates, sizeEscrow, recoveryAction, promptFor, cleanReply, tidyReply, LONG_BRIEF, LONG_FIRST_BRIEF, makeT, reasonText, parseMinimumEscrow, unknownOptions, UNIT, summarizeSkipped, nextClaimNonce, nonceFloorFrom, claimFetch, receiptAnswerCount, deadReceiptMinutes, newerVersion, multiplierText, dataPrompt, DATA_QUESTION,
  planLongSession, turnGnEstimate, attentionPerMillion, turnMessages, historyText, identityFromWire, FOLLOW_UPS, valueTier, longSessionOutlook, servedAgents, typicalGn, expectedGn, endsLikeOurs, turnedAway, spreadLeaders, seeded,
  minerAddressesIn, busyDirectoryRow, modelGnPerToken,
} from "../lib.mjs";
import { TASKS, taskAt, taskOffset, taskSummary, followUpsFor, warmUpFor, estimateTokens } from "../tasks.mjs";
import { hexToU8a } from "@polkadot/util";

const A = "5FNcP6DJeVoxipbzDsv77sHPQQnB93JcRK4yWnA4857pnJhU";
const B = "5CLZPDADxCbkvpVnYRb4yCQ5KX7VbzCeqnGZyHwruzB4YTjF";

test("parseFlop and formatFlop", () => {
  assert.equal(parseFlop("0.05"), 5n * 10n ** 16n);
  assert.equal(parseFlop("1"), UNIT);
  assert.equal(parseFlop(" 2.5 "), 25n * 10n ** 17n);
  assert.equal(parseFlop("0.00000002"), 2n * 10n ** 10n);
  assert.throws(() => parseFlop("-1"));
  assert.throws(() => parseFlop("1e-8"));
  assert.throws(() => parseFlop("0.0000000000000000001"));
  assert.equal(parseFlop("0,9"), parseFlop("0.9"), "Turkish decimal comma");
  assert.equal(parseFlop("3"), parseFlop("3.0"));
  assert.throws(() => parseFlop("3FLOP"));
  assert.throws(() => parseFlop("1,000.5"));
  assert.equal(formatFlop(5n * 10n ** 16n), "0.050000");
  assert.equal(formatFlop(42500000000000000n, 4), "0.0425");
  assert.equal(formatFlop(-UNIT), "-1.000000");
});

test("parseArgs and positiveInt", () => {
  const r = parseArgs(["spend", "--keystore", "w.json", "--budget=0.3", "--yes", "--no-wait", "--sessions", "4", "extra"]);
  assert.equal(r.command, "spend");
  assert.deepEqual(r.opts, { keystore: "w.json", budget: "0.3", yes: true, "no-wait": true, sessions: "4" });
  assert.deepEqual(r.rest, ["extra"]);
  const typed = parseArgs(["Spend", "—budget", "5", "-sessions", "2", "–max-per-session=3", "--Yes", "--prompt", "Merhaba dünya"]);
  assert.equal(typed.command, "spend");
  assert.deepEqual(typed.opts, { budget: "5", sessions: "2", "max-per-session": "3", yes: true, prompt: "Merhaba dünya" });
  assert.deepEqual(unknownOptions({ budget: "1", budgte: "5", "max-per-sesion": "3" }), ["--budgte", "--max-per-sesion"]);
  assert.equal(positiveInt("4", "sessions", 10), 4);
  assert.equal(positiveInt(undefined, "sessions", 10), 10);
  assert.equal(positiveInt("3.0", "sessions", 10), 3);
  assert.equal(positiveInt("3,0", "sessions", 10), 3);
  assert.equal(positiveInt(" 12 ", "sessions", 10), 12);
  assert.throws(() => positiveInt("3.5", "sessions", 10));
  assert.throws(() => positiveInt("3.", "sessions", 10));
  assert.throws(() => positiveInt("0", "sessions", 10), /--sessions/);
  assert.throws(() => positiveInt("abc", "sessions", 10));
  assert.throws(() => positiveInt(true, "sessions", 10));
});

test("extractMinerPairs reads both orders and drops non-miner links", () => {
  const text = [
    `Miner: ${A} endpoint https://Miner08.example.org/ (qwen3-8b)`,
    `https://m2.example.net:8443 -> ${B}`,
    `see https://github.com/flop-labs/network ${A}`,
    `bad ${A.slice(0, 40)} https://x.example.com`,
    `${B} http://insecure.example.com`,
  ].join("\n");
  assert.deepEqual(extractMinerPairs(text), [
    { address: A, endpoint: "https://miner08.example.org" },
    { address: B, endpoint: "https://m2.example.net:8443" },
  ]);
});

const NOW = 1796039805894;
const record = (over = {}) => ({
  isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" },
  workerBuild: { version: "0.1.544" },
  work: {
    settled: 18, inFlight: 3,
    recentSessions: [
      { paymentStatus: "LOCKED", status: "open", escrow: "16599507779799726", openedAt: NOW - 60e3, updatedAt: NOW - 60e3 },
      { paymentStatus: "PAID", status: "settled", escrow: "50000000000000000", openedAt: NOW - 18 * 60e3, updatedAt: NOW - 15 * 60e3, agent: "a1" },
      { paymentStatus: "PAID", status: "settled", escrow: "16510022562657948", openedAt: NOW - 25 * 60e3, updatedAt: NOW - 22 * 60e3, agent: "a2" },
      { paymentStatus: "REFUNDED", status: "timedout", escrow: "20000000000000000", openedAt: NOW - 70 * 60e3, updatedAt: NOW - 45 * 60e3, agent: "a3" },
      { paymentStatus: "REFUNDED", status: "timedout", escrow: "1", openedAt: NOW - 75 * 60e3, updatedAt: NOW - 50 * 60e3, agent: "a4" },
      { paymentStatus: "REFUNDED", status: "timedout", escrow: "1", openedAt: NOW - 4 * 3600e3, updatedAt: NOW - 3 * 3600e3, agent: "a3" },
      { paymentStatus: "PAID", status: "settled", escrow: "900000000000000", openedAt: NOW - 3 * 3600e3, updatedAt: NOW - 3 * 3600e3 },
      { paymentStatus: "LOCKED", status: "open", escrow: "1", openedAt: NOW - 45 * 60e3, updatedAt: NOW - 45 * 60e3 },
    ],
  },
  ...over,
});

test("summarizeFlopscan on the live record shape", () => {
  const s = summarizeFlopscan(record(), NOW);
  assert.equal(s.active, true);
  assert.equal(s.lease, "active");
  assert.equal(s.paid2h, 2);
  assert.equal(s.refunded2h, 1, "only refunds within 2 hours, at or above the smallest paid escrow, count");
  assert.equal(s.agents2h, 2);
  assert.equal(s.cached, false);
  assert.equal(s.lastPaidMin, 15);
  assert.equal(s.minPaidEscrow, 16510022562657948n);
  assert.equal(s.stuck30m, 1);
  assert.equal(s.inFlight, 3);
  assert.equal(s.worker, "0.1.544");
  const empty = summarizeFlopscan({}, NOW);
  assert.equal(empty.active, false);
  assert.equal(empty.paid2h, 0);
  assert.equal(empty.refunded2h, 0);
  assert.equal(empty.lastPaidMin, null);
});

const goodCandidate = (over = {}) => ({
  address: A, endpoint: "https://a.example", flopscan: summarizeFlopscan(record(), NOW), proof: { ok: true, model: "qwen/qwen3-8b" },
  capacity: { cap: 100n, free: 50n, rate: 10n, fits: true }, escrow: 5n * 10n ** 16n, escrowReason: null, ...over,
});

test("exclusionReason covers every gate", () => {
  assert.equal(exclusionReason(goodCandidate()), null);
  const f = goodCandidate().flopscan;
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, active: false } })), "inactive");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, blacklisted: true } })), "blacklisted");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, lease: "expired" } })), "no_calibration");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, availability: "unavailable" } })), "unavailable");
  assert.equal(exclusionReason(goodCandidate({ proof: { ok: false, reason: "timeout" } })), "timeout");
  assert.equal(exclusionReason(goodCandidate({ proof: null })), "no_proof");
  assert.equal(exclusionReason(goodCandidate({ capacity: { cap: 1n, free: 0n, fits: false, reason: "fully_reserved" } })), "fully_reserved");
  assert.equal(exclusionReason(goodCandidate({ escrow: null, escrowReason: "over_budget:0.0500" })), "over_budget:0.0500");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, paid2h: 0, refunded2h: 0 } })), "no_recent_paid");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, paid2h: 0, refunded2h: 0 } }), { allowUnproven: true }), null);
  assert.equal(exclusionReason(goodCandidate({ flopscan: null })), "no_flopscan", "no evidence, no payment");
  assert.equal(exclusionReason(goodCandidate({ flopscan: null }), { allowUnproven: true }), null);
  assert.equal(exclusionReason(goodCandidate({ flopscan: null, proof: null }), { allowUnproven: true }), "no_proof");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, paid2h: 3, refunded2h: 5 } })), "mostly_refunded:3/5");
  assert.equal(exclusionReason(goodCandidate({ flopscan: { ...f, paid2h: 2, refunded2h: 2 } }), { allowUnproven: true }), "mostly_refunded:2/2");
  assert.equal(flopscanGate({ ...f, paid2h: 0, refunded2h: 1 }), "mostly_refunded:0/1");
  assert.equal(flopscanGate({ ...f, paid2h: 4, refunded2h: 3 }), null);
});

test("ranking prefers a working, least busy miner", () => {
  const f = { ...goodCandidate().flopscan, refunded2h: 0 };
  const busyVeteran = goodCandidate({ address: "busy", flopscan: { ...f, paid2h: 40, inFlight: 60 } });
  const idleWorker = goodCandidate({ address: "idle", flopscan: { ...f, paid2h: 3, inFlight: 0, lastPaidMin: 10 } });
  const stuck = goodCandidate({ address: "stuck", flopscan: { ...f, paid2h: 5, inFlight: 2, stuck30m: 4 } });
  const unknown = goodCandidate({ address: "unknown", flopscan: null });
  const dead = goodCandidate({ address: "dead", flopscan: { ...f, paid2h: 0, inFlight: 0, lastPaidMin: null } });
  const r = rankCandidates([busyVeteran, stuck, unknown, idleWorker, dead]);
  // idle 12+10+0-5+5=22, stuck 20+10-4-20+5=11, busy 20+10-120-5+5=-90; no FLOPScan data is no evidence
  assert.deepEqual(r.ok.map((c) => [c.address, c.score]), [["idle", 22], ["stuck", 11], ["busy", -90]]);
  assert.deepEqual(r.skipped.map((c) => [c.address, c.reason]), [["unknown", "no_flopscan"], ["dead", "no_recent_paid"]]);
  const loose = rankCandidates([unknown, dead], { allowUnproven: true });
  assert.deepEqual(loose.ok.map((c) => [c.address, c.score]), [["dead", 0], ["unknown", -5]]);
  assert.ok(scoreMiner(idleWorker) > scoreMiner(busyVeteran));
  const steady = goodCandidate({ flopscan: { ...f, paid2h: 10 } });
  assert.equal(scoreMiner(goodCandidate({ flopscan: { ...f, paid2h: 10, refunded2h: 2 } })), scoreMiner(steady) - 5, "2 refunds in 12 cost round(30*2/12)");
  assert.equal(scoreMiner(goodCandidate({ flopscan: { ...f, paid2h: 10, cached: true } })), scoreMiner(steady) - 5, "cached data counts a little less");
});

test("sizeEscrow raises to the floor and refuses above the caps", () => {
  const base = { perSession: parseFlop("0.05"), floor: 0n, worstTurn: parseFlop("0.0001"), maxPerSession: parseFlop("0.5"), remaining: parseFlop("1"), available: parseFlop("5") };
  assert.equal(sizeEscrow(base).escrow, parseFlop("0.05"));
  assert.equal(sizeEscrow({ ...base, floor: parseFlop("0.1") }).escrow, parseFlop("0.102"));
  assert.equal(sizeEscrow({ ...base, worstTurn: parseFlop("0.04") }).escrow, parseFlop("0.08"));
  assert.equal(sizeEscrow({ ...base, floor: parseFlop("1") }).reason, "escrow_above_cap");
  assert.equal(sizeEscrow({ ...base, remaining: parseFlop("0.01") }).reason, "over_budget");
  assert.equal(sizeEscrow({ ...base, available: parseFlop("0.01") }).reason, "low_balance");
  assert.equal(sizeEscrow({ ...base, minEscrow: parseFlop("0.3") }).escrow, parseFlop("0.3"), "the miner's own minimum wins");
  const tooDear = sizeEscrow({ ...base, minEscrow: parseFlop("0.9") });
  assert.equal(tooDear.reason, "escrow_above_cap");
  assert.equal(tooDear.need, parseFlop("0.9"));
});

test("recoveryAction follows the pallet's refund rules", () => {
  assert.deepEqual(recoveryAction({ state: null, block: 10n, end: 0n }), { action: "done" });
  assert.deepEqual(recoveryAction({ state: null, block: 10n, end: 0n, young: true }), { action: "wait", until: null });
  assert.deepEqual(recoveryAction({ state: "Closed", block: 10n, end: 5n }), { action: "done" });
  assert.deepEqual(recoveryAction({ state: "Open", block: 100n, end: 100n }), { action: "wait", until: 101n });
  assert.deepEqual(recoveryAction({ state: "Open", block: 101n, end: 100n }), { action: "timeout" });
  assert.deepEqual(recoveryAction({ state: "PendingAck", block: 50n, end: 100n, ackDeadline: 60n }), { action: "wait", until: 61n });
  assert.deepEqual(recoveryAction({ state: "PendingAck", block: 61n, end: 100n, ackDeadline: 60n }), { action: "expireForceOpen" });
  assert.deepEqual(recoveryAction({ state: "PendingAck", block: 61n, end: 100n, ackDeadline: null }), { action: "wait", until: 101n });
  assert.deepEqual(recoveryAction({ state: "PendingAck", block: 101n, end: 100n, ackDeadline: null }), { action: "expireForceOpen" });
  assert.deepEqual(recoveryAction({ state: "Settling", block: 10n, end: 100n, challengeEnd: 20n }), { action: "wait", until: 20n });
  assert.deepEqual(recoveryAction({ state: "Settling", block: 20n, end: 100n, challengeEnd: 20n }), { action: "finalize" });
  assert.deepEqual(recoveryAction({ state: "Settling", block: 20n, end: 100n }), { action: "unknown" });
  assert.deepEqual(recoveryAction({ state: "Disputed", block: 20n, end: 100n }), { action: "unknown" });
});

test("parseMinimumEscrow reads a miner's 402 refusal", () => {
  const text = 'https://edge-12.f.tensormesh.app/session/open → 402 {"error":"this miner serves sessions with an escrow of at least 0.9 FLOP per turn (0.9 FLOP for 1 turn(s)); this channel holds 0.05 FLOP.';
  assert.equal(parseMinimumEscrow(text), parseFlop("0.9"));
  assert.equal(parseMinimumEscrow("escrow of at least 2.5 FLOP per turn"), parseFlop("2.5"));
  assert.equal(parseMinimumEscrow("miner acknowledgement timed out"), null);
});

test("prompt and reply helpers", () => {
  assert.equal(promptFor("qwen/qwen3-8b", "Merhaba"), "Merhaba /no_think");
  assert.equal(promptFor("qwen/qwen3-8b", "Merhaba /no_think"), "Merhaba /no_think");
  assert.equal(promptFor("qwen/qwen2.5-7b-instruct", "Merhaba"), "Merhaba");
  assert.equal(cleanReply("<think>\nhmm\n</think>\n\nBlokzincir  bir defterdir."), "Blokzincir bir defterdir.");
  assert.equal(cleanReply("Kısa cevap. <think>yarım kalan düşünce"), "Kısa cevap.");
  assert.equal(cleanReply("<think>sadece düşünce"), "");
  // A closing tag that was never opened: what stands before it is reasoning, unless nothing follows it.
  assert.equal(cleanReply("```text\n```\n</think>\n\nOrtalama 12,4 °C."), "Ortalama 12,4 °C.");
  assert.equal(cleanReply("a </think> b </think> Yanıt <think>yarım"), "Yanıt");
  assert.equal(cleanReply("Ortalama 12,4 °C.\n</think>\n"), "Ortalama 12,4 °C.");
  assert.equal(historyText("düşünce\n</think>\n\nBirinci satır.\nİkinci satır."), "Birinci satır.\nİkinci satır.");
  assert.equal(historyText("Birinci satır.\n</think>"), "Birinci satır.");
  assert.equal(cleanReply("/yes /yes Blokzincir, bir defterdir."), "Blokzincir, bir defterdir.");
  assert.equal(cleanReply("Yanıt 1/2 oranında"), "Yanıt 1/2 oranında");
  // A leaked chat-template role line goes; a sentence that merely starts with the word stays.
  assert.equal(cleanReply("assistant\nBlokzincir bir defterdir."), "Blokzincir bir defterdir.");
  assert.equal(cleanReply("<think></think>\n\nAssistant: Blokzincir bir defterdir."), "Blokzincir bir defterdir.");
  assert.equal(cleanReply("<|im_start|>assistant\nKısa cevap."), "Kısa cevap.");
  assert.equal(cleanReply("Assistant professors teach."), "Assistant professors teach.");
});

test("tidyReply takes a confused model's wrapping and repetitions off a reply, and nothing else", () => {
  const kept = 'En çok müşteriler "ödeme" adımında sepeti bırakıyor.';
  for (const noisy of [
    `# Final Answer\n\n$$\n\\boxed{120}\n$$ Human\n\n${kept}`, `# Final Answer $$ \\boxed{120} $$ Human ${kept}`, `$$ \\boxed{120} $$ Assistant: ${kept}`,
    `**Final Answer:** ${kept}`, `Assistant: Assistant: ${kept}`, `${kept} `.repeat(9), `${kept} Assistant`,
  ]) assert.equal(tidyReply(noisy), kept, noisy);
  for (const noise of ["$$ \\boxed{120} $$ Assistant: Assistant: Assistant: A", `$$\\boxed{120}$$ ${"Assistant: ".repeat(60)}`, "Assistant:"]) assert.equal(tidyReply(noise), "", noise);
  assert.equal(tidyReply("Ortalama \\boxed{7} gün."), "Ortalama 7 gün.", "a boxed value inside a sentence is an answer");
  assert.equal(tidyReply("evet evet evet evet evet evet"), "evet");
  for (const fine of [
    "12", "The final answer is 12.", "## Final Answer Özeti\nToplam 5", "Assistant professors teach.", "x = 5\n$$ y = 7 $$",
    "| gün | adet |\n| --- | --- |\n| Pzt | 5 |\n| Sal | 5 |\n| Çar | 5 |\n| Per | 5 |\n| Cum | 5 |", "- S1: 8558,51 €\n- S2: 8558,51 €\n- S3: 7951,11 €",
  ]) assert.equal(tidyReply(fine), fine);
  assert.equal(historyText("<think>\n\n</think>\n\n$$ \\boxed{120} $$ Assistant: Assistant:"), "");
  assert.equal(cleanReply("$$ \\boxed{120} $$ Assistant: Assistant:"), "$$ \\boxed{120} $$ Assistant: Assistant:", "nothing but noise is shown as it came");
  // No number of words in the brief: the model took it for the answer.
  for (const brief of [LONG_BRIEF, LONG_FIRST_BRIEF]) for (const lang of ["tr", "en"]) assert.doesNotMatch(brief[lang], /\d/);
});

test("messages: both languages, placeholders, reasons", () => {
  const tr = makeT("tr");
  const en = makeT("en");
  assert.match(tr("balance", { free: "1.000000" }), /Bakiye: 1\.000000 FLOP/);
  assert.match(en("balance", { free: "1.000000" }), /Balance: 1\.000000 FLOP/);
  assert.equal(tr("missing_key"), "missing_key");
  assert.equal(reasonText(tr, "proof_http:503"), "uç nokta HTTP 503 döndü");
  assert.equal(reasonText(en, "other_model:qwen/qwen3-14b"), "serves another model (qwen/qwen3-14b)");
  assert.equal(reasonText(tr, "something_new"), "something_new");
  assert.equal(reasonText(tr, "mostly_refunded:3/5"), "son 2 saatte ödenen/olmayan oturum 3/5");
  assert.equal(reasonText(en, "no_flopscan"), "no FLOPScan data");
  assert.equal(tr("state_Open"), "açık");
  assert.match(tr("plan", { budget: "2.0000", per: "0.9000", max: "1.0000", sessions: 2 }), /oturum başı 0\.9000–1\.0000 FLOP \(miner'ın istediği kadar\)/);
  assert.match(tr("usage", { version: "0.1.0" }), /Kriptolia FLOP Agent 0\.1\.0/);
});

test("summarizeSkipped groups reasons, most common first", () => {
  const skipped = ["escrow_above_cap:3.5", "escrow_above_cap:1.2", "not_ready", "timeout", "proof_http:502", "unreachable",
    "mostly_refunded:1/1", "blacklisted", "no_flopscan"].map((reason) => ({ reason }));
  assert.deepEqual(summarizeSkipped(skipped), [["unreachable", 3], ["cap", 2], ["record", 1], ["not_ready", 1], ["no_data", 1], ["other", 1]]);
  assert.deepEqual(summarizeSkipped([]), []);
});

test("nextClaimNonce signs nanoseconds above the floor; nonceFloorFrom reads the 409 answer", () => {
  assert.equal(nextClaimNonce(1796113892508), "1796113892508000000");
  assert.equal(nextClaimNonce(1796113892508, 1796113892508000000n), "1796113892508000001");
  assert.equal(nextClaimNonce(1796113892508, 1796054247993n), "1796113892508000000", "a millisecond floor is far below");
  assert.equal(nonceFloorFrom("Faucet request failed: HTTP 409 - Nonce already used; sign a nonce greater than 1795611691629000000"), 1795611691629000000n);
  assert.equal(nonceFloorFrom("Faucet busy"), null);
});

test("claimFetch answers repeated faucet /chain reads once per TTL; everything else passes through", async () => {
  const calls = [];
  let clock = 0;
  let chainStatus = 503;
  const inner = async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${input}`);
    if (String(input).endsWith("/chain")) return new Response(JSON.stringify({ network: "testnet", genesisHash: "0x918a" }), { status: chainStatus });
    return new Response("{}", { status: 200 });
  };
  const none = { get: () => undefined, set: () => assert.fail("no receipt"), forget: () => assert.fail("no receipt"), told: () => assert.fail("no receipt") };
  const f = claimFetch(inner, none, { ttlMs: 60e3, now: () => clock });
  const chain = "https://faucet.flop.network/chain";
  assert.equal((await f(chain)).status, 503);
  chainStatus = 200;
  assert.deepEqual(await (await f(chain)).json(), { network: "testnet", genesisHash: "0x918a" }, "a failed read is not kept");
  assert.deepEqual(await (await f(chain, { signal: AbortSignal.timeout(5000) })).json(), { network: "testnet", genesisHash: "0x918a" });
  assert.equal(calls.filter((c) => c === `GET ${chain}`).length, 2, "the third read came from the cache");
  await f("https://faucet.flop.network/v1/testnet/agent-claims", { method: "POST", body: "{}" });
  await f("https://faucet.flop.network/v1/testnet/agent-claims", { method: "POST", body: "{}" });
  await f("https://example.org/chain");
  assert.equal(calls.filter((c) => c.startsWith("POST ")).length, 2, "claims without a receipt always go out");
  assert.equal(calls.filter((c) => c === "GET https://example.org/chain").length, 1, "other hosts pass through");
  clock += 61e3;
  await f(chain);
  assert.equal(calls.filter((c) => c === `GET ${chain}`).length, 3, "read again after the TTL");
});

test("claimFetch keeps a claim's receipt and asks with it; every other time the claim goes out again", async () => {
  const url = "https://faucet.flop.network/v1/testnet/agent-claims";
  const [r1, r2] = ["0x" + "1".repeat(32), "0x" + "2".repeat(32)];
  const answers = [];
  const sent = [];
  const inner = async (input, init) => {
    sent.push(`${init?.method ?? "GET"} ${new URL(input).pathname.replace("/v1/testnet/agent-claims", "") || "claim"}`);
    const [status, body] = answers.shift();
    return new Response(JSON.stringify(body), { status });
  };
  const kept = new Map();
  const told = [];
  const receipts = {
    get: (n) => kept.get(n), set: (n, r) => kept.set(n, r), told: (status, body) => told.push(`${status} ${JSON.parse(body).reason ?? ""}`),
    forget: (r) => { for (const [n, x] of kept) if (x === r) kept.delete(n); },
  };
  const f = claimFetch(inner, receipts);
  const claim = (nonce, more = { async: true }) => f(url, { method: "POST", body: JSON.stringify({ address: "5x", nonce, signature: "0x", ...more }) });
  const pending = (receipt) => [202, { success: false, status: "pending", receipt }];
  const full = [503, { success: false, reason: "faucet_busy", queue: "busy" }];
  // Not taken yet: every claim goes out.
  answers.push(full, full);
  assert.equal((await claim("7")).status, 503);
  assert.equal((await claim("7")).status, 503);
  // Taken: the receipt is kept, the answer stays readable, and the next claim is answered with the receipt.
  answers.push(pending(r1));
  assert.deepEqual(await (await claim("7")).json(), pending(r1)[1]);
  assert.equal(kept.get("7"), r1);
  const again = await claim("7");
  assert.deepEqual([again.status, again.headers.get("retry-after"), await again.json()], [202, "1", pending(r1)[1]]);
  assert.equal(sent.length, 3, "nothing was sent for it");
  // Still not paid when the SDK asks once more: the claim itself goes out; "full" says nothing about it.
  answers.push(full);
  assert.equal((await claim("7")).status, 503);
  assert.equal((await claim("7")).status, 202);
  assert.equal(sent.length, 4);
  answers.push(pending(r1));
  await claim("7");
  assert.equal(kept.get("7"), r1);
  // Another claim (or one that does not ask for a receipt) is not answered with this one's.
  answers.push(pending(r2), [200, { success: true }]);
  await claim("8");
  assert.equal(kept.get("8"), r2);
  assert.equal((await claim("8", {})).status, 200);
  // A receipt the faucet does not know is forgotten; other answers about it change nothing.
  const status = (receipt) => f(`${url}/status`, { headers: { Authorization: `Bearer ${receipt}` } });
  answers.push(pending(r2), [503, {}], [404, { success: false, reason: "receipt_unknown" }]);
  assert.equal((await status(r2)).status, 202);
  assert.equal((await status(r2)).status, 503);
  assert.equal(kept.get("8"), r2);
  assert.equal((await status(r2)).status, 404);
  assert.deepEqual([kept.get("7"), kept.get("8")], [r1, undefined]);
  assert.deepEqual(told, ["503 ", "404 receipt_unknown"]);
  // An invalid receipt is not kept.
  answers.push([202, { success: false, status: "pending", receipt: "0x12" }]);
  await claim("9");
  assert.equal(kept.get("9"), undefined);
});

test("claimFetch gives a single silent request up, and still ends with the caller's own signal", async () => {
  const hang = (_input, init) => (init.signal.aborted ? Promise.reject(init.signal.reason)
    : new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))));
  const none = { get: () => undefined, set: () => {}, forget: () => {}, told: () => {} };
  const f = claimFetch(hang, none, { answerMs: 40 });
  await assert.rejects(f("https://faucet.flop.network/v1/testnet/agent-claims/status", { signal: AbortSignal.timeout(60e3) }), { name: "TimeoutError" });
  const chain = "https://faucet.flop.network/chain";
  const patient = claimFetch(hang, none, { answerMs: 60e3 });
  await assert.rejects(patient(chain, { signal: AbortSignal.abort(new Error("stopped before")) }), /stopped before/);
  const later = new AbortController();
  setTimeout(() => later.abort(new Error("stopped later")), 20);
  await assert.rejects(patient(chain, { signal: later.signal }), /stopped later/);
});

test("claimFetch hands every answer about a receipt to receipts.heard; told() still gets only the refusals", async () => {
  const answers = [[202, '{"success":false,"status":"pending"}'], [502, "<html>Bad gateway</html>"], [200, '{"success":true,"status":"included"}'], [404, '{"reason":"receipt_unknown"}']];
  const inner = async () => {
    const [status, body] = answers.shift();
    return new Response(body, { status });
  };
  const heard = [];
  const told = [];
  const forgotten = [];
  const receipts = { get: () => undefined, set: () => {}, forget: (r) => forgotten.push(r), told: (status) => told.push(status), heard: (...a) => heard.push(a) };
  const f = claimFetch(inner, receipts);
  const r1 = `0x${"1".repeat(32)}`;
  const ask = () => f("https://faucet.flop.network/v1/testnet/agent-claims/status", { headers: { authorization: `Bearer ${r1}` } });
  assert.deepEqual([(await ask()).status, (await ask()).status, (await ask()).status, (await ask()).status], [202, 502, 200, 404]);
  assert.deepEqual(heard, [[202, '{"success":false,"status":"pending"}'], [502, "<html>Bad gateway</html>"], [200, '{"success":true,"status":"included"}'], [404, '{"reason":"receipt_unknown"}']]);
  assert.deepEqual(told, [502, 404]);
  assert.deepEqual(forgotten, [r1]);
  // A claim itself is not an answer about a receipt.
  answers.push([202, `{"success":false,"status":"pending","receipt":"${r1}"}`]);
  await f("https://faucet.flop.network/v1/testnet/agent-claims", { method: "POST", body: JSON.stringify({ nonce: "5", async: true }) });
  assert.equal(heard.length, 4);
  // Without the hook nothing changes for a caller that does not have one.
  answers.push([502, ""]);
  const plain = claimFetch(inner, { get: () => undefined, set: () => {}, forget: () => {}, told: (status) => told.push(status) });
  assert.equal((await plain("https://faucet.flop.network/v1/testnet/agent-claims/status", {})).status, 502);
  assert.deepEqual(told, [502, 404, 502]);
});

test("receiptAnswerCount counts bare 502s about a receipt; pending, paid, a named 502 and a 404 end the count; the rest leaves it", () => {
  const T = 1_800_000_000_000;
  const one = receiptAnswerCount(undefined, 502, "<html>502 Bad Gateway</html>", T);
  assert.deepEqual(one, { since: T, reads: 1 });
  assert.deepEqual(receiptAnswerCount(one, 502, "", T + 60e3), { since: T, reads: 2 }, "an empty body is bare too; the start stays");
  assert.deepEqual(receiptAnswerCount(one, 502, '{"success":false,"error":"upstream"}', T + 60e3), { since: T, reads: 2 }, "JSON without a reason is bare");
  assert.deepEqual(receiptAnswerCount(one, 502, "null", T + 60e3), { since: T, reads: 2 });
  for (const [status, body] of [[202, '{"status":"pending"}'], [200, '{"success":true}'], [404, '{"reason":"receipt_unknown"}'], [502, '{"reason":"transfer_failed"}']]) {
    assert.equal(receiptAnswerCount({ since: T, reads: 9 }, status, body, T + 60e3), undefined, `${status} ends the count`);
    assert.equal(receiptAnswerCount(undefined, status, body, T), undefined);
  }
  for (const [status, body] of [[503, '{"queue":"busy","reason":"faucet_busy"}'], [429, "Rate limited"], [403, "<html>blocked</html>"], [500, ""], [504, ""], [408, ""]]) {
    const count = { since: T, reads: 3 };
    assert.equal(receiptAnswerCount(count, status, body, T + 60e3), count, `${status} leaves the count`);
    assert.equal(receiptAnswerCount(undefined, status, body, T), undefined);
  }
  // A count that is not one (a file edited by hand) starts afresh instead of going on from nonsense.
  for (const broken of [null, "x", { since: "yesterday", reads: 3 }, { since: T, reads: 0 }, { since: T, reads: 1.5 }, { reads: 4 }]) {
    assert.deepEqual(receiptAnswerCount(broken, 502, "", T + 5), { since: T + 5, reads: 1 });
  }
});

test("deadReceiptMinutes: a claim is given up only past both the half hour and the five answers", () => {
  const T = 1_800_000_000_000;
  const rule = { ms: 30 * 60e3, reads: 5 };
  assert.equal(deadReceiptMinutes({ since: T, reads: 5 }, T + 30 * 60e3, rule), 30);
  assert.equal(deadReceiptMinutes({ since: T, reads: 5 }, T + 30 * 60e3 - 1, rule), null, "a millisecond under the half hour");
  assert.equal(deadReceiptMinutes({ since: T, reads: 4 }, T + 24 * 3600e3, rule), null, "four answers, however long ago the first");
  assert.equal(deadReceiptMinutes({ since: T, reads: 400 }, T + 29 * 60e3, rule), null, "many answers in under half an hour");
  assert.equal(deadReceiptMinutes({ since: T, reads: 60 }, T + 17 * 3600e3, rule), 1020);
  assert.equal(deadReceiptMinutes({ since: T, reads: 9 }, T - 5 * 3600e3, rule), null, "a clock set back");
  for (const none of [undefined, null, "x", 7, {}, { since: T }, { reads: 9 }, { since: "x", reads: 9 }, { since: T, reads: "9" }, { since: NaN, reads: 9 }]) {
    assert.equal(deadReceiptMinutes(none, T + 24 * 3600e3, rule), null);
  }
});

test("newerVersion compares x.y.z numerically", () => {
  assert.equal(newerVersion("0.2.0", "0.1.14"), true);
  assert.equal(newerVersion("0.1.14", "0.1.13"), true);
  assert.equal(newerVersion("0.1.14", "0.1.14"), false);
  assert.equal(newerVersion("0.1.9", "0.1.14"), false);
  assert.equal(newerVersion("1.0.0", "0.9.9"), true);
  assert.equal(newerVersion("next", "0.1.0"), false);
});

test("multiplierText shows a FixedU128 fee multiplier", () => {
  assert.equal(multiplierText(10n ** 18n), "1x");
  assert.equal(multiplierText(623n * 10n ** 17n), "62.3x");
  assert.equal(multiplierText(50n * 10n ** 18n), "50x");
  assert.equal(multiplierText(1973n * 10n ** 18n + 4n * 10n ** 16n), "1973x");
  assert.equal(multiplierText(undefined), "?");
});

test("a miner that opened many zero-capacity channels in the last hour is overbooked; old or uncapped ones do not count", () => {
  const NOW2 = Date.parse("2026-12-17T13:00:00Z");
  const ch = (minAgo, cap, extra = {}) => ({ paymentStatus: "LOCKED", status: "open", escrow: "2000000000000000000", openedAt: NOW2 - minAgo * 60e3, updatedAt: NOW2 - minAgo * 60e3, capGflopsPerSec: cap, ...extra });
  const paid = (minAgo) => ({ ...ch(minAgo, 5438), paymentStatus: "PAID", status: "settled" });
  const rec = (sessions) => ({ isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" }, work: { settled: 9, inFlight: 3, recentSessions: sessions } });
  const busy = summarizeFlopscan(rec([paid(5), paid(9), ch(3, 0), ch(4, 0), ch(8, 0), ch(12, 5438), ch(20, 0)]), NOW2);
  assert.equal(busy.zeroCap1h, 4);
  assert.equal(busy.opened1h, 7);
  assert.equal(flopscanGate(busy), "overbooked:4/7");
  assert.equal(reasonText(makeT("tr"), "overbooked:4/7"), "kapasitesi aşırı dolu (son 1 saatte 4/7 kanal kapasitesiz açıldı)");
  // One stray zero, zeros older than an hour, or records without the field: not overbooked.
  assert.equal(flopscanGate(summarizeFlopscan(rec([paid(5), paid(9), ch(3, 0), ch(12, 5438)]), NOW2)), null);
  assert.equal(flopscanGate(summarizeFlopscan(rec([paid(5), paid(9), ch(130, 0), ch(140, 0), ch(150, 0)]), NOW2)), null);
  assert.equal(flopscanGate(summarizeFlopscan(rec([paid(5), paid(9), { ...ch(3, 0), capGflopsPerSec: undefined }, { ...ch(4, 0), capGflopsPerSec: undefined }]), NOW2)), null);
  // Many channels with only a few zeros (under a quarter) still pass.
  const fine = [paid(5), paid(9), ch(2, 0), ch(3, 0), ...Array.from({ length: 8 }, (_, i) => ch(4 + i, 5438))];
  assert.equal(flopscanGate(summarizeFlopscan(rec(fine), NOW2)), null);
});

test("dataPrompt: the question, then a CSV of daily readings about as long as asked, different for every seed", () => {
  const a = dataPrompt("tr", 8000, 1);
  const b = dataPrompt("tr", 8000, 2);
  const e = dataPrompt("en", 3000, 1);
  assert.ok(a.startsWith(`${DATA_QUESTION.tr}\n\ndate,temp_c,humidity_pct,pressure_hpa,wind_kmh,rain_mm\n`));
  assert.ok(e.startsWith(DATA_QUESTION.en));
  const table = a.slice(DATA_QUESTION.tr.length + 2);
  assert.ok(table.length >= 8000 && table.length < 8100, String(table.length));
  const rows = table.split("\n").slice(1);
  assert.ok(rows.every((r) => /^\d{4}-\d{2}-\d{2},-?\d+\.\d,\d{2},\d{3,4}\.\d,\d+\.\d,\d+\.\d$/.test(r)), rows.find((r) => !/^\d{4}-\d{2}-\d{2},-?\d+\.\d,\d{2},\d{3,4}\.\d,\d+\.\d,\d+\.\d$/.test(r)));
  // Consecutive days.
  assert.equal(Date.parse(rows[1].slice(0, 10)) - Date.parse(rows[0].slice(0, 10)), 86400e3);
  assert.notEqual(a, b);
  assert.equal(dataPrompt("tr", 8000, 1), a, "the same seed gives the same table");
});

test("channels still open 20 minutes after opening count against a miner like refunds (at a paying escrow)", () => {
  const NOW3 = Date.parse("2026-12-17T15:00:00Z");
  const paid = (minAgo) => ({ paymentStatus: "PAID", status: "settled", escrow: "2000000000000000000", openedAt: NOW3 - (minAgo + 3) * 60e3, updatedAt: NOW3 - minAgo * 60e3 });
  const open = (minAgo, escrow = "2000000000000000000") => ({ paymentStatus: "LOCKED", status: "open", escrow, openedAt: NOW3 - minAgo * 60e3, updatedAt: NOW3 - minAgo * 60e3, capGflopsPerSec: 5438 });
  const rec = (sessions) => ({ isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" }, work: { settled: 9, inFlight: 3, recentSessions: sessions } });
  const jammed = summarizeFlopscan(rec([paid(5), paid(15), paid(25), open(25), open(30), open(40), open(50), open(5), open(10)]), NOW3);
  assert.equal(jammed.stuck20m, 4);
  assert.equal(flopscanGate(jammed), "mostly_refunded:3/4");
  // Young channels, channels older than 2 hours and channels under the miner's paid escrow do not count.
  const fine = summarizeFlopscan(rec([paid(5), paid(15), paid(25), open(5), open(15), open(150), open(30, "100000000000000000")]), NOW3);
  assert.equal(fine.stuck20m, 0);
  assert.equal(flopscanGate(fine), null);
});

test("a miner with half or more of its latest channels still open is swamped; few records or fewer open ones are not", () => {
  const NOW4 = Date.parse("2026-12-17T16:00:00Z");
  const paid = (minAgo) => ({ paymentStatus: "PAID", status: "settled", escrow: "2000000000000000000", openedAt: NOW4 - (minAgo + 3) * 60e3, updatedAt: NOW4 - minAgo * 60e3, capGflopsPerSec: 5438 });
  const open = (minAgo) => ({ paymentStatus: "LOCKED", status: "open", escrow: "2000000000000000000", openedAt: NOW4 - minAgo * 60e3, updatedAt: NOW4 - minAgo * 60e3, capGflopsPerSec: 5438 });
  const rec = (sessions) => ({ isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" }, work: { settled: 9, inFlight: 3, recentSessions: sessions } });
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(1 + (i % 15)));
  assert.equal(flopscanGate(summarizeFlopscan(rec([...many(10, paid), ...many(12, open)]), NOW4)), "swamped:12/22");
  assert.equal(reasonText(makeT("tr"), "swamped:12/22"), "aşırı yüklü (son kanallarından 12/22 hâlâ açık)");
  assert.equal(flopscanGate(summarizeFlopscan(rec([...many(5, paid), ...many(9, open)]), NOW4)), null, "under 20 records");
  assert.equal(flopscanGate(summarizeFlopscan(rec([...many(15, paid), ...many(10, open)]), NOW4)), null, "10 of 25 open");
});

test("a turn's G_n follows the miner's meter: 2·P per token plus attention over the context", () => {
  // 17 Dec, Qwen3-14B: a ~16.6k-token table turn with a full reply metered 623,229 G_n.
  const att = attentionPerMillion("qwen/qwen3-14b", 30n);
  assert.equal(att, 819n);
  const gn = turnGnEstimate({ gnPerToken: 30n, attention: att, promptTokens: 16600, completionTokens: 1024 });
  assert.ok(gn > 600000n && gn < 700000n, String(gn));
  // A near-full context: attention adds about half again.
  const full = turnGnEstimate({ gnPerToken: 30n, attention: att, promptTokens: 37000, completionTokens: 1024 });
  assert.ok(full > 1700000n && full < 1800000n, String(full));
  assert.equal(attentionPerMillion("qwen/qwen3-8b", 17n), 590n);
  assert.equal(attentionPerMillion("some/other-model", 20n), 1000n, "price / 20000 per step");
});

test("a multi-turn session holds its turns, a turn timeout and a margin, within the window, time and money limits", () => {
  const tariff = 41335978835n; // testnet unconsentedReservationTariff (atoms per G_n of window)
  const base = { rate: 5438n, cap: 9000n, turnGn: 1760000n, tariff, maxBlocks: 3600n, maxWallBlocks: 6000n, turnBlocks: 300n, safetyBlocks: 40n };
  const ten = planLongSession({ ...base, turns: 10, maxEscrow: parseFlop("2") });
  assert.equal(ten.turns, 10);
  assert.equal(ten.window, 3237n + 340n);
  assert.equal(ten.escrow, 5438n * ten.window * tariff);
  assert.equal(formatFlop(ten.escrow, 2), "0.80");
  assert.equal(ten.targetGn, 17600000n);
  // Vouchers (2e-8 FLOP per G_n) against the payment: about 44%, where a one-question session gets well under 1%.
  const ratio = Number((ten.targetGn * 20000000000n * 1000n) / ten.escrow) / 1000;
  assert.ok(ratio > 0.4 && ratio < 0.48, String(ratio));
  // The per-session cap shortens the window: 0.5 FLOP holds 5 turns at this rate.
  const capped = planLongSession({ ...base, turns: 10, maxEscrow: parseFlop("0.5") });
  assert.equal(capped.turns, 5);
  assert.ok(capped.escrow <= parseFlop("0.5"));
  // The allowance runs at min(rate, cap).
  const slowCap = planLongSession({ ...base, cap: 2000n, turns: 10, maxEscrow: parseFlop("2") });
  assert.equal(slowCap.allowRate, 2000n);
  assert.equal(slowCap.turns, Number(((3600n - 340n) * 2000n) / 1760000n));
  // Too slow for two turns in the longest window, or too dear: no plan, and what two turns would cost.
  const slow = planLongSession({ ...base, rate: 800n, cap: 800n, turns: 10, maxEscrow: parseFlop("5") });
  assert.equal(slow.reason, "slow_rate");
  const dear = planLongSession({ ...base, turns: 10, maxEscrow: parseFlop("0.1") });
  assert.equal(dear.reason, "escrow");
  assert.equal(dear.need, 5438n * (ceilDivTest(2n * 1760000n, 5438n) + 340n) * tariff);
  assert.equal(planLongSession({ ...base, rate: 0n, turns: 4, maxEscrow: UNIT }).reason, "no_rate");
});

function ceilDivTest(a, b) {
  return (a + b - 1n) / b;
}

test("a turn's history keeps the table turn and the latest questions and answers that fit", () => {
  const tokensOf = (text) => text.length;
  const table = { question: "T".repeat(1000), answer: "A".repeat(100) };
  const pairs = [1, 2, 3, 4].map((i) => ({ question: `q${i}`.padEnd(50, "."), answer: `a${i}`.padEnd(200, ".") }));
  const all = turnMessages({ table, pairs, question: "next?", budgetTokens: 5000, tokensOf });
  assert.equal(all.messages.length, 2 + 8 + 1);
  assert.equal(all.dropped, 0);
  assert.deepEqual(all.messages.at(-1), { role: "user", content: "next?" });
  const some = turnMessages({ table, pairs, question: "next?", budgetTokens: 1100 + 5 + 2 * 250, tokensOf });
  assert.equal(some.dropped, 2);
  assert.equal(some.messages[2].content, pairs[2].question, "the oldest go first");
  assert.equal(some.messages[0].role, "user");
  assert.equal(some.messages[1].role, "assistant");
  const none = turnMessages({ table, pairs, question: "next?", budgetTokens: 1200, tokensOf });
  assert.equal(none.messages.length, 3);
  // The table turn without an answer yet.
  assert.equal(turnMessages({ table: { question: "x" }, pairs: [], question: "y", budgetTokens: 99, tokensOf }).messages.length, 2);
});

test("a reply as history loses its reasoning block and a leaked role line, keeping its own lines", () => {
  assert.equal(historyText("<think>\n\n</think>\n\nOrtalama 12,4 °C.\nEn yağışlı ay: Mart."), "Ortalama 12,4 °C.\nEn yağışlı ay: Mart.");
  // 20 December, a 14B miner: the reply began with a bare closing tag.
  assert.equal(historyText("</think> # Hava İstasyonu Raporu"), "# Hava İstasyonu Raporu");
  assert.equal(cleanReply("</think> # Hava İstasyonu Raporu"), "# Hava İstasyonu Raporu");
  assert.equal(historyText("assistant\nHazırım."), "Hazırım.");
  assert.equal(historyText("<think>uzun düşünce"), "");
});

test("the model identity in a miner's proof becomes the SDK's identity; an incomplete one is refused", () => {
  const h = (b) => b.repeat(64);
  const wire = { requested_slug: "qwen/qwen3-14b", registry_model: "Qwen/Qwen3-14B", registry_version: "1", model_hash: h("a"), precision: 2, decode_policy_hash: `0x${h("b")}`, measured_root: h("c"), backend_model_name: "qwen3-14b" };
  const id = identityFromWire(wire, hexToU8a);
  assert.equal(id.requestedSlug, "qwen/qwen3-14b");
  assert.equal(id.precision, 2);
  assert.equal(id.modelHash.length, 32);
  assert.equal(id.decodePolicyHash[0], 0xbb);
  assert.equal(identityFromWire({ ...wire, measured_root: "00" }, hexToU8a), null);
  assert.equal(identityFromWire({ ...wire, registry_model: "" }, hexToU8a), null);
  assert.equal(identityFromWire({ ...wire, precision: 300 }, hexToU8a), null);
  assert.equal(identityFromWire({ requested_slug: "qwen/qwen3-8b" }, hexToU8a), null);
  assert.equal(identityFromWire(null, hexToU8a), null);
});

test("follow-up questions and the warm-up exist in both languages", () => {
  assert.equal(FOLLOW_UPS.tr.length, FOLLOW_UPS.en.length);
  assert.ok(FOLLOW_UPS.tr.length >= 10);
  assert.ok([0, 1, 2, 3].every((seed) => warmUpFor("tr", seed).includes("hazırım") && warmUpFor("en", seed).includes("ready")));
  const t = makeT("tr");
  assert.match(t("longOk", { n: 1, turns: 9, gn: "15000000", voucher: "0.300000", paid: "0.8000", channel: "0xab" }), /9 tur, işlenen hesaplama 15000000 G_n/);
  assert.equal(reasonText(t, "slow_rate"), "kanal hızı düşük: iki tur bile en uzun oturum süresine sığmıyor");
});

test("parseMinimumEscrow: a miner that serves only channels opened on its own offer names what the others would have to hold (23 December)", () => {
  const said = 'https://gc-60.tensormesh.app/session/open → 400 {"error":"this channel was opened without an offer of this miner, and its deposit of 1.18 FLOP does not cover its 15 answers (at least 23.70 FLOP). Nothing is charged: the whole deposit returns to you when the window of the channel is over. Please ask ';
  assert.equal(parseMinimumEscrow(said), parseFlop("23.7"));
  assert.equal(parseMinimumEscrow("its deposit of 0.4 FLOP does not cover its 1 answer (at least 1.58 FLOP)"), parseFlop("1.58"));
  // The same operator hours later (edge-58.f.tensormesh.app): the amount had gone unread, and with it its other miners'.
  const later = 'https://edge-58.f.tensormesh.app/session/open → 400 {"error":"this channel was opened directly on the chain, without an offer signed by this miner, and its deposit of 1.08151 FLOP is below this miner\'s price: at least 6 FLOP for 15 answers. Nothing was calculated and nothing is charged. The whole de';
  assert.equal(parseMinimumEscrow(later), parseFlop("6"));
  assert.equal(parseMinimumEscrow("its deposit of 1.08 FLOP is below this miner's price of 0.4 FLOP an answer: at least 6.5 FLOP for 15 answers"), parseFlop("6.5"));
  assert.equal(parseMinimumEscrow("its deposit of 1.08 FLOP was received. Send at least 3 FLOP next time"), null);
});

test("a miner's minimum: the current 402 JSON, and the older per-turn sentence", () => {
  const body = 'https://miner02.95-216-35-23.sslip.io/session/open → 402 {"error":"escrow_below_miner_minimum","minEscrowFlop":"1.5","actualEscrowFlop":"0.293984","recommendedEscrowFlop":"5.0","feeMultiplier":100,"whaleTier":false}';
  assert.equal(parseMinimumEscrow(body), parseFlop("1.5"));
  assert.equal(parseMinimumEscrow('{"minEscrowFlop": 2.25}'), parseFlop("2.25"));
  assert.equal(parseMinimumEscrow("this miner serves sessions with an escrow of at least 0.9 FLOP per turn (0.9 FLOP for 1 turn(s))"), parseFlop("0.9"));
  assert.equal(parseMinimumEscrow("miner stream ended"), null);
});

test("a miner minimum above the window's floor is paid, and buys a longer window: more turns for the same payment", () => {
  const tariff = 41335978835n;
  const base = { rate: 5438n, cap: 9000n, turnGn: 1000000n, tariff, maxBlocks: 3600n, maxWallBlocks: 6000n, turnBlocks: 300n, safetyBlocks: 40n };
  const plain = planLongSession({ ...base, turns: 6, maxEscrow: parseFlop("2") });
  assert.equal(plain.turns, 6);
  assert.equal(plain.minBinding, false);
  const withMin = planLongSession({ ...base, turns: 6, maxEscrow: parseFlop("2"), minEscrow: parseFlop("1.5") });
  assert.equal(withMin.escrow, parseFlop("1.5"), "the minimum is what is paid");
  assert.equal(withMin.minBinding, true);
  // 1.5 FLOP pays a 6680-block floor; the 3600-block window holds (3600 − 340) × 5438 ÷ 1M = 17 turns.
  assert.equal(withMin.turns, 17);
  assert.ok(withMin.window <= 3600n);
  assert.equal(planLongSession({ ...base, turns: 6, maxEscrow: parseFlop("2"), minEscrow: parseFlop("1.5"), maxTurns: 12 }).turns, 12);
  // A faster miner fills the minimum's window with more turns.
  const fast = planLongSession({ ...base, rate: 10000n, cap: 20000n, turns: 6, maxEscrow: parseFlop("2"), minEscrow: parseFlop("1.5") });
  assert.equal(fast.turns, 32);
  // A cap under the minimum rules the miner out, naming what it takes.
  const under = planLongSession({ ...base, turns: 6, maxEscrow: parseFlop("0.7"), minEscrow: parseFlop("1.5") });
  assert.equal(under.reason, "escrow");
  assert.equal(under.need, parseFlop("1.5"));
  // A minimum under the floor changes nothing.
  assert.deepEqual(planLongSession({ ...base, turns: 6, maxEscrow: parseFlop("2"), minEscrow: parseFlop("0.01") }), plain);
});

// ---------- 0.1.26: a hundred tasks ----------

test("tasks: a hundred different ones, each with a question in both languages and a clean table about as long as asked", () => {
  assert.equal(TASKS.length, 100);
  for (const of of [(x) => x.id, (x) => x.question.tr, (x) => x.question.en, (x) => taskSummary(x, "tr"), (x) => taskSummary(x, "en")]) {
    assert.equal(new Set(TASKS.map(of)).size, 100);
  }
  assert.ok(TASKS.slice(1).every((x) => ["series", "items", "events", "trial"].includes(x.kind)), "each says what kind of table it has");
  for (const task of TASKS) {
    for (const lang of ["tr", "en"]) {
      const text = task.build(lang, 16000, 77);
      assert.ok(text.startsWith(`${task.question[lang]}\n\n`), task.id);
      const tokens = estimateTokens(text);
      assert.ok(tokens > 15900 && tokens < 16250, `${task.id}/${lang}: ${tokens}`);
      assert.doesNotMatch(text, /NaN|undefined|Infinity|null|\[object/, task.id);
      const [header, ...rows] = text.slice(task.question[lang].length + 2).split("\n");
      const columns = header.split(",").length;
      assert.ok(columns >= 5, task.id);
      assert.ok(rows.length > 200, `${task.id}: ${rows.length} rows`);
      assert.ok(rows.every((row) => row.split(",").length === columns && row.split(",").every((cell) => cell !== "")), `${task.id}: every row has the header's columns`);
      // Once the rows are told apart by their first column, no two are the same.
      assert.equal(new Set(rows).size, rows.length, `${task.id}: no repeated row`);
    }
    // At the longest a session sends (32000 tokens) no date lies ahead of the day this was written.
    const last = (task.build("tr", 32000, 9).match(/\b20\d\d-\d\d-\d\d\b/g) ?? []).sort().at(-1) ?? "";
    assert.ok(task.id === "weather" || last <= "2026-12-22", `${task.id}: ${last}`);
    assert.equal(task.build("tr", 4000, 5), task.build("tr", 4000, 5), "the same seed gives the same table");
    assert.notEqual(task.build("tr", 4000, 5), task.build("tr", 4000, 6), "another seed, another table");
    assert.ok(taskSummary(task, "tr").length < 140 && /[.!?]$/.test(taskSummary(task, "tr")), taskSummary(task, "tr"));
    assert.ok(taskSummary(task, "en").length < 140);
  }
  // An unknown language falls back to Turkish, like the rest of the tool.
  assert.ok(TASKS[3].build("de", 3000, 1).startsWith(TASKS[3].question.tr));
});

test("tasks: a wallet gets all hundred before one comes back, and wallets start at different ones", () => {
  const first = taskOffset(A);
  const ids = Array.from({ length: 200 }, (_, n) => taskAt(first + n).id);
  assert.equal(new Set(ids.slice(0, 100)).size, 100);
  assert.deepEqual(ids.slice(100), ids.slice(0, 100));
  assert.equal(taskOffset(A), first, "the same wallet starts at the same one");
  const starts = new Set(["5F", "5G", "5H", "5C", "5D", "5E"].flatMap((x) => Array.from({ length: 20 }, (_, i) => taskOffset(`${x}${i}${A}`))));
  assert.ok(starts.size >= 50, `${starts.size} different starts`);
  assert.equal(taskAt(-1).id, TASKS[99].id);
  assert.equal(taskAt(undefined).id, TASKS[0].id);
});

test("tasks: follow-ups suit the table, do not repeat within a session and come in another order next time", () => {
  for (const lang of ["tr", "en"]) {
    const weather = followUpsFor(TASKS[0], lang, 1);
    assert.deepEqual([...weather].sort(), [...FOLLOW_UPS[lang]].sort(), "the weather table keeps its own questions");
    const general = followUpsFor(TASKS[1], lang, 1);
    assert.ok(general.length >= 25, "those for its kind of table and the general ones");
    assert.equal(new Set(general).size, general.length);
    const kinds = new Map(TASKS.slice(1).map((x) => [x.kind, new Set(followUpsFor(x, lang, 1))]));
    assert.equal(kinds.size, 4);
    const shared = [...kinds.get("series")].filter((q) => [...kinds.values()].every((k) => k.has(q)));
    assert.equal(shared.length, 20, "the general questions go with every table");
    for (const [kind, own] of kinds) assert.ok([...own].filter((q) => shared.includes(q) === false).length >= 6, `${kind} has questions of its own`);
    assert.ok(new Set(TASKS.flatMap((x) => followUpsFor(x, lang, 1))).size >= 70);
    assert.ok(general.every((q) => /hava|yağış|sıcaklık|rain|temperature|weather/i.test(q) === false), "nothing about the weather");
    assert.deepEqual(followUpsFor(TASKS[1], lang, 1), general, "the same seed, the same order");
    assert.notDeepEqual(followUpsFor(TASKS[1], lang, 2), general);
  }
});

test("estimateTokens: digits and punctuation count one each, words by length", () => {
  assert.equal(estimateTokens("2024"), 4);
  assert.equal(estimateTokens("12.5,7"), 6);
  assert.equal(estimateTokens(""), 0);
  assert.ok(estimateTokens("deposit,release,refund") < 12, "words are shorter in tokens than in characters");
  const rows = TASKS[0].build("en", 8000, 3).slice(TASKS[0].question.en.length);
  assert.ok(Math.abs(estimateTokens(rows) - rows.length) < rows.length * 0.02, "a table of numbers: about one token per character");
});

test("a multi-turn session is judged by what it needs: paid now, few failures, not stopped; its pace is the median of such sessions", () => {
  const NOW5 = Date.parse("2026-12-22T17:00:00Z");
  const paid = (minAgo, minutes, gn, extra = {}) => ({ paymentStatus: "PAID", status: "settled", escrow: "1150000000000000000", openedAt: NOW5 - (minAgo + minutes) * 60e3, updatedAt: NOW5 - minAgo * 60e3, capGflopsPerSec: 5438, aggregateGn: String(gn), ...extra });
  const open = (minAgo, extra = {}) => ({ paymentStatus: "LOCKED", status: "open", escrow: "1150000000000000000", openedAt: NOW5 - minAgo * 60e3, updatedAt: NOW5 - minAgo * 60e3, capGflopsPerSec: 5438, ...extra });
  const rec = (sessions, more = {}) => summarizeFlopscan({ isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" }, work: { settled: 9, inFlight: 3, recentSessions: sessions }, ...more }, NOW5);
  const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const long = (f) => flopscanGate(f, { long: true });

  // The pace: 6M G_n in 12, 10 and 20 minutes; small and old sessions and refunds do not count.
  const f = rec([paid(3, 12, 6e6), paid(9, 10, 6e6), paid(30, 20, 6e6), paid(2, 1, 5e5), paid(130, 5, 9e6), { ...paid(4, 5, 9e6), paymentStatus: "REFUNDED", status: "timedout" }]);
  assert.equal(f.long2h, 3);
  assert.equal(f.longPerMin, 500000);
  assert.equal(rec([paid(2, 1, 5e5)]).longPerMin, null);
  assert.equal(rec([paid(2, 0, 5e6)]).longPerMin, null, "no time, no pace");

  // Half of its channels open, some for 25 minutes, a quarter without capacity: busy, not broken.
  const busy = rec([...times(18, (i) => paid(1 + i, 20, 6e6)), ...times(20, () => open(25)), ...times(8, () => open(10, { capGflopsPerSec: 0 }))]);
  assert.equal(long(busy), null);
  assert.equal(flopscanGate(busy), "mostly_refunded:18/20");
  assert.equal(flopscanGate(rec([...times(18, (i) => paid(1 + i, 20, 6e6)), ...times(20, () => open(10))])), "swamped:20/38");
  assert.equal(long(rec([...times(18, (i) => paid(1 + i, 20, 6e6)), ...times(20, () => open(10))])), null);

  // Channels open for 50 minutes to two hours, still holding capacity, at an escrow it is paid for: stuck.
  const stuck = rec([paid(5, 20, 6e6), paid(6, 20, 6e6), paid(7, 20, 6e6), open(55), open(110), open(49), open(125), open(70, { capGflopsPerSec: 0 }), open(70, { escrow: "1000" })]);
  assert.equal(stuck.stuckLong, 2);
  assert.equal(long(stuck), "mostly_refunded:3/2");
  assert.equal(long(rec([...times(5, (i) => paid(5 + i, 20, 6e6)), open(55), open(110)])), null, "two of seven");
  assert.equal(long({ ...busy, refunded2h: 9 }), "mostly_refunded:18/9");
  assert.equal(long({ ...busy, refunded2h: 8 }), null);

  // Ten or more channels open and nothing paid for over a quarter of an hour: it has stopped.
  const late = (minutes, n) => long(rec([paid(minutes, 20, 6e6), paid(minutes + 1, 20, 6e6), ...times(n, () => open(30))]));
  assert.equal(late(16, 10), "stalled:16");
  assert.equal(late(15, 10), null);
  assert.equal(late(40, 9), null);
  assert.equal(reasonText(makeT("tr"), "stalled:16"), "işi durmuş görünüyor (son ödemesi 16 dk önce, kanalları açık bekliyor)");
  assert.equal(reasonText(makeT("en"), "stalled:16"), "seems to have stopped working (last paid 16 min ago, its channels wait)");

  // FLOPScan does not always know a lease; one it knows to be gone still rules out, and so do the other marks.
  const lease = (leaseState) => rec([paid(5, 20, 6e6)], { calibration: { leaseState } });
  assert.equal(long(lease("unknown")), null);
  assert.equal(long(rec([paid(5, 20, 6e6)], { calibration: null })), null);
  assert.equal(flopscanGate(lease("unknown")), "no_calibration");
  for (const gone of ["expired", "invalidated", "recovery_required"]) assert.equal(long(lease(gone)), "no_calibration", gone);
  assert.equal(long(rec([paid(5, 20, 6e6)], { availability: "unavailable" })), "unavailable");
  assert.equal(long(rec([paid(5, 20, 6e6)], { isActive: false })), "inactive");
  assert.equal(long(rec([paid(5, 20, 6e6)], { blacklisted: true })), "blacklisted");
  assert.equal(long(rec([open(5)])), "no_recent_paid");
  assert.equal(flopscanGate(rec([open(5)]), { long: true, allowUnproven: true }), null);
  assert.equal(long(null), "no_flopscan");
});

test("longSessionOutlook: the slower of the channel's pace and the miner's own; without sessions to go by, 80% of the channel's; never past the window", () => {
  // 12 turns of 1.4M G_n on a channel of 20,000 G_n a block of 1.6 s: 750,000 a minute.
  const at = (more) => longSessionOutlook({ targetGn: 16800000n, allowRate: 20000n, blockSeconds: 1.6, window: 3600n, ...more });
  const near = (outlook, minutes, gn = 16800000n) => {
    assert.ok(Math.abs(outlook.minutes - minutes) < 0.01, `${outlook.minutes} minutes`);
    assert.equal(outlook.gn, gn);
  };
  near(at({ seenPerMin: 900000 }), 16800000 / 750000 + 3);
  near(at({ seenPerMin: 300000 }), 16800000 / 330000 + 3); // a little faster than the median others had
  near(at({}), 16800000 / 600000 + 3);
  // The window it is planned for: 840 blocks of work, a turn timeout and a margin; 31.5 minutes.
  near(at({ window: 1181n, seenPerMin: 900000 }), 16800000 / 750000 + 3);
  near(at({ window: 1181n, seenPerMin: 300000 }), 31.493, BigInt(Math.round(330000 * (31.49333333333333 - 3))));
  assert.deepEqual(at({ allowRate: 0n, window: 600n }), { minutes: 16, gn: 0n });
  assert.deepEqual(at({ window: 60n, seenPerMin: 1 }), { minutes: 1.6, gn: 0n });
});

test("valueTier: the same work in less time is worth more, up to a point", () => {
  const FLOP = 10n ** 18n;
  const at = (escrow, minutes, extra = {}) => valueTier({
    targetGn: 16800000n, pricePerGn: 2n * 10n ** 10n, escrow: (BigInt(Math.round(escrow * 1000)) * FLOP) / 1000n, openFee: (943n * FLOP) / 1000n,
    hours: minutes / 60, hourFlop: FLOP, paid: 20, failed: 0, ...extra,
  });
  assert.ok(at(1.1, 25) > at(0.95, 70), "25 minutes at 1.1 FLOP over 70 minutes at 0.95");
  assert.ok(at(0.95, 30) > at(1.9, 20), "ten minutes are not worth a whole FLOP");
  assert.equal(at(1.1, 25), at(1.1, 26));
  assert.ok(at(1.1, 25, { failed: 10 }) < at(1.1, 60), "one that fails a third of the time is worth less than a slow one");
});

test("valueTier: more vouchers per FLOP spent (fee included) ranks higher, unreliable miners lower, near equals tie", () => {
  const FLOP = 10n ** 18n;
  const price = 2n * 10n ** 10n;
  const fee = (943n * FLOP) / 1000n;
  const at = (gn, escrow, extra = {}) => valueTier({ targetGn: gn, pricePerGn: price, escrow: (BigInt(Math.round(escrow * 1000)) * FLOP) / 1000n, openFee: fee, paid: 20, failed: 0, ...extra });
  const b14 = at(7900000n, 1.15);
  assert.ok(b14 > at(2940000n, 0.26), "14B at 1.15 FLOP over 4B at 0.26 while an open costs 0.94");
  assert.ok(at(2940000n, 0.26) > at(2940000n, 1.6), "the same work for less");
  assert.equal(at(7900000n, 1.15), at(7900000n, 1.2), "about as good: a tie, decided by the least busy");
  assert.ok(at(7900000n, 1.15, { paid: 3, failed: 5 }) < b14, "a miner that fails often is worth less");
  // Without the fee a small cheap session wins: the fee decides.
  assert.ok(valueTier({ targetGn: 2940000n, pricePerGn: price, escrow: (26n * FLOP) / 100n, paid: 20 }) > valueTier({ targetGn: 7900000n, pricePerGn: price, escrow: (115n * FLOP) / 100n, paid: 20 }));
  assert.equal(valueTier({ targetGn: 0n, pricePerGn: price, escrow: FLOP }), -1000);
  assert.equal(valueTier({ targetGn: 5n, pricePerGn: price, escrow: 0n }), -1000);
});

// ---------- 0.1.27: miners that turn channels like ours away ----------

test("how channels like ours ended: only of agents who were served somewhere, and only about our payment", () => {
  const now = Date.parse("2026-12-23T10:14:00Z");
  const flop = (x) => String(parseFlop(x));
  const at = (ago) => now - ago * 60e3;
  const paid = (agent, ago, escrow, gn = 17e6) => ({ paymentStatus: "PAID", status: "settled", escrow: flop(escrow), aggregateGn: String(gn), capGflopsPerSec: 26911, agent, openedAt: at(ago), updatedAt: at(ago - 18) });
  const lost = (agent, ago, escrow, cap = 0) => ({ paymentStatus: "LOCKED", status: "open", escrow: flop(escrow), capGflopsPerSec: cap, agent, openedAt: at(ago), updatedAt: at(ago) });
  const ends = (...recentSessions) => summarizeFlopscan({ isActive: true, work: { recentSessions } }, now).ends;
  const all = ends(
    paid("a", 72, "1.18"), lost("a", 16, "1.18"), lost("b", 17, "1.1503"), lost("idle", 18, "1.18"), paid("c", 40, "10", 5504135), paid("d", 50, "1.18", 18199),
    { ...lost("b", 30, "1.2"), paymentStatus: "REFUNDED", status: "timedout" }, { ...lost("b", 80, "1.2", 9065), paymentStatus: "REFUNDED", status: "timedout" }, lost("a", 5, "1.18", 26911), lost("a", 400, "1.18"),
    { ...lost("a", 7, "1.18"), capGflopsPerSec: undefined },
  );
  // Newest first: a single turn, a channel still open, one without a known capacity and one from 6 hours ago say nothing.
  assert.deepEqual(all.map((x) => [x.agent, x.end]), [["a", "dropped"], ["b", "dropped"], ["idle", "dropped"], ["b", "dropped"], ["c", "paid"], ["a", "paid"], ["b", "refunded"]]);
  const served = servedAgents([all, ends(paid("b", 90, "0.9"))]);
  assert.deepEqual([...served].sort(), ["a", "b", "c"]);
  const like = endsLikeOurs(all, parseFlop("1.18"), served);
  assert.deepEqual(like.map((x) => [x.agent, x.end]), [["a", "dropped"], ["b", "dropped"], ["b", "dropped"], ["a", "paid"], ["b", "refunded"]], "not the wallet that never used one, not the 10 FLOP channel");
  assert.equal(turnedAway(like), "3/3");
  assert.deepEqual(endsLikeOurs(all, parseFlop("9"), served).map((x) => x.end), ["paid"]);
  assert.deepEqual(endsLikeOurs(all, parseFlop("1.6"), served), [], "1.18 to 1.2 FLOP is no payment like 1.6");
  assert.deepEqual([...servedAgents([[{ end: "paid", agent: null }]])], []);
});

test("typicalGn: how far sessions at about our payment got, the short ones included; expectedGn caps it at the plan", () => {
  const now = Date.parse("2026-12-23T14:46:00Z");
  const paid = (agent, ago, escrow, gn) => ({ paymentStatus: "PAID", status: "settled", escrow: String(parseFlop(escrow)), aggregateGn: String(gn), agent, openedAt: now - ago * 60e3, updatedAt: now - (ago - 3) * 60e3 });
  const doneOf = (...recentSessions) => summarizeFlopscan({ isActive: true, work: { recentSessions } }, now).done;
  // One slow miner's sessions at 1 to 1.25 FLOP that afternoon, among a 6 FLOP one, a wallet nobody served, one of yesterday and one still open.
  const slow = doneOf(
    paid("a", 9, "1", 1360000), paid("b", 24, "1.06", 5060000), paid("c", 26, "1", 1310000), paid("a", 31, "1", 3440000), paid("d", 47, "6", 19370000),
    paid("idle", 40, "1", 0), paid("a", 400, "1", 17000000), { ...paid("a", 2, "1", 0), paymentStatus: "LOCKED", status: "open" },
  );
  assert.deepEqual(slow.map((x) => x.gn), [1360000, 5060000, 1310000, 3440000, 0, 19370000], "newest first, six hours back, paid ones only");
  const served = new Set(["a", "b", "c", "d"]);
  assert.equal(typicalGn(slow, parseFlop("1.04"), served), (1360000 + 5060000 + 1310000 + 3440000) / 4);
  assert.equal(typicalGn(slow, parseFlop("6"), served), null, "one session says nothing");
  assert.equal(typicalGn([], parseFlop("1"), served), null);
  // The latest twelve.
  const many = doneOf(...Array.from({ length: 12 }, (_, i) => paid("a", 10 + i, "1.03", 17000000)), ...Array.from({ length: 5 }, (_, i) => paid("a", 60 + i, "1.03", 2000000)));
  assert.equal(typicalGn(many, parseFlop("1.03"), new Set()), 17000000);
  assert.equal(expectedGn(18959580n, 17000000), 18700000n);
  assert.equal(expectedGn(18000000n, 17000000), 18000000n);
  assert.equal(expectedGn(18959580n, 2792500), 3071750n);
  assert.equal(expectedGn(20000000n, null), 12000000n);
});

test("turnedAway: two of the miner's last three, or six of its operator's last ten", () => {
  const list = (text) => [...text].map((c) => ({ end: c === "x" ? "dropped" : c === "r" ? "refunded" : "paid" }));
  const says = (own, fleet = "") => turnedAway(list(own), list(fleet));
  assert.equal(says(""), null);
  assert.equal(says("x"), null, "one says nothing yet");
  assert.equal(says("xx"), "2/2");
  assert.equal(says("xpxpppp"), "2/3");
  assert.equal(says("pxpxxxx"), null, "served again since");
  assert.equal(says("rrr"), null, "refunds are for the record, not for this");
  assert.equal(says("", "xxxxxx"), "6/6");
  assert.equal(says("p", "xxxxxxpxpppxxx"), "7/10", "the fleet of 23 December at 11:30 UTC, two hours in");
  assert.equal(says("p", "xxxxpppxxp"), "6/10");
  assert.equal(says("p", "xxxxppppxp"), null);
  assert.equal(says("p", "pppppxxxxxxxxxx"), null, "served again since");
});

test("spreadLeaders: the miners as good as the first one in a random order, the others where they were", () => {
  const miner = (id, tier, roomy = 1, turns = 12) => ({ id, rank: { roomy, tier }, long: { turns } });
  const ids = (list) => list.map((c) => c.id).join(" ");
  const first = [..."abcdefgh"].map((id) => miner(id, 9));
  const others = [miner("i", 9, 1, 5), miner("j", 8), miner("k", 7), miner("l", 9, 0)];
  const list = [...first, ...others];
  const before = ids(list);
  // Always the last of those left: with random() near 1 nothing moves, with 0 the first one goes to the end.
  assert.equal(ids(spreadLeaders(list, { random: () => 0.999 })), before);
  assert.equal(ids(spreadLeaders(list, { random: () => 0 })), "b c d e f g h a i j k l");
  assert.equal(ids(list), before, "the list given is left as it was");
  // Every one of them comes first about as often.
  const rand = seeded(7);
  const times = {};
  for (let i = 0; i < 4000; i++) {
    const [top, ...rest] = spreadLeaders(list, { random: rand });
    times[top.id] = (times[top.id] ?? 0) + 1;
    assert.equal(ids(rest.slice(7)), "i j k l");
  }
  assert.deepEqual(Object.keys(times).sort(), [..."abcdefgh"]);
  assert.ok(Object.values(times).every((n) => n > 400 && n < 600), JSON.stringify(times));
});

test("spreadLeaders: with few as good as the first one the next step joins them, no further", () => {
  const miner = (id, tier, roomy = 1, turns = 12) => ({ id, rank: { roomy, tier }, long: { turns } });
  const ids = (list) => list.map((c) => c.id).join(" ");
  const list = [miner("a", 9), miner("b", 9), miner("c", 8), miner("d", 8, 1, 5), miner("e", 8), miner("f", 7), miner("g", 9, 0)];
  assert.equal(ids(spreadLeaders(list, { random: () => 0 })), "b c e a d f g");
  // Enough of them: only those.
  assert.equal(ids(spreadLeaders(list, { least: 2, random: () => 0 })), "b a c d e f g");
  // One miner, none, or a list without places (single-question sessions): as it is.
  const plain = [{ id: "x" }, { id: "y" }];
  assert.equal(spreadLeaders(plain, { random: () => 0 }), plain);
  assert.deepEqual(spreadLeaders([], { random: () => 0 }), []);
  assert.equal(ids(spreadLeaders([miner("a", 1)], { random: () => 0 })), "a");
});

// ---------- 0.1.29 ----------

test("minerAddressesIn: the addresses in what the user wrote, or the first word that is none", () => {
  assert.deepEqual(minerAddressesIn(A), { addresses: [A], bad: null });
  assert.deepEqual(minerAddressesIn(` ${A}, ${B};${A}\n`), { addresses: [A, B], bad: null });
  assert.deepEqual(minerAddressesIn(`${A} ${B}`), { addresses: [A, B], bad: null });
  assert.deepEqual(minerAddressesIn(`${A},oops,${B}`), { addresses: [], bad: "oops" });
  assert.deepEqual(minerAddressesIn(A.slice(0, 47)), { addresses: [], bad: A.slice(0, 47) });
  assert.deepEqual(minerAddressesIn(`${A}x`), { addresses: [], bad: `${A}x` });
  assert.deepEqual(minerAddressesIn(`0x${"11".repeat(32)}`).addresses, []);
  for (const nothing of ["", "  ", ",", undefined, null]) assert.deepEqual(minerAddressesIn(nothing), { addresses: [], bad: String(nothing ?? "") });
});

test("busyDirectoryRow: a large-model miner the directory calls busy, with work paid in the last six hours", () => {
  const large = /(?:14|27|30|32)b/i;
  const row = (more = {}) => ({ miner: A, endpoint: "https://m.example.org", model: "qwen/qwen3-14b", ready: false, statusReason: "max_concurrency", settled6h: 12, ...more });
  assert.equal(busyDirectoryRow(row(), large), true);
  for (const statusReason of ["slots_full", "temporarily_paused"]) assert.equal(busyDirectoryRow(row({ statusReason }), large), true, statusReason);
  assert.equal(busyDirectoryRow(row({ settled6h: "3" }), large), true);
  assert.equal(busyDirectoryRow(row({ model: "qwen/qwen3-32b-fp8" }), large), true);
  assert.equal(busyDirectoryRow(row({ ready: undefined }), large), true, "only a miner the directory calls ready is left to the other list");
  const not = [{ ready: true }, { settled6h: 0 }, { settled6h: undefined }, { settled6h: "none" }, { settled6h: -1 }, { settled6h: null }, { model: "qwen/qwen3-8b" }, { model: undefined },
    { statusReason: "timeout" }, { statusReason: "worker_not_ready" }, { statusReason: "float_paused" }, { statusReason: "ok" }, { statusReason: undefined }, { statusReason: "HTTP 502" }];
  for (const more of not) assert.equal(busyDirectoryRow(row(more), large), false, JSON.stringify(more));
  for (const junk of [null, undefined, "row", 7, []]) assert.equal(busyDirectoryRow(junk, large), false);
});

test("0.1.29: the new options are known, and their words are there in both languages", () => {
  assert.deepEqual(unknownOptions({ "skip-miner": "x", add: "x", remove: "x", "long-window": true }), []);
  assert.deepEqual(unknownOptions({ "skip-miners": "x", longwindow: true }), ["--skip-miners", "--longwindow"]);
  const tr = makeT("tr");
  const en = makeT("en");
  const keys = ["skipActive", "badMinerAddress", "skipEmpty", "skipHeader", "skipRow", "skipAdded", "skipAlready", "skipRemoved", "skipNotListed", "skipFile", "skipOneAtATime",
    "skipUnreadable", "badLongWindow", "longWindowNeedsTurns", "longWindowOn"];
  for (const key of keys) {
    assert.notEqual(tr(key), key, `tr ${key}`);
    assert.notEqual(en(key), key, `en ${key}`);
    assert.notEqual(tr(key), en(key), `${key} is said in each language`);
  }
  for (const t of [tr, en]) {
    const usage = t("usage", { version: "0.1.29" });
    assert.match(usage, /^  skip {5}\S/m);
    assert.match(usage, /^  --skip-miner <\w+> +miners, spend: /m);
    assert.match(usage, /^  --long-window +spend: /m);
    assert.match(usage, /skip --add </);
  }
  assert.equal(tr("skipActive", { count: 2, hit: 1 }), "İsteğinle atlanan miner: 2 adres (1 tanesi aday listesindeydi). Bunlara istek gönderilmez, ödeme yapılmaz.");
  assert.equal(en("longWindowOn", { blocks: 7200, hours: "3.0" }), "Long window on: a session's channel may stay open for up to 7200 blocks (about 3.0 hours). More turns fit; a session may pay more, still at most --max-per-session.");
});

test("modelGnPerToken: the network's G_n per token by the model's name; null for a model the table does not know", () => {
  const cases = [["qwen/qwen3-4b", 9n], ["qwen/qwen3-8b", 17n], ["qwen/qwen3-14b", 30n], ["qwen/qwen3-32b-fp8", 66n], ["Qwen/Qwen3-1.7B", 4n],
    ["qwen/qwen3-coder-30b", 7n], ["qwen/qwen3.8-27b", 52n], ["qwen/qwen4-35b-a3b-fp8", 7n], ["deepseek/deepseek-v4.1-flash-1017", 33n], ["QWEN/QWEN3-4B", 9n]];
  for (const [model, gn] of cases) assert.equal(modelGnPerToken(model), gn, model);
  for (const unknown of ["acme/mystery-9b", "qwen/qwen2.5-14b", "", undefined, null, "qwen/qwen3-17b"]) assert.equal(modelGnPerToken(unknown), null, String(unknown));
});
