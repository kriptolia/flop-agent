// End-to-end flows of kfa.mjs against a simulated chain, explorer, miners and SDK (no network).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, decodeAddress, blake2AsHex } from "@polkadot/util-crypto";
import { u8aToHex, hexToU8a } from "@polkadot/util";
import { deps, main, VERSION, inputTokensFor, minerFetch, fleetOf, evaluateMiners, tippedApi, outcomeWithoutHistory, minerKeyOf, pickable, priceOf, longTableTokens, signedEraOf } from "../kfa.mjs";
import { TESTNET_GENESIS, parseFlop, turnGnEstimate, attentionPerMillion } from "../lib.mjs";
import { TASKS, taskAt, taskOffset, taskSummary, estimateTokens } from "../tasks.mjs";

await cryptoWaitReady();
const original = { ...deps };
const PASSWORD = "test-password-123";
const agent = new Keyring({ type: "ed25519", ss58Format: 42 }).addFromUri("//KfaTestAgent");
const third = new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri("//KfaThirdMiner").address;

const GOOD = { address: "5FNcP6DJeVoxipbzDsv77sHPQQnB93JcRK4yWnA4857pnJhU", endpoint: "https://miner08.95-216-35-23.sslip.io" };
const SECOND = { address: "5CLZPDADxCbkvpVnYRb4yCQ5KX7VbzCeqnGZyHwruzB4YTjF", endpoint: "https://miner02.95-216-35-23.sslip.io" };
const DEAD = { address: "5FkEZn3AVi7GMmD9qXqofzhWcjKHhbm2HBqHL3mZBKAbyu5M", endpoint: "https://edge-15.f.tensormesh.app" };
const WRONG = { address: "5Gn8Qn3BtPfBBjhzB4cCc1VqiRbjSi1Tt2Kc7bFaJKsWeEBe", endpoint: "https://miner.oblikhan.dev" };
const THIRD = { address: third, endpoint: "https://third.example.org" };
const FLAKY = { address: "5C7nvF6TaV6gppn4h3qWrhSUH6HitQotZvNVU7dX3e4FoPHk", endpoint: "https://pc1-flop.a8journey.com" };
const PRICEY = { address: "5CcjwftVMgWxdJV8Bfv5jPpVcuXyLFUgvAxibPnpDDxVjUbx", endpoint: "https://pc2-flop.a8journey.com" };
const OPEN_FEE = parseFlop("0.0084");

function world({ github = null, sessions = [], faucet = [], flopscanDown = false, long = {} } = {}) {
  const clock = { ms: Date.parse("2026-11-30T15:00:00Z") };
  const chain = { block: 461000n, lag: 0n, lagUntil: null, settleAt: null, channels: new Map(), events: new Map(), balance: parseFlop("2") };
  const net = { flopscanDown, extra: new Map(), asked: [], probes: [] };
  const calls = [];
  const bare = (address) => u8aToHex(decodeAddress(address)).slice(2);
  const paid = (minutesAgo, escrow = "50000000000000000") => ({ paymentStatus: "PAID", status: "settled", escrow, openedAt: clock.ms - (minutesAgo + 3) * 60e3, updatedAt: clock.ms - minutesAgo * 60e3, agent: `agent${minutesAgo}` });
  const refunded = (minutesAgo) => ({ paymentStatus: "REFUNDED", status: "timedout", escrow: "50000000000000000", openedAt: clock.ms - (minutesAgo + 24) * 60e3, updatedAt: clock.ms - minutesAgo * 60e3 });
  const record = (paidCount, inFlight, refundedCount = 0, escrow = undefined) => ({
    isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: "active" }, workerBuild: { version: "0.1.544" },
    work: {
      settled: 10, inFlight,
      recentSessions: [...Array.from({ length: paidCount }, (_, i) => paid(5 + i * 10, escrow)), ...Array.from({ length: refundedCount }, (_, i) => refunded(8 + i * 10))],
    },
  });
  const flopscan = new Map([
    [GOOD.address, () => record(3, 1)],
    [SECOND.address, () => record(5, 8)],
    [DEAD.address, () => record(0, 0)],
    [WRONG.address, () => record(4, 1)],
    [THIRD.address, () => record(2, 2)],
    [FLAKY.address, () => record(2, 0, 3)],
    [PRICEY.address, () => record(3, 0, 0, "900000000000000000")],
  ]);
  const proofs = new Map([
    [GOOD.endpoint, () => ({ account: GOOD.address })],
    [SECOND.endpoint, () => ({ account: SECOND.address })],
    [WRONG.endpoint, () => ({ account: GOOD.address })],
    [THIRD.endpoint, () => ({ account: THIRD.address })],
    [FLAKY.endpoint, () => ({ account: FLAKY.address })],
    [PRICEY.endpoint, () => ({ account: PRICEY.address })],
    [DEAD.endpoint, () => ({ account: DEAD.address })],
  ]);
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const visible = (x) => (x.visibleAt ?? 0) <= clock.ms; // FLOPScan can show a settlement a little later
  const fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://testnet.flopscan.io/api/compute-channels/")) {
      if (net.flopscanDown) return json({ error: "Era-T reader unavailable" }, 503);
      const id = u.split("/").pop();
      for (const list of net.extra.values()) {
        const hit = list.find((x) => x.channelId === id && visible(x));
        if (hit) return json(hit);
      }
      return json({ error: "Era-T reader unavailable" }, 503);
    }
    if (u.startsWith("https://testnet.flopscan.io/api/miners/")) {
      if (net.flopscanDown) return json({ error: "Era-T reader unavailable" }, 503);
      const address = u.split("/").pop();
      const make = flopscan.get(address);
      if (make === undefined) return json({ error: "not found" }, 404);
      const rec = make();
      rec.work.recentSessions.push(...(net.extra.get(address) ?? []).filter(visible));
      return json(rec);
    }
    if (u === "https://gateway.testnet.flop.network/v1/models") {
      // net.catalog: another catalog for this world (an object, or a function that answers or throws).
      if (net.catalog !== undefined) return typeof net.catalog === "function" ? net.catalog() : json(net.catalog);
      return json({ data: [{ id: "qwen/qwen3-8b", "x-flop": { price_sources: [{ miner_address: GOOD.address, flop_per_gn: "0.00000002", gn_per_completion_token: "30", gn_per_prompt_token: "30" }] } }] });
    }
    if (u.startsWith("https://api.github.com/")) {
      net.asked.push(u);
      if (github === null) throw new TypeError("fetch failed");
      return json(u.includes("/comments") ? net.comments?.(u) ?? [] : { body: github });
    }
    if (u.startsWith("https://hayesfloptribe.com/")) {
      net.asked.push(u);
      if (net.directory === undefined) throw new TypeError("fetch failed");
      const { pathname, searchParams: q } = new URL(u);
      // The directory's full list, with the miners it does not call ready: net.directoryAll (rows, or a function that
      // answers); a directory without it fails that one request.
      if (pathname === "/api/miners") {
        assert.equal(q.get("all"), "1");
        if (net.directoryAll === undefined) throw new TypeError("fetch failed");
        return typeof net.directoryAll === "function" ? net.directoryAll() : json({ data: net.directoryAll, miners: net.directoryAll });
      }
      assert.equal(pathname, "/api/miner-endpoints");
      return json({ ok: true, data: net.directory.slice(Number(q.get("offset")), Number(q.get("offset")) + Number(q.get("limit"))) });
    }
    if (u.endsWith("/session/info-proof")) {
      assert.equal(init.method, "POST");
      assert.match(JSON.parse(init.body).challenge, /^[0-9a-f]{64}$/);
      net.probes.push(u.replace("/session/info-proof", ""));
      const make = proofs.get(u.replace("/session/info-proof", ""));
      if (make === undefined) throw new TypeError("fetch failed");
      const p = make();
      return json({
        genesis_hash: TESTNET_GENESIS.slice(2), account_id: bare(p.account), enclave_key: "00".repeat(32), ready: true,
        model_identity: {
          requested_slug: p.model ?? "qwen/qwen3-8b", registry_model: "Qwen/Qwen3-8B", registry_version: "1", model_hash: "11".repeat(32), precision: 2,
          decode_policy_hash: "22".repeat(32), measured_root: "33".repeat(32), backend_model_name: "qwen3-8b",
        },
        image: { version: "0.1.544", revision: "e574b0f" }, signature: "00".repeat(64),
      });
    }
    const session = /^https:\/\/[^/]+\/session\/(info|turn)$/.exec(u);
    if (session) {
      // longState.answer(path): what the miner's worker says instead of its usual answer; an Error is a lost connection.
      const answer = longState.answer?.(session[1]);
      if (answer instanceof Error) throw answer;
      if (answer) return json(answer[1], answer[0]);
      if (session[1] === "turn" || new Headers(init.headers).has("x-flop-signature")) return json({});
      return new Response('{"error":"unauthorized"}', { status: 401, headers: { "x-flop-session-challenge": "ab".repeat(32) } });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  const wrap = (c) => ({ state: { type: c.state, asSettling: { challengeEnd: c.challengeEnd } }, openedAt: c.openedAt, sla: { maxDuration: c.maxDuration } });
  const api = {
    consts: {
      computeChannel: { maxUnconsentedSessionBlocks: 1000, unconsentedReservationTariff: 100, basePerTurn: 1000 },
      babe: { expectedBlockTime: 1000 },
    },
    query: { system: { account: async () => ({ data: { free: chain.balance, frozen: 0n } }) } },
    rpc: {
      chain: {
        getFinalizedHead: async () => "0xhead",
        getHeader: async (hash) => ({ number: hash === undefined ? chain.block + chain.lag : chain.block }),
        getBlockHash: async (n) => `0xblock${n}`,
        // A block of an hour ago on a node without history: decoded it cannot be read, its body is still there
        // (chain.rawBlock(n) says what is in it; chain.rawAsked keeps what was asked for).
        getBlock: Object.assign(async (hash) => { throw new Error(`4003: Client error: Api called for an unknown Block: State already discarded for ${hash}`); }, {
          raw: async (hash) => {
            chain.rawAsked = [...(chain.rawAsked ?? []), hash];
            const n = Number(String(hash).replace("0xblock", ""));
            return chain.rawBlock?.(n) ?? { block: { header: { number: `0x${n.toString(16)}` }, extrinsics: [] } };
          },
        }),
      },
    },
    at: async (hash) => ({
      query: {
        computeChannel: {
          channels: async (id) => {
            const c = chain.channels.get(id);
            return c ? { isNone: false, unwrap: () => wrap(c) } : { isNone: true };
          },
        },
        system: { events: async () => chain.events.get(hash) ?? [], account: async () => ({ nonce: chain.nonce ?? 0, data: { free: chain.balance, frozen: 0n } }) },
      },
    }),
    disconnect: async () => {},
  };
  const capacities = new Map([[SECOND.address, { block: chain.block, cap: 10n ** 13n, reserved: 0n, rate: 10n ** 12n, free: 10n ** 13n, fits: true }]]);
  class ChainClient {
    async timeout(id) {
      const hex = u8aToHex(id);
      const c = chain.channels.get(hex);
      if (net.refundError) {
        calls.push(["timeout?", hex]);
        throw net.refundError;
      }
      assert.ok(c && c.state === "Open" && chain.block > c.openedAt + c.maxDuration, "timeout only after the end block");
      chain.channels.delete(hex);
      chain.balance += c.escrow;
      calls.push(["timeout", hex]);
      return { channelId: id, refunded: c.escrow, txHash: "0xrefund" };
    }
    async expireForceOpen(id) {
      const hex = u8aToHex(id);
      const c = chain.channels.get(hex);
      assert.ok(c && c.state === "PendingAck" && chain.block > c.ackDeadline, "expire only after the ack deadline");
      chain.channels.delete(hex);
      chain.balance += c.escrow;
      calls.push(["expireForceOpen", hex]);
      return { channelId: id, refunded: c.escrow, failedAcks: 0, txHash: "0xexpire" };
    }
    async finalize(id) {
      const hex = u8aToHex(id);
      const c = chain.channels.get(hex);
      assert.ok(c && c.state === "Settling" && chain.block >= c.challengeEnd, "finalize only after the challenge window");
      chain.channels.delete(hex);
      calls.push(["finalize", hex]);
      return { channelId: id, minerPaid: (c.escrow * 85n) / 100n, burned: 0n, aggregateGn: 2000n, cooperative: false, txHash: "0xfinal" };
    }
  }
  const open = async (o, state = "Open") => {
    if (o.beforeOpen) await o.beforeOpen(); // like the SDK: before anything is persisted or submitted
    const channelId = u8aToHex(randomBytes(32));
    await o.onPrepared({ version: 1, channelId, sessionSeed: "0xsecretseed", escrow: o.maxFlop.toString(), miner: o.miner, model: o.model });
    chain.balance -= o.maxFlop + OPEN_FEE;
    chain.channels.set(channelId, { state, openedAt: chain.block, maxDuration: 1035n, escrow: o.maxFlop, ackDeadline: chain.block + 120n });
    return channelId;
  };
  const behaviours = {
    success: async (o) => {
      const channelId = await open(o);
      chain.channels.delete(channelId);
      const minerPaid = (o.maxFlop * 85n) / 100n;
      return {
        reply: "<think>\nkısa düşünce\n</think>\n\nBlokzincir, kayıtları bloklar halinde tutan ortak bir defterdir.", receipts: [], miner: o.miner,
        channelId: hexToU8a(channelId), settlement: { channelId: hexToU8a(channelId), minerPaid, burned: 0n, aggregateGn: 2315n, cooperative: true, txHash: "0xsettle" },
        settleTx: "0xsettle",
      };
    },
    stuck: async (o) => {
      const channelId = await open(o);
      throw Object.assign(new Error("direct session failed; on-chain recovery failed"), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "session", code: "RPC_DISCONNECTED" }, recovery: { stage: "inspect_finalized", code: "UNCLASSIFIED", outcome: "unknown" } },
      });
    },
    refundedBySdk: async (o) => {
      const channelId = await open(o);
      chain.channels.delete(channelId);
      chain.balance += o.maxFlop;
      throw Object.assign(new Error("miner acknowledgement timed out"), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "acknowledgement", code: "ACK_TIMEOUT" }, recovery: { stage: "expire_force_open", code: "FORCE_OPEN_EXPIRED", outcome: "confirmed" } },
      });
    },
    openUnknown: async (o) => {
      const channelId = await open(o, "PendingAck");
      chain.events.set(`0xblock${chain.block}`, [{ event: { section: "computeChannel", method: "ForceOpenRequested", data: { channelId: { toHex: () => channelId }, ackDeadline: chain.block + 120n } } }]);
      throw Object.assign(new Error(`open submission outcome unknown; retain the original intent and reconcile before retrying`), { channelId: hexToU8a(channelId) });
    },
    refused402: async (o) => {
      const channelId = await open(o);
      chain.channels.delete(channelId);
      chain.balance += o.maxFlop;
      throw Object.assign(new Error(`${o.endpoint}/session/open → 402 {"error":"this miner serves sessions with an escrow of at least 0.9 FLOP per turn (0.9 FLOP for 1 turn(s)); this channel holds 0.05 FLOP. A session below the minimum is not served"}`), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "session", code: "HTTP_402" }, recovery: { stage: "timeout", code: "TIMED_OUT_REFUNDED", outcome: "confirmed" } },
      });
    },
    reconLanded: async (o) => {
      const channelId = await open(o);
      chain.settleAt = { ms: clock.ms + 90e3, id: channelId, miner: o.miner, escrow: o.maxFlop, gn: 623229n };
      throw Object.assign(new Error(`cooperative settlement outcome unknown; inspect finalized history before recovery (channel ${channelId})`), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "settlement", code: "RECONCILIATION_UNKNOWN" }, recovery: { stage: "cooperative_settlement", code: "RECONCILIATION_UNKNOWN", outcome: "unknown" } },
      });
    },
    reconLate: async (o) => {
      const channelId = await open(o);
      chain.settleAt = { ms: clock.ms + 90e3, id: channelId, miner: o.miner, escrow: o.maxFlop, indexDelayMs: 60e3 };
      throw Object.assign(new Error(`cooperative settlement outcome unknown; inspect finalized history before recovery (channel ${channelId})`), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "settlement", code: "RECONCILIATION_UNKNOWN" }, recovery: { stage: "cooperative_settlement", code: "RECONCILIATION_UNKNOWN", outcome: "unknown" } },
      });
    },
    reconUnseen: async (o) => {
      const channelId = await open(o);
      chain.settleAt = { ms: clock.ms + 90e3, id: channelId, miner: o.miner, escrow: o.maxFlop, indexDelayMs: 3600e3 };
      throw Object.assign(new Error(`cooperative settlement outcome unknown; inspect finalized history before recovery (channel ${channelId})`), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "settlement", code: "RECONCILIATION_UNKNOWN" }, recovery: { stage: "cooperative_settlement", code: "RECONCILIATION_UNKNOWN", outcome: "unknown" } },
      });
    },
    reconNever: async (o) => {
      const channelId = await open(o);
      throw Object.assign(new Error(`cooperative settlement outcome unknown; inspect finalized history before recovery (channel ${channelId})`), {
        channelId: hexToU8a(channelId),
        diagnostics: { version: 1, failure: { stage: "settlement", code: "RECONCILIATION_UNKNOWN" }, recovery: { stage: "cooperative_settlement", code: "RECONCILIATION_UNKNOWN", outcome: "unknown" } },
      });
    },
    beforeOpen: async () => {
      throw new Error("named miner has no active calibration at the finalized head and cannot acknowledge a force-open; nothing was submitted");
    },
    feeCap: async () => {
      throw Object.assign(new Error("direct session open refused: chain fee multiplier 62.3x exceeds ceiling 50x"), {
        code: "FEE_MULTIPLIER_EXCEEDED", multiplierRaw: 623n * 10n ** 17n, maxMultiplierRaw: 50n * 10n ** 18n,
      });
    },
  };
  // Multi-turn sessions: the SDK's LongSession, its spend journal and runtime, as far as kfa uses them.
  const longState = { cfg: null, turns: [], served: [], closed: null, debited: 0n, opened: [], sessions: [], closes: [], states: [], ...long };
  class MinerTurnRejectedError extends Error {
    constructor(status, reason, kind) {
      super(`miner rejected the turn before serving it (HTTP ${status}): ${reason}`);
      Object.assign(this, { status, reason, kind });
    }
  }
  class FileSpendJournal {
    constructor(dir, genesis, owner, options) {
      assert.equal(genesis, TESTNET_GENESIS);
      assert.equal(owner, agent.address);
      assert.ok(options.payersRoot.startsWith(process.env.KFA_HOME), "the payer lock lives under KFA_HOME");
      assert.ok(dir.startsWith(process.env.KFA_HOME));
      // `longState.saved`: channels an earlier run left in the SDK's journal file.
      // `entries`: the journaled spends ({ kind: "open", channel, status }), as the SDK keeps them.
      Object.assign(this, { genesis, owner, records: new Map((longState.saved ?? []).map((r) => [r.channel, structuredClone(r)])), entries: (longState.savedEntries ?? []).map((e) => ({ ...e })), locked: false });
      this.path = join(dir, "spend-test.json");
      longState.journal = this;
    }
    async acquire() {
      assert.ok(longState.lockedBy === undefined || longState.lockedBy === this, "spend journal is locked by another one");
      longState.lockedBy = this;
    }
    async release() { if (longState.lockedBy === this) longState.lockedBy = undefined; }
    held() { assert.equal(longState.lockedBy, this, "spend journal is not locked by this process"); }
    async clearTerminal() {
      this.held();
      for (const [channel, record] of this.records) if (record.state === "closed") this.records.delete(channel);
    }
    budgetDebit() { this.held(); return longState.debited; }
    async putChannel(record) {
      this.held();
      this.records.set(record.channel, structuredClone(record));
      longState.states.push([record.channel, record.state]);
    }
    async resolve(txHash, outcome, reason) {
      this.held();
      const entry = this.entries.find((e) => e.txHash === txHash);
      assert.ok(entry, "the transaction is journaled");
      assert.ok(entry.status === "pending" || entry.status === "ambiguous", `already ${entry.status}`);
      Object.assign(entry, { status: outcome, ...(reason === undefined ? {} : { reason }) });
    }
    // longState.noOpenEntries: a journal that does not say how an open ended.
    state() { this.held(); return { entries: longState.noOpenEntries ? [] : this.entries.map((e) => ({ ...e })), channels: [...this.records.values()] }; }
  }
  // The miner's live cap may change while a session runs: longState.capOf(block, channel) says what the chain shows.
  const capNow = (c) => (longState.capOf ? longState.capOf(chain.block, c) : c.currentCap);
  const allowOf = (c) => {
    const cap = capNow(c);
    return cap === null ? 0n : c.snapshotCap < cap ? c.snapshotCap : cap;
  };
  class LongSession {
    static async open(cfg) {
      assert.equal(cfg.topUpPlanck, "required");
      assert.equal(typeof cfg.worstCaseTurnGn, "function");
      assert.ok(cfg.enclaveKey instanceof Uint8Array && cfg.enclaveKey.length === 32);
      assert.equal(cfg.modelIdentity.requestedSlug, "qwen/qwen3-8b");
      assert.equal(cfg.modelIdentity.measuredRoot.length, 32);
      const least = cfg.minChannelPlanck;
      assert.ok(least > 0n && least <= cfg.maxChannelPlanck);
      assert.equal(cfg.budgetPlanck, longState.debited + (least * 3n / 2n < cfg.maxChannelPlanck ? least * 3n / 2n : cfg.maxChannelPlanck), "one channel's budget, and a top-up of half as much");
      assert.equal(typeof cfg.beforeSpend, "function");
      assert.ok(cfg.windowSeconds <= cfg.maxLockSeconds);
      assert.equal(cfg.turnTimeoutSeconds, 300);
      longState.cfg = cfg;
      if (longState.stopAtOpen === longState.sessions.length) process.emit("SIGINT");
      const refused = typeof longState.openError === "function" ? longState.openError(cfg) : longState.openError;
      if (refused) throw refused;
      await cfg.journal.acquire();
      const session = new LongSession(cfg);
      try {
        await session.reconcile();
      } catch (error) {
        // Like the SDK: a reconcile that fails gives the journal back, and there is no session.
        longState.sessions.pop();
        await cfg.journal.release();
        throw error;
      }
      return session;
    }
    constructor(cfg) {
      Object.assign(this, { cfg, verified: 0, agg: 0n, channel: null, failed: false, rejected: false, nth: longState.sessions.length });
      longState.sessions.push(this);
    }
    /** Like the SDK's reconcile(): every channel in the journal that is open on chain and not this session's is left behind. */
    async reconcile() {
      await reconcileSpends(this.cfg.journal, this.cfg.runtime);
      for (const record of this.cfg.journal.state().channels) {
        if (record.state === "closed" || record.channel === this.channel) continue;
        if (chain.channels.has(record.channel) && record.state !== "orphaned") {
          await this.cfg.journal.putChannel({ ...record, state: "orphaned", note: "not live in this process" });
        }
      }
    }
    remainingBudget() { return this.cfg.budgetPlanck - longState.debited; }
    assertOpeningBudget(escrow) {
      if (escrow > this.remainingBudget()) throw Object.assign(new Error(`opening escrow ${escrow} would pass the lifetime budget`), { code: "CHANNEL_BUDGET_EXCEEDED" });
    }
    /** Like the SDK's servable(): the live channel if it can settle the turn, else another one from the same miner. */
    async servable(worst) {
      const cfg = this.cfg;
      if (this.channel !== null && this.retired !== true) {
        const c = chain.channels.get(this.channel);
        // longState.sdkAllow: what the SDK reads a moment after kfa did.
        const allow = longState.sdkAllow?.[this.verified] ?? allowOf(c);
        if (this.agg + worst <= allow * c.maxDuration) return;
        const rate = capacities.get(cfg.miner).rate;
        if (rate * BigInt(cfg.windowSeconds) < worst) throw Object.assign(new Error("miner reserves too little per channel"), { code: "CALIBRATED_ALLOWANCE_TOO_SMALL" });
        if (cfg.minChannelPlanck !== undefined) this.assertOpeningBudget(cfg.minChannelPlanck);
        this.retired = true;
      }
      if (this.channel !== null) {
        const record = cfg.journal.state().channels.find((x) => x.channel === this.channel);
        await cfg.journal.putChannel({ ...record, state: "orphaned", note: "calibrated allowance cannot cover the verified work; left for timeout refund" });
        this.gone = this.channel;
        this.channel = null;
        this.retired = false;
        this.agg = 0n;
      }
      await this.buy();
    }
    /** Like the SDK's buy(): a bare open at the miner's reservation rate for the whole window, journaled before it is broadcast. */
    async buy() {
      const cfg = this.cfg;
      const capacity = capacities.get(cfg.miner);
      const window = BigInt(cfg.windowSeconds);
      const floor = capacity.rate * window * BigInt(api.consts.computeChannel.unconsentedReservationTariff);
      const escrow = cfg.minChannelPlanck !== undefined && cfg.minChannelPlanck > floor ? cfg.minChannelPlanck : floor;
      assert.ok(escrow <= cfg.maxChannelPlanck, "the escrow fits the cap");
      this.assertOpeningBudget(escrow);
      // Like the SDK's assertSpendable(): no new spend while an earlier one is unresolved.
      if (cfg.journal.state().entries.some(unresolved)) throw Object.assign(new Error("an earlier spend is not final"), { code: "SPENDING_FROZEN" });
      await cfg.beforeSpend?.("open");
      const channel = u8aToHex(randomBytes(32));
      longState.opened.push({ miner: cfg.miner, channel });
      // Like the SDK's prepare(): the open is built from the submitter's api and signed with { nonce, blockHash, era }.
      // What it was signed with shows the tip (longState.signed); a world whose api builds no signable call has none.
      let tip = 0n;
      const built = cfg.submitter.api?.tx?.computeChannel?.openChannel?.(cfg.miner);
      if (typeof built?.signAsync === "function") {
        await built.signAsync(cfg.submitter.signer, { nonce: "7", blockHash: "0xhead", era: "mortal" });
        longState.signed = [...(longState.signed ?? []), built.signedWith];
        tip = built.signedWith.tip ?? 0n;
      }
      const openFee = OPEN_FEE + tip;
      const record = { channel, miner: cfg.miner, sessionSeed: "0xsecretseed", state: "opening", escrow: escrow.toString(), maxTurns: cfg.maxTurns, turns: 0 };
      await cfg.journal.putChannel(record);
      // longState.lateOpen(cfg): the open goes the SDK's real way, through the submitter's prepare() and send(), and the
      // SDK's watch of it ends before the chain says how it went (the stand-in submitter's prepare(), further down).
      const lateOpen = typeof longState.lateOpen === "function" ? longState.lateOpen(cfg) : null;
      if (lateOpen) {
        const prepared = await cfg.submitter.prepare("computeChannel", "openChannel", [cfg.miner, {
          ...lateOpen, events: [{ section: "computeChannel", method: "ChannelOpened", data: { channelId: channel, escrow: escrow.toString() } }],
        }]);
        // Like the SDK's JournaledSubmitter: journaled with the hash and the era prepare() gave, before it is broadcast.
        const entry = {
          kind: "open", channel, status: "pending", txHash: prepared.txHash, signer: prepared.signer, accountNonce: prepared.accountNonce.toString(),
          eraBirth: prepared.eraBirth.toString(), eraPeriod: prepared.eraPeriod.toString(), amount: escrow.toString(),
        };
        cfg.journal.entries.push(entry);
        try {
          const result = await prepared.send();
          assert.equal(result.txHash, prepared.txHash);
          assert.match(result.blockHash, /^0xblock\d+$/);
          assert.deepEqual(result.events.map((e) => `${e.section}.${e.method}`), ["computeChannel.ChannelOpened"]);
          assert.equal(result.events[0].data.channelId, channel);
          entry.status = "succeeded";
        } catch (error) {
          // Only a finalized failure is an outcome (its fee is paid, no channel exists); anything else may still land.
          const final = error?.code === "TRANSACTION_FINALIZED_FAILED";
          entry.status = final ? "failed" : "ambiguous";
          if (final) {
            chain.balance -= openFee;
            this.neverOpened = { ...record, state: "closed", note: "never opened" };
          }
          throw error;
        }
      }
      const failedOpen = typeof longState.openTxFails === "function" ? longState.openTxFails(cfg) : null;
      const refusedOpen = typeof longState.openRefused === "function" ? longState.openRefused(cfg) : null;
      // Sent, never included before its era ended, and the SDK's reconcile already says so ("dead").
      const deadOpen = typeof longState.openDead === "function" ? longState.openDead(cfg) : null;
      // longState.journalTx: journaled as the SDK does it, with the transaction's hash, nonce and era.
      const spend = { kind: "open", channel, status: "pending", ...(longState.journalTx ? { txHash: u8aToHex(randomBytes(32)), signer: agent.address, accountNonce: String(chain.nonce ?? 0), eraBirth: String(chain.block), eraPeriod: "64" } : {}) };
      if (lateOpen === null && (refusedOpen === null || failedOpen)) cfg.journal.entries.push(spend);
      if (failedOpen || refusedOpen || deadOpen) {
        // Included with a dispatch error: the fee is paid, no channel exists; reconcile() closes the record.
        // Refused by the submitter before signing: nothing was broadcast, so not even a fee.
        // Dead: nothing was paid either.
        if (failedOpen) chain.balance -= openFee;
        spend.status = failedOpen ? (longState.openStatus ?? "failed") : "dead";
        this.neverOpened = { ...record, state: "closed", note: "never opened" };
        throw failedOpen ?? refusedOpen ?? deadOpen;
      }
      // Sent and never included, but nobody can tell yet when the session gives up: the journal still says "opening",
      // the chain shows no channel, and nothing left the wallet.
      const lostOpen = typeof longState.openLost === "function" ? longState.openLost(cfg) : null;
      if (lostOpen) {
        if (spend.txHash) spend.status = "ambiguous"; // sent, outcome unknown: the SDK keeps the send error
        throw lostOpen;
      }
      if (spend.txHash) spend.status = "succeeded";
      longState.debited += escrow;
      const unconfirmed = typeof longState.openUnconfirmed === "function" ? longState.openUnconfirmed(cfg) : null;
      if (unconfirmed) {
        // Sent and included, but its finality was not seen in time: the channel is open on chain, the session never
        // went live, and the journal still says "opening".
        chain.balance -= escrow + openFee;
        chain.channels.set(channel, { state: "Open", openedAt: chain.block, maxDuration: window, escrow, snapshotCap: capacity.rate, currentCap: capacity.cap, authoredOpenedAt: chain.block });
        throw unconfirmed;
      }
      chain.balance -= escrow + openFee;
      chain.channels.set(channel, { state: "Open", openedAt: chain.block, maxDuration: window, escrow, snapshotCap: capacity.rate, currentCap: capacity.cap, authoredOpenedAt: chain.block });
      await cfg.journal.putChannel({ ...record, state: "open", endBlock: (chain.block + window).toString() });
      this.channel = channel;
      this.openedMs = clock.ms;
      this.escrow = escrow;
      if (longState.connectError) {
        // Like the SDK's buy(): the channel is orphaned and never becomes live, so close() leaves it alone.
        this.unusable = true;
        await cfg.journal.putChannel({ ...record, state: "orphaned", note: `unusable after open: ${longState.connectError.message}` });
        throw longState.connectError;
      }
    }
    async turn(env, { requestId }) {
      const cfg = this.cfg;
      assert.equal(env.model, "qwen/qwen3-8b");
      assert.match(requestId, /-\d+$/);
      const worst = cfg.worstCaseTurnGn(env);
      await this.servable(worst);
      const c = chain.channels.get(this.channel);
      // kfa sends a turn only once the channel could settle all the work before it.
      if (this.verified > 0) assert.ok(this.agg <= allowOf(c) * (chain.block - c.authoredOpenedAt + 1n), `turn ${this.verified} paced`);
      longState.turns.push({ env, worst, block: chain.block, before: this.agg, elapsed: chain.block - c.authoredOpenedAt, allow: allowOf(c), miner: cfg.miner, at: clock.ms });
      if (longState.stopAt === this.verified && (longState.stopNth ?? this.nth) === this.nth) process.emit("SIGINT");
      if (longState.rejectAt === this.verified && this.rejected === false) {
        this.rejected = true;
        if (longState.rejectedMidStream) this.retired = true; // frames were already seen: the SDK does not use the channel again
        throw new MinerTurnRejectedError(400, "prompt longer than the model's context");
      }
      if (longState.failAt === this.verified || longState.failNth?.[this.nth] === this.verified) {
        this.failed = true;
        throw new Error("miner stream ended before the terminal receipt");
      }
      // Like the SDK's transport: a 400 or 413 keeps the channel, any other failure gives it up.
      const res = await cfg.runtime.fetchImpl(`${cfg.endpoint}/session/turn`, { method: "POST", body: "{}" });
      if (res.status === 400 || res.status === 413) {
        const { error, kind } = await res.json();
        throw new MinerTurnRejectedError(res.status, error, kind);
      }
      if (res.ok === false) {
        this.failed = true;
        throw new Error(`${cfg.endpoint}/session/turn → ${res.status} ${await res.text()}`);
      }
      longState.served.push(env);
      const warm = env.max_tokens <= 64;
      const gn = warm ? 3000n : longState.gnEach ?? (worst * 9n) / 10n;
      this.verified++;
      this.agg += gn;
      const text = longState.replies?.[this.verified - 1] ?? (warm ? "hazırım" : "<think>\n\n</think>\n\nAylık ortalama 12,4 °C; en yağışlı ay Mart.");
      const bytes = JSON.stringify(env).length;
      // How long the miner held the turn: longState.busyMs[turn index] (its signed receive and done times).
      const busyMs = (typeof longState.busyMs === "function" ? longState.busyMs(this.nth) : longState.busyMs?.[this.verified - 1]) ?? 20000;
      if (longState.sideBySide) await deps.sleep(busyMs); // the others go on meanwhile
      else clock.ms += busyMs;
      const timing = { minerRecvMs: BigInt(clock.ms - busyMs), minerDoneMs: BigInt(clock.ms) };
      return { requestId, channelId: this.channel, replayed: false, receipt: { gN: gn, output: new TextEncoder().encode(text), promptTokens: BigInt(Math.floor(bytes * 0.95)), completionTokens: 400n, ...timing } };
    }
    async close() {
      try {
        return await this.closeNow();
      } finally {
        await this.cfg.journal.release();
      }
    }
    async closeNow() {
      this.closedMs = clock.ms;
      if (this.neverOpened) await this.cfg.journal.putChannel(this.neverOpened);
      if (this.channel !== null) {
        const c = chain.channels.get(this.channel);
        const record = this.cfg.journal.state().channels.find((x) => x.channel === this.channel);
        if (this.unusable) {
          // reconcile(): an Open channel that is not live stays orphaned
        } else if (this.failed || this.retired || longState.closeOrphan || allowOf(c) === 0n || longState.answer?.("info")) {
          await this.cfg.journal.putChannel({ ...record, state: "orphaned", note: "turn failed; left for timeout refund or the miner's force settlement" });
        } else {
          assert.ok(this.agg <= allowOf(c) * (chain.block - c.authoredOpenedAt), "settleable when closed");
          chain.channels.delete(this.channel);
          longState.closes.push({ miner: this.cfg.miner, at: clock.ms, agg: this.agg });
          longState.closed = { agg: this.agg, escrow: c.escrow, turns: this.verified, elapsed: chain.block - c.authoredOpenedAt, left: c.openedAt + c.maxDuration - chain.block };
          await this.cfg.journal.putChannel({ ...record, state: "closed", turns: this.verified });
        }
      }
      this.channel = null;
      // The SDK reads the chain again after a close: here the first one's takes long.
      if (longState.slowReadMs !== undefined && longState.closes.length === 1) await deps.sleep(longState.slowReadMs);
      await this.reconcile();
      return { debited: 0n, unresolved: [], channels: this.cfg.journal.state().channels };
    }
  }
  // The SDK's unresolved spends (those journaled with their transaction) and how its reconcile settles them.
  const unresolved = (e) => typeof e.txHash === "string" && (e.status === "pending" || e.status === "ambiguous");
  const reconcileSpends = async (journal, reader) => {
    for (const entry of journal.state().entries.filter(unresolved)) {
      const outcome = await reader.txOutcome(entry);
      if (outcome !== "unknown") await journal.resolve(entry.txHash, outcome, "finalized evidence");
    }
  };
  const reconcileSpendJournal = async (journal, reader) => {
    longState.reconciles = (longState.reconciles ?? 0) + 1;
    await reconcileSpends(journal, reader);
  };
  const createLongSessionRuntime = async (cfg) => {
    assert.equal(cfg.turnTimeoutSeconds, 300);
    assert.match(cfg.endpoint, /^https:\/\//);
    longState.fetchImpl = cfg.fetchImpl;
    return {
      fetchImpl: cfg.fetchImpl,
      // longState.noFinalized: the node does not give its finalized block.
      finalizedBlock: async () => {
        if (longState.noFinalized) throw new Error("finalized head is not available");
        return chain.block;
      },
      channel: async (id) => {
        const c = chain.channels.get(u8aToHex(id));
        return { block: chain.block, channel: c ? { ...c, currentCap: capNow(c) } : null };
      },
      // longState.txOutcome(entry): what the SDK's own look at the spend's blocks says, or throws.
      txOutcome: async (entry) => (typeof longState.txOutcome === "function" ? longState.txOutcome(entry) : "unknown"),
    };
  };
  const sdk = {
    connectFlopApi: async (rpc, _rpc, options) => {
      assert.equal(options.expectedGenesisHash, TESTNET_GENESIS);
      return api;
    },
    FlopClient: { createWithKeypair: async (rpc, pair, options) => {
      assert.equal(options.expectedGenesisHash, TESTNET_GENESIS);
      assert.equal(pair.isLocked, false);
      return { api, signer: pair, disconnect: async () => {} };
    } },
    computeChannel: {
      readMinerCapacity: async (_api, miner) => capacities.get(miner) ?? { block: chain.block, cap: 1000n, reserved: 0n, rate: 100n, free: 1000n, fits: true },
      FlopChainSubmitter: class {
        // kfa hands the submitter the api its transactions are built from (with the run's tip on them).
        constructor(api, signer, waitForFinality) { assert.equal(waitForFinality, true); Object.assign(this, { api, signer }); }
        get payer() { return this.signer.address; }
        /**
         * Like the SDK's prepare(): the spend is signed with a 64-block era born at the finalized head, and send() watches
         * it for a while and then calls its outcome unknown. `plan` (longState.lateOpen): { landsAfter: the block of the
         * era it gets into, or null for none; failed: its call fails there; watchMs: how long the SDK watches (this
         * world's chain makes a block every 1.16 s, so the default 58 s is 50 blocks) }.
         */
        async prepare(pallet, method, [miner, plan]) {
          assert.equal(`${pallet}.${method}`, "computeChannel.openChannel");
          const spend = { txHash: u8aToHex(randomBytes(32)), signer: this.signer.address, accountNonce: BigInt(chain.nonce ?? 0), eraBirth: chain.block, eraPeriod: 64n };
          const sent = { ...spend, miner, landsAt: plan.landsAfter === null ? null : spend.eraBirth + BigInt(plan.landsAfter), failed: plan.failed === true, events: plan.events };
          return { ...spend, feeBound: undefined, send: async () => {
            assert.equal(sent.sentAt, undefined, "broadcast once");
            sent.sentAt = chain.block;
            longState.sent = [...(longState.sent ?? []), sent];
            await deps.sleep(plan.watchMs ?? 58_000);
            throw Object.assign(new Error(`Transaction outcome unconfirmed (Timeout, ${spend.txHash}); reconcile finalized state before retrying the original intent`), { code: "TRANSACTION_UNCONFIRMED", status: "Timeout", txHash: spend.txHash });
          } };
        }
      },
      // The SDK's look at the finalized blocks of a spend's era, on this world's chain (longState.sent: what was broadcast).
      finalizedView: async () => ({ block: chain.block }),
      finalizedTransactionOutcome: async (_api, view, tx, accepts) => {
        const birth = BigInt(tx.eraBirth);
        const death = birth + BigInt(tx.eraPeriod);
        const last = view.block < death ? view.block : death;
        longState.scans = [...(longState.scans ?? []), { from: birth + 1n, to: last }];
        const sent = (longState.sent ?? []).find((x) => x.txHash === tx.txHash);
        if (sent && sent.landsAt !== null && sent.landsAt > birth && sent.landsAt <= last) {
          const blockHash = `0xblock${sent.landsAt}`;
          if (sent.failed) return { phase: "failed", blockHash };
          return accepts(sent.events) ? { phase: "finalized", blockHash } : { phase: "conflict", blockHash };
        }
        return view.block >= death ? { phase: "dead" } : { phase: "pending" };
      },
      ComputeChannelChainClient: ChainClient,
      LongSession, FileSpendJournal, createLongSessionRuntime, reconcileSpendJournal, MinerTurnRejectedError,
      encodeChatTurnEnvelope: (env) => new TextEncoder().encode(JSON.stringify(env)),
      decodeTextTurnOutput: (bytes) => bytes,
    },
    runDirectSession: async (o) => {
      assert.equal(o.via, "force");
      assert.equal(typeof o.onPrepared, "function");
      assert.equal(typeof o.maxFlop, "bigint");
      assert.equal(o.maxDurationSeconds, 1200);
      assert.match(o.endpoint, /^https:\/\//);
      calls.push(["session", o.miner, o.maxFlop, o.prompt, o.maxFeeMultiplierRaw]);
      const next = sessions.shift() ?? "success";
      return behaviours[next](o);
    },
    getDirectSessionDiagnostics: (e) => e?.diagnostics,
    claimTestnetAgentFunds: async (address, cfg) => {
      assert.equal(address, agent.address);
      const signature = await cfg.sign(new TextEncoder().encode(`claim ${cfg.nonce}`));
      assert.match(signature, /^0x[0-9a-f]{128}$/);
      assert.ok(cfg.timeout === 120000 || (cfg.timeout >= 30000 && cfg.timeout <= 300000), `${cfg.timeout}`); // 120 s, or up to 5 min with --retry-minutes
      assert.equal(cfg.retryBusy, true);
      calls.push(["claim", cfg.nonce, signature]);
      const r = faucet.shift() ?? { success: true, outcome: "accepted", amount: 10, txHash: "0xgrant" };
      if (r.success) chain.balance += parseFlop(String(r.amount));
      return { ...r, nonce: cfg.nonce };
    },
    waitForAvailableBalance: async () => true,
  };
  const pass = (ms) => {
    clock.ms += ms;
    chain.block += BigInt(Math.round(ms / 1160));
    if (chain.lagUntil !== null && clock.ms >= chain.lagUntil) chain.lag = 0n;
    if (chain.settleAt !== null && clock.ms >= chain.settleAt.ms) {
      const { id, miner, escrow, indexDelayMs = 0, gn } = chain.settleAt;
      chain.channels.delete(id);
      net.extra.set(miner, [...(net.extra.get(miner) ?? []), {
        channelId: id, paymentStatus: "PAID", status: "settled", escrow: escrow.toString(), minerPaid: ((escrow * 85n) / 100n).toString(),
        openedAt: clock.ms - 60e3, updatedAt: clock.ms, agent: "me", visibleAt: clock.ms + indexDelayMs,
        ...(gn === undefined ? {} : { aggregateGn: String(gn) }),
      }]);
      chain.settleAt = null;
    }
  };
  // Sessions side by side (longState.sideBySide): time passes only when everyone waits, up to the next one to wake.
  const waits = [];
  let moving = false;
  const move = async () => {
    while (waits.length > 0) {
      for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve)); // whoever can go on does
      waits.sort((a, b) => a.at - b.at);
      const next = waits.shift();
      if (next.at > clock.ms) pass(next.at - clock.ms);
      next.wake();
    }
    moving = false;
  };
  const sleep = async (ms) => {
    if (longState.sideBySide !== true) return pass(ms);
    return new Promise((wake) => {
      waits.push({ at: clock.ms + ms, wake });
      if (moving === false) {
        moving = true;
        move();
      }
    });
  };
  return { clock, chain, net, calls, api, capacities, longState, flopscan, proofs, deps: { sdk, fetch, now: () => clock.ms, sleep } };
}

let home;
let keystore;
function freshHome() {
  home = mkdtempSync(join(tmpdir(), "kfa-test-"));
  process.env.KFA_HOME = home;
  process.env.FLOP_KEY_PASSWORD = PASSWORD;
  keystore = join(home, "flop-wallet-test.json");
  writeFileSync(keystore, JSON.stringify(agent.toJson(PASSWORD)));
}
test.beforeEach(freshHome);
test.afterEach(() => Object.assign(deps, original));

/** Runs kfa in the world `w`; equally good miners are taken in the list's order unless `w.deps.spread` says otherwise. */
async function run(w, args) {
  Object.assign(deps, { spread: (miners) => miners }, w.deps);
  const lines = [];
  const keep = { log: console.log, error: console.error };
  console.log = (...a) => lines.push(a.join(" "));
  console.error = (...a) => lines.push(a.join(" "));
  try {
    const code = await main(args);
    return { code, out: lines.join("\n") };
  } finally {
    console.log = keep.log;
    console.error = keep.error;
  }
}
const journalOf = () => JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));

test("miners: ranks usable miners and says why the others are skipped", async () => {
  const w = world();
  const { code, out } = await run(w, ["miners", "--no-github"]);
  assert.equal(code, 0, out);
  const lines = out.split("\n");
  const first = lines.findIndex((l) => l.startsWith("1. miner08.95-216-35-23.sslip.io"));
  const second = lines.findIndex((l) => l.startsWith("2. miner02.95-216-35-23.sslip.io"));
  assert.ok(first !== -1 && second === first + 1, out);
  assert.match(lines[first], /qwen\/qwen3-8b +PAID\(2sa\) 3 +iade 0 +son ödeme 5 dk önce +kuyruk 1 +ödeme 0\.0500 FLOP/);
  assert.match(lines[second], /ödeme 0\.1020 FLOP/, "SECOND's force-open floor is 0.1 FLOP, escrow +2%");
  assert.match(out, /^Elenen \d+ miner: .*son 2 saatte ödeme yok ya da çok iade.*\. Tek tek görmek için komutun sonuna --all ekle\.$/m);
  assert.match(out, /Elenen \d+ miner: .*oturum sınırının üstünde/);
  assert.match(out, /Elenen \d+ miner: .*ulaşılamıyor/);
  assert.doesNotMatch(out, /edge-15\.f\.tensormesh\.app:/, "one line per skipped miner only with --all");
  assert.doesNotMatch(out, /FLOPScan şu an yanıt vermiyor/);
  const all = (await run(w, ["miners", "--no-github", "--all"])).out;
  assert.match(all, /Elenenler:/);
  assert.match(all, /edge-15\.f\.tensormesh\.app: son 2 saatte hiç ödeme almamış/);
  assert.match(all, /miner\.oblikhan\.dev: uç nokta başka hesaba ait/);
  assert.match(all, /pc1-flop\.a8journey\.com: son 2 saatte ödenen\/olmayan oturum 2\/3/);
  assert.match(all, /m2\.138-201-203-184\.sslip\.io: ulaşılamıyor/);
  assert.match(all, /pc2-flop\.a8journey\.com: en az 0\.9000 FLOP gerekiyor \(oturum sınırının üstünde\)/);
});

test("spend: pays the best miner until the budget is used, journals without secrets", async () => {
  const w = world();
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.1", "--sessions", "5"]);
  assert.equal(code, 0, out);
  const sessions = w.calls.filter((c) => c[0] === "session");
  assert.equal(sessions.length, 2, out);
  for (const s of sessions) {
    assert.equal(s[1], GOOD.address);
    assert.equal(s[2], parseFlop("0.05"));
    assert.match(s[3], / \/no_think$/);
  }
  assert.match(out, /\[1\] Tamam ✓ ödeme kesinleşti \(miner'a 0\.0425 FLOP; işlenen hesaplama 2315 G_n, voucher ≈ 0\.000046\)/);
  assert.match(out, /İşlenen hesaplama: 4630 G_n, voucher ≈ 0\.000092\. Voucher işlenen hesaplamaya göre yazılır/);
  assert.match(out, /Yanıt: Blokzincir, kayıtları bloklar halinde tutan ortak bir defterdir\./);
  assert.match(out, /Bütçe doldu: 0\.1000 \/ 0\.1000 FLOP\./);
  assert.match(out, /Özet: 2 oturum tamam, 0 olmadı\. Harcanan: 0\.1000 FLOP\./);
  const j = journalOf();
  assert.deepEqual(j.channels.map((c) => c.status), ["settled", "settled"]);
  assert.ok(j.channels.every((c) => c.intent === undefined && c.minerPaid === "42500000000000000"));
  assert.equal(readFileSync(join(home, `journal-${agent.address}.json`), "utf8").includes("secretseed"), false);
  assert.equal(statSync(join(home, `journal-${agent.address}.json`)).mode & 0o777, 0o600);
});

test("spend: a stuck channel is refunded by the tool, then the next miner is paid", async () => {
  const w = world({ sessions: ["stuck", "success"] });
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.2", "--sessions", "2"]);
  assert.equal(code, 0, out);
  const sessions = w.calls.filter((c) => c[0] === "session");
  assert.deepEqual(sessions.map((s) => s[1]), [GOOD.address, SECOND.address]);
  assert.equal(sessions[1][2], parseFlop("0.102"));
  const refunds = w.calls.filter((c) => c[0] === "timeout");
  assert.equal(refunds.length, 1);
  assert.match(out, /Oturum olmadı: direct session failed/);
  assert.match(out, /SDK kurtarma: UNCLASSIFIED \(unknown\)/);
  assert.match(out, /İade için bekleniyor: blok \d+ \/ \d+/);
  assert.match(out, /İade edildi: 0\.0500 FLOP \(işlem 0xrefund\)/);
  assert.match(out, /Özet: 1 oturum tamam, 1 olmadı\. Harcanan: 0\.1020 FLOP\./);
  const j = journalOf();
  assert.deepEqual(j.channels.map((c) => c.status), ["refunded", "settled"]);
  assert.equal(j.channels[0].refundTx, "0xrefund");
  assert.equal(j.channels[0].intent, undefined);
});

test("spend: a refund the SDK already confirmed needs no waiting", async () => {
  const w = world({ sessions: ["refundedBySdk"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /SDK kurtarma: FORCE_OPEN_EXPIRED \(confirmed\)/);
  assert.match(out, /Kanal kapalı; kilitli para kalmadı\./);
  assert.equal(w.calls.some((c) => c[0] === "timeout" || c[0] === "expireForceOpen"), false);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["refunded"]);
});

test("spend: failures before any open cost nothing and do not stop the run early; GitHub adds miners", async () => {
  const w = world({ sessions: ["beforeOpen", "beforeOpen", "success"], github: `Operator: ${THIRD.address} at ${THIRD.endpoint}/` });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--budget", "1", "--sessions", "6"]);
  assert.match(out, /GitHub'dan 1 miner adresi okundu\./);
  assert.doesNotMatch(out, /Üst üste/);
  const sessions = w.calls.filter((c) => c[0] === "session").map((s) => s[1]);
  assert.equal(new Set(sessions.slice(0, 3)).size, 3, "each failed miner is cooled down");
  assert.ok(sessions.includes(THIRD.address));
  assert.match(out, /\[3\] Tamam ✓/);
});

test("spend: two failures in a row that each opened a channel stop the run, so fees are not wasted", async () => {
  const w = world({ sessions: ["refundedBySdk", "refundedBySdk", "success"], github: `Operator: ${THIRD.address} at ${THIRD.endpoint}/` });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--budget", "1", "--sessions", "6"]);
  assert.match(out, /Üst üste 2 oturum olmadı; ağ ya da miner'lar şu an çok yoğun olabilir\. Ücret boşa gitmesin diye durduruldu; 30–60 dakika sonra tekrar dene\./);
  const sessions = w.calls.filter((c) => c[0] === "session").map((s) => s[1]);
  assert.equal(sessions.length, 2);
  assert.equal(new Set(sessions).size, 2);
  assert.match(out, /Özet: 0 oturum tamam, 2 olmadı/);
});

test("spend: when most of the network's recent sessions failed it says so and does not start under --yes; --ignore-busy goes on", async () => {
  const w = world();
  // 40 channels still open half an hour after opening at one miner: the network looks jammed (FLAKY is left out anyway).
  w.net.extra.set(FLAKY.address, Array.from({ length: 40 }, (_, i) => ({
    channelId: `0xstuck${i}`, paymentStatus: "LOCKED", status: "open", escrow: "50000000000000000",
    openedAt: w.clock.ms - (30 + i) * 60e3, updatedAt: w.clock.ms - (30 + i) * 60e3, agent: `a${i}`,
  })));
  const busy = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(busy.out, /Ağ şu an çok yoğun: son 2 saatte miner'lara açılan kanalların yalnız %\d+'i ödendi \(\d+ ödendi, \d+ olmadı; FLOPScan\)\./);
  assert.match(busy.out, /--yes ile çalışırken ağ bu kadar yoğunken başlamıyor \(yine de denemek için --ignore-busy\)\./);
  assert.equal(w.calls.some((c) => c[0] === "session"), false, "nothing opened");
  const forced = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--ignore-busy"]);
  assert.doesNotMatch(forced.out, /Ağ şu an çok yoğun/);
  assert.match(forced.out, /\[1\] Tamam ✓/);
});

function existsJournal() {
  try {
    return journalOf().channels.length > 0;
  } catch {
    return false;
  }
}

test("spend: no usable miner left -> waits twice, then stops", async () => {
  const w = world({ sessions: ["beforeOpen", "beforeOpen"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "5"]);
  assert.equal((out.match(/Uygun miner yok; 120 sn sonra tekrar bakılacak/g) ?? []).length, 2, out);
  assert.match(out, /Şu an ödeme yapılabilecek uygun miner yok\./);
});

test("spend: low balance stops before opening; --claim tops up from the faucet", async () => {
  const w = world();
  w.chain.balance = parseFlop("0.05");
  const low = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(low.out, /Bakiye yetersiz: 0\.0500 FLOP; bir oturum için ~0\.0800 FLOP gerekir/);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);
  const topped = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--claim"]);
  assert.match(topped.out, /Faucet kabul etti: 10 FLOP/);
  assert.match(topped.out, /\[1\] Tamam ✓/);
  assert.match(topped.out, /Harcanan: 0\.0500 FLOP\. Ağ ücretleri: ~0\.0084 FLOP/, "the grant is not taken for a negative fee");
});

test("recover: dry run first, then --send expires an unacknowledged force-open", async () => {
  const w = world();
  const channelId = u8aToHex(randomBytes(32));
  w.chain.channels.set(channelId, { state: "PendingAck", openedAt: 460800n, maxDuration: 1035n, escrow: parseFlop("0.25"), ackDeadline: 460950n });
  w.chain.events.set("0xblock460800", [{ event: { section: "computeChannel", method: "ForceOpenRequested", data: { channelId: { toHex: () => channelId }, ackDeadline: 460950n } } }]);
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({
    version: 1, address: agent.address, faucet: null,
    channels: [{ id: "x1", channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: "250000000000000000", status: "prepared", createdAt: "2026-11-30T12:00:00.000Z", intent: { sessionSeed: "0xsecretseed" } }],
  }));
  const dry = await run(w, ["recover", "--keystore", keystore]);
  assert.match(dry.out, /\(prepared\): iade edilebilir \(expireForceOpen\)/);
  assert.match(dry.out, /Gönderilebilir\. Göndermek için: --send/);
  assert.equal(w.calls.length, 0);
  const sent = await run(w, ["recover", "--keystore", keystore, "--send"]);
  assert.match(sent.out, /İade edildi: 0\.2500 FLOP \(işlem 0xexpire\)/);
  assert.deepEqual(w.calls.map((c) => c[0]), ["expireForceOpen"]);
  const entry = journalOf().channels[0];
  assert.equal(entry.status, "refunded");
  assert.equal(entry.intent, undefined);
  const again = await run(w, ["recover", "--keystore", keystore]);
  assert.match(again.out, /Bekleyen kanal yok\./);
});

test("recover --wait: finalizes a force-settled channel after its challenge window", async () => {
  const w = world();
  const channelId = u8aToHex(randomBytes(32));
  w.chain.channels.set(channelId, { state: "Settling", openedAt: 460900n, maxDuration: 1035n, escrow: parseFlop("0.05"), challengeEnd: w.chain.block + 200n });
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({
    version: 1, address: agent.address, faucet: null,
    channels: [{ id: "x2", channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: "50000000000000000", status: "settling", createdAt: "2026-11-30T13:00:00.000Z" }],
  }));
  const { out } = await run(w, ["recover", "--keystore", keystore, "--wait"]);
  assert.match(out, /Ödeme kesinleştirildi: miner'a 0\.0425 FLOP \(işlem 0xfinal\)/);
  assert.deepEqual(w.calls.map((c) => c[0]), ["finalize"]);
  assert.equal(journalOf().channels[0].status, "settled");
});

test("recover: a just-prepared channel missing from the chain is watched, not dropped", async () => {
  const w = world();
  const channelId = u8aToHex(randomBytes(32));
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({
    version: 1, address: agent.address, faucet: null,
    channels: [{ id: "x3", channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: "1", status: "prepared", createdAt: new Date(w.clock.ms - 60e3).toISOString() }],
  }));
  const young = await run(w, ["recover", "--keystore", keystore]);
  assert.match(young.out, /\(prepared\): zincirde henüz görünmüyor, bekleniyor/);
  w.clock.ms += 11 * 60e3;
  const later = await run(w, ["recover", "--keystore", keystore]);
  assert.match(later.out, /\(closed\): kapalı/);
});

test("claim: an unknown faucet outcome keeps its nonce for the retry", async () => {
  const w = world({ faucet: [{ success: false, outcome: "unknown", error: "timeout" }, { success: true, outcome: "accepted", amount: 1, txHash: "0xok" }] });
  const first = await run(w, ["claim", "--keystore", keystore]);
  assert.match(first.out, /Faucet sonucu belirsiz \(timeout\)\. Aynı istek \(nonce \d+\) bir sonraki claim'de tekrar gönderilir/);
  const status = await run(w, ["status", "--keystore", keystore]);
  assert.match(status.out, /Faucet: sonucu belirsiz bir istek var/);
  w.clock.ms += 3600e3;
  const second = await run(w, ["claim", "--keystore", keystore]);
  assert.match(second.out, /Faucet kabul etti: 1 FLOP \(işlem 0xok\)/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => c[1]);
  assert.equal(nonces.length, 2);
  assert.equal(nonces[0], nonces[1]);
  assert.equal(journalOf().faucet, null);
});

test("wrong password and missing keystore are reported plainly", async () => {
  const w = world();
  process.env.FLOP_KEY_PASSWORD = "not-the-password";
  const bad = await run(w, ["status", "--keystore", keystore]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /Cüzdan açılamadı: parola yanlış ya da dosya bozuk\./);
  const missing = await run(w, ["spend"]);
  assert.equal(missing.code, 2);
  assert.match(missing.out, /--keystore gerekli/);
});

test("English output", async () => {
  const w = world();
  const { out } = await run(w, ["miners", "--no-github", "--lang", "en"]);
  assert.match(out, /Usable miners \(best first\):/);
  assert.match(out, /1\. miner08\.95-216-35-23\.sslip\.io +qwen\/qwen3-8b +paid\(2h\) 3 +refunded 0/);
  assert.match(out, /\d+ miners skipped: .*above the per-session cap.*\. To see each one, add --all to the command\./);
  const all = (await run(w, ["miners", "--no-github", "--lang", "en", "--all"])).out;
  assert.match(all, /endpoint belongs to another account/);
});

test("FLOPScan down: without its data nobody is paid", async () => {
  const w = world({ flopscanDown: true });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /FLOPScan şu an yanıt vermiyor; son 30 dakikanın önbelleği kullanılıyor/);
  assert.match(out, /Şu an ödeme yapılabilecek uygun miner yok\./);
  assert.match(out, /Elenen \d+ miner: .*FLOPScan verisi yok/);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);
});

test("FLOPScan down: a record cached in the last 30 minutes still counts", async () => {
  const w = world();
  await run(w, ["miners", "--no-github"]);
  w.net.flopscanDown = true;
  w.clock.ms += 10 * 60e3;
  const cached = await run(w, ["miners", "--no-github"]);
  assert.match(cached.out, /FLOPScan şu an yanıt vermiyor/);
  assert.match(cached.out, /1\. miner08\.95-216-35-23\.sslip\.io .* \(FLOPScan önbelleği\)/);
  const paid = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(paid.out, /\[1\] Tamam ✓/);
  w.clock.ms += 31 * 60e3;
  const stale = await run(w, ["miners", "--no-github", "--all"]);
  assert.doesNotMatch(stale.out, /Uygun miner'lar/);
  assert.match(stale.out, /miner08\.95-216-35-23\.sslip\.io: FLOPScan verisi alınamadı/);
});

test("finality lag: waits before opening, then opens once finality catches up", async () => {
  const w = world();
  w.chain.lag = 200n;
  w.chain.lagUntil = w.clock.ms + 60e3;
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Ağ blokları geç kesinleştiriyor \(fark 200 blok\); kanal açmadan önce bekleniyor/);
  assert.match(out, /\[1\] Tamam ✓/);
});

test("finality stuck: no channel is opened", async () => {
  const w = world();
  w.chain.lag = 500n;
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Ağ 10 dakikadır blokları kesinleştirmiyor; güvenlik için yeni kanal açılmadı/);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);
});

test("spend: an open the network did not finalize in time is watched and refunded", async () => {
  const w = world({ sessions: ["openUnknown"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Oturum olmadı: open submission outcome unknown/);
  assert.match(out, /Ağ kanal açılışını zamanında kesinleştirmedi; kanal yine de açılmış olabilir/);
  assert.match(out, /İade edildi: 0\.0500 FLOP \(işlem 0xexpire\)/);
  assert.deepEqual(w.calls.filter((c) => c[0] !== "session").map((c) => c[0]), ["expireForceOpen"]);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["refunded"]);
});

test("miners: a cap that reaches a miner's minimum makes it eligible", async () => {
  const w = world();
  const { out } = await run(w, ["miners", "--no-github", "--max-per-session", "1"]);
  assert.match(out, /pc2-flop\.a8journey\.com +qwen\/qwen3-8b +PAID\(2sa\) 3 +iade 0 .* ödeme 0\.9000 FLOP/);
});

test("miners: when the cap is too low it names the cheapest miner", async () => {
  const w = world();
  const { out } = await run(w, ["miners", "--no-github", "--per-session", "0.01", "--max-per-session", "0.01"]);
  assert.doesNotMatch(out, /Uygun miner'lar/);
  assert.match(out, /Oturum sınırının \(0\.0100 FLOP\) altında uygun miner yok\. En uygunu miner08\.95-216-35-23\.sslip\.io: 0\.0500 FLOP\. Bunu denemek için: --max-per-session 0\.0500/);
});

test("spend: a miner's 402 refusal is learned and respected next time", async () => {
  const w = world({ sessions: ["refused402"] });
  const first = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(first.out, /Oturum olmadı: https:\/\/miner08\.95-216-35-23\.sslip\.io\/session\/open → 402/);
  assert.match(first.out, /Bu miner oturum başına en az 0\.9000 FLOP istiyor; araç bunu 24 saat hatırlayacak\./);
  assert.match(first.out, /Kanal kapalı; kilitli para kalmadı\./);
  const after = await run(w, ["miners", "--no-github", "--all"]);
  assert.match(after.out, /miner08\.95-216-35-23\.sslip\.io: en az 0\.9000 FLOP gerekiyor/);
  w.clock.ms += 25 * 3600e3;
  const forgotten = await run(w, ["miners", "--no-github"]);
  assert.match(forgotten.out, /1\. miner08\.95-216-35-23\.sslip\.io/);
});

test("spend: a payment the SDK could not confirm is watched, and counted when the miner settles", async () => {
  const w = world({ sessions: ["reconLanded"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /SDK kurtarma: RECONCILIATION_UNKNOWN \(unknown\)/);
  assert.match(out, /Miner yanıt verdi ama ödemeyi zincire yazdığı doğrulanamadı/);
  assert.match(out, /Miner ödemeyi zincire yazdı ✓ \(miner'a 0\.0425 FLOP\)/);
  // FLOPScan's record gives the compute the SDK could not read: 623229 G_n × 0.00000002 ≈ 0.012464 vouchers (formatFlop truncates).
  assert.match(out, /İşlenen hesaplama: 623229 G_n, voucher ≈ 0\.012464 \(FLOPScan kaydından\)\./);
  assert.match(out, /İşlenen hesaplama: 623229 G_n, voucher ≈ 0\.012464\. Voucher işlenen hesaplamaya göre yazılır/);
  assert.doesNotMatch(out, /6 saat boyunca seçilmeyecek/, "a pending payment is not held against the miner");
  assert.doesNotMatch(out, /Kanal kapalı; kilitli para kalmadı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.0500 FLOP\./);
  assert.equal(w.calls.some((c) => c[0] === "timeout"), false);
  const entry = journalOf().channels[0];
  assert.equal(entry.status, "settled");
  assert.equal(entry.minerPaid, "42500000000000000");
});

test("spend: a payment FLOPScan shows a minute late is still counted", async () => {
  const w = world({ sessions: ["reconLate"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Miner ödemeyi zincire yazdı ✓ \(miner'a 0\.0425 FLOP\)/);
  assert.doesNotMatch(out, /Kanal kapalı; kilitli para kalmadı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.0500 FLOP\./);
  assert.equal(journalOf().channels[0].status, "settled");
});

test("spend: a payment FLOPScan does not show yet is named as unclear, and counted later by status", async () => {
  const w = world({ sessions: ["reconUnseen"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Kanal kapandı, kilitli para kalmadı; ödemenin miner'a gidip gitmediği FLOPScan'de henüz görünmüyor/);
  assert.doesNotMatch(out, /Kanal kapalı; kilitli para kalmadı/);
  assert.match(out, /Özet: 0 oturum tamam, 1 olmadı\./);
  assert.equal(journalOf().channels[0].outcomeUnknown, true);
  const early = await run(w, ["status", "--keystore", keystore]);
  assert.match(early.out, /Kayıt: 0 tamamlanmış oturum/);
  w.clock.ms += 3600e3;
  const later = await run(w, ["status", "--keystore", keystore]);
  assert.match(later.out, /Önceki bir oturumun ödemesi FLOPScan'de göründü ✓ \(kanal 0x[0-9a-f]{8}…, miner'a 0\.0425 FLOP\); tamam sayıldı\./);
  assert.match(later.out, /Kayıt: 1 tamamlanmış oturum/);
  const entry = journalOf().channels[0];
  assert.equal(entry.status, "settled");
  assert.equal(entry.outcomeUnknown, undefined);
  const again = await run(w, ["status", "--keystore", keystore]);
  assert.doesNotMatch(again.out, /Önceki bir oturumun ödemesi/, "counted once");
});

test("spend: a very long reply limit gets a note about the SDK's 255 s wait", async () => {
  const w = world();
  const long = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--max-tokens", "8192"]);
  assert.match(long.out, /Not: --max-tokens 8192 çok uzun bir yanıt ister\. SDK miner'ın yanıtını en fazla ~4 dk \(255 sn\) bekler/);
  const short = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--max-tokens", "4096"]);
  assert.doesNotMatch(short.out, /uzun bir yanıt/);
});

test("spend: a payment that never lands is refunded at the deadline", async () => {
  const w = world({ sessions: ["reconNever"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(out, /Miner yanıt verdi ama ödemeyi zincire yazdığı doğrulanamadı/);
  assert.match(out, /İade edildi: 0\.0500 FLOP \(işlem 0xrefund\)/);
  assert.match(out, /Özet: 0 oturum tamam, 1 olmadı\./);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["refunded"]);
});

test("claim: a busy faucet is tried again with a higher nonce each time", async () => {
  const busy = { success: false, outcome: "refused", status: 503, reason: "faucet_busy", error: "Faucet request failed: HTTP 503 - Faucet busy; retry with the same nonce", retryAfterSeconds: 1 };
  const w = world({ faucet: [busy, busy, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.equal((out.match(/Faucet meşgul \(hiçbir şey ödenmedi\); 60 sn sonra yeni bir talep numarasıyla tekrar deneniyor \(\d\/4\)/g) ?? []).length, 2);
  assert.match(out, /Faucet kabul etti: 10 FLOP \(işlem 0xok\)/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => BigInt(c[1]));
  assert.equal(nonces.length, 3);
  assert.ok(nonces[0] < nonces[1] && nonces[1] < nonces[2], "each try signs a higher nonce");
  assert.equal(String(nonces[0]).length, 19, "nanosecond nonce, like DID Studio");
  assert.equal(journalOf().faucet, null);
});

const CAPACITY_FULL = { success: false, outcome: "refused", status: 503, reason: "faucet_busy", queue: "busy", error: "Faucet request failed: HTTP 503 - Claim capacity full. This attempt was not forwarded.", retryAfterSeconds: 20 };
const STILL_PENDING = { success: false, outcome: "unknown", status: 202, retryAfterSeconds: 3, error: "Faucet request outcome unknown: Error: Grant still pending" };
const claimsOf = (w) => w.calls.filter((c) => c[0] === "claim");

test("claim: a full faucet gets the same signed request again, and a queued claim is followed to its grant", async () => {
  const w = world({ faucet: [CAPACITY_FULL, STILL_PENDING, { success: true, outcome: "accepted", amount: 10, txHash: "0xok", transferStatus: "included" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /Faucet'in kapasitesi dolu, talep içeri girmedi \(hiçbir şey ödenmedi\); 20 sn sonra aynı talep yeniden gönderiliyor \(1\/4\)/, "the faucet's Retry-After, not a full minute");
  assert.match(out, /Talep faucet'in sırasında, hibe henüz gönderilmedi; 60 sn sonra aynı talep yeniden soruluyor \(2\/4; iki kez ödenmez\)/);
  assert.match(out, /Faucet kabul etti: 10 FLOP \(işlem 0xok\)/);
  const claims = claimsOf(w);
  assert.equal(claims.length, 3);
  assert.equal(new Set(claims.map((c) => c[1])).size, 1, "one nonce");
  assert.equal(new Set(claims.map((c) => c[2])).size, 1, "one signature: the same signed request");
  assert.equal(journalOf().faucet, null);
});

test("claim: a claim still queued keeps its nonce and signature; the next claim shows the grant", async () => {
  const pending = { success: false, outcome: "unknown", reason: "grant_pending", status: 503, retryAfterSeconds: 5, error: "Claim status unavailable. Reconcile the original nonce." };
  const w = world({ faucet: [STILL_PENDING, pending, STILL_PENDING, STILL_PENDING, { success: true, outcome: "accepted", amount: 10, txHash: "0xlater" }] });
  const first = await run(w, ["claim", "--keystore", keystore]);
  assert.match(first.out, /Talep faucet'in sırasında; hibe sırası gelince bu cüzdana gönderilir\. Birkaç dakika sonra claim'i yeniden çalıştır/);
  assert.doesNotMatch(first.out, /Faucet vermedi|meşgul/);
  const kept = journalOf().faucet;
  assert.equal(kept.nonce, claimsOf(w)[0][1]);
  assert.match(kept.signature, /^0x[0-9a-f]{128}$/);
  w.clock.ms += 10 * 60e3;
  const second = await run(w, ["claim", "--keystore", keystore]);
  assert.match(second.out, /Faucet kabul etti: 10 FLOP \(işlem 0xlater\)/);
  const claims = claimsOf(w);
  assert.equal(claims.length, 5);
  assert.equal(new Set(claims.map((c) => `${c[1]} ${c[2]}`)).size, 1, "the same nonce and signature every time");
  assert.equal(journalOf().faucet, null);
});

test("claim: a receipt outranks its status read; a failed transfer is final and signs a higher nonce", async () => {
  const blockedRead = { success: false, outcome: "unknown", reason: "grant_pending", status: 403, error: "Claim status unavailable. Reconcile the original nonce." };
  const failed = { success: false, outcome: "refused", status: 502, reason: "transfer_failed", error: "Faucet request failed: HTTP 502 - transfer failed" };
  const w = world({ faucet: [blockedRead, failed, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore, "--lang", "en"]);
  assert.doesNotMatch(out, /Cloudflare/);
  assert.match(out, /The claim is in the faucet's queue and the grant is not sent yet; asking again with the same request in 60 s \(1\/4; it is never paid twice\)/);
  assert.match(out, /The faucet could not send the grant \(nothing was paid\); trying again with a new claim number in 60 s \(2\/4\)/);
  assert.match(out, /Faucet accepted: 10 FLOP \(tx 0xok\)/);
  const claims = claimsOf(w).map((c) => [BigInt(c[1]), c[2]]);
  assert.equal(claims[0][0], claims[1][0], "the queued claim is asked again as it is");
  assert.ok(claims[2][0] > claims[1][0], "a higher nonce after the failed transfer");
  assert.notEqual(claims[2][1], claims[1][1]);
});

test("claim --retry-minutes asks a full faucet with the same request until it takes the claim", async () => {
  const w = world({ faucet: [CAPACITY_FULL, CAPACITY_FULL, CAPACITY_FULL, STILL_PENDING, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
  assert.match(out, /… 1\. deneme: faucet meşgul \(kapasite dolu\); yaklaşık 30 dk daha denenecek/);
  assert.match(out, /… 4\. deneme: talep faucet'in sırasında, hibe henüz gönderilmedi; aynı talep yeniden sorulacak/);
  assert.match(out, /Faucet kabul etti: 10 FLOP/);
  const claims = claimsOf(w);
  assert.equal(claims.length, 5);
  assert.equal(new Set(claims.map((c) => `${c[1]} ${c[2]}`)).size, 1, "the same signed request throughout");
});

test("claim: a faucet busy to the end pays nothing and keeps no nonce", async () => {
  const busy = { success: false, outcome: "unknown", status: 503, error: "Faucet request failed: HTTP 503 - Faucet busy; retry with the same nonce", retryAfterSeconds: 1 };
  const w = world({ faucet: [busy, busy, busy, busy] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /Faucet şu an meşgul \(Faucet busy; retry with the same nonce\); hiçbir şey ödenmedi\. Birkaç saat sonra claim'i yeniden çalıştır ya da daha uzun denemesi için komutun sonuna --retry-minutes 180 ekle/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => c[1]);
  assert.equal(nonces.length, 4);
  assert.equal(new Set(nonces).size, 4);
  assert.equal(journalOf().faucet, null, "the next claim signs a new nonce");
});

test("claim --retry-minutes keeps asking a full queue with new nonces until a place opens", async () => {
  const full = { success: false, outcome: "refused", status: 503, reason: "faucet_busy", error: "Faucet request failed: HTTP 503 - The claim queue is full. This attempt did not reach the faucet.", retryAfterSeconds: 1 };
  const w = world({ faucet: [full, full, full, full, full, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const start = w.clock.ms;
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "6"]);
  assert.match(out, /meşgulse 6 dakika boyunca tekrar denenecek/);
  assert.match(out, /… 1\. deneme: faucet meşgul \(kuyruk dolu\); yaklaşık 6 dk daha denenecek/);
  assert.match(out, /Faucet kabul etti: 10 FLOP \(işlem 0xok\)/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => BigInt(c[1]));
  assert.equal(nonces.length, 6);
  assert.ok(nonces.every((n, i) => i === 0 || n > nonces[i - 1]), "a new, higher nonce each time");
  assert.equal(w.clock.ms - start, 5 * 60000, "60 s between tries");
  assert.equal(journalOf().faucet, null);
});

test("claim --retry-minutes stops at its deadline, and at once on a long 429", async () => {
  const full = { success: false, outcome: "refused", status: 503, reason: "faucet_busy", error: "Faucet request failed: HTTP 503 - The claim queue is full. This attempt did not reach the faucet.", retryAfterSeconds: 1 };
  const w = world({ faucet: Array(10).fill(full) });
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "2"]);
  assert.match(out, /3 denemede faucet'te yer açılmadı \(kuyruk dolu\); hiçbir şey ödenmedi/);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 3);
  assert.equal(journalOf().faucet, null);
  const limited = { success: false, outcome: "refused", status: 429, error: "Faucet request failed: HTTP 429 - Too Many Requests", retryAfterSeconds: 1200 };
  const w2 = world({ faucet: [full, limited, full] });
  const second = await run(w2, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
  assert.match(second.out, /Faucet bu internet bağlantısını kısa süreliğine sınırladı \(HTTP 429, çok sık istek\)\. 20 dakika sonra claim'i bir kez çalıştır/);
  assert.equal(w2.calls.filter((c) => c[0] === "claim").length, 2, "no retry into a long rate limit");
  assert.notEqual(journalOf().faucet, null, "the nonce is kept");
  const bad = await run(w2, ["claim", "--keystore", keystore, "--retry-minutes", "0"]);
  assert.match(bad.out, /Hata: --retry-minutes için pozitif bir tam sayı yaz/);
});

test("claim: a nonce below the address's previous one is raised once and retried", async () => {
  const reused = { success: false, outcome: "refused", status: 409, reason: "nonce_reused", error: "Faucet request failed: HTTP 409 - Nonce already used; sign a nonce greater than 9795611691629000000" };
  const w = world({ faucet: [reused, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /Faucet daha büyük bir talep numarası istedi/);
  assert.match(out, /Faucet kabul etti: 10 FLOP/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => c[1]);
  assert.deepEqual(nonces.slice(1), ["9795611691629000001"]);
});

test("an unreachable RPC gets a plain message", async () => {
  const w = world();
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (rpc) => {
    urls.push(rpc);
    throw new Error(`RPC unreachable: could not connect to ${rpc}: RPC unreachable: connection to ${rpc} timed out after 60 seconds`);
  } } };
  const start = w.clock.ms;
  const { code, out } = await run(w, ["status", "--keystore", keystore]);
  assert.equal(code, 1);
  assert.match(out, /Hata: FLOP ağına bağlanılamadı \(testnet\.flop\.network, flop-testnet-rpc\.publicnode\.com, flop-testnet-rpc\.rubynodes\.io\): ağ şu an çok yavaş/);
  assert.equal(process.env.FLOP_RPC_TIMEOUT_MS, "60000");
  // Each round tries the official endpoint, then the two backups; the rounds go again with growing pauses
  // (10, 20, 40, 60, 60, 60 s) for about five minutes before giving up. The backups are named in the first round only.
  assert.equal((out.match(/Ağa bağlanılamadı; \d+ sn sonra tekrar denenecek/g) ?? []).length, 6, out);
  assert.equal((out.match(/yanıt vermedi; yedek uç deneniyor/g) ?? []).length, 2, out);
  assert.equal(urls.length, 21);
  assert.deepEqual(urls.slice(0, 4), ["wss://testnet.flop.network", "wss://flop-testnet-rpc.publicnode.com", "wss://flop-testnet-rpc.rubynodes.io", "wss://testnet.flop.network"]);
  assert.equal(w.clock.ms - start, 250e3);
});

test("a named --rpc is used alone, without the backups", async () => {
  const w = world();
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (rpc) => {
    urls.push(rpc);
    throw new Error(`RPC unreachable: could not connect to ${rpc}: [object ErrorEvent]`);
  } } };
  const { code, out } = await run(w, ["status", "--keystore", keystore, "--rpc", "wss://rpc.example.org"]);
  assert.equal(code, 1);
  assert.match(out, /Hata: FLOP ağına bağlanılamadı \(wss:\/\/rpc\.example\.org\): ağ şu an çok yavaş/);
  assert.doesNotMatch(out, /yedek/);
  assert.equal(urls.length, 7);
  assert.ok(urls.every((u) => u === "wss://rpc.example.org"), urls.join(" "));
});

test("without --rpc, an official endpoint that does not connect falls back to a community one at once", async () => {
  const w = world();
  const create = w.deps.sdk.FlopClient.createWithKeypair;
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (rpc, ...a) => {
    urls.push(rpc);
    if (rpc === "wss://testnet.flop.network") throw new Error("RPC unreachable: could not connect to wss://testnet.flop.network: [object ErrorEvent]");
    return create(rpc, ...a);
  } } };
  const start = w.clock.ms;
  const { code, out } = await run(w, ["status", "--keystore", keystore]);
  assert.equal(code, 0, out);
  assert.deepEqual(urls, ["wss://testnet.flop.network", "wss://flop-testnet-rpc.publicnode.com"]);
  assert.match(out, /Ağa bağlanılıyor: wss:\/\/testnet\.flop\.network/);
  assert.match(out, /testnet\.flop\.network yanıt vermedi; yedek uç deneniyor: wss:\/\/flop-testnet-rpc\.publicnode\.com/);
  assert.match(out, /Yedek RPC ucuna bağlanıldı: wss:\/\/flop-testnet-rpc\.publicnode\.com \(FLOP testnet olduğu doğrulandı/);
  assert.match(out, /Bakiye: 2(\.0+)? FLOP/);
  assert.equal(w.clock.ms - start, 0, "no pause before a backup");
});

test("a backup serving another chain is left out; the next backup is used", async () => {
  const w = world();
  const create = w.deps.sdk.FlopClient.createWithKeypair;
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (rpc, ...a) => {
    urls.push(rpc);
    if (rpc === "wss://testnet.flop.network") throw new Error("RPC unreachable: could not connect to wss://testnet.flop.network: 1006:: Abnormal Closure");
    if (rpc === "wss://flop-testnet-rpc.publicnode.com") {
      throw Object.assign(new Error(`genesis mismatch: ${rpc} serves genesis 0x${"01".repeat(32)}, expected ${TESTNET_GENESIS}`), { code: "GENESIS_MISMATCH" });
    }
    return create(rpc, ...a);
  } } };
  const { code, out } = await run(w, ["status", "--keystore", keystore]);
  assert.equal(code, 0, out);
  assert.deepEqual(urls, ["wss://testnet.flop.network", "wss://flop-testnet-rpc.publicnode.com", "wss://flop-testnet-rpc.rubynodes.io"]);
  assert.match(out, /flop-testnet-rpc\.publicnode\.com başka bir zincir sunuyor; bu çalıştırmada kullanılmayacak/);
  assert.match(out, /Yedek RPC ucuna bağlanıldı: wss:\/\/flop-testnet-rpc\.rubynodes\.io/);
});

test("the official endpoint serving another chain stops at once, without trying the backups", async () => {
  const w = world();
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (rpc) => {
    urls.push(rpc);
    throw Object.assign(new Error(`genesis mismatch: ${rpc} serves genesis 0x${"01".repeat(32)}, expected ${TESTNET_GENESIS}`), { code: "GENESIS_MISMATCH" });
  } } };
  const { code, out } = await run(w, ["status", "--keystore", keystore]);
  assert.equal(code, 1);
  assert.deepEqual(urls, ["wss://testnet.flop.network"]);
  assert.match(out, /genesis mismatch/);
});

test("miners: the read-only connection falls back too", async () => {
  const w = world();
  const connect = w.deps.sdk.connectFlopApi;
  const urls = [];
  w.deps.sdk = { ...w.deps.sdk, connectFlopApi: async (rpc, ...a) => {
    urls.push(rpc);
    if (rpc === "wss://testnet.flop.network") throw new Error("RPC unreachable: could not connect to wss://testnet.flop.network: 503");
    return connect(rpc, ...a);
  } };
  const { code, out } = await run(w, ["miners", "--no-github"]);
  assert.equal(code, 0, out);
  assert.deepEqual(urls, ["wss://testnet.flop.network", "wss://flop-testnet-rpc.publicnode.com"]);
  assert.match(out, /Yedek RPC ucuna bağlanıldı: wss:\/\/flop-testnet-rpc\.publicnode\.com/);
});

test("claim: a rate-limited faucet (429 page) keeps the request for later and prints no HTML", async () => {
  const limited = { success: false, outcome: "refused", status: 429, error: "Faucet request failed: HTTP 429 - <!doctype html>\n<!--[if lt IE 7]> <html class=\"no-js ie6 oldie\" lang=\"en-US\"> <![endif]-->" };
  const w = world({ faucet: [limited] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /Faucet bu internet bağlantısını kısa süreliğine sınırladı \(HTTP 429/);
  assert.doesNotMatch(out, /doctype|<html/i);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 1, "no retry into a rate limit");
  assert.notEqual(journalOf().faucet, null, "the nonce is kept");
});

test("typos and stray words stop with a plain explanation; amounts accept a comma", async () => {
  const w = world();
  const typo = await run(w, ["spend", "--keystore", keystore, "--yes", "--budgte", "5"]);
  assert.equal(typo.code, 2);
  assert.match(typo.out, /Anlaşılmayan seçenek: --budgte\. Yazımı kontrol et/);
  const stray = await run(w, ["spend", "--keystore", keystore, "--yes", "--prompt", "merhaba", "dünya"]);
  assert.equal(stray.code, 2);
  assert.match(stray.out, /Komutta anlaşılmayan kelime var: dünya/);
  const bad = await run(w, ["miners", "--no-github", "--max-per-session", "3FLOP"]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /Hata: --max-per-session için bir FLOP tutarı yaz, ör\. 3 ya da 0\.9 \(yazılan: "3FLOP"\)/);
  const comma = await run(w, ["miners", "--no-github", "—max-per-session", "1,0"]);
  assert.equal(comma.code, 0, comma.out);
  assert.match(comma.out, /pc2-flop\.a8journey\.com +qwen\/qwen3-8b .* ödeme 0\.9000 FLOP/);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);
});

test("a wrong wallet path or the identity backup stops with a plain explanation", async () => {
  const w = world();
  const dir = mkdtempSync(join(tmpdir(), "kfa-wallet-"));
  const missing = await run(w, ["status", "--keystore", join(dir, "flop-wallet-XXXX.json")]);
  assert.equal(missing.code, 1);
  assert.match(missing.out, /Hata: Cüzdan dosyası bulunamadı: .*flop-wallet-XXXX\.json\. Komuttaki/);
  const backup = join(dir, "technocore-identity-test.json");
  writeFileSync(backup, JSON.stringify({ v: 1, did: "did:key:z6MkTest", ciphertext: "00" }));
  const wrong = await run(w, ["status", "--keystore", backup]);
  assert.equal(wrong.code, 1);
  assert.match(wrong.out, /Hata: Bu dosya bir FLOP cüzdan dosyası değil: .*technocore-identity-test\.json/);
  const notes = join(dir, "notes.txt");
  writeFileSync(notes, "not json");
  const en = await run(w, ["status", "--keystore", notes, "--lang", "en"]);
  assert.equal(en.code, 1);
  assert.match(en.out, /error: This is not a FLOP wallet file: .*notes\.txt/);
  assert.equal(w.calls.length, 0, "nothing is contacted");
});

test("claim --retry-minutes waits out a short 429, a lost connection and an unclear answer", async () => {
  const full = { success: false, outcome: "refused", status: 503, reason: "faucet_busy", error: "Faucet request failed: HTTP 503 - The claim queue is full. This attempt did not reach the faucet.", retryAfterSeconds: 1 };
  const limited = { success: false, outcome: "refused", status: 429, error: "Faucet request failed: HTTP 429 - error code: 1015", retryAfterSeconds: 60 };
  const lost = { success: false, outcome: "refused", error: "TypeError: fetch failed" };
  const unclear = { success: false, outcome: "unknown", error: "Faucet request outcome unknown: TypeError: fetch failed" };
  const w = world({ faucet: [full, limited, lost, unclear, full, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const start = w.clock.ms;
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
  assert.match(out, /Faucet çok sık istek uyarısı verdi \(HTTP 429\); 5 dakika bekleyip aynı talebi yeniden göndereceğim/);
  assert.match(out, /Faucet'e ulaşılamadı \(TypeError: fetch failed\); 60 sn sonra yeniden denenecek/);
  assert.match(out, /Faucet'in cevabı belirsiz \(Faucet request outcome unknown: TypeError: fetch failed\); aynı talep 60 sn sonra yeniden gönderilecek/);
  assert.match(out, /Faucet kabul etti: 10 FLOP \(işlem 0xok\)/);
  assert.doesNotMatch(out, /Faucet vermedi/);
  const nonces = w.calls.filter((c) => c[0] === "claim").map((c) => BigInt(c[1]));
  assert.equal(nonces.length, 6);
  assert.ok(nonces[0] < nonces[1], "a new nonce after a busy answer");
  assert.ok(nonces[1] === nonces[2] && nonces[2] === nonces[3] && nonces[3] === nonces[4], "the same request after a 429, a lost connection and an unclear answer");
  assert.ok(nonces[4] < nonces[5], "a new nonce after the next busy answer");
  assert.equal(w.clock.ms - start, (60 + 300 + 60 + 60 + 60) * 1000);
  assert.equal(journalOf().faucet, null);
});

test("claim: a faucet that cannot be reached is named plainly, and nothing is kept", async () => {
  const lost = { success: false, outcome: "refused", error: "TypeError: fetch failed" };
  const w = world({ faucet: [lost] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /Faucet'e ulaşılamadı \(TypeError: fetch failed\); talep gitmedi, hiçbir şey ödenmedi/);
  assert.doesNotMatch(out, /Faucet vermedi/);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 1);
  assert.equal(journalOf().faucet, null);
});

test("claim --retry-minutes runs at most 720 minutes and keeps the Mac awake; a plain claim does not", async () => {
  const w = world();
  let awake = 0;
  w.deps.keepAwake = () => {
    awake++;
    return true;
  };
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "999"]);
  assert.match(out, /meşgulse 720 dakika boyunca tekrar denenecek/);
  assert.match(out, /Mac bu deneme bitene kadar uykuya geçmeyecek; kapağı kapatma/);
  assert.match(out, /Faucet kabul etti: 10 FLOP/);
  assert.equal(awake, 1);
  const plain = await run(w, ["claim", "--keystore", keystore]);
  assert.doesNotMatch(plain.out, /uykuya/);
  assert.equal(awake, 1, "a plain claim leaves sleep alone");
});

test("claim finalizes a settling payment first; status and claim name one still in its window", async () => {
  const w = world();
  const ready = u8aToHex(randomBytes(32));
  const later = u8aToHex(randomBytes(32));
  w.chain.channels.set(ready, { state: "Settling", openedAt: 460900n, maxDuration: 1035n, escrow: parseFlop("0.9"), challengeEnd: w.chain.block - 1n });
  w.chain.channels.set(later, { state: "Settling", openedAt: 460900n, maxDuration: 1035n, escrow: parseFlop("0.9"), challengeEnd: w.chain.block + 5000n });
  const entry = (id, channelId) => ({ id, channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: "900000000000000000", status: "settling", createdAt: "2026-12-01T10:00:00.000Z" });
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels: [entry("a", ready), entry("b", later)] }));
  const status = await run(w, ["status", "--keystore", keystore]);
  assert.match(status.out, /Kayıt: 0 tamamlanmış oturum/, "a settling payment is not counted as done");
  assert.match(status.out, /Dikkat: 2 oturumun ödemesi henüz kesinleşmedi/);
  const claim = await run(w, ["claim", "--keystore", keystore]);
  assert.match(claim.out, /Ödeme kesinleştirildi: miner'a/);
  assert.match(claim.out, /Dikkat: 1 oturumun ödemesi henüz kesinleşmedi/);
  assert.match(claim.out, /Faucet kabul etti: 10 FLOP/);
  assert.deepEqual(w.calls.filter((c) => c[0] === "finalize" || c[0] === "claim").map((c) => c[0]), ["finalize", "claim"], "finalized before the claim");
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["settled", "settling"]);
});

test("claim: the faucet's own refusals stop at once and say why, even when they come as a 429", async () => {
  const at = "2026-12-02T09:30:00.000Z";
  const local = (iso, locale) => new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  const walletCap = { success: false, outcome: "refused", status: 429, reason: "agent_daily_cap", error: "Faucet request failed: HTTP 429 - This wallet already claimed in the last 24 hours", retryAfterSeconds: 43200, nextEligibleAt: at };
  const w = world({ faucet: [walletCap, walletCap] });
  const one = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "120"]);
  assert.ok(one.out.includes(`Bu cüzdan faucet'in 24 saatlik hibe sınırına ulaştı. Bir sonraki talep: ${local(at, "tr-TR")}`), one.out);
  assert.doesNotMatch(one.out, /çok sık istek/);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 1, "no retry into the wallet's own cap");
  assert.equal(journalOf().faucet, null);

  const shared = { success: false, outcome: "refused", status: 429, reason: "daily_cap", error: "Faucet request failed: HTTP 429 - Daily cap reached", retryAfterSeconds: 3600, nextFreeAt: at };
  const w2 = world({ faucet: [shared] });
  const two = await run(w2, ["claim", "--keystore", keystore]);
  assert.ok(two.out.includes(`Faucet'in herkes için ortak günlük sınırı doldu; hiçbir şey ödenmedi. ${local(at, "tr-TR")} sonrasında`), two.out);
  assert.notEqual(journalOf().faucet, null, "after the shared cap the same request goes again");

  const noSpend = { success: false, outcome: "refused", status: 403, reason: "agent_spend_missing", action: "fix_request", error: "Faucet request failed: HTTP 403 - The previous grant has no settled spend" };
  const w3 = world({ faucet: [noSpend] });
  const three = await run(w3, ["claim", "--keystore", keystore, "--lang", "en"]);
  assert.match(three.out, /No grant: the faucet sees less than 0\.425 FLOP of settled payments to independent miners since your last grant/);
  assert.doesNotMatch(three.out, /Cloudflare/);
  assert.equal(journalOf().faucet, null);
});

test("claim --retry-minutes stops at once when Cloudflare blocks the connection (403)", async () => {
  const blocked = { success: false, outcome: "refused", error: "Error: Faucet chain query failed: HTTP 403" };
  const w = world({ faucet: [blocked, blocked, blocked] });
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "120"]);
  assert.match(out, /Faucet'in önündeki Cloudflare bu bağlantıyı engelledi \(Error: Faucet chain query failed: HTTP 403\); talep faucet'e ulaşmadı/);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 1, "no retry into a block");
  assert.doesNotMatch(out, /ulaşılamadı \(/);
});

const feeProbe = (fees) => ({ system: { remark: () => ({ paymentInfo: async () => ({ partialFee: fees.length > 1 ? fees.shift() : fees[0] }) }) } });

test("spend: shows the network fee; high fees stop an unattended run, --ignore-fees goes ahead, rising fees stop the next session", async () => {
  const high = world();
  high.api.tx = feeProbe([parseFlop("0.02")]);
  const a = await run(high, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.1", "--sessions", "2"]);
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /Ağ ücreti şu an: kanal açma ~0\.1000 FLOP \(her oturumda\), oturum olmazsa iade ~0\.1600 FLOP daha \(ödemeye ek\)/);
  assert.match(a.out, /Ağ ücretleri şu an çok yüksek/);
  assert.match(a.out, /--ignore-fees ekle/);
  assert.equal(high.calls.filter((c) => c[0] === "session").length, 0, "nothing is opened while fees are this high");

  const b = await run(high, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.1", "--sessions", "2", "--ignore-fees"]);
  assert.equal(b.code, 0, b.out);
  assert.doesNotMatch(b.out, /çok yüksek/);
  assert.equal(high.calls.filter((c) => c[0] === "session").length, 2, b.out);

  const rising = world();
  rising.api.tx = feeProbe([parseFlop("0.001"), parseFlop("0.4")]);
  const c = await run(rising, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.2", "--sessions", "3"]);
  assert.equal(c.code, 0, c.out);
  assert.match(c.out, /kanal açma ~0\.0050 FLOP/);
  assert.match(c.out, /Ağ ücretleri yükseldi \(oturum başına ~2\.0000 FLOP\); harcama durduruldu/);
  assert.equal(rising.calls.filter((x) => x[0] === "session").length, 1, c.out);

  const low = world();
  low.api.tx = feeProbe([parseFlop("0.001")]);
  const d = await run(low, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.1", "--sessions", "2", "--lang", "en"]);
  assert.match(d.out, /Network fees right now: ~0\.0050 FLOP to open a channel \(every session\), ~0\.0080 FLOP more for the refund if a session fails/);
  assert.match(d.out, /Network fees: ~0\.0168 FLOP\./, "two opens at the world's 0.0084 FLOP each");
  assert.doesNotMatch(d.out, /very high/);
  assert.equal(low.calls.filter((x) => x[0] === "session").length, 2, d.out);
});

test("spend: the balance kept back covers the tip of the open and of its refund; --tip 0 keeps back the fees alone", async () => {
  // Fees known: 0.005 to open, 0.008 to refund. With the default tip a session needs its payment (0.05) and
  // 0.005 + 0.008 + 0.1 + 0.2 kept back; a wallet of 0.2 FLOP opens nothing. Without a tip the same wallet is enough.
  const w = world();
  w.api.tx = feeProbe([parseFlop("0.001")]);
  w.chain.balance = parseFlop("0.2");
  const tipped = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.match(tipped.out, /Bakiye yetersiz: 0\.2000 FLOP; bir oturum için ~0\.3630 FLOP gerekir/);
  assert.equal(w.calls.some((c) => c[0] === "session"), false, tipped.out);
  const plain = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--tip", "0"]);
  assert.match(plain.out, /\[1\] Tamam ✓/);
});

test("spend: the SDK's fee ceiling stops the run at once; nothing is paid and no miner is blamed", async () => {
  const w = world({ sessions: ["feeCap", "success", "success"] });
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "1", "--sessions", "3"]);
  assert.equal(code, 0, out);
  assert.match(out, /Ağ ücreti çarpanı şu an 62\.3x; FLOP'un SDK'sı 50x üstünde yeni oturum açmıyor\. Oturum açılmadı, para gitmedi\./);
  assert.equal(w.calls.filter((c) => c[0] === "session").length, 1, "no other miner is tried");
  assert.doesNotMatch(out, /Oturum olmadı|Üst üste/);
  assert.equal(existsJournal(), false, "nothing was submitted, nothing journaled");
  assert.match(out, /Yine de harcamak istersen komutun sonuna --max-fee-multiplier 100 ekle/);

  const raised = world({ sessions: ["feeCap"] });
  const r = await run(raised, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "1", "--max-fee-multiplier", "60"]);
  assert.match(r.out, /SDK'sı 50x üstünde yeni oturum açmıyor/);
  assert.doesNotMatch(r.out, /--max-fee-multiplier 100 ekle/, "no hint once the user set a ceiling");

  const en = world({ sessions: ["feeCap"] });
  const e = await run(en, ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "1", "--lang", "en"]);
  assert.match(e.out, /The network fee multiplier is 62\.3x right now; FLOP's SDK opens no new session above 50x\./);
});

/** The chain's fee multiplier for the test world, one value per read (the last one stays). */
const multiplierProbe = (values) => ({ nextFeeMultiplier: async () => ({ toString: () => String(values.length > 1 ? values.shift() : values[0]) }) });
const X = (n) => BigInt(Math.round(n * 10)) * 10n ** 17n;

test("spend above 50x: an attended run warns with the fee and asks; yes lifts the ceiling to 100x, no stops", async () => {
  const w = world({ sessions: ["success"] });
  w.chain.balance = parseFlop("10");
  w.api.query.transactionPayment = multiplierProbe([X(96.5)]);
  const priced = (fee) => () => ({ paymentInfo: async () => ({ partialFee: parseFlop(fee) }) });
  w.api.tx = { computeChannel: { forceOpen: priced("0.73"), timeout: priced("1.35") }, system: { remark: priced("0.15") } };
  const asked = [];
  w.deps.confirm = async (question) => {
    asked.push(question);
    return true;
  };
  const yes = await run(w, ["spend", "--keystore", keystore, "--no-github", "--sessions", "1", "--per-session", "1", "--max-per-session", "1.1", "--budget", "1"]);
  assert.equal(yes.code, 0, yes.out);
  assert.match(yes.out, /Ağ ücreti şu an: kanal açma ~0\.7300 FLOP \(her oturumda\), oturum olmazsa iade ~1\.3500 FLOP daha/, "priced on the real calls, not the remark");
  assert.match(yes.out, /Ağ ücreti çarpanı şu an 96\.5x\. 50 katın üstünde harcamayı tavsiye etmiyoruz: şu an her oturumda kanal açma ~0\.7300 FLOP, oturum olmazsa iade ~1\.3500 FLOP daha ücret ödenir/);
  assert.match(yes.out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: \d+\.\d+ FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  assert.deepEqual(asked.map((q) => q.split(" (")[0].slice(0, 30)), ["Yine de devam edilsin mi?", "Plan: miner'lara en çok 1.0000"]);
  assert.doesNotMatch(yes.out, /Ağ ücretleri şu an çok yüksek/, "one warning, not two");
  assert.deepEqual(w.calls.filter((c) => c[0] === "session").map((c) => c[4]), [100n * 10n ** 18n]);

  const n = world({ sessions: ["success"] });
  n.api.query.transactionPayment = multiplierProbe([X(96.5)]);
  n.api.tx = feeProbe([parseFlop("0.22")]);
  n.deps.confirm = async () => false;
  const no = await run(n, ["spend", "--keystore", keystore, "--no-github", "--sessions", "1"]);
  assert.match(no.out, /Yine de devam edilsin mi|İptal edildi\./);
  assert.match(no.out, /İptal edildi\./);
  assert.equal(n.calls.some((c) => c[0] === "session"), false, "nothing is paid");
});

test("spend above 50x: an unattended run does not go on unless the user set the ceiling; a rise during a run stops it", async () => {
  const w = world({ sessions: ["success", "success"] });
  w.chain.balance = parseFlop("10");
  w.api.query.transactionPayment = multiplierProbe([X(72)]);
  w.api.tx = feeProbe([parseFlop("0.17")]);
  const stopped = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(stopped.code, 0, stopped.out);
  assert.match(stopped.out, /Ağ ücreti çarpanı şu an 72x\. 50 katın üstünde harcamayı tavsiye etmiyoruz/);
  assert.match(stopped.out, /--yes ile çalışırken araç 50 katın üstünde harcamaz\. Yine de harcamak için komutun sonuna --max-fee-multiplier 100 ekle\./);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);

  const set = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--per-session", "0.5", "--budget", "1", "--max-fee-multiplier", "100"]);
  assert.equal(set.code, 0, set.out);
  assert.doesNotMatch(set.out, /tavsiye etmiyoruz|Ağ ücretleri şu an çok yüksek/, "a ceiling the user set accepts the fees under it");
  assert.deepEqual(w.calls.filter((c) => c[0] === "session").map((c) => c[4]), [100n * 10n ** 18n]);

  const rise = world({ sessions: ["success", "success"] });
  rise.api.query.transactionPayment = multiplierProbe([X(30), X(64)]); // at the start, then before the second session
  rise.api.tx = feeProbe([parseFlop("0.07")]);
  const r = await run(rise, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "2", "--per-session", "0.5", "--budget", "1", "--ignore-fees"]);
  assert.equal(rise.calls.filter((c) => c[0] === "session").length, 1, r.out);
  assert.match(r.out, /Ağ ücreti çarpanı şu an 64x\. 50 katın üstünde harcamayı tavsiye etmiyoruz/);
  assert.match(r.out, /Özet: 1 oturum tamam/);
});

test("spend --max-fee-multiplier hands the ceiling to the SDK; a bad value stops with a plain message", async () => {
  const w = world({ sessions: ["success", "success", "success"] });
  const plain = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(plain.code, 0, plain.out);
  const hundred = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--max-fee-multiplier", "100"]);
  assert.equal(hundred.code, 0, hundred.out);
  const comma = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--max-fee-multiplier", "96,5"]);
  assert.equal(comma.code, 0, comma.out);
  assert.deepEqual(w.calls.filter((c) => c[0] === "session").map((c) => c[4]), [undefined, 100n * 10n ** 18n, 9650n * 10n ** 16n]);
  for (const bad of ["150", "0.5", "çok"]) {
    const b = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--max-fee-multiplier", bad]);
    assert.equal(b.code, 1);
    assert.match(b.out, /Hata: --max-fee-multiplier için 1 ile 100 arasında bir sayı yaz, ör\. 100/);
  }
  assert.equal(w.calls.filter((c) => c[0] === "session").length, 3, "a bad value pays nothing");
});

test("a dropped connection is waited out; a long outage is named plainly", async () => {
  const w = world();
  const account = w.api.query.system.account;
  let drops = 2;
  w.api.query.system.account = async (...a) => {
    if (drops > 0) {
      drops--;
      throw new Error("WebSocket is not connected");
    }
    return account(...a);
  };
  const short = await run(w, ["status", "--keystore", keystore]);
  assert.equal(short.code, 0, short.out);
  assert.equal((short.out.match(/FLOP ağıyla bağlantı koptu; yeniden bağlanması bekleniyor \(en çok 15 dk\)/g) ?? []).length, 1);
  assert.match(short.out, /Bakiye: 2(\.0+)? FLOP/);

  w.api.query.system.account = async () => {
    throw new Error("No response received from RPC endpoint in 60s");
  };
  const start = w.clock.ms;
  const long = await run(w, ["status", "--keystore", keystore]);
  assert.equal(long.code, 1);
  assert.match(long.out, /Hata: FLOP ağıyla bağlantı uzun süredir yok \(wss:\/\/testnet\.flop\.network\)\. Ağ düzelince komutu yeniden çalıştır/);
  assert.ok(w.clock.ms - start >= 15 * 60e3, "it waited about 15 minutes first");
});

test("claim: a full faucet is asked again no sooner than its 10 s per-IP cooldown", async () => {
  const quick = { ...CAPACITY_FULL, retryAfterSeconds: 3 };
  const w = world({ faucet: [quick, { success: true, outcome: "accepted", amount: 10, txHash: "0xok" }] });
  const { out } = await run(w, ["claim", "--keystore", keystore]);
  assert.match(out, /10 sn sonra aynı talep yeniden gönderiliyor \(1\/4\)/);
  assert.match(out, /Faucet kabul etti: 10 FLOP/);
});

test("a newer version on GitHub is announced after the command, checked at most every 6 hours, and can be turned off", async () => {
  const w = world();
  let asked = 0;
  const base = w.deps.fetch;
  w.deps.fetch = async (url, init) => {
    if (String(url) === "https://api.github.com/repos/kriptolia/flop-agent/contents/package.json?ref=main") {
      asked++;
      assert.equal(init.headers.accept, "application/vnd.github.raw+json");
      return new Response(JSON.stringify({ name: "kriptolia-flop-agent", version: "0.2.0" }), { status: 200 });
    }
    return base(url, init);
  };
  const one = await run(w, ["status", "--keystore", keystore]);
  assert.equal(one.code, 0, one.out);
  assert.ok(one.out.includes(`Yeni sürüm var: 0.2.0 (sende ${VERSION}). Güncellemek için rehberde 9. adım`), one.out);
  const two = await run(w, ["status", "--keystore", keystore, "--lang", "en"]);
  assert.ok(two.out.includes(`A new version is out: 0.2.0 (you have ${VERSION})`), two.out);
  assert.equal(asked, 1, "cached for 6 hours");
  w.clock.ms += 7 * 3600e3;
  await run(w, ["status", "--keystore", keystore]);
  assert.equal(asked, 2, "asked again after 6 hours");
  process.env.KFA_NO_UPDATE_CHECK = "1";
  try {
    w.clock.ms += 7 * 3600e3;
    const off = await run(w, ["status", "--keystore", keystore]);
    assert.doesNotMatch(off.out, /Yeni sürüm/);
    assert.equal(asked, 2);
  } finally {
    delete process.env.KFA_NO_UPDATE_CHECK;
  }
  const quiet = await run(world(), ["status", "--keystore", keystore, "--no-github"]);
  assert.doesNotMatch(quiet.out, /Yeni sürüm/);
});

test("a network runtime this SDK does not know is explained: update the tool", async () => {
  const w = world();
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async () => {
    throw Object.assign(new Error("Unsupported runtime spec version 1014099; qualified spec versions are 1014042, 1014047. Upgrade @flop-labs/sdk to a release supporting this runtime."), { code: "RUNTIME_INCOMPATIBLE" });
  } } };
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github"]);
  assert.equal(code, 1);
  assert.ok(out.includes(`Hata: FLOP ağı güncellendi ve aracın bu sürümü (${VERSION}) yeni ağla çalışamıyor. Aracı güncelle (rehberde 9. adım)`), out);
  assert.match(out, /REHBER\.md#9-güncelleme/);
  assert.equal(w.calls.length, 0);
});

// ---------- 0.1.19 ----------

test("the first connection is tried again with growing pauses until the RPC answers", async () => {
  const w = world();
  const create = w.deps.sdk.FlopClient.createWithKeypair;
  let fails = 2;
  w.deps.sdk = { ...w.deps.sdk, FlopClient: { createWithKeypair: async (...a) => {
    if (fails > 0) {
      fails--;
      throw new Error("RPC unreachable: could not connect to wss://testnet.flop.network: disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure");
    }
    return create(...a);
  } } };
  const start = w.clock.ms;
  // A named endpoint is used alone, so the same endpoint is tried again after each pause.
  const { code, out } = await run(w, ["status", "--keystore", keystore, "--rpc", "wss://testnet.flop.network"]);
  assert.equal(code, 0, out);
  assert.match(out, /Ağa bağlanılamadı; 10 sn sonra tekrar denenecek \(en çok ~5 dk\)/);
  assert.match(out, /Ağa bağlanılamadı; 20 sn sonra tekrar denenecek/);
  assert.match(out, /Bakiye: 2(\.0+)? FLOP/);
  assert.equal(w.clock.ms - start, 30e3);
});

test("spend: --per-session alone sets the session size; a cap below every miner is named at once", async () => {
  const w = world();
  const big = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--per-session", "0.9", "--budget", "1"]);
  assert.equal(big.code, 0, big.out);
  const sessions = w.calls.filter((c) => c[0] === "session");
  assert.equal(sessions.length, 1, big.out);
  assert.equal(sessions[0][2], parseFlop("0.9"));
  assert.match(big.out, /\[1\] Tamam ✓/);

  const low = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--per-session", "0.01", "--max-per-session", "0.01"]);
  const hint = low.out.indexOf("Oturum sınırının (0.0100 FLOP) altında uygun miner yok.");
  assert.ok(hint !== -1, low.out);
  assert.ok(hint < low.out.indexOf("Uygun miner yok; 120 sn sonra"), "the cap is named before the first wait");
});

const EMPTY = {
  success: false, outcome: "unknown", status: 503, reason: "low_balance", retryAfterSeconds: 600,
  error: "Faucet request failed: HTTP 503 - The faucet is out of funds: its balance, less grants already reserved, is at its floor. It pays claims again after an operator refills it; retry later. This is not the shared daily limit.",
};

test("claim: an empty faucet keeps the same request; with --retry-minutes it is asked every 10 minutes until refilled", async () => {
  const answers = [EMPTY];
  const w = world({ faucet: answers });
  const plain = await run(w, ["claim", "--keystore", keystore]);
  assert.match(plain.out, /Faucet'in kasası şu an boş; FLOP operatörü doldurunca yeniden hibe veriyor \(bu günlük sınır değil\)/);
  assert.equal(claimsOf(w).length, 1, "a plain claim does not keep asking an empty faucet");
  assert.equal(journalOf().faucet.nonce, claimsOf(w)[0][1], "the request is kept");

  answers.push(EMPTY, EMPTY, EMPTY, { success: true, outcome: "accepted", amount: 30, txHash: "0xok" });
  const start = w.clock.ms;
  const patient = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
  assert.match(patient.out, /Faucet'in kasası boş \(FLOP operatörü dolduracak\); aynı talep 10 dk sonra yeniden gönderilecek, iki kez ödenmez/);
  assert.equal((patient.out.match(/Faucet'in kasası boş \(/g) ?? []).length, 1, "one line per half hour");
  assert.match(patient.out, /Faucet kabul etti: 30 FLOP \(işlem 0xok\)/);
  assert.equal(new Set(claimsOf(w).map((c) => c[1])).size, 1, "the same request every time");
  assert.equal(w.clock.ms - start, 3 * 600e3);
  assert.equal(journalOf().faucet, null);
});

const IP_CAP = { success: false, outcome: "refused", status: 429, reason: "ip_daily_budget", error: "Faucet request failed: HTTP 429 - ip_daily_budget", retryAfterSeconds: 5400 };

test("claim: an IP at its 3 grants a day says when the slot frees; --retry-minutes waits for it with the same request", async () => {
  const answers = [IP_CAP];
  const w = world({ faucet: answers });
  const plain = await run(w, ["claim", "--keystore", keystore]);
  assert.match(plain.out, /Bu internet bağlantısı \(IP\) 24 saatte 3 hibe sınırına ulaştı \(aynı bağlantıdaki tüm cüzdanlar sayılır\)\. İlk hak .+ civarı açılır/);
  assert.doesNotMatch(plain.out, /çok sık istek/);
  assert.equal(claimsOf(w).length, 1);

  answers.push(IP_CAP, { success: true, outcome: "accepted", amount: 12, txHash: "0xok" });
  const start = w.clock.ms;
  const patient = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "120"]);
  assert.match(patient.out, /ilk hak .+ civarı açılıyor\. O zamana kadar bekleyip aynı talebi göndereceğim/);
  assert.match(patient.out, /Faucet kabul etti: 12 FLOP/);
  assert.equal(w.clock.ms - start, (5400 + 5) * 1000);
  assert.equal(new Set(claimsOf(w).map((c) => c[1])).size, 1);

  answers.push({ ...IP_CAP, retryAfterSeconds: undefined });
  const unknown = await run(w, ["claim", "--keystore", keystore]);
  assert.match(unknown.out, /Birkaç saat sonra claim'i çalıştır ya da --retry-minutes ile bekleyerek dene/);
});

test("spend: a miner that never acknowledged, and its neighbours on the same server, are skipped for 6 hours", async () => {
  const w = world({ sessions: ["refundedBySdk"], github: `Operator: ${THIRD.address} at ${THIRD.endpoint}/` });
  const first = await run(w, ["spend", "--keystore", keystore, "--yes", "--sessions", "1"]);
  assert.match(first.out, /miner08\.95-216-35-23\.sslip\.io kanalı onaylamadı; 6 saat boyunca seçilmeyecek\./);
  assert.match(first.out, /Aynı sunucudaki 1 miner de 6 saat seçilmeyecek\./);
  const miners = () => w.calls.filter((c) => c[0] === "session").map((c) => c[1]);
  assert.deepEqual(miners(), [GOOD.address]);
  const cooling = JSON.parse(readFileSync(join(home, "miner-cooldown.json"), "utf8"));
  assert.ok(GOOD.address in cooling && "server:95-216-35-23" in cooling, JSON.stringify(cooling));

  const second = await run(w, ["spend", "--keystore", keystore, "--yes", "--sessions", "1"]);
  assert.match(second.out, /Son 6 saatte kanal onaylamayan miner'lar ve aynı sunucudakiler: 2 miner atlanıyor\./);
  assert.equal(miners()[1], THIRD.address, "miner02 on the same server is skipped too");
  assert.match(second.out, /\[1\] Tamam ✓/);

  w.clock.ms += 6 * 3600e3 + 1000;
  const third = await run(w, ["spend", "--keystore", keystore, "--yes", "--sessions", "1"]);
  assert.doesNotMatch(third.out, /atlanıyor/);
  assert.equal(miners()[2], GOOD.address);
});

test("spend: an open refunded for another reason does not cool the miner down", async () => {
  const w = world({ sessions: ["refused402"] });
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.doesNotMatch(out, /onaylamadı/);
});

test("spend: a network outage while escrow waits for its refund is waited out, and the refund goes out", async () => {
  const w = world({ sessions: ["stuck"] });
  const getHead = w.api.rpc.chain.getFinalizedHead;
  let outageUntil = null;
  w.api.rpc.chain.getFinalizedHead = async () => {
    if (outageUntil !== null && w.clock.ms < outageUntil) throw new Error("WebSocket is not connected");
    return getHead();
  };
  const runSession = w.deps.sdk.runDirectSession;
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    try {
      return await runSession(o);
    } finally {
      outageUntil = w.clock.ms + 40 * 60e3; // 40 minutes without the network, longer than the old 15
    }
  } };
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /Ağ hatası: WebSocket is not connected \(tekrar denenecek\)/);
  assert.match(out, /İade edildi: 0\.0500 FLOP \(işlem 0xrefund\)/);
  assert.doesNotMatch(out, /İade daha sonra/);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["refunded"]);
});

test("the polkadot client's connection noise becomes one short note; KFA_DEBUG shows it as it is", async () => {
  const w = world();
  const account = w.api.query.system.account;
  w.api.query.system.account = async (...a) => {
    console.error("2026-12-15 21:25:14", "         API-WS:", "disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure");
    console.error("2026-12-15 21:25:14", "       RPC-CORE:", "getFinalizedHead(): BlockHash:: WebSocket is not connected\nFailed WS Request: {\"method\":\"chain_getFinalizedHead\",\"params\":[]}");
    console.warn("2026-12-15 21:25:16", "         API-WS:", "disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure");
    return account(...a);
  };
  const quiet = await run(w, ["status", "--keystore", keystore]);
  assert.equal(quiet.code, 0, quiet.out);
  assert.doesNotMatch(quiet.out, /API-WS|RPC-CORE|Failed WS Request/);
  assert.equal((quiet.out.match(/FLOP ağıyla bağlantı koptu; araç kendisi yeniden bağlanıyor/g) ?? []).length, 1);
  process.env.KFA_DEBUG = "1";
  try {
    const raw = await run(w, ["status", "--keystore", keystore]);
    assert.match(raw.out, /API-WS: disconnected from/);
  } finally {
    delete process.env.KFA_DEBUG;
  }
  w.api.query.system.account = async (...a) => {
    console.error("2026-12-23 11:22:14", "       RPC-CORE:", "getFinalizedHead(): BlockHash:: -32999: RPC rate limit exceeded");
    return account(...a);
  };
  const busy = await run(w, ["status", "--keystore", keystore]);
  assert.equal((busy.out.match(/FLOP'un bağlantı noktası şu an çok yoğun; araç biraz bekleyip yeniden soruyor/g) ?? []).length, 1, busy.out);
  assert.doesNotMatch(busy.out, /RPC-CORE|bağlantı koptu/);
});

// ---------- 0.1.20 ----------

/** The task of the test wallet's nth session (its journal holds n channels before it). */
const taskOf = (n) => taskAt(taskOffset(agent.address) + n);

test("spend sends a task with a long data table by default, sized to the miner's rate and the model's context, another task every session; the screen shows only its first sentence", async () => {
  const w = world();
  // A real-size channel rate (edge-25 reserved 5438 per channel on 17 Dec): the table is then as long as the context allows.
  w.capacities.set(GOOD.address, { block: w.chain.block, cap: 76139n, reserved: 0n, rate: 5438n, free: 76139n, fits: true });
  const seen = [];
  const runDirect = w.deps.sdk.runDirectSession;
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    seen.push({ maxTokens: o.maxTokens, prompt: o.prompt });
    return runDirect(o);
  } };
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "2", "--budget", "0.1"]);
  assert.equal(code, 0, out);
  assert.equal(seen.length, 2);
  assert.ok(seen.every((x) => x.maxTokens === 1024));
  // No context in the test catalog: the known serving profile of qwen3-8b (40960) leaves room for the whole default.
  const table = 16000;
  for (const [i, x] of seen.entries()) {
    const task = taskOf(i);
    assert.ok(x.prompt.startsWith(task.question.tr), x.prompt.slice(0, 80));
    const tokens = estimateTokens(x.prompt);
    assert.ok(tokens > table - 100 && tokens < table + 600, `${task.id}: ${tokens}`);
    assert.ok(x.prompt.endsWith(" /no_think"));
    assert.ok(out.includes(`Soru: ${taskSummary(task, "tr")} (+ ~${table} token'lık veri tablosu)`), out);
    if (task.header) {
      assert.ok(x.prompt.includes(`\n${task.header}\n`));
      assert.ok(out.includes(task.header) === false, "the table stays off the screen");
    }
  }
  assert.notEqual(taskOf(0).id, taskOf(1).id, "every session gets another task");
  assert.deepEqual(journalOf().channels.map((c) => c.tasks), [[taskOf(0).id], [taskOf(1).id]]);
});

test("the table follows the catalog's context and shrinks for a slow channel rate; a tiny rate or --input-tokens 0 leaves it out", async () => {
  const catalog = new Map([["5Fminer|qwen/qwen3-32b-fp8", { flopPerGn: 20000000000n, gnPerToken: 66n }]]);
  catalog.contexts = new Map([["qwen/qwen3-14b", 40960], ["qwen/qwen3-32b-fp8", 16384]]);
  const s = { inputTokens: 16000, maxTokens: 1024 };
  const big = { block: 1n, cap: 76139n, reserved: 0n, rate: 5438n, free: 76139n, fits: true };
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: big }, s, catalog), 16000);
  assert.equal(inputTokensFor({ address: "5Fminer", model: "qwen/qwen3-32b-fp8", capacity: big }, s, catalog), 16384 - 1024 - 1500);
  // 2238 per block × 240 blocks settles ~537k G_n: at 30 G_n a token (× 1.3 for attention) that is ~13.8k tokens, less the reply.
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: { ...big, rate: 2238n } }, s, catalog), Math.floor((2238 * 240 * 10) / (30 * 13)) - 1024);
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: { ...big, rate: 100n } }, s, catalog), 0);
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: big }, { ...s, inputTokens: 0 }, catalog), 0);
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: null }, { ...s, inputTokens: 30000 }, catalog), 30000);
});

test("--input-tokens 0 goes back to the rotating detailed questions, --prompt sends only the user's text, and more than 30000 is refused", async () => {
  const w = world();
  w.capacities.set(GOOD.address, { block: w.chain.block, cap: 76139n, reserved: 0n, rate: 5438n, free: 76139n, fits: true });
  const seen = [];
  const runDirect = w.deps.sdk.runDirectSession;
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    seen.push(o.prompt);
    return runDirect(o);
  } };
  const plain = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "2", "--budget", "0.1", "--input-tokens", "0"]);
  assert.equal(plain.code, 0, plain.out);
  assert.ok(seen.every((x) => /ayrıntılı/i.test(x) && x.length < 400), JSON.stringify(seen));
  assert.notEqual(seen[0], seen[1], "the questions rotate");
  seen.length = 0;
  const own = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--budget", "0.05", "--prompt", "Kısa bir şiir yaz"]);
  assert.equal(own.code, 0, own.out);
  assert.deepEqual(seen, ["Kısa bir şiir yaz /no_think"]);
  const tooBig = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--input-tokens", "40000"]);
  assert.equal(tooBig.code, 1);
  assert.ok(tooBig.out.includes("--input-tokens en çok 30000 olabilir (yazılan: 40000)."), tooBig.out);
});

test("a miner whose capacity filled before the open is skipped with nothing submitted or paid, and the next miner gets the same session", async () => {
  // Read for the ranking, then when it is picked, then just before the open: it has filled up by the 2nd or the 3rd look.
  for (const full of [2, 3]) {
    const w = world();
    w.capacities.set(SECOND.address, { block: w.chain.block, cap: 1000n, reserved: 0n, rate: 100n, free: 1000n, fits: true });
    let gone = null;
    capacityReads(w, (miner, n) => {
      if (n === full && gone === null) gone = miner;
      return miner === gone ? { block: w.chain.block, cap: 1000n, reserved: 1000n, rate: 100n, free: 0n, fits: false, reason: "fully_reserved" } : undefined;
    });
    const before = w.chain.balance;
    const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--budget", "0.1"]);
    assert.equal(code, 0, out);
    assert.equal((out.match(/\S+ kanal açılmadan doldu \(zincirde boş kapasitesi kalmadı\); hiçbir şey ödenmeden sıradaki miner'a geçiliyor\./g) ?? []).length, 1, out);
    const sessions = w.calls.filter((c) => c[0] === "session").map((c) => c[1]);
    assert.equal(sessions.length, full - 1, out);
    if (full === 3) assert.equal(sessions[0], gone, "the SDK asked once more before it opened the channel");
    assert.notEqual(sessions.at(-1), gone);
    assert.match(out, /\[1\] Tamam ✓/);
    assert.doesNotMatch(out, /\[2\]/);
    assert.match(out, /Özet: 1 oturum tamam, 0 olmadı/);
    assert.ok(before - w.chain.balance < parseFlop("0.2"), "only one channel was opened");
  }
});

test("a miner that said it was not ready after the acknowledgement sits out 6 hours like one that never acknowledged", async () => {
  const w = world();
  const runDirect = w.deps.sdk.runDirectSession;
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    if (w.calls.filter((c) => c[0] === "session").length > 0) return runDirect(o);
    w.calls.push(["session", o.miner]);
    await o.beforeOpen?.();
    const channelId = u8aToHex(randomBytes(32));
    await o.onPrepared({ version: 1, channelId, sessionSeed: "0xsecretseed", escrow: o.maxFlop.toString(), miner: o.miner, model: o.model });
    w.chain.channels.set(channelId, { state: "Closed", openedAt: w.chain.block, maxDuration: 1035n, escrow: o.maxFlop, ackDeadline: w.chain.block + 120n });
    throw Object.assign(new Error("direct session failed; on-chain recovery failed"), {
      channelId: hexToU8a(channelId),
      cause: new AggregateError([new Error("miner /session/info model identity mismatch or not ready"), new Error("disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure")], "session and recovery errors"),
      diagnostics: { version: 1, failure: { stage: "session", code: "UNCLASSIFIED" }, recovery: { stage: "inspect_finalized", code: "UNCLASSIFIED", outcome: "unknown" } },
    });
  } };
  const first = w.calls.length;
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--budget", "0.05", "--no-wait"]);
  const miner = w.calls.slice(first).find((c) => c[0] === "session")[1];
  assert.match(out, /\S+ kanalı geç onayladı ya da hazır değildi; 6 saat boyunca seçilmeyecek\./);
  const cooling = JSON.parse(readFileSync(join(home, "miner-cooldown.json"), "utf8"));
  assert.ok(miner in cooling, JSON.stringify(cooling));
});

test("a failed session shows what lay under the SDK's summary: the stage, the session's own error and the recovery's", async () => {
  const w = world({ sessions: ["innerFail"] });
  const runDirect = w.deps.sdk.runDirectSession;
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    if (w.calls.filter((c) => c[0] === "session").length > 0) return runDirect(o);
    w.calls.push(["session", o.miner]);
    await o.beforeOpen?.();
    const channelId = u8aToHex(randomBytes(32));
    await o.onPrepared({ version: 1, channelId, sessionSeed: "0xsecretseed", escrow: o.maxFlop.toString(), miner: o.miner, model: o.model });
    w.chain.channels.set(channelId, { state: "Closed", openedAt: w.chain.block, maxDuration: 1035n, escrow: o.maxFlop, ackDeadline: w.chain.block + 120n });
    throw Object.assign(new Error("direct session failed; on-chain recovery failed"), {
      channelId: hexToU8a(channelId),
      cause: new AggregateError([new Error("channel refunded: verified work cannot settle within its calibrated lifetime"), new Error("settle rejected: ZeroCapacity")], "session and recovery errors"),
      diagnostics: { version: 1, failure: { stage: "settlement", code: "UNCLASSIFIED" }, recovery: { stage: "force_settle", code: "TRANSACTION_FINALIZED_FAILED", outcome: "rejected" } },
    });
  } };
  const { out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--budget", "0.05", "--no-wait"]);
  assert.ok(out.includes("Ayrıntı (settlement/UNCLASSIFIED): channel refunded: verified work cannot settle within its calibrated lifetime | settle rejected: ZeroCapacity"), out);
  const journal = JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));
  assert.ok(journal.channels.some((c) => c.errorDetail?.includes("ZeroCapacity")));
});

test("a second command on the same wallet stops while another one runs; status only reads; a stale lock is taken over", async () => {
  const w = world();
  const lock = join(home, `lock-${agent.address}.json`);
  writeFileSync(lock, JSON.stringify({ pid: process.ppid, command: "claim", at: "2026-12-17T10:00:00Z" }));
  const busy = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(busy.code, 1);
  assert.ok(busy.out.includes(`Hata: Bu cüzdanla başka bir kfa komutu çalışıyor (claim, PID ${process.ppid}).`), busy.out);
  assert.equal(w.calls.some((c) => c[0] === "session"), false);
  const status = await run(w, ["status", "--keystore", keystore]);
  assert.equal(status.code, 0, status.out);
  assert.match(status.out, /Not: bu cüzdanla şu an başka bir komut çalışıyor \(claim, PID \d+\); bilgiler yalnız okunuyor\./);

  writeFileSync(lock, JSON.stringify({ pid: 4194999, command: "claim", at: "2026-12-17T10:00:00Z" }));
  const stale = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(stale.code, 0, stale.out);
  assert.match(stale.out, /\[1\] Tamam ✓/);
  assert.equal(existsSync(lock), false, "the lock goes when the command ends");
});

test("claim: a queued grant that lands while later answers say capacity full is seen in the balance", async () => {
  const w = world({ faucet: [STILL_PENDING, CAPACITY_FULL, CAPACITY_FULL, CAPACITY_FULL] });
  const claim = w.deps.sdk.claimTestnetAgentFunds;
  let n = 0;
  w.deps.sdk = { ...w.deps.sdk, claimTestnetAgentFunds: async (...a) => {
    n++;
    if (n === 2) w.chain.balance += parseFlop("10"); // the faucet pays the queued claim
    return claim(...a);
  } };
  const { code, out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
  assert.equal(code, 0, out);
  assert.match(out, /Hibe cüzdana geldi: \+10\.0000 FLOP \(talep sıradaydı/);
  assert.doesNotMatch(out, /Talep faucet'in sırasında; hibe sırası gelince/);
  assert.equal(claimsOf(w).length, 2, "it stops as soon as the grant shows");
  assert.equal(journalOf().faucet, null);
});

test("claim: a saved request already paid in an earlier run makes way for a new request", async () => {
  const w = world({ faucet: [{ success: false, outcome: "unknown", error: "timeout" }] });
  const first = await run(w, ["claim", "--keystore", keystore]);
  assert.match(first.out, /Faucet sonucu belirsiz/);
  const saved = journalOf().faucet.nonce;
  // Meanwhile that request was paid (the balance already holds it): asked again, it answers "accepted" for the old grant.
  const answers = [
    { amount: 54, txHash: "0xold", pays: false },
    { amount: 12, txHash: "0xnew", pays: true },
  ];
  const asked = [];
  w.deps.sdk = {
    ...w.deps.sdk,
    claimTestnetAgentFunds: async (address, cfg) => {
      await cfg.sign(new TextEncoder().encode(`claim ${cfg.nonce}`));
      const r = answers.shift();
      asked.push(cfg.nonce);
      if (r.pays) w.chain.balance += parseFlop(String(r.amount));
      return { success: true, outcome: "accepted", amount: r.amount, txHash: r.txHash, nonce: cfg.nonce };
    },
    waitForAvailableBalance: async (_api, _address, min) => Number(w.chain.balance) / 1e18 >= min,
  };
  const second = await run(w, ["claim", "--keystore", keystore]);
  assert.equal(second.code, 0, second.out);
  assert.match(second.out, /Faucet kabul etti: 54 FLOP \(işlem 0xold\)/);
  assert.match(second.out, /Bu talebin hibesi daha önce gelmiş \(bakiye değişmedi\); son harcama için yeni bir talep gönderiliyor/);
  assert.match(second.out, /Faucet kabul etti: 12 FLOP \(işlem 0xnew\)/);
  assert.equal(asked.length, 2);
  assert.equal(asked[0], saved, "the saved request first");
  assert.notEqual(asked[1], saved, "then a new one");
  assert.equal(journalOf().faucet, null);
});

// ---------- multi-turn sessions (--turns) ----------

const TARIFF = 41335978835n; // testnet unconsentedReservationTariff
function longWorld(long = {}) {
  const w = world({ long });
  w.api.consts.computeChannel.unconsentedReservationTariff = TARIFF;
  w.capacities.set(GOOD.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  return w;
}
const longArgs = (...more) => ["spend", "--keystore", keystore, "--yes", "--no-github", "--turns", "3", "--sessions", "1", "--budget", "1", "--max-per-session", "0.6", ...more];

test("--turns: one bare-opened channel, a short first turn, then the table and follow-ups, paced, and a paid cooperative close", async () => {
  const w = longWorld();
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  const cfg = w.longState.cfg;
  assert.equal(cfg.miner, GOOD.address);
  assert.equal(cfg.maxTurns, 6, "the warm-up, 3 turns and two spare");
  // 3 turns of ~1.47M G_n at 20000 G_n a block, then the 300-block turn timeout and a 40-block margin.
  assert.ok(cfg.windowSeconds > 500 && cfg.windowSeconds < 620, String(cfg.windowSeconds));
  assert.match(out, /\[1\] miner08\.95-216-35-23\.sslip\.io · qwen\/qwen3-8b · çok turlu: 3 tur planlandı · pencere \d+ blok/);
  assert.match(out, /Kanal açık \(0x[0-9a-f]{64}\)\. Miner yanıt verdi: hazırım/);
  const turns = w.longState.turns;
  assert.equal(turns[0].env.max_tokens, 64);
  assert.match(turns[0].env.messages[0].content, /hazırım.* \/no_think$/);
  assert.ok(turns[0].env.messages[0].content.length < 250);
  assert.equal(turns[1].env.messages.length, 1);
  const task = taskOf(0);
  assert.ok(turns[1].env.messages[0].content.startsWith(task.question.tr));
  assert.ok(estimateTokens(turns[1].env.messages[0].content) > 30000);
  assert.ok(turns[1].env.messages[0].content.endsWith("Şimdi yalnızca en önemli bulguları ver; ayrıntıları sonraki sorularda soracağım. Yanıtını kısa tut: birkaç cümle ya da kısa bir liste, düz metin olarak. /no_think"));
  assert.ok(out.includes(`     Görev: ${taskSummary(task, "tr")} (+ ~`), out);
  // Later turns carry the table turn, its answer (reasoning removed) and the new question.
  const third = turns.at(-1).env.messages;
  assert.equal(third[0].content, turns[1].env.messages[0].content);
  assert.equal(third[1].role, "assistant");
  assert.equal(third[1].content, "Aylık ortalama 12,4 °C; en yağışlı ay Mart.");
  const asked = turns.slice(2).map((x) => x.env.messages.at(-1).content);
  assert.equal(new Set(asked).size, asked.length, "each follow-up asks something else");
  // Long prompts, short replies: 256 tokens by default, and every question asks for a short answer.
  assert.ok(turns.slice(1).every((x) => x.env.max_tokens === 256));
  assert.ok(turns.slice(1).every((x) => x.env.messages.at(-1).content.endsWith("Yanıtını kısa tut: birkaç cümle ya da kısa bir liste, düz metin olarak. /no_think")));
  // The table goes out right after the short turn: an unused-looking channel is what miners take back (22 December).
  assert.ok(turns[1].elapsed <= 15n, `the table waited ${turns[1].elapsed} blocks`);
  assert.ok(turns[1].worst > turns[1].allow * turns[1].elapsed, "ahead of the channel's allowance");
  // Later turns wait until the channel can pay for the work before them, not for their own; the close waits for all.
  for (const x of turns.slice(2)) {
    assert.ok(x.allow * x.elapsed >= x.before, "the work so far is covered");
    assert.ok(x.allow * (x.elapsed - 30n) < x.before, "sent as soon as it is");
  }
  assert.match(out, /1\. tur ✓ \d+ G_n · toplam \d+ G_n · voucher ≈ 0\.\d{6} · \d+ sn/);
  assert.match(out, /2\. tur için ~\d+ dk bekleniyor/);
  const closed = w.longState.closed;
  assert.ok(closed && closed.turns >= 3, JSON.stringify(closed, (k, v) => (typeof v === "bigint" ? String(v) : v)));
  assert.match(out, new RegExp(`Tamam ✓ çok turlu oturum kapandı: ${closed.turns - 1} tur, işlenen hesaplama ${closed.agg} G_n`), "the warm-up is not counted");
  assert.ok(turns.at(-1).allow * closed.elapsed >= closed.agg, "closed once the channel can pay for everything");
  assert.ok(closed.left >= 100n, `room left for the close: ${closed.left} blocks`);
  // The session banks its work after the planned turns.
  assert.equal(closed.turns - 1, 3);
  assert.match(out, /Planlanan turlar tamam; yapılan iş kaybolmasın diye kanal, hepsini ödeyebildiği anda kapatılacak\./);
  assert.match(out, /Kapatmadan önce ~\d+ dk bekleniyor: kanal işlenen hesaplamayı ancak süresi geldikçe öder \(blok \d+ \/ \d+\)\./);
  assert.match(out, new RegExp(`İşlenen hesaplama: ${closed.agg} G_n`));
  const journal = JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));
  const entry = journal.channels.at(-1);
  assert.equal(entry.kind, "long");
  assert.equal(entry.status, "settled");
  assert.equal(entry.cooperative, true);
  assert.equal(entry.aggregateGn, String(closed.agg));
  assert.equal(entry.escrow, String(closed.escrow));
  assert.equal(entry.turns, closed.turns);
  assert.equal(w.chain.balance, start - closed.escrow - OPEN_FEE);
});

test("--turns: a turn that fails mid-session leaves the channel to its timeout; recover refunds it once the window is over", async () => {
  const w = longWorld({ failAt: 2 });
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /2\. tur olmadı: miner stream ended before the terminal receipt/);
  assert.match(out, /miner08\.95-216-35-23\.sslip\.io turu yarıda kesti; 6 saat boyunca seçilmeyecek\./);
  assert.match(out, /\[1\] Kanal kapanışı doğrulanamadı \(turn failed; left for timeout refund or the miner's force settlement\)\. 1 tur, \d+ G_n işlendi/);
  const journal = JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));
  const entry = journal.channels.at(-1);
  assert.equal(entry.status, "failed");
  assert.ok(entry.channelId);
  const channel = w.chain.channels.get(entry.channelId);
  assert.equal(channel.state, "Open");
  w.chain.block = channel.openedAt + channel.maxDuration + 1n;
  const back = await run(w, ["recover", "--keystore", keystore, "--send"]);
  assert.equal(back.code, 0, back.out);
  assert.deepEqual(w.calls.filter((c) => c[0] === "timeout").map((c) => c[1]), [entry.channelId]);
});

test("--turns: a miner whose session cannot open costs nothing and the next miner gets the session", async () => {
  let opens = 0;
  const w = longWorld({ openError: () => (opens++ === 0 ? new Error("miner registration is not active at finality") : null) });
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const start = w.chain.balance;
  // PRICEY was paid only for 0.9 FLOP sessions (its minimum), so the cap lets it in.
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılmadı \(miner registration is not active at finality\); ödeme yapılmadı/);
  const starts = [...out.matchAll(/\[1\] (\S+) · qwen\/qwen3-8b · çok turlu/g)].map((m) => m[1]);
  assert.equal(starts.length, 2);
  assert.notEqual(starts[0], starts[1], "the next miner");
  assert.equal(opens, 2);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.equal(w.chain.balance, start - w.longState.closed.escrow - OPEN_FEE, "only the second miner's session was paid");
});

test("--turns: a turn refused before it was served is sent once more, shorter", async () => {
  const w = longWorld({ rejectAt: 1 });
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Miner turu reddetti; geçmiş kısaltılıp bir kez daha deneniyor\./);
  const tables = w.longState.turns.filter((x) => x.env.messages.length === 1 && x.env.max_tokens === 256);
  assert.equal(tables.length, 2);
  assert.ok(tables[1].env.messages[0].content.length < tables[0].env.messages[0].content.length * 0.75);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
});

test("--turns: the first Ctrl+C stops after the running turn and still closes the channel paid", async () => {
  const w = longWorld({ stopAt: 1 });
  const { code, out } = await run(w, longArgs("--sessions", "3"));
  assert.equal(code, 0, out);
  assert.match(out, /Durduruluyor: süren tur bitince kanal kapatılacak/);
  assert.match(out, /Durdurma istendi; yeni tur yok\./);
  assert.equal(w.longState.closed.turns, 2, "the warm-up and the table turn");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 1 tur/);
  assert.doesNotMatch(out, /\[2\]/, "no further session");
  assert.equal(process.listenerCount("SIGINT"), 0, "the handler is gone after the run");
});

test("--turns: refused with --prompt or --input-tokens 0, or outside 2–40; miners too slow or too dear say why", async () => {
  const w = longWorld();
  let r = await run(w, longArgs("--prompt", "Merhaba"));
  assert.notEqual(r.code, 0);
  assert.match(r.out, /--turns veri tablosuyla çalışır/);
  r = await run(w, longArgs("--input-tokens", "0"));
  assert.match(r.out, /--turns veri tablosuyla çalışır/);
  r = await run(w, ["spend", "--keystore", keystore, "--yes", "--turns", "41"]);
  assert.match(r.out, /--turns için 2 ile 40 arasında bir tam sayı yazın \(yazılan: 41\)/);
  // A cap below two turns' window: the plan says what it would take.
  const slow = longWorld();
  r = await run(slow, ["spend", "--keystore", keystore, "--yes", "--no-github", "--all", "--turns", "3", "--sessions", "1", "--budget", "1", "--max-per-session", "0.1"]);
  assert.match(r.out, /miner08\.95-216-35-23\.sslip\.io: en az 0\.\d{4} FLOP gerekiyor \(oturum sınırının üstünde\)/);
  assert.match(r.out, /pc2-flop\.a8journey\.com: kanal hızı düşük: iki tur bile en uzun oturum süresine sığmıyor/);
});

test("--turns: a miner that does not serve the channel it was opened for leaves it to its timeout, and the run stops after two such", async () => {
  const w = longWorld({ connectError: new Error("miner has no channel authentication challenge") });
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  w.chain.balance = parseFlop("5");
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açıldı ama miner hizmet vermedi: miner has no channel authentication challenge/);
  assert.match(out, /\[1\] Miner kanalda hizmet vermedi; ödeme kanalda kilitli ve pencere bitince \(~\d+ dk\) iade edilir/);
  assert.doesNotMatch(out, /Kanal kapatılıyor/, "no cooperative close to wait for");
  assert.match(out, /pc2-flop\.a8journey\.com açılan kanalda hizmet vermedi; 6 saat boyunca seçilmeyecek\.|miner08\.95-216-35-23\.sslip\.io açılan kanalda hizmet vermedi/);
  assert.match(out, /Üst üste 2 oturum olmadı|2 oturum/);
  const journal = JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));
  const failed = journal.channels.filter((c) => c.kind === "long" && c.status === "failed");
  assert.equal(failed.length, 2, "two channels wait for their refunds");
  assert.ok(failed.every((c) => w.chain.channels.get(c.channelId)?.state === "Open"));
});

test("--turns: a miner that refuses for its minimum is not cooled down; its server keeps the minimum, and the next session pays it", async () => {
  const refusal = 'https://miner08.95-216-35-23.sslip.io/session/open → 402 {"error":"escrow_below_miner_minimum","minEscrowFlop":"1.5","actualEscrowFlop":"0.464","recommendedEscrowFlop":"5.0","feeMultiplier":100,"whaleTier":false}';
  const w = longWorld({ connectError: new Error(refusal) });
  w.chain.balance = parseFlop("10");
  const first = await run(w, longArgs("--max-per-session", "2", "--budget", "4"));
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /\[1\] Miner bu ödemeyle hizmet vermiyor: kanal başına en az 1\.5000 FLOP istiyor \(bu kanal 0\.\d{4} FLOP/);
  assert.match(first.out, /Bu miner oturum başına en az 1\.5000 FLOP istiyor/);
  assert.match(first.out, /Aynı işletmecinin öteki \d+ miner'ı için de bu asgari tutar hatırlanacak\./);
  assert.doesNotMatch(first.out, /6 saat boyunca seçilmeyecek/, "a minimum is not a fault");
  const minimums = JSON.parse(readFileSync(join(home, "miner-minimums.json"), "utf8"));
  assert.equal(minimums[GOOD.address].min, parseFlop("1.5").toString());
  assert.equal(minimums[SECOND.address].min, parseFlop("1.5").toString(), "the same server's miner");
  // Next run: the minimum is escrowed (above the window's floor), and the window it pays for holds more turns.
  w.longState.connectError = null;
  const second = await run(w, longArgs("--max-per-session", "2", "--budget", "4"));
  assert.equal(second.code, 0, second.out);
  assert.equal(w.longState.cfg.minChannelPlanck, parseFlop("1.5"));
  assert.equal(w.longState.closed.escrow, parseFlop("1.5"));
  // The minimum is paid, but the session still banks its work after the 3 turns asked.
  const planned = Number(/çok turlu: (\d+) tur planlandı/.exec(second.out)[1]);
  assert.equal(planned, 3);
  assert.match(second.out, /ödeme 1\.5000 FLOP/);
  assert.match(second.out, /Tamam ✓ çok turlu oturum kapandı/);
});

test("recover: a refund that hardly pays for its fee is not sent", async () => {
  const w = longWorld({ failAt: 1 });
  const { code } = await run(w, longArgs());
  assert.equal(code, 0);
  const journal = JSON.parse(readFileSync(join(home, `journal-${agent.address}.json`), "utf8"));
  const entry = journal.channels.at(-1);
  const channel = w.chain.channels.get(entry.channelId);
  w.chain.block = channel.openedAt + channel.maxDuration + 1n;
  // At 100x a timeout costs more than this small channel holds.
  w.api.tx = { computeChannel: { timeout: () => ({ paymentInfo: async () => ({ partialFee: channel.escrow + 1n }) }) } };
  const back = await run(w, ["recover", "--keystore", keystore, "--send"]);
  assert.equal(back.code, 0, back.out);
  assert.match(back.out, /İade ücreti şu an \(~\d+\.\d{4} FLOP\) kanaldaki tutara \(\d+\.\d{4} FLOP\) göre çok yüksek; iade gönderilmedi/);
  assert.match(back.out, /iade ücreti kanaldaki tutara göre çok yüksek; ücret düşünce gönderilir/);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 0);
  // Nor is one that returns only a little more than its fee: the fee can rise until a block takes it (22 December:
  // priced at ~1.14 FLOP, paid 1.39, returned 1.15).
  w.api.tx = { computeChannel: { timeout: () => ({ paymentInfo: async () => ({ partialFee: (channel.escrow * 78n) / 100n }) }) } };
  assert.match((await run(w, ["recover", "--keystore", keystore, "--send"])).out, /göre çok yüksek; iade gönderilmedi/);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 0);
  // Once fees fall it goes out; the refund's own tip counts as part of what it costs (0.1.28).
  w.api.tx = { computeChannel: { timeout: () => ({ paymentInfo: async () => ({ partialFee: (channel.escrow * 76n) / 100n }) }) } };
  assert.ok(((channel.escrow * 76n) / 100n + parseFlop("0.2")) * 130n > channel.escrow * 100n, "with the default tip it is still not worth it");
  assert.match((await run(w, ["recover", "--keystore", keystore, "--send"])).out, /göre çok yüksek; iade gönderilmedi/);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 0);
  const later = await run(w, ["recover", "--keystore", keystore, "--send", "--tip", "0"]);
  assert.equal(later.code, 0, later.out);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 1);
});

test("refunds that cost more than they return are said in one line before a claim or a run, however many channels wait", async () => {
  const w = world({ faucet: Array.from({ length: 3 }, () => ({ success: true, outcome: "accepted", amount: 10, txHash: "0xgrant" })) });
  const row = (id, escrow) => {
    const channelId = u8aToHex(randomBytes(32));
    w.chain.channels.set(channelId, { state: "Open", openedAt: 460000n, maxDuration: 600n, escrow });
    return { id, channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: String(escrow), status: "failed", createdAt: "2026-11-30T12:00:00.000Z" };
  };
  const write = (channels) => writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels }));
  w.api.tx = { computeChannel: { timeout: () => ({ paymentInfo: async () => ({ partialFee: parseFlop("1.392") }) }) } };
  const rows = [row("a", parseFlop("0.2939")), row("b", parseFlop("1.15")), row("c", parseFlop("1"))];
  write(rows);
  const line = /3 eski kanalda toplam 2\.4439 FLOP bekliyor: iade ücreti şu an \(~1\.3920 FLOP\) her birindeki tutara göre çok yüksek, iade gönderilmedi/g;
  const claim = await run(w, ["claim", "--keystore", keystore]);
  assert.equal(claim.code, 0, claim.out);
  assert.equal((claim.out.match(line) ?? []).length, 1, claim.out);
  assert.doesNotMatch(claim.out, /kanaldaki tutara/);
  const spend = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal((spend.out.match(line) ?? []).length, 1, spend.out);
  write(rows.slice(0, 1));
  const one = await run(w, ["claim", "--keystore", keystore]);
  assert.match(one.out, /İade ücreti şu an \(~1\.3920 FLOP\) kanaldaki tutara \(0\.2939 FLOP\) göre çok yüksek; iade gönderilmedi/);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 0);
});

test("a refund sent before a run whose outcome was not seen in time is said; one that was refused is not", async () => {
  const w = world();
  const channelId = u8aToHex(randomBytes(32));
  w.chain.channels.set(channelId, { state: "Open", openedAt: 460000n, maxDuration: 600n, escrow: parseFlop("3") });
  const row = { id: "a", channelId, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: String(parseFlop("3")), status: "failed", createdAt: "2026-11-30T12:00:00.000Z" };
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels: [row] }));
  w.net.refundError = Object.assign(new Error("Transaction outcome unconfirmed after 120 s"), { code: "TRANSACTION_UNCONFIRMED" });
  const late = await run(w, ["claim", "--keystore", keystore]);
  assert.equal(late.code, 0, late.out);
  assert.ok(late.out.includes(`İade gönderildi ama ağ geç kesinleştirdiği için sonucu görülemedi (kanal ${channelId.slice(0, 10)}…); sonraki komutta yeniden bakılacak.`), late.out);
  assert.equal(journalOf().channels[0].status, "failed", "looked at again by the next command");
  w.net.refundError = new Error("refusing to sign: the finalized head is stale");
  const refused = await run(w, ["claim", "--keystore", keystore]);
  assert.doesNotMatch(refused.out, /İade gönderildi/);
  w.net.refundError = null;
  const paid = await run(w, ["claim", "--keystore", keystore]);
  assert.match(paid.out, /İade edildi: 3\.0000 FLOP/);
  assert.equal(w.calls.filter((c) => c[0] === "timeout?").length, 2);
});

test("claim: a connection that drops right after the grant is waited out quietly: no stack traces, no second claim", async () => {
  // A request saved by an earlier run, as in Atilla's claim of 22 December.
  const w = world({ faucet: [{ success: false, outcome: "unknown", error: "timeout" }, { success: true, outcome: "accepted", amount: 20, txHash: "0xgrant" }] });
  await run(w, ["claim", "--keystore", keystore]);
  const account = w.api.query.system.account;
  let down = 0;
  const claim = w.deps.sdk.claimTestnetAgentFunds;
  w.deps.sdk = { ...w.deps.sdk, claimTestnetAgentFunds: async (...a) => {
    down = 45; // longer than the tool waits for the balance
    return claim(...a);
  } };
  w.api.query.system.account = async (...a) => {
    if (down > 0 && down--) throw new Error("WebSocket is not connected\nFailed WS Request: {\"method\":\"state_queryStorageAt\"}");
    return account(...a);
  };
  const { code, out } = await run(w, ["claim", "--keystore", keystore]);
  assert.equal(code, 0, out);
  assert.match(out, /Faucet kabul etti: 20 FLOP \(işlem 0xgrant\)/);
  assert.doesNotMatch(out, /Failed to check balance|Failed WS Request|state_queryStorageAt|daha önce gelmiş/);
  assert.match(out, /Bakiye: 22\.000000 FLOP/);
  assert.equal(w.calls.filter((c) => c[0] === "claim").length, 2);
});

test("--turns: an open that lands as a failed transaction (capacity filled first) says its fee was paid, and the next miner gets the session", async () => {
  let opens = 0;
  const w = longWorld({ openTxFails: () => (opens++ === 0 ? new Error("computeChannel.MinerCapacityFullyReserved: D-0542: the miner's live capacity reservations leave no room for this channel's rate.") : null) });
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılamadı \(computeChannel\.MinerCapacityFullyReserved: D-0542[^)]*\); ödeme yapılmadı ama açma işleminin ücreti ödendi\. Sıradaki miner deneniyor\./);
  assert.doesNotMatch(out, /Kanal açıldı ama miner hizmet vermedi/);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
});

test("--turns: a turn that kept the miner busy past 150 s ends the session after it, closed and paid", async () => {
  // Turn indexes count the warm-up as 0: the table turn is 1, the next one 2.
  const w = longWorld({ busyMs: { 0: 3000, 1: 140000, 2: 209000 } });
  const { code, out } = await run(w, longArgs("--turns", "6", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /1\. tur ✓ .* · 14\d sn/, "140 s is under the limit");
  assert.match(out, /Miner yavaşladı \(son tur 209 sn\); yapılan iş kaybolmasın diye kanal şimdi kapatılıyor\./);
  assert.match(out, /miner08\.95-216-35-23\.sslip\.io çok yavaş; sonraki oturumlar başka miner'a gitsin diye 6 saat seçilmeyecek\./);
  assert.doesNotMatch(out, /3\. tur gönderiliyor/);
  assert.equal(w.longState.closed.turns, 3, "the warm-up and two turns, closed cooperatively");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 2 tur/);
});

// ---------- 0.1.24: opens the SDK refused to sign ----------

const STALE = "the RPC node's finalized head is 42.184 s old (limit 16 s, a quarter of the 64-block spend era); the node lags or this machine's clock is off. Refusing to sign a spend";

test("--turns: an open the SDK refused to sign (stale RPC head) says nothing was paid and tries the same miner again", async () => {
  const miners = [];
  const w = longWorld({ openRefused: (cfg) => {
    miners.push(cfg.miner);
    return miners.length === 1 ? new Error(STALE) : null;
  } });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılmadı: bağlanılan RPC ucunun zincir görünümü şu an geride olduğu için FLOP'un SDK'sı işlemi imzalamadı \(the RPC node's finalized head is 42\.184 s old .*Refusing to sign a spend\)\. Hiçbir şey gönderilmedi, ücret ödenmedi; 30 sn sonra yeniden denenecek\./);
  assert.doesNotMatch(out, /açma işleminin ücreti ödendi/);
  assert.doesNotMatch(out, /6 saat/);
  assert.equal(miners.length, 2, out);
  assert.equal(miners[0], miners[1], "the same miner again");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.ok(start - w.chain.balance > 0n);
});

test("--turns: five unsigned opens in a row stop the run and name another RPC endpoint", async () => {
  let opens = 0;
  const w = longWorld({ openRefused: () => { opens++; return new Error(STALE); } });
  const start = w.chain.balance;
  const { out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(opens, 5, out);
  assert.equal((out.match(/ücret ödenmedi; 30 sn sonra yeniden denenecek/g) ?? []).length, 4, out);
  assert.match(out, /Bağlanılan RPC ucunun zincir görünümü üst üste 5 kez geride kaldı; hiçbir şey ödenmedi\. Birkaç dakika sonra yeniden çalıştır; sürerse başka bir uç için komutun sonuna --rpc wss:\/\/flop-testnet-rpc\.publicnode\.com ekle\./);
  assert.doesNotMatch(out, /Tamam ✓/);
  assert.equal(w.chain.balance, start, "nothing paid, not even a fee");
});

test("an open the SDK refused to sign is no failure: nothing was sent, no refund is awaited, and the session goes to the same miner again", async () => {
  const w = world();
  const runDirect = w.deps.sdk.runDirectSession;
  const miners = [];
  w.deps.sdk = { ...w.deps.sdk, runDirectSession: async (o) => {
    miners.push(o.miner);
    if (miners.length === 1) {
      // Like the SDK: the intent is persisted, then forceOpen's submitter refuses before signing, and the session
      // reports the open's outcome as unknown with the refusal as its cause.
      const id = randomBytes(32);
      await o.onPrepared({ version: 1, channelId: u8aToHex(id), sessionSeed: "0xsecretseed", escrow: o.maxFlop.toString(), miner: o.miner, model: o.model });
      throw Object.assign(new Error("open submission outcome unknown; retain the original intent and reconcile before retrying"), { channelId: id, cause: new Error(STALE) });
    }
    return runDirect(o);
  } };
  const start = w.clock.ms;
  const { code, out } = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılmadı: bağlanılan RPC ucunun zincir görünümü şu an geride[^\n]*ücret ödenmedi; 30 sn sonra yeniden denenecek\./);
  assert.doesNotMatch(out, /Oturum başarısız|İade için bekleniyor|Kanal kayıtta/);
  assert.equal(miners.length, 2, out);
  assert.equal(miners[0], miners[1], "the same miner again");
  assert.match(out, /\[1\] Tamam ✓/);
  const statuses = journalOf().channels.map((c) => c.status).sort();
  assert.deepEqual(statuses, ["closed", "settled"]);
  assert.ok(w.clock.ms - start >= 30e3);
});

test("--turns: a miner closed early for a slow turn sits out the rest of the run too, not only later runs", async () => {
  const w = longWorld({ busyMs: { 0: 3000, 1: 209000 } });
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  const first = /\[1\] (\S+) ·/.exec(out)?.[1];
  const second = /\[2\] (\S+) ·/.exec(out)?.[1];
  assert.ok(first && second, out);
  assert.ok(out.includes(`${first} çok yavaş; sonraki oturumlar başka miner'a gitsin diye 6 saat seçilmeyecek.`), out);
  assert.notEqual(second, first, "the slow miner is not picked again in the same run");
});

test("--turns: one slow turn does not end the session: the next ones go on with half the table, and all of it is paid", async () => {
  const w = longWorld({ busyMs: { 1: 169000 } });
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /1\. tur ✓[^\n]*\n[^\n]*Yanıt:[^\n]*\n +Miner yavaşladı \(son tur 169 sn\); sonraki turlar daha küçük tabloyla sürüyor/);
  assert.doesNotMatch(out, /kanal şimdi kapatılıyor/);
  const [first, second] = w.longState.sessions;
  const turns = w.longState.turns.filter((x) => x.miner === first.cfg.miner);
  assert.equal(turns.length, 4, "the warm-up and all three turns");
  const size = (x) => estimateTokens(x.env.messages[0].content);
  assert.ok(size(turns[1]) > 30000, `${size(turns[1])}`);
  // The slow table is left behind for the next task's, about half as long, and that one is kept.
  assert.ok(size(turns[2]) > 15500 && size(turns[2]) < 18500, `${size(turns[2])}: 90 s of the 169`);
  assert.equal(turns[2].env.messages.length, 1);
  assert.ok(turns[2].env.messages[0].content.startsWith(taskOf(1).question.tr));
  assert.equal(turns[3].env.messages[0].content, turns[2].env.messages[0].content);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["settled", "settled"]);
  assert.match(out, /\[1\] Tamam ✓ çok turlu oturum kapandı: 3 tur/);
  // The miner is left alone for a while all the same.
  assert.ok(out.includes(`${first.cfg.endpoint.replace("https://", "")} çok yavaş; sonraki oturumlar başka miner'a gitsin diye 6 saat seçilmeyecek.`), out);
  assert.notEqual(second.cfg.miner, first.cfg.miner);
});

test("--turns: a second slow turn closes the channel, and so does one near the miner's time limit or the last one", async () => {
  for (const [busyMs, turns, eased] of [[{ 1: 169000, 2: 160000 }, 2, true], [{ 1: 201000 }, 1, false], [{ 3: 169000 }, 3, false]]) {
    freshHome();
    const w = longWorld({ busyMs });
    const { code, out } = await run(w, longArgs());
    assert.equal(code, 0, out);
    const at = Object.keys(busyMs).at(-1);
    assert.ok(out.includes(`Miner yavaşladı (son tur ${busyMs[at] / 1000} sn); yapılan iş kaybolmasın diye kanal şimdi kapatılıyor.`), out);
    assert.equal(/daha küçük tabloyla sürüyor/.test(out), eased, out);
    assert.match(out, new RegExp(`\\[1\\] Tamam ✓ çok turlu oturum kapandı: ${turns} tur`));
    assert.match(out, /çok yavaş; sonraki oturumlar başka miner'a gitsin/);
  }
});

test("--turns: the slower the turn, the smaller the next table", async () => {
  const w = longWorld({ busyMs: { 1: 198000 } });
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  const [, , next] = w.longState.turns.map((x) => estimateTokens(x.env.messages[0].content));
  assert.ok(next > 12000 && next < 15500, `${next}: 90 s of the 198`);
});

test("--turns: an open confirmed too late for the session (the chain shows the channel) is not held against the miner; the refund wait shows the real window and the summary what is locked", async () => {
  const w = longWorld({ openUnconfirmed: () => Object.assign(new Error("Transaction outcome unconfirmed (Timeout, 0x30e0bfd1cc2e04e455f7d365ce4f85414ee4584eac30e3593a2ecfb8df5a3c0f); reconcile finalized state before retrying the original intent"), { code: "TRANSACTION_UNCONFIRMED" }) });
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açma işlemi gönderildi ama ağ blokları geç kesinleştiği için sonucu zamanında doğrulanamadı \(Transaction outcome unconfirmed \(Timeout, 0x30e0bfd1/);
  assert.match(out, /\[1\] Kanal açıldı ama onayı geç geldiği için oturum başlayamadı; miner'ın suçu değil, ağ yavaş\. Ödeme kanalda kilitli, pencere bitince \(~\d+ dk\) iade edilir/);
  const min = Number(/pencere bitince \(~(\d+) dk\)/.exec(out)[1]);
  assert.ok(min >= 5, `the channel's window, not ~1 min: ${min}`);
  assert.doesNotMatch(out, /hizmet vermedi|6 saat|Kanal açıldıysa|süresi dolana kadar/);
  assert.match(out, /Kanal kayıtta: 0x/);
  const saved = journalOf().channels.find((c) => c.kind === "long");
  assert.equal(saved.status, "failed");
  assert.equal(saved.seenOnChain, true);
  assert.match(String(saved.endBlock), /^\d+$/);
  // The summary: the open's fee, and the payment as locked, not as fees.
  assert.match(out, /Özet: 0 oturum tamam, 1 olmadı\. Harcanan: 0\.0000 FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  assert.match(out, /Tamamlanmayan 1 kanalda 0\.\d{4} FLOP kilitli: pencere bitince iade edilebilir/);
  assert.doesNotMatch(out, /cüzdana ~/);
});

// ---------- 0.1.26: one channel per session, capacity right before the open, forgotten channels, real fees ----------

const PLENTY = (w) => ({ block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
const FULL = (w) => ({ ...PLENTY(w), reserved: 30000n, free: 0n, fits: false, reason: "fully_reserved" });
/** Replaces the capacity reader: `at(miner, n)` is the answer of a miner's nth read (undefined: the usual one). */
function capacityReads(w, at) {
  const reads = new Map();
  const usual = w.deps.sdk.computeChannel.readMinerCapacity;
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, readMinerCapacity: async (api, miner, blockHash) => {
    const n = (reads.get(miner) ?? 0) + 1;
    reads.set(miner, n);
    return at(miner, n, blockHash) ?? usual(api, miner, blockHash);
  } } };
  return reads;
}

test("--turns: a channel that can no longer settle a turn ends the session, closed and paid; the SDK opens no second channel", async () => {
  // The miner's capacity falls between our last look and the SDK's (22 December, edge-01: a second 0.5 FLOP channel).
  const w = longWorld({ sdkAllow: { 2: 1n } });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.equal(w.longState.opened.length, 1, `one channel: ${JSON.stringify(w.longState.opened)}`);
  assert.match(out, /1\. tur ✓/);
  assert.match(out, /Kanalın hesaplama hakkı doldu; yeni tur yok\./);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 1 tur/);
  assert.doesNotMatch(out, /2\. tur olmadı|doğrulanamadı/);
  assert.equal(w.chain.channels.size, 0, "nothing left locked");
  assert.equal(start - w.chain.balance, w.longState.closed.escrow + OPEN_FEE);
  // The last word before the SDK signs: a session's second open is refused whatever its budget says.
  await assert.rejects(w.longState.cfg.beforeSpend("open"), (e) => e.secondChannel === true);
  await w.longState.cfg.beforeSpend("topUp");
});

test("--turns: a refusal the SDK gives the channel up for leaves that one to its refund, without a second channel", async () => {
  const w = longWorld({ rejectAt: 1, rejectedMidStream: true });
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.equal(w.longState.opened.length, 1, out);
  assert.match(out, /Miner turu reddetti; geçmiş kısaltılıp bir kez daha deneniyor\./);
  assert.match(out, /\[1\] Kanal kapanışı doğrulanamadı/);
  const pending = journalOf().channels.filter((c) => c.status === "failed");
  assert.deepEqual(pending.map((c) => c.channelId), [w.longState.opened[0].channel]);
});

test("--turns: a miner whose capacity vanishes for a few minutes is waited for, then the session goes on and is paid", async () => {
  const w = longWorld();
  let from = null;
  // Gone from the first look after the table turn, for about six minutes.
  w.longState.capOf = (block, c) => {
    if (w.longState.turns.length >= 2 && from === null) from = block;
    return from !== null && block < from + 310n ? null : c.currentCap;
  };
  const { code, out } = await run(w, longArgs("--turns", "2", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /Miner'ın zincirdeki kapasitesi şu an görünmüyor \(yeniden ölçülüyor olabilir\); kanal o gelmeden ödeme yapamaz\. En çok ~15 dk bekleniyor/);
  assert.match(out, /Miner'ın kapasitesi geri geldi; devam ediliyor\./);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.equal(w.longState.opened.length, 1);
  assert.equal(w.chain.channels.size, 0);
});

test("--turns: a capacity that falls while the next turn waits is seen before the turn is sent, and the turn goes out once it is back", async () => {
  const w = longWorld();
  let from = null;
  // Still there at the first look after the table turn, gone 20 blocks later for a minute or two.
  w.longState.capOf = (block, c) => {
    if (w.longState.turns.length >= 2 && from === null) from = block + 20n;
    return from !== null && block >= from && block < from + 60n ? null : c.currentCap;
  };
  const { code, out } = await run(w, longArgs("--turns", "3", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /1\. tur ✓[\s\S]*kapasitesi şu an görünmüyor/);
  assert.match(out, /kapasitesi geri geldi; devam ediliyor\.[\s\S]*2\. tur ✓/);
  assert.ok(w.longState.closed.turns >= 3, "the warm-up and at least two turns");
  assert.equal(w.longState.opened.length, 1);
});

test("--turns: a capacity that comes back too late for another turn still lets the channel be closed and paid", async () => {
  const w = longWorld();
  let from = null;
  // Gone right after the table turn; back when the window has no room for a further turn, but is still open.
  w.longState.capOf = (block, c) => {
    if (w.longState.turns.length >= 2 && from === null) from = block;
    return from !== null && block < from + 250n ? null : c.currentCap;
  };
  const { code, out } = await run(w, longArgs("--turns", "2", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /kapasitesi geri geldi; devam ediliyor\./);
  assert.match(out, /Kanal penceresinin sonu yaklaştı; yeni tur yok\./);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 1 tur/);
  assert.equal(w.chain.channels.size, 0);
});

test("--turns: a capacity that does not come back is given up after 15 minutes; the channel waits for its refund and no other is opened", async () => {
  const w = longWorld();
  w.longState.capOf = (block, c) => (w.longState.turns.length >= 2 ? null : c.currentCap);
  const started = w.clock.ms;
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /Miner'ın zincirdeki kapasitesi geri gelmedi; yeni tur yok\./);
  assert.equal((out.match(/kapasitesi şu an görünmüyor/g) ?? []).length, 1, "waited for once");
  assert.match(out, /\[1\] Kanal kapanışı doğrulanamadı/);
  assert.equal(w.longState.opened.length, 1);
  assert.ok(w.clock.ms - started < 40 * 60e3, "the wait is bounded");
  assert.equal(journalOf().channels.at(-1).status, "failed");
});

test("--turns: a miner that filled up since the ranking is skipped before anything is sent, at the best block", async () => {
  const w = longWorld();
  w.capacities.set(PRICEY.address, PLENTY(w));
  let gone = null;
  const hashes = [];
  capacityReads(w, (miner, n, blockHash) => {
    if (n === 2) hashes.push(blockHash);
    if (n === 2 && gone === null) gone = miner;
    return miner === gone && n >= 2 ? FULL(w) : undefined;
  });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /\S+ kanal açılmadan doldu \(zincirde boş kapasitesi kalmadı\); hiçbir şey ödenmeden sıradaki miner'a geçiliyor\./);
  assert.equal((out.match(/miner kontrol ediliyor/g) ?? []).length, 1, "the next one comes from the same ranking, without checking everyone again");
  assert.ok(hashes[0] !== undefined, "read at a named block, not at the finalized head");
  assert.equal(w.longState.opened.length, 1);
  assert.notEqual(w.longState.opened[0].miner, gone);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı/);
  assert.equal(start - w.chain.balance, w.longState.closed.escrow + OPEN_FEE, "one open fee");
});

test("--turns: a miner that fills up while the open is prepared costs no fee either", async () => {
  const w = longWorld();
  w.capacities.set(PRICEY.address, PLENTY(w));
  let gone = null;
  capacityReads(w, (miner, n) => {
    if (n === 3 && gone === null) gone = miner; // ranking, before the session, right before the signature
    return miner === gone && n >= 3 ? FULL(w) : undefined;
  });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/kanal açılmadan doldu/g) ?? []).length, 1, out);
  assert.equal(w.longState.opened.length, 1);
  assert.equal(start - w.chain.balance, w.longState.closed.escrow + OPEN_FEE);
  assert.equal(journalOf().channels.length, 1, "the skipped miner left no channel in the journal");
});

test("a miner about to fill up is passed over for one with places to spare; with none, the one with the most left is taken", async () => {
  const at = (places) => ({ block: 1n, cap: 1000n, reserved: 1000n - BigInt(places) * 100n, rate: 100n, free: BigInt(places) * 100n, fits: places > 0, ...(places > 0 ? {} : { reason: "fully_reserved" }) });
  const usable = ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--budget", "0.1"];
  // Two usable miners; first the order of the ranking, with room at both.
  const two = () => {
    const w = world();
    w.capacities.set(SECOND.address, at(10));
    return w;
  };
  const order = [];
  const plain = two();
  const first = await run(plain, usable);
  assert.equal(first.code, 0, first.out);
  order.push(plain.calls.find((c) => c[0] === "session")[1]);
  for (const [left, expected] of [[{ top: 1, rest: 6 }, "other"], [{ top: 2, rest: 1 }, "top"], [{ top: 1, rest: 1 }, "top"], [{ top: 0, rest: 1 }, "other"]]) {
    const w = two();
    capacityReads(w, (miner, n) => (n === 2 ? at(miner === order[0] ? left.top : left.rest) : undefined));
    const { code, out } = await run(w, usable);
    assert.equal(code, 0, out);
    const paid = w.calls.filter((c) => c[0] === "session").map((c) => c[1]);
    assert.equal(paid.length, 1, out);
    assert.equal(paid[0] === order[0] ? "top" : "other", expected, `${JSON.stringify(left)}\n${out}`);
    assert.equal(/kanal açılmadan doldu/.test(out), left.top === 0, "only a full one is named");
  }
  // A chain that does not answer changes nothing: the ranking stands.
  const mute = two();
  capacityReads(mute, (miner, n) => { if (n === 2) throw new Error("No response received from RPC endpoint in 60s"); });
  await run(mute, usable);
  assert.equal(mute.calls.find((c) => c[0] === "session")[1], order[0]);
});

test("--turns: two opens in a row that failed on chain stop the run: each paid its fee", async () => {
  const w = longWorld({ openTxFails: () => new Error("computeChannel.MinerCapacityFullyReserved: D-0542") });
  w.capacities.set(PRICEY.address, PLENTY(w));
  w.capacities.set(THIRD.address, PLENTY(w));
  w.capacities.set(SECOND.address, PLENTY(w));
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--sessions", "3", "--max-per-session", "1", "--budget", "3"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/açma işleminin ücreti ödendi/g) ?? []).length, 2, out);
  assert.match(out, /Üst üste 2 oturum olmadı/);
  assert.equal(start - w.chain.balance, 2n * OPEN_FEE);
});

test("recover: a channel only the SDK's session journal knows is added to ours and refunded; its key stays out of our journal", async () => {
  const channel = `0x${"34".repeat(32)}`;
  const known = `0x${"56".repeat(32)}`;
  const orphan = { channel, miner: GOOD.address, sessionSeed: "0xsecretseed", state: "orphaned", escrow: parseFlop("0.5").toString(), maxTurns: 8, turns: 0, endBlock: "460500", note: "unusable after open: 401" };
  const w = longWorld({ saved: [
    orphan,
    { ...orphan, channel: known },
    { ...orphan, channel: `0x${"78".repeat(32)}`, state: "closed" },
  ] });
  w.chain.channels.set(channel, { state: "Open", openedAt: 459000n, maxDuration: 1500n, escrow: parseFlop("0.5") });
  w.chain.channels.set(known, { state: "Open", openedAt: 459000n, maxDuration: 5000n, escrow: parseFlop("0.5") });
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels: [
    { id: "1-1", kind: "long", channelId: known, miner: GOOD.address, endpoint: GOOD.endpoint, model: "qwen/qwen3-8b", escrow: parseFlop("0.5").toString(), status: "failed", seenOnChain: true, createdAt: "2026-11-30T14:00:00.000Z" },
  ] }));
  // No session journal on disk yet: nothing is looked up.
  const none = await run(w, ["recover", "--keystore", keystore]);
  assert.equal(none.code, 0, none.out);
  assert.doesNotMatch(none.out, /oturum kaydında/);
  mkdirSync(join(home, "sessions"), { recursive: true });
  writeFileSync(join(home, "sessions", "spend-test.json"), "{}");
  const shown = await run(w, ["recover", "--keystore", keystore]);
  assert.equal(shown.code, 0, shown.out);
  assert.match(shown.out, new RegExp(`FLOP SDK'sının oturum kaydında, aracın kaydında olmayan bir kanal bulundu: ${channel} \\(0\\.5000 FLOP\\)`));
  assert.equal((shown.out.match(/oturum kaydında/g) ?? []).length, 1, "only the unknown, open one");
  assert.match(shown.out, new RegExp(`${channel} \\(failed\\): iade edilebilir \\(timeout\\)`));
  const text = readFileSync(join(home, `journal-${agent.address}.json`), "utf8");
  assert.ok(text.includes(channel) && text.includes("secretseed") === false);
  assert.equal(journalOf().channels.find((c) => c.channelId === channel).endpoint, GOOD.endpoint);
  const start = w.chain.balance;
  const back = await run(w, ["recover", "--keystore", keystore, "--send"]);
  assert.equal(back.code, 0, back.out);
  assert.doesNotMatch(back.out, /oturum kaydında/, "known by now");
  assert.deepEqual(w.calls.filter((c) => c[0] === "timeout").map((c) => c[1]), [channel]);
  assert.equal(w.chain.balance - start, parseFlop("0.5"));
  assert.equal(journalOf().channels.find((c) => c.channelId === channel).status, "refunded");
});

test("spend shows the fee of the open it will send: openChannel for --turns, forceOpen for single questions", async () => {
  const priced = (fee) => () => ({ paymentInfo: async () => ({ partialFee: parseFlop(fee) }) });
  const tx = { computeChannel: { openChannel: priced("0.943112"), forceOpen: priced("0.8511"), timeout: priced("1.39"), expireForceOpen: priced("0.68") } };
  const w = longWorld();
  w.api.tx = tx;
  w.chain.balance = parseFlop("6");
  const long = await run(w, longArgs("--ignore-fees"));
  assert.equal(long.code, 0, long.out);
  assert.match(long.out, /Ağ ücreti şu an: kanal açma ~0\.9431 FLOP \(her oturumda\), oturum olmazsa iade ~1\.3900 FLOP daha/);
  const single = world();
  single.api.tx = tx;
  single.chain.balance = parseFlop("6");
  const plain = await run(single, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--ignore-fees"]);
  assert.match(plain.out, /kanal açma ~0\.8511 FLOP/);
  // A chain that prices openChannel another way still gives the nearest figure.
  const other = longWorld();
  other.api.tx = { computeChannel: { ...tx.computeChannel, openChannel: () => { throw new Error("Extrinsic openChannel expects 12 arguments"); } } };
  other.chain.balance = parseFlop("6");
  const fallback = await run(other, longArgs("--ignore-fees"));
  assert.match(fallback.out, /kanal açma ~0\.8511 FLOP/);
});

test("the summary leaves out money that came back from earlier channels while the run went on", async () => {
  const old = `0x${"9a".repeat(32)}`;
  const w = longWorld();
  w.chain.balance = parseFlop("5");
  w.chain.channels.set(old, { state: "Open", openedAt: 460000n, maxDuration: 5000n, escrow: parseFlop("1.6") });
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels: [
    { id: "1-1", kind: "long", channelId: old, miner: PRICEY.address, endpoint: PRICEY.endpoint, model: "qwen/qwen3-8b", escrow: parseFlop("1.6").toString(), status: "failed", seenOnChain: true, createdAt: "2026-11-30T14:00:00.000Z" },
  ] }));
  // Someone else sends the expired channel's refund during the session (22 December: 1.6 FLOP came back that way).
  const sleep = w.deps.sleep;
  w.deps.sleep = async (ms) => {
    await sleep(ms);
    if (w.longState.turns.length >= 2 && w.chain.channels.has(old)) {
      w.chain.channels.delete(old);
      w.chain.balance += parseFlop("1.6");
    }
  };
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  assert.match(out, /Bu arada eski kanallardan 1\.6000 FLOP geri geldi/);
  assert.equal(journalOf().channels.find((c) => c.channelId === old).status, "closed");
});

test("--turns: every session asks about another table, and a miner skipped for free does not use one up", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  const { code, out } = await run(w, longArgs("--turns", "2", "--sessions", "3", "--budget", "3"));
  assert.equal(code, 0, out);
  const tables = w.longState.turns.filter((x) => x.env.messages.length === 1 && x.env.max_tokens === 256).map((x) => x.env.messages[0].content);
  assert.equal(tables.length, 3, out);
  tables.forEach((text, i) => assert.ok(text.startsWith(taskOf(i).question.tr), `session ${i + 1}: ${taskOf(i).id}`));
  assert.equal(new Set(tables.map((x) => x.slice(0, 60))).size, 3);
  assert.deepEqual(journalOf().channels.map((c) => c.tasks), [0, 1, 2].map((i) => [taskOf(i).id]));
});

test("--turns: among miners that fit the turns, the most vouchers per FLOP spent goes first, the least busy among equals", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  // PRICEY is as fast but takes 0.9 FLOP a channel; GOOD does the same work for about 0.46.
  w.capacities.set(PRICEY.address, { ...PLENTY(w), cap: 90000n, free: 90000n });
  w.capacities.set(GOOD.address, { ...PLENTY(w), cap: 90000n, free: 90000n });
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.equal(w.longState.opened[0].miner, GOOD.address, out);
});

// ---------- 0.1.26: miners for multi-turn sessions: the fast ones, more of them, checked faster ----------

/** A FLOPScan record of `paid` settled sessions (one a minute, `minutes` long, `gn` each) and `open` ones of `age` minutes. */
function workRecord(w, { paid = 20, minutes = 20, gn = 8e6, escrow = "1000000000000000000", open = 0, age = 10, cap = 12000, lease = "active" }) {
  const at = (minAgo, long, extra) => ({ escrow, openedAt: w.clock.ms - (minAgo + long) * 60e3, updatedAt: w.clock.ms - minAgo * 60e3, capGflopsPerSec: cap, agent: `a${minAgo}`, ...extra });
  return {
    isActive: true, blacklisted: false, availability: "available", calibration: { leaseState: lease }, workerBuild: { version: "0.1.544" },
    work: {
      settled: 900, inFlight: open,
      recentSessions: [
        ...Array.from({ length: paid }, (_, i) => at(1 + i, minutes, { paymentStatus: "PAID", status: "settled", aggregateGn: String(gn) })),
        ...Array.from({ length: open }, () => at(age, 0, { paymentStatus: "LOCKED", status: "open" })),
      ],
    },
  };
}
const minersLong = (...more) => ["miners", "--turns", "12", "--max-per-session", "2", ...more];
const ranks = (out) => out.split("\n").filter((l) => /^\d+\. /.test(l)).map((l) => l.split(" ")[1]);

test("--turns: a busy miner whose many channels are being paid is used, though FLOPScan does not know its lease; a single question still passes it over", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  w.flopscan.set(GOOD.address, () => workRecord(w, { paid: 18, open: 30, age: 25, lease: "unknown" }));
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.equal(w.longState.opened[0].miner, GOOD.address, out);
  assert.match(out, /Tamam ✓/);
  assert.match((await run(w, ["miners", "--no-github", "--all"])).out, /miner08\.95-216-35-23\.sslip\.io: kalibrasyonu yok/);
  w.flopscan.set(GOOD.address, () => workRecord(w, { paid: 18, open: 30, age: 25 }));
  assert.match((await run(w, ["miners", "--no-github", "--all"])).out, /miner08\.95-216-35-23\.sslip\.io: son 2 saatte ödenen\/olmayan oturum 18\/30/);
});

test("--turns: at about the same price the miner that gets the work done faster goes first; its own pace counts, not only its channel's", async () => {
  const w = longWorld();
  w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 3600;
  const room = { block: w.chain.block, cap: 10n ** 7n, reserved: 0n, free: 10n ** 7n, fits: true };
  w.flopscan.set(GOOD.address, () => workRecord(w, { minutes: 20 })); // 8M G_n in 20 minutes
  w.flopscan.set(SECOND.address, () => workRecord(w, { minutes: 20 }));
  w.capacities.set(GOOD.address, { ...room, rate: 6000n });
  w.capacities.set(SECOND.address, { ...room, rate: 14000n });
  const by = async () => (await run(w, minersLong("--no-github"))).out;
  const fast = await by();
  assert.deepEqual(ranks(fast), ["miner02.95-216-35-23.sslip.io", "miner08.95-216-35-23.sslip.io"], fast);
  assert.match(fast, /^1\. miner02.* {2}12 tur ~\d+ dk, voucher ≈ 0\.\d+$/m);
  const minutes = (out, host) => Number(new RegExp(`${host}.*12 tur ~(\\d+) dk`).exec(out)[1]);
  assert.ok(minutes(fast, "miner02") * 1.5 < minutes(fast, "miner08"), fast);
  // The same channel, but its sessions of the last two hours took an hour and a half each.
  w.flopscan.set(SECOND.address, () => workRecord(w, { minutes: 90 }));
  const slow = await by();
  assert.deepEqual(ranks(slow), ["miner08.95-216-35-23.sslip.io", "miner02.95-216-35-23.sslip.io"], slow);
  // It would need three hours; its window ends long before that, with a few turns done.
  const [, turns, least] = /miner02.* (\d+) tur ~(\d+) dk, voucher/.exec(slow).map(Number);
  assert.ok(turns >= 1 && turns < 4 && least < 50, slow);
  // While FLOPScan is down its last records are used, pace included.
  w.net.flopscanDown = true;
  const cached = await by();
  assert.match(cached, /FLOPScan/);
  assert.deepEqual(/miner02.* (\d+) tur ~(\d+) dk, voucher/.exec(cached).slice(1).map(Number), [turns, least], cached);
  w.net.flopscanDown = false;
  // A pace seen in fewer than three sessions says nothing yet.
  w.flopscan.set(SECOND.address, () => ({ ...workRecord(w, { minutes: 20 }), work: { settled: 9, inFlight: 0, recentSessions: [...workRecord(w, { minutes: 90, paid: 2 }).work.recentSessions, ...workRecord(w, { gn: 5e5 }).work.recentSessions] } }));
  const unknown = await by();
  assert.ok(minutes(unknown, "miner02") < 60, unknown);
});

test("--turns: a miner with failed or stopped multi-turn sessions is passed over, and says why", async () => {
  const w = longWorld();
  const why = async (record) => {
    w.flopscan.set(GOOD.address, () => record);
    return /miner08\.95-216-35-23\.sslip\.io: (.*)/.exec((await run(w, minersLong("--no-github", "--all"))).out)?.[1] ?? null;
  };
  assert.equal(await why(workRecord(w, { paid: 6, open: 4, age: 70 })), "son 2 saatte ödenen/olmayan oturum 6/4");
  assert.equal(await why(workRecord(w, { paid: 6, open: 4, age: 70, cap: 0 })), null, "channels nobody used");
  assert.equal(await why(workRecord(w, { paid: 9, open: 4, age: 70 })), null, "four of thirteen");
  const stopped = workRecord(w, { paid: 6, open: 12, age: 22 });
  for (const s of stopped.work.recentSessions) if (s.status === "settled") s.updatedAt -= 20 * 60e3;
  assert.equal(await why(stopped), "işi durmuş görünüyor (son ödemesi 21 dk önce, kanalları açık bekliyor)");
  assert.equal(await why(workRecord(w, { lease: "invalidated" })), "kalibrasyonu yok");
});

test("miners come from every page of the GitHub threads and, for --turns only, from the community directory; --no-github turns both off", async () => {
  const w = world({ github: "no miners here" });
  const pages = (u) => {
    const page = Number(new URL(u).searchParams.get("page"));
    if (u.includes("/1884/") === false || page > 8) return [];
    return page < 8 ? Array.from({ length: 100 }, () => ({ body: "hello" })) : [{ body: `Operator: ${THIRD.address} at ${THIRD.endpoint}/` }];
  };
  w.net.comments = pages;
  const other = (n) => new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(`//KfaListed${n}`).address;
  const row = (n, more = {}) => ({ miner: other(n), endpoint: `https://listed${n}.example.org`, ready: true, model: "qwen/qwen3-14b", ...more });
  w.net.directory = [
    ...Array.from({ length: 500 }, (_, i) => ({ miner: "5short", endpoint: "https://nobody.example.org", ready: true, model: "qwen/qwen3-14b", i })),
    row(1), row(2, { ready: false }), row(3, { model: "qwen/qwen3-4b" }), row(4, { endpoint: "http://listed4.example.org" }), row(5, { model: "qwen/qwen3-32b-fp8", endpoint: "https://listed5.example.org/" }),
    { miner: THIRD.address, endpoint: "https://elsewhere.example.org", ready: true, model: "qwen/qwen3-14b" }, null,
  ];
  const single = await run(w, ["miners"]);
  assert.match(single.out, /GitHub'dan 1 miner adresi okundu/);
  assert.ok(w.net.probes.includes(THIRD.endpoint));
  assert.equal(w.net.asked.filter((u) => u.includes("/issues/1884/comments")).length, 8, "the last page is not full");
  assert.ok(w.net.asked.every((u) => u.startsWith("https://api.github.com/")), "a single question does not need more miners");
  const many = await run(w, minersLong());
  assert.match(many.out, /Topluluk miner rehberinden 2 yeni miner adresi eklendi \(büyük modeller\)\./);
  const listed = [...new Set(w.net.probes)].filter((u) => u.includes("example.org"));
  assert.deepEqual(listed.sort(), ["https://listed1.example.org", "https://listed5.example.org", THIRD.endpoint].sort(), "the operator's own post counts first");
  const askedDirectory = () => w.net.asked.filter((u) => u.startsWith("https://hayesfloptribe.com/")).length;
  assert.equal(askedDirectory(), 3, "two pages, and the full list (which this directory does not give)");
  await run(w, minersLong());
  assert.equal(askedDirectory(), 3, "kept for an hour");
  w.clock.ms += 61 * 60e3;
  await run(w, minersLong());
  assert.equal(askedDirectory(), 6);
  const before = w.net.asked.length;
  await run(w, minersLong("--no-github"));
  assert.equal(w.net.asked.length, before);
  // Without the directory the run goes on as before.
  w.clock.ms += 61 * 60e3;
  w.net.directory = undefined;
  const without = await run(w, minersLong());
  assert.equal(without.code, 0, without.out);
  assert.doesNotMatch(without.out, /miner rehberinden/);
});

test("spend --turns uses a miner that only the community directory lists, once its own proof, the chain and FLOPScan agree", async () => {
  const w = world({ github: "no miners here" });
  w.api.consts.computeChannel.unconsentedReservationTariff = TARIFF;
  w.chain.balance = parseFlop("10");
  w.net.directory = [{ miner: THIRD.address, endpoint: THIRD.endpoint, ready: true, model: "qwen/qwen3-14b" }];
  w.capacities.set(THIRD.address, PLENTY(w));
  const args = ["spend", "--keystore", keystore, "--yes", "--turns", "3", "--sessions", "1", "--budget", "1", "--max-per-session", "0.6"];
  // Another account's proof at that address: not paid, whatever the directory says.
  w.proofs.set(THIRD.endpoint, () => ({ account: GOOD.address }));
  const wrong = await run(w, args);
  assert.equal(w.longState.opened.length, 0, wrong.out);
  w.proofs.set(THIRD.endpoint, () => ({ account: THIRD.address }));
  const { code, out } = await run(w, args);
  assert.equal(code, 0, out);
  assert.deepEqual(w.longState.opened.map((o) => o.miner), [THIRD.address], out);
  assert.match(out, /Tamam ✓/);
});

const NODE_IS_BUSY = "-32999: RPC rate limit exceeded";

for (const said of ["WebSocket is not connected", NODE_IS_BUSY]) test(`the chain cannot be read while the miners are checked (${said}): they do not look full or without capacity`, async () => {
  const w = longWorld();
  w.capacities.set(PRICEY.address, PLENTY(w));
  const read = w.deps.sdk.computeChannel.readMinerCapacity;
  const down = { from: 0, to: 0, reads: 0 };
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, readMinerCapacity: async (...a) => {
    down.reads++;
    if (w.clock.ms >= down.from && w.clock.ms < down.to) throw new Error(said);
    return read(...a);
  } } };
  const ranked = async (seconds) => {
    Object.assign(down, { from: w.clock.ms, to: w.clock.ms + seconds * 1000, reads: 0 });
    return ranks((await run(w, minersLong("--no-github"))).out);
  };
  const usual = await ranked(0);
  assert.ok(usual.length >= 2 && usual.some((x) => x.startsWith("miner08")), usual.join());
  assert.deepEqual(await ranked(30), usual, "half a minute");
  assert.deepEqual(await ranked(3600), [], "an hour");
  assert.ok(down.reads < 200, `it gives up after a minute: ${down.reads} reads`);
});

test("an endpoint that did not answer is not asked again in the same run", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  w.proofs.delete(DEAD.endpoint);
  const { code, out } = await run(w, longArgs("--turns", "2", "--sessions", "2", "--budget", "3"));
  assert.equal(code, 0, out);
  const times = (endpoint) => w.net.probes.filter((u) => u === endpoint).length;
  assert.equal(times(DEAD.endpoint), 1);
  assert.ok(times(GOOD.endpoint) >= 2, "miners that answer are looked at again before every session");
  await run(w, longArgs("--turns", "2", "--budget", "3"));
  assert.equal(times(DEAD.endpoint), 2, "the next run asks once more");
});

test("--turns: a miner that takes back the channel's capacity ends the session at once, named as such; the run goes on elsewhere", async () => {
  // 22 December: two channels were dropped while they waited for their next turn, and could never pay.
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  w.capacities.set(PRICEY.address, PLENTY(w));
  let dropped = null;
  w.longState.capOf = (block, c) => {
    if (w.longState.opened.length === 1 && w.longState.served.length === 2 && dropped === null) dropped = block + 20n;
    if (dropped !== null && block >= dropped && w.longState.opened.length === 1) c.snapshotCap = 0n;
    return c.currentCap;
  };
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "4", "--sessions", "2"));
  assert.equal(code, 0, out);
  const host = (address) => [GOOD, SECOND, PRICEY].find((m) => m.address === address).endpoint.replace("https://", "");
  assert.match(out, /Miner bu kanala ayırdığı kapasiteyi geri almış; kanal artık ödeme yapamaz, yeni tur yok\./);
  assert.match(out, /\[1\] Miner kanalın kapasitesini geri aldı: işlenen 1 tur \(\d+ G_n\) ödenmeyecek/);
  assert.ok(out.includes(`${host(w.longState.opened[0].miner)} açık kanalın kapasitesini geri aldı; 6 saat boyunca seçilmeyecek.`), out);
  assert.doesNotMatch(out, /hesaplama hakkı doldu|kapasitesi şu an görünmüyor/);
  const first = out.split("[2] ")[0];
  assert.doesNotMatch(first, /Kanal kapatılıyor/, "nothing to wait for");
  // The second session goes to another miner and is paid.
  assert.equal(w.longState.opened.length, 2, out);
  assert.notEqual(w.longState.opened[1].miner, w.longState.opened[0].miner);
  assert.match(out, /\[2\] Tamam ✓ çok turlu oturum kapandı: 3 tur/);
  assert.equal(journalOf().channels[0].status, "failed");
});

test("--turns: a drop is noticed while the turn or the close is waited for, not after the wait", async () => {
  for (const after of [2, 4]) {
    // A slow channel: each turn is waited for ~290 blocks.
    const w = longWorld();
    w.capacities.set(GOOD.address, { ...PLENTY(w), rate: 5000n });
    w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 14336;
    let at = null;
    let noticed = null;
    w.longState.capOf = (block, c) => {
      if (w.longState.served.length === after && at === null) at = block + 10n;
      if (at !== null && block >= at) {
        c.snapshotCap = 0n;
        noticed ??= block;
      }
      return c.currentCap;
    };
    const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
    assert.equal(code, 0, out);
    assert.match(out, /Miner bu kanala ayırdığı kapasiteyi geri almış/);
    assert.ok(w.chain.block - at < 60n, `${after}: over ${w.chain.block - at} blocks after the drop`);
    assert.match(out, new RegExp(`geri aldı: işlenen ${after - 1} tur`));
    freshHome();
  }
});

test("--turns: a miner that is away for three minutes keeps its session: the same turn goes again and everything is paid", async () => {
  // 22 December, edge-39: 503 on the third turn; the SDK gave up two verified turns for it.
  const w = longWorld();
  let until = null;
  w.longState.answer = () => {
    if (w.longState.served.length === 2 && until === null) until = w.clock.ms + 170e3;
    return until !== null && w.clock.ms < until ? [503, { error: "miner session port unavailable", retry_after_s: 30 }] : null;
  };
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--turns", "5", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /Miner şu an yanıt vermiyor \(503 \{"error":"miner session port unavailable","retry_after_s":30\}\)\. Tur işlenmedi, kanal açık duruyor/);
  assert.equal((out.match(/Miner şu an yanıt vermiyor/g) ?? []).length, 1, "asked for with a small request, not with the turn");
  assert.match(out, /Miner yeniden yanıt veriyor; devam ediliyor\./);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 5 tur/);
  const sent = w.longState.turns.map((x) => JSON.stringify(x.env));
  assert.equal(sent.length, 7, "the warm-up, five turns, and one of them twice");
  assert.equal(sent[2], sent[3], "the same turn again");
  assert.equal(w.longState.opened.length, 1);
  assert.equal(start - w.chain.balance, w.longState.closed.escrow + OPEN_FEE);
});

test("--turns: a lost connection is waited out the same way, from the very first turn on", async () => {
  const w = longWorld();
  let until = null;
  w.longState.answer = () => {
    if (until === null) until = w.clock.ms + 60e3;
    return w.clock.ms < until ? Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }) : null;
  };
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Miner şu an yanıt vermiyor \(fetch failed ECONNRESET\)/);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 3 tur/);
  assert.equal(w.longState.opened.length, 1);
});

test("--turns: a miner that does not come back is given up after 15 minutes; one that answers but never takes the turn, after 8 tries", async () => {
  const gone = longWorld();
  gone.longState.answer = () => (gone.longState.served.length >= 2 ? [502, { error: "bad gateway" }] : null);
  // A window long enough to wait in.
  const a = await run(gone, longArgs("--turns", "8", "--max-per-session", "2", "--budget", "2"));
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /Miner geri gelmedi; yeni tur yok\. Yapılan iş için kanal yine de kapatılmaya çalışılacak\./);
  assert.match(a.out, /yanıt vermez oldu; 6 saat boyunca seçilmeyecek\./);
  assert.equal(gone.longState.turns.length, 3, "the turn was not sent again to a miner that is away");
  freshHome();

  const stuck = longWorld();
  stuck.longState.answer = (path) => (path === "turn" && stuck.longState.served.length >= 2 ? [500, { error: "inference failed" }] : null);
  const b = await run(stuck, longArgs("--turns", "8", "--max-per-session", "2", "--budget", "2"));
  assert.equal(b.code, 0, b.out);
  assert.equal(stuck.longState.turns.length, 2 + 9, "sent once and 8 times again");
  assert.match(b.out, /Tamam ✓ çok turlu oturum kapandı: 1 tur/, "the turn that was served is paid");
});

test("--turns: a miner that is retiring the channel gets no more turns; the work so far is closed and paid", async () => {
  const w = longWorld();
  w.longState.answer = (path) => (path === "turn" && w.longState.served.length >= 3 ? [409, { error: "channel is retiring" }] : null);
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /Miner bu kanala yeni tur almıyor \(kanalı bitirmeye almış\); yapılan iş için kanal kapatılıyor\./);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 2 tur/);
  assert.equal(w.longState.opened.length, 1);
});

test("--turns: a miner that is away when the channel is to be closed is waited for", async () => {
  const w = longWorld();
  let until = null;
  w.longState.answer = () => {
    if (w.longState.served.length === 4 && until === null && w.longState.turns.length === 4) until = w.clock.ms + 260e3;
    return until !== null && w.clock.ms < until ? [503, { error: "miner session port unavailable" }] : null;
  };
  // Asked for the first time once the last turn was served.
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı: 3 tur/);
  assert.match(out, /Miner şu an yanıt vermiyor; kanalı ödemeyle kapatabilmek için en çok ~15 dk bekleniyor\./);
});

test("--turns: turns that cost more than planned leave room in the window for the close", async () => {
  // A slow channel, and 1.9 million G_n a turn where 1.44 were planned: the third would be payable only in the window's last blocks.
  const w = longWorld({ gnEach: 1900000n });
  w.capacities.set(GOOD.address, { ...PLENTY(w), rate: 5000n });
  w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 14336;
  const { code, out } = await run(w, longArgs("--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  const closed = w.longState.closed;
  assert.equal(closed.turns - 1, 2, out);
  assert.match(out, /Kanalın hesaplama hakkı doldu; yeni tur yok\./);
  assert.ok(closed.left >= 100n, `${closed.left} blocks left at the close`);
  assert.match(out, new RegExp(`Tamam ✓ çok turlu oturum kapandı: ${closed.turns - 1} tur`));
});

test("--turns: after eight turns a session goes on with the next task, and the next session with the one after it", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("10");
  w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 14336;
  const { code, out } = await run(w, longArgs("--turns", "10", "--max-per-session", "3", "--budget", "6", "--sessions", "2"));
  assert.equal(code, 0, out);
  const tables = w.longState.served.filter((x) => x.messages.length === 1 && x.max_tokens === 256).map((x) => x.messages[0].content);
  assert.equal(tables.length, 4, out);
  tables.forEach((text, i) => assert.ok(text.startsWith(taskOf(i).question.tr), `table ${i + 1}: ${taskOf(i).id}`));
  assert.deepEqual(journalOf().channels.map((c) => c.tasks), [[taskOf(0).id, taskOf(1).id], [taskOf(2).id, taskOf(3).id]]);
  assert.equal(journalOf().tasksSent, 4);
  // No question twice within a session, and a new table starts without the old one's answers.
  const first = w.longState.served.filter((x) => x.max_tokens === 256).slice(0, 10).map((x) => x.messages.at(-1).content);
  assert.equal(new Set(first).size, 10);
});

test("--turns: a reply that is noise is not handed back to the model; what is left of it is", async () => {
  const w = longWorld();
  w.longState.replies = [undefined, "$$ \\boxed{120} $$ Assistant: Assistant: Assistant", `$$ \\boxed{120} $$ Assistant: ${"Assistant: ".repeat(50)}`,
    '# Final Answer\n\n$$\n\\boxed{120}\n$$ Human\n\nEn çok "ödeme" adımında bırakılıyor.', undefined];
  const { code, out } = await run(w, longArgs("--turns", "5", "--max-per-session", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  const last = w.longState.served.at(-1).messages;
  assert.deepEqual(last.map((m) => m.role), ["user", "assistant", "user", "assistant", "user", "assistant", "user"], "roles take turns; the empty answer's question is left out");
  assert.deepEqual(last.filter((m) => m.role === "assistant").map((m) => m.content), [
    "Tabloyu okudum, soruların için hazırım.", 'En çok "ödeme" adımında bırakılıyor.', "Aylık ortalama 12,4 °C; en yağışlı ay Mart.",
  ]);
  assert.equal(new Set(w.longState.served.slice(1).map((x) => x.messages.at(-1).content)).size, 5, "no question is asked twice for it");
  assert.match(out, /Yanıt: \$\$ \\boxed\{120\} \$\$ Assistant: Assistant:/, "shown as it came when nothing else is left");
  assert.match(out, /Yanıt: En çok "ödeme" adımında bırakılıyor\./);
});

test("the SDK's own transport: a turn the worker did not take keeps the channel; acks are asked again, signed anew", async () => {
  const { computeChannel: cc } = await import("@flop-labs/sdk");
  const asked = [];
  const answers = [];
  const w = world();
  Object.assign(deps, w.deps, {
    fetch: async (url, init) => {
      const headers = new Headers(init.headers);
      asked.push({ path: new URL(url).pathname, nonce: headers.get("x-flop-nonce"), challenge: headers.get("x-flop-challenge"), body: init.body });
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return new Response(answer[1], { status: answer[0], headers: answer[2] ?? {} });
    },
  });
  deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, signSessionRequest: cc.signSessionRequest } };
  const channelId = new Uint8Array(32).fill(7);
  const key = { publicKey: new Uint8Array(32).fill(8), sign: () => new Uint8Array(64).fill(9) };
  const auth = { key, channelId, challenge: null };
  const first = "aa".repeat(32);
  const wire = minerFetch(auth);
  const requestHeaders = (method, path, body) => cc.signSessionRequest(key, channelId, method, path, body, first);
  const transport = new cc.HttpSessionTransport("https://miner.example.com", 300000, { requestHeaders, fetchImpl: wire });
  transport.bind(channelId);
  const input = new Uint8Array([1, 2, 3]);
  const refusedBy = async (...list) => {
    answers.push(...list);
    return transport.serveTurn(input).then(() => assert.fail("no receipt"), (error) => error);
  };
  const away = await refusedBy([503, '{"error":"miner session port unavailable","retry_after_s":30}']);
  assert.ok(away instanceof cc.MinerTurnRejectedError, String(away));
  assert.deepEqual([away.kind, away.reason], ["kfa_unanswered", '503 {"error":"miner session port unavailable","retry_after_s":30}']);
  assert.equal((await refusedBy([502, "<!DOCTYPE html><html><title>Bad gateway</title></html>"])).reason, "502", "no page in the message");
  const lost = await refusedBy(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }));
  assert.deepEqual([lost.kind, lost.reason], ["kfa_unanswered", "fetch failed ECONNREFUSED"]);
  assert.equal((await refusedBy([409, '{"error":"channel is retiring"}'])).kind, "kfa_retiring");
  // A gateway that waited too long: a plain refusal, sent once more in a shorter form. The worker's own refusals pass as they are.
  assert.deepEqual([(await refusedBy([524, "timeout"])).kind, (await refusedBy([413, '{"error":"too long"}'])).reason], [undefined, "too long"]);
  const other = await refusedBy([409, '{"error":"turn in progress"}']);
  assert.ok(other instanceof cc.MinerTurnRejectedError === false && /409 \{"error":"turn in progress"\}/.test(other.message), String(other));
  assert.equal(asked.length, 7, "a turn is never repeated here");
  assert.equal(new Set(asked.map((x) => x.nonce)).size, 7);
  // An ack is repeated until it is taken, each time with a new nonce.
  asked.length = 0;
  answers.push([502, "bad gateway"], Object.assign(new TypeError("fetch failed"), {}), [200, "{}"]);
  const bytes = (n) => new Uint8Array(n);
  await transport.recordAck({ turnIndex: 0, leafHash: bytes(32), agentSendMs: 1n, agentRecvMs: 2n, agentSig: bytes(64), timingStatus: "eligible", scoredLatencyMs: 1n });
  assert.deepEqual(asked.map((x) => x.path), ["/session/ack", "/session/ack", "/session/ack"]);
  assert.equal(new Set(asked.map((x) => x.nonce)).size, 3);
  assert.equal(new Set(asked.map((x) => x.body)).size, 1);
  // 401 to a signed request: the worker could not read the channel from its node just then (22 December, edge-08).
  asked.length = 0;
  answers.push([401, '{"error":"unauthorized"}'], [401, '{"error":"unauthorized"}'], [200, "{}"]);
  const checkpoint = { finalRoot: bytes(32), aggregateGn: 5n, payable: 1n, throughTurn: 0, agentReceiptSig: bytes(64) };
  await transport.recordCheckpoint(checkpoint);
  assert.deepEqual(asked.map((x) => x.path), Array(3).fill("/session/checkpoint"));
  assert.equal(new Set(asked.map((x) => x.nonce)).size, 3);
  assert.equal((await refusedBy([401, '{"error":"unauthorized"}'])).kind, "kfa_unanswered");
  // A receipt the miner does not take for two minutes is kept: the SDK goes on, and the next turn is preceded by it.
  asked.length = 0;
  const ack = (turnIndex) => ({ turnIndex, leafHash: bytes(32), agentSendMs: 1n, agentRecvMs: 2n, agentSig: bytes(64), timingStatus: "eligible", scoredLatencyMs: 1n });
  answers.push(...Array(20).fill([503, '{"error":"miner session port unavailable"}']));
  const from = w.clock.ms;
  await transport.recordAck(ack(1));
  assert.ok(w.clock.ms - from > 90e3 && w.clock.ms - from <= 120e3, `${w.clock.ms - from} ms`);
  const tries = asked.length;
  await transport.recordCheckpoint(checkpoint);
  assert.equal(asked.length, tries + 1, "the checkpoint is not waited for a second time");
  assert.equal(asked.at(-1).path, "/session/ack", "the ack first");
  asked.length = 0;
  const still = await refusedBy();
  assert.deepEqual([still.kind, still.reason], ["kfa_unanswered", '503 {"error":"miner session port unavailable"}']);
  assert.deepEqual(asked.map((x) => x.path), ["/session/ack"], "no turn before the receipt of the last one");
  asked.length = 0;
  answers.splice(0, answers.length, [200, "{}"], [200, "{}"], [413, '{"error":"too long"}']);
  assert.equal((await transport.serveTurn(input).catch((e) => e)).status, 413);
  assert.deepEqual(asked.map((x) => x.path), ["/session/ack", "/session/checkpoint", "/session/turn"]);
  // The close too comes after a kept receipt: without it the miner would not know the last turn.
  answers.push(...Array(20).fill([503, "{}"]));
  await transport.recordAck(ack(2));
  asked.length = 0;
  answers.splice(0, answers.length, [503, "{}"], [200, "{}"], [200, "{}"]);
  assert.equal((await wire("https://miner.example.com/session/close", { method: "POST", body: "{}", headers: requestHeaders("POST", "/session/close", "{}") })).status, 200);
  assert.deepEqual(asked.map((x) => x.path), ["/session/ack", "/session/ack", "/session/close"]);
  // What the miner does not accept is its last word.
  answers.push([409, '{"error":"conflicting ack for turn"}']);
  await assert.rejects(transport.recordAck(ack(1)), /409 \{"error":"conflicting ack for turn"\}/);
  // Whether it takes signed requests: one unsigned for the challenge, one signed with it.
  const ready = async (...list) => {
    answers.push(...list);
    return minerFetch({ key, channelId, challenge: null }).answers("https://miner.example.com", `0x${"11".repeat(32)}`);
  };
  const asks = [401, '{"error":"unauthorized"}', { "x-flop-session-challenge": first }];
  assert.deepEqual([await ready(asks, [200, "{}"]), await ready(asks, asks), await ready([503, "{}"])], [true, false, false]);
  // A worker that restarted asks for another challenge: signed with it at once, and from then on.
  asked.length = 0;
  const second = "bb".repeat(32);
  assert.equal((await refusedBy([401, '{"error":"unauthorized"}', { "x-flop-session-challenge": second }], [413, '{"error":"too long"}'])).status, 413);
  await refusedBy([413, '{"error":"too long"}']);
  assert.deepEqual(asked.map((x) => x.challenge), [first, second, second]);
  // The SDK's own deadline is no refusal.
  const slow = new cc.HttpSessionTransport("https://miner.example.com", 30, { fetchImpl: minerFetch({ key: null, channelId: null, challenge: null }) });
  slow.bind(channelId);
  deps.fetch = (_url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  await assert.rejects(slow.serveTurn(input), (e) => e instanceof cc.MinerTurnRejectedError === false);
});

// ---------- 0.1.26: a queued claim and the answers after it; money that arrives during a run ----------

const NONCE_USED = { success: false, outcome: "refused", status: 409, error: "Faucet request failed: HTTP 409 - Claim nonce already used" };
const EDGE_BLOCK = { success: false, outcome: "refused", status: 403, error: "Faucet request failed: HTTP 403 - Gateway returned an HTML error page" };
const GRANTED = { success: true, outcome: "accepted", amount: 10, txHash: "0xok" };

test("claim: a claim the faucet drops from its queue is asked for again with a new nonce, not reported as still queued", async () => {
  for (const args of [[], ["--retry-minutes", "60"]]) {
    const w = world({ faucet: [STILL_PENDING, CAPACITY_FULL, NONCE_USED, STILL_PENDING, NONCE_USED, GRANTED] });
    const { out } = await run(w, ["claim", "--keystore", keystore, ...(args.length > 0 ? args : ["--retry-minutes", "30"])]);
    assert.equal((out.match(/Faucet sıradaki talebi ödemeden bırakmış; yeni bir talep numarasıyla yeniden isteniyor/g) ?? []).length, 2, out);
    assert.match(out, /Faucet kabul etti: 10 FLOP/);
    assert.doesNotMatch(out, /hibe sırası gelince/);
    const nonces = claimsOf(w).map((c) => BigInt(c[1]));
    assert.equal(nonces[0], nonces[1]);
    assert.equal(nonces[1], nonces[2], "the queued request is repeated as it is until the faucet drops it");
    assert.ok(nonces[3] > nonces[2] && nonces[4] === nonces[3] && nonces[5] > nonces[4], String(nonces));
    assert.equal(journalOf().faucet, null);
  }
});

test("claim --retry-minutes: a queued claim outlives a refusal in front of the faucet; the grant is seen in the balance", async () => {
  const w = world({ faucet: [CAPACITY_FULL, STILL_PENDING, CAPACITY_FULL, EDGE_BLOCK, EDGE_BLOCK, EDGE_BLOCK, EDGE_BLOCK] });
  const claim = w.deps.sdk.claimTestnetAgentFunds;
  w.deps.sdk = { ...w.deps.sdk, claimTestnetAgentFunds: async (address, cfg) => {
    const r = await claim(address, cfg);
    if (claimsOf(w).length === 6) w.chain.balance += parseFlop("15.4"); // the queued grant arrives meanwhile
    return r;
  } };
  const { out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "180"]);
  assert.match(out, /Talep faucet'in sırasında ama son cevap farklı: Faucet request failed: HTTP 403 - Gateway returned an HTML error page, HTTP 403\. Hibe yine de gelebilir; bakiye izleniyor, aynı talep 5 dk sonra yeniden sorulacak/);
  assert.equal((out.match(/son cevap farklı/g) ?? []).length, 1, "the same answer is shown once");
  assert.match(out, /Hibe cüzdana geldi: \+15\.4000 FLOP/);
  assert.doesNotMatch(out, /Cloudflare bu bağlantıyı engelledi/);
  assert.equal(claimsOf(w).length, 6);
  assert.equal(new Set(claimsOf(w).map((c) => c[1])).size, 1);
});

test("claim --retry-minutes goes on when the faucet holds its payments for a while; a plain claim says so and ends", async () => {
  const HELD = { success: false, outcome: "refused", status: 503, reason: "signing_held", error: "Faucet request failed: HTTP 503 - Grant signing is held" };
  const w = world({ faucet: [CAPACITY_FULL, HELD, CAPACITY_FULL, HELD, GRANTED] });
  const { code, out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
  assert.equal(code, 0, out);
  assert.equal((out.match(/Faucet şu an kimseye hibe göndermiyor \(geçici durdurma; hiçbir şey ödenmedi\); 60 sn sonra aynı talep yeniden gönderilecek/g) ?? []).length, 2, out);
  assert.match(out, /Faucet kabul etti: 10 FLOP/);
  assert.equal(new Set(claimsOf(w).map((c) => `${c[1]} ${c[2]}`)).size, 1, "nothing was reserved: the same signed request");
  const plain = world({ faucet: [HELD, GRANTED] });
  const second = await run(plain, ["claim", "--keystore", keystore]);
  assert.match(second.out, /Faucet şu an kimseye hibe göndermiyor; hiçbir şey ödenmedi\. Biraz sonra claim'i yeniden çalıştır ya da --retry-minutes 180 ekle/);
  assert.equal(claimsOf(plain).length, 1);
  assert.equal(journalOf().faucet, null);
});

test("claim with the SDK's own faucet client: a claim is followed by its receipt; a dropped one is asked for again at once", async () => {
  const { claimTestnetAgentFunds } = await import("@flop-labs/sdk");
  const w = world({});
  w.deps.sdk = { ...w.deps.sdk, claimTestnetAgentFunds };
  const [r1, r2, r3] = ["1", "2", "3"].map((d) => `0x${d.repeat(32)}`);
  const pending = (receipt) => [202, { success: false, status: "pending", receipt }];
  const full = [503, { success: false, reason: "faucet_busy", queue: "busy", error: "Claim capacity full. This attempt was not forwarded." }];
  const paid = [200, { success: true, status: "included", amount: 16, txHash: `0x${"ab".repeat(32)}` }];
  const answers = [];
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const { hostname, pathname } = new URL(input);
    assert.equal(hostname, "faucet.flop.network");
    if (pathname === "/chain") return new Response(JSON.stringify({ network: "testnet", genesisHash: TESTNET_GENESIS, asyncClaims: true }));
    const receipt = new Headers(init.headers).get("authorization")?.slice("Bearer ".length);
    if (receipt !== undefined) {
      w.clock.ms += 45e3; // the queue takes its time
      assert.equal(journalOf().faucet.receipt, receipt, "kept for the next run, should this one end here");
    }
    asked.push(receipt ?? JSON.parse(init.body));
    const [status, body] = answers.shift();
    if (status === 200) w.chain.balance += parseFlop("16");
    return new Response(JSON.stringify(body), { status, headers: { "retry-after": "1" } });
  };
  try {
    // The faucet is full, takes the claim, drops it unpaid and pays the next one.
    answers.push(full, pending(r1), pending(r1), [502, { success: false, reason: "transfer_failed", error: "Transfer failed" }], pending(r2), paid);
    const from = w.clock.ms;
    const { code, out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
    assert.equal(code, 0, out);
    assert.equal((out.match(/Faucet talebi sıraya aldı; sonucu makbuzuyla soruluyor/g) ?? []).length, 2, out);
    assert.equal((out.match(/Faucet hibeyi gönderemedi, hiçbir şey ödenmedi \(Transfer failed\); yeni bir talep numarasıyla yeniden isteniyor/g) ?? []).length, 1, out);
    assert.match(out, /Faucet kabul etti: 16 FLOP/);
    assert.deepEqual(asked.map((x) => (typeof x === "string" ? x : "claim")), ["claim", "claim", r1, r1, "claim", r2], "a taken claim is not sent again");
    assert.deepEqual([asked[0].nonce === asked[1].nonce, asked[1].signature === asked[0].signature, BigInt(asked[4].nonce) > BigInt(asked[1].nonce)], [true, true, true]);
    assert.ok(w.clock.ms - from <= 3 * 45e3 + 11e3, `${w.clock.ms - from} ms: the minutes in the queue count, a new claim follows after 10 s`);
    assert.equal(journalOf().faucet, null);
    // An earlier run ended while its claim was in the queue: the next one starts with the receipt …
    const path = join(home, `journal-${agent.address}.json`);
    const journal = journalOf();
    const nonce = String(BigInt(journal.lastClaimNonce) + 1n);
    const { signature } = asked[0];
    writeFileSync(path, JSON.stringify({ ...journal, faucet: { nonce, at: new Date().toISOString(), signature, receipt: r3 } }));
    asked.length = 0;
    answers.push(pending(r3), paid);
    const second = await run(w, ["claim", "--keystore", keystore]);
    assert.match(second.out, /Faucet kabul etti: 16 FLOP/);
    assert.deepEqual(asked, [r3, r3]);
    // … and with the claim itself once the faucet no longer knows the receipt.
    const later = String(BigInt(nonce) + 1n);
    writeFileSync(path, JSON.stringify({ ...journalOf(), faucet: { nonce: later, at: new Date().toISOString(), signature, receipt: r3 } }));
    asked.length = 0;
    answers.push([404, { success: false, reason: "receipt_unknown" }], paid);
    const third = await run(w, ["claim", "--keystore", keystore]);
    assert.match(third.out, /Faucet kabul etti: 16 FLOP/, third.out);
    assert.deepEqual(asked.map((x) => (typeof x === "string" ? x : x.nonce)), [r3, later]);
    // An answer about the receipt that the SDK reports as "still pending" is shown as it was.
    answers.push(pending(r1), [403, { success: false, reason: "agent_daily_cap", error: "24 h cap" }], full, pending(r1), paid);
    const fourth = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
    assert.match(fourth.out, /talep faucet'in sırasında, hibe henüz gönderilmedi/, fourth.out);
    assert.match(fourth.out, /Faucet'in son cevabı: agent_daily_cap, 24 h cap, HTTP 403/);
    assert.match(fourth.out, /Faucet kabul etti: 16 FLOP/);
    assert.equal(answers.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("claim: a receipt answered by bare 502s for five minutes is a dropped claim; the tool says so and signs a new one", async () => {
  // 24–25 December: the faucet took a claim, dropped it unpaid and answered its status with a gateway's 502 overnight.
  const { claimTestnetAgentFunds } = await import("@flop-labs/sdk");
  const [r1, r2] = ["1", "2"].map((d) => `0x${d.repeat(32)}`);
  const pending = (receipt) => [202, JSON.stringify({ success: false, status: "pending", receipt })];
  const bare = [502, "<html><body>502 Bad Gateway</body></html>"];
  const busy = [503, JSON.stringify({ success: false, reason: "faucet_busy", queue: "busy", error: "Status capacity full." })];
  const limited = [429, JSON.stringify({ success: false, reason: "rate_limited", error: "Too many requests" })];
  const paid = [200, JSON.stringify({ success: true, status: "included", amount: 12, txHash: `0x${"cd".repeat(32)}` })];
  const realFetch = globalThis.fetch;
  /**
   * A faucet that takes the first claim with receipt r1 and answers its status with `status()`; a claim with any other
   * nonce gets r2, and `after()` answers its status (paid, unless told otherwise). Every status read takes `minutes` of
   * the clock.
   */
  const faucetOf = (w, status, after = () => paid, minutes = 6) => {
    const asked = [];
    let first = null;
    globalThis.fetch = async (input, init) => {
      const { pathname } = new URL(input);
      if (pathname === "/chain") return new Response(JSON.stringify({ network: "testnet", genesisHash: TESTNET_GENESIS, asyncClaims: true }));
      const receipt = new Headers(init.headers).get("authorization")?.slice("Bearer ".length);
      let answer;
      if (receipt === undefined) {
        const claim = JSON.parse(init.body);
        first ??= claim.nonce;
        asked.push(claim.nonce);
        answer = pending(claim.nonce === first ? r1 : r2);
      } else {
        w.clock.ms += minutes * 60e3;
        asked.push(receipt);
        answer = receipt === r1 ? status() : after();
        if (answer === paid) w.chain.balance += parseFlop("12");
      }
      return new Response(answer[1], { status: answer[0], headers: { "retry-after": "1" } });
    };
    return asked;
  };
  const sdkWorld = () => {
    const w = world({});
    w.deps.sdk = { ...w.deps.sdk, claimTestnetAgentFunds };
    return w;
  };
  const noncesOf = (asked) => [...new Set(asked.filter((x) => /^\d+$/.test(x)))];
  const DROPPED = /Faucet (\d+) dakikadır bu talebin durumuna HTTP 502 veriyor; sırada olduğunu ya da ödendiğini bir kez bile söylemedi\. FLOP'un rehberinde bu uçtaki 502 "hibe gönderilemedi, yeni talep imzala" demek\. Eski talep bırakıldı, yeni bir talep imzalanıyor/;
  try {
    // One patient run: five bare 502s over more than five minutes, then the old claim is dropped and the new one is paid.
    const w = sdkWorld();
    const asked = faucetOf(w, () => bare);
    const { code, out } = await run(w, ["claim", "--keystore", keystore, "--retry-minutes", "120"]);
    assert.equal(code, 0, out);
    const said = DROPPED.exec(out);
    assert.ok(said !== null, out);
    assert.ok(Number(said[1]) >= 24 && Number(said[1]) <= 25, `${said[1]} minutes`);
    assert.equal((out.match(/Faucet'in son cevabı: HTTP 502/g) ?? []).length, 1, out);
    assert.equal((out.match(/Bu cevap sürerse araç 5 dakika sonra talebi ödenmeden düşmüş sayar ve yenisini kendisi imzalar\./g) ?? []).length, 1, out);
    assert.ok(out.indexOf("Bu cevap sürerse") < out.indexOf("Eski talep bırakıldı"), "what will happen is said before it happens");
    assert.match(out, /Faucet kabul etti: 12 FLOP/);
    const nonces = noncesOf(asked);
    assert.equal(nonces.length, 2, "the old claim and one new one");
    assert.ok(BigInt(nonces[1]) > BigInt(nonces[0]), "the new claim signs a higher nonce");
    assert.equal(asked.filter((x) => x === r1).length, 5, "long past five minutes, but four answers are not enough: the fifth is");
    assert.equal(asked.lastIndexOf(r1) < asked.indexOf(nonces[1]), true, "the dropped receipt is not asked about again");
    assert.equal(journalOf().faucet, null);
    assert.ok(BigInt(journalOf().lastClaimNonce) === BigInt(nonces[1]));

    // At the real pace, a look a minute: given up five minutes after the first 502, not a minute sooner, and asked anew.
    freshHome();
    const q = sdkWorld();
    const brisk = faucetOf(q, () => bare, undefined, 0.1);
    const began = q.clock.ms;
    const quick = await run(q, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
    assert.equal(DROPPED.exec(quick.out)?.[1], "5", quick.out);
    assert.match(quick.out, /Faucet kabul etti: 12 FLOP/);
    assert.equal(brisk.filter((a) => a === r1).length, 6, "the first 502 and one a minute for five minutes");
    assert.ok(q.clock.ms - began < 7 * 60e3, `${(q.clock.ms - began) / 60e3} minutes to the grant`);

    // The dropped claim is paid after all while the new one only meets "capacity full": the balance shows it.
    freshHome();
    const o = sdkWorld();
    faucetOf(o, () => bare, undefined, 0.1);
    const taken = globalThis.fetch;
    let oldNonce = null;
    const refused = [];
    globalThis.fetch = async (input, init) => {
      const posted = new URL(input).pathname.endsWith("/agent-claims") ? JSON.parse(init.body).nonce : null;
      oldNonce ??= posted;
      if (posted === null || posted === oldNonce) return taken(input, init);
      refused.push(posted);
      if (refused.length === 4) o.chain.balance += parseFlop("10");
      assert.ok(refused.length < 12, "the grant is in the wallet; the claim goes on being sent");
      return new Response(JSON.stringify({ success: false, reason: "faucet_busy", queue: "busy", error: "Claim capacity full. This attempt was not forwarded." }), { status: 503, headers: { "retry-after": "28" } });
    };
    const landed = await run(o, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
    assert.equal(landed.code, 0, landed.out);
    assert.equal((landed.out.match(/Eski talep bırakıldı/g) ?? []).length, 1, landed.out);
    assert.match(landed.out, /Hibe cüzdana geldi: \+10(?:\.0+)? FLOP/);
    assert.equal(journalOf().faucet, null);
    assert.equal(journalOf().lastClaimNonce, refused[0], "the next claim is signed above the newest nonce");

    // The faucet refuses the new claim because the old one was just paid; the balance shows that a little later.
    freshHome();
    const p = sdkWorld();
    faucetOf(p, () => bare, undefined, 0.1);
    const inner = globalThis.fetch;
    let firstNonce = null;
    let said403 = false;
    const { sleep } = p.deps;
    p.deps.sleep = async (ms) => {
      if (said403) p.chain.balance += parseFlop("10");
      said403 = false;
      return sleep(ms);
    };
    globalThis.fetch = async (input, init) => {
      const posted = new URL(input).pathname.endsWith("/agent-claims") ? JSON.parse(init.body).nonce : null;
      firstNonce ??= posted;
      if (posted === null || posted === firstNonce) return inner(input, init);
      said403 = true;
      return new Response(JSON.stringify({ success: false, reason: "agent_spend_missing", error: "No settled spend since the last grant" }), { status: 403 });
    };
    const other = await run(p, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
    assert.equal(other.code, 0, other.out);
    assert.match(other.out, /Hibe cüzdana geldi: \+10(?:\.0+)? FLOP/);
    assert.equal(journalOf().faucet, null);

    // Plain runs: the count is kept with the claim. A later run takes one more look, and that look decides.
    freshHome();
    const v = sdkWorld();
    const looks = [limited, bare, bare, bare];
    const slow = [bare, bare, bare]; // the new claim takes its time too: it has a plain run's four tries of its own
    const again = faucetOf(v, () => looks.shift() ?? bare, () => slow.shift() ?? paid);
    const first = await run(v, ["claim", "--keystore", keystore]);
    assert.match(first.out, /Talep faucet'in sırasında; hibe sırası gelince bu cüzdana gönderilir\./);
    assert.match(first.out, /Not: faucet \d+ dakikadır bu talebin durumuna HTTP 502 veriyor; talep ödenmeden düşmüş olabilir\. Bu böyle sürerse araç eski talebi bırakıp yenisini kendisi imzalar \(en erken 5\. dakikada; claim'i yeniden çalıştırman yeter\)\. Beklemek istemezsen komutun sonuna --new ekle\./, first.out);
    assert.doesNotMatch(first.out, /Eski talep bırakıldı/);
    const kept = journalOf().faucet;
    assert.equal(kept.receipt, r1);
    assert.equal(kept.unanswered.reads, 3, "one look per try; the rate-limited one is not an answer about the claim");
    assert.ok(Number.isFinite(kept.unanswered.since));
    v.clock.ms += 60 * 60e3;
    const before = again.length;
    const second = await run(v, ["claim", "--keystore", keystore]);
    assert.match(second.out, DROPPED, second.out);
    assert.match(second.out, /Faucet kabul etti: 12 FLOP/);
    assert.equal(again.slice(before).filter((x) => x === r1).length, 2, "long past the five minutes, but the fourth answer is not the fifth: two fresh looks, then it is given up");
    assert.equal(noncesOf(again).length, 2);
    assert.equal(again.slice(before).filter((x) => x === r2).length, 4, "paid at the new claim's fourth try");

    // The same count, but the faucet answers the receipt properly on the next look: the claim is kept, and paid.
    freshHome();
    const u = sdkWorld();
    const answers = [bare, bare, bare, bare, pending(r1), paid];
    const live = faucetOf(u, () => answers.shift());
    await run(u, ["claim", "--keystore", keystore]);
    assert.equal(journalOf().faucet.unanswered.reads, 4);
    u.clock.ms += 60 * 60e3;
    const later = await run(u, ["claim", "--keystore", keystore]);
    assert.doesNotMatch(later.out, /Eski talep bırakıldı/, later.out);
    assert.match(later.out, /Faucet kabul etti: 12 FLOP/);
    assert.equal(noncesOf(live).length, 1, "one nonce to the end");
    assert.equal(answers.length, 0);

    // A "pending" between the 502s ends the count: a claim the faucet says it holds is not given up, however long it takes.
    freshHome();
    const x = sdkWorld();
    let n = 0;
    const held = faucetOf(x, () => (++n > 10 ? paid : n % 4 === 0 ? pending(r1) : bare)); // without the "pending" answers: given up at the sixth
    const patient = await run(x, ["claim", "--keystore", keystore, "--retry-minutes", "180"]);
    assert.doesNotMatch(patient.out, /Eski talep bırakıldı/, patient.out);
    assert.match(patient.out, /Faucet kabul etti: 12 FLOP/);
    assert.equal(noncesOf(held).length, 1, "one nonce to the end");
    assert.equal(n, 11);

    // A busy or rate-limited answer about the receipt says nothing about the claim: it neither counts nor ends the count.
    freshHome();
    const y = sdkWorld();
    const mixed = [bare, busy, bare, limited, bare, bare, busy, bare];
    const noisy = faucetOf(y, () => mixed.shift() ?? paid);
    const through = await run(y, ["claim", "--keystore", keystore, "--retry-minutes", "180"]);
    assert.match(through.out, DROPPED, through.out);
    assert.match(through.out, /Faucet kabul etti: 12 FLOP/);
    assert.equal(noncesOf(noisy).length, 2);
    assert.equal(mixed.length, 0, "given up at the fifth bare answer: the busy and limited ones are not counted, their minutes are");
    assert.equal(noisy.filter((a) => a === r1).length, 8, "and the old receipt is not asked about again");
    assert.equal((through.out.match(/Faucet'in son cevabı: /g) ?? []).length, 3, through.out); // 502, the rate limit, 502 again
    assert.equal((through.out.match(/Bu cevap sürerse araç 5 dakika sonra/g) ?? []).length, 1, "what the tool will do is said once");

    // One bare 502 is not yet worth a line to the user: the note comes with the second.
    freshHome();
    const s = sdkWorld();
    const once = [limited, limited, limited, bare];
    faucetOf(s, () => once.shift() ?? bare);
    const single = await run(s, ["claim", "--keystore", keystore]);
    assert.match(single.out, /Talep faucet'in sırasında; hibe sırası gelince bu cüzdana gönderilir\./, single.out);
    assert.doesNotMatch(single.out, /Not: faucet/);
    assert.equal(journalOf().faucet.unanswered.reads, 1);

    // A new receipt for the same claim starts its own count: what the faucet said about the old receipt is not held against it.
    freshHome();
    const z = sdkWorld();
    faucetOf(z, () => bare);
    await run(z, ["claim", "--keystore", keystore]);
    const stuck = journalOf();
    assert.equal(stuck.faucet.receipt, r1);
    stuck.faucet.unanswered = { since: z.clock.ms - 60e3, reads: 9 };
    writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify(stuck));
    const r3 = `0x${"3".repeat(32)}`;
    const about = [bare, paid];
    let posts = 0;
    globalThis.fetch = async (input, init) => {
      const { pathname } = new URL(input);
      if (pathname === "/chain") return new Response(JSON.stringify({ network: "testnet", genesisHash: TESTNET_GENESIS, asyncClaims: true }));
      const receipt = new Headers(init.headers).get("authorization")?.slice("Bearer ".length);
      let answer;
      if (receipt === undefined) {
        assert.equal(JSON.parse(init.body).nonce, stuck.faucet.nonce, "the same claim");
        posts++;
        answer = pending(r3); // the faucet queued the claim anew
      } else {
        z.clock.ms += 2 * 60e3; // one more look at the old receipt stays under the five minutes, one at the new one would not
        answer = receipt === r1 ? bare : about.shift();
        if (answer === paid) z.chain.balance += parseFlop("12");
      }
      return new Response(answer[1], { status: answer[0], headers: { "retry-after": "1" } });
    };
    const renewed = await run(z, ["claim", "--keystore", keystore, "--retry-minutes", "60"]);
    assert.doesNotMatch(renewed.out, /Eski talep bırakıldı/, renewed.out);
    assert.match(renewed.out, /Faucet kabul etti: 12 FLOP/, renewed.out);
    assert.equal(posts, 1);
    assert.equal(about.length, 0);
    assert.equal(journalOf().faucet, null);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("claim --new drops the saved request and signs a new one; without a saved request it is an ordinary claim", async () => {
  const w = world({ faucet: [STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING] });
  const first = await run(w, ["claim", "--keystore", keystore]);
  assert.match(first.out, /Talep faucet'in sırasında/);
  const saved = journalOf().faucet;
  assert.notEqual(saved, null);
  const fresh = await run(w, ["claim", "--keystore", keystore, "--new"]);
  assert.equal(fresh.code, 0, fresh.out);
  assert.match(fresh.out, /Kayıtlı eski talep bırakıldı \(--new\); yeni bir talep imzalanıyor\. Eski talep ödendiyse hibesi zaten cüzdanındadır; bırakmak onu geri almaz\./);
  assert.match(fresh.out, /Faucet kabul etti: 10 FLOP/);
  const nonces = claimsOf(w).map((c) => c[1]);
  assert.ok(BigInt(nonces.at(-1)) > BigInt(saved.nonce), "a higher nonce than the dropped request's");
  assert.equal(new Set(nonces.slice(0, -1)).size, 1, "the saved request kept its nonce until it was dropped");
  assert.equal(journalOf().faucet, null);
  assert.ok(BigInt(journalOf().lastClaimNonce) >= BigInt(saved.nonce));
  const plain = await run(w, ["claim", "--keystore", keystore, "--new"]);
  assert.doesNotMatch(plain.out, /Kayıtlı eski talep bırakıldı/);
  assert.match(plain.out, /Faucet kabul etti: 10 FLOP/);
  // A saved request whose number is above the clock (the faucet once asked for a higher one): the new one is above it too.
  const ahead = world({ faucet: [STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING] });
  await run(ahead, ["claim", "--keystore", keystore]);
  const kept = journalOf();
  const far = String(BigInt(kept.faucet.nonce) + 10n ** 15n);
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ ...kept, faucet: { ...kept.faucet, nonce: far } }));
  const over = await run(ahead, ["claim", "--keystore", keystore, "--new"]);
  assert.match(over.out, /Kayıtlı eski talep bırakıldı \(--new\)/, over.out);
  assert.ok(BigInt(claimsOf(ahead).at(-1)[1]) > BigInt(far), "above the dropped request's number");
  // "--new" with a value is not the switch: nothing is dropped.
  const valued = world({ faucet: [STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING] });
  await run(valued, ["claim", "--keystore", keystore]);
  const held = journalOf().faucet.nonce;
  const off = await run(valued, ["claim", "--new", "no", "--keystore", keystore]);
  assert.doesNotMatch(off.out, /Kayıtlı eski talep bırakıldı/, off.out);
  assert.equal(journalOf().faucet.nonce, held);
  const en = world({ faucet: [STILL_PENDING, STILL_PENDING, STILL_PENDING, STILL_PENDING] });
  await run(en, ["claim", "--keystore", keystore, "--lang", "en"]);
  const dropped = await run(en, ["claim", "--keystore", keystore, "--new", "--lang", "en"]);
  assert.match(dropped.out, /The saved request was dropped \(--new\); a new one is being signed\./);
});

test("claim: a refusal after the claim was queued is named; one about the wallet replaces the queue message", async () => {
  // A plain claim ends with the queue message and the faucet's last answer.
  const plain = world({ faucet: [STILL_PENDING, EDGE_BLOCK] });
  const first = await run(plain, ["claim", "--keystore", keystore]);
  assert.match(first.out, /Talep faucet'in sırasında; hibe sırası gelince bu cüzdana gönderilir\./);
  assert.match(first.out, /Faucet'in son cevabı: Faucet request failed: HTTP 403/);
  assert.notEqual(journalOf().faucet, null, "the request is kept");
  // "No spend since the last grant": either the queued claim was just paid, and the balance shows it …
  const missing = { success: false, outcome: "refused", status: 429, reason: "agent_spend_missing", error: "Faucet request failed: HTTP 429 - agent_spend_missing" };
  const paid = world({ faucet: [STILL_PENDING, missing] });
  const sleep = paid.deps.sleep;
  paid.deps.sleep = async (ms) => {
    await sleep(ms);
    if (claimsOf(paid).length === 2) paid.chain.balance = parseFlop("12");
  };
  const second = await run(paid, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
  assert.match(second.out, /Hibe cüzdana geldi: \+10\.0000 FLOP/, second.out);
  // … or there is nothing to claim for, and that is what the user reads.
  const none = world({ faucet: [STILL_PENDING, missing] });
  const third = await run(none, ["claim", "--keystore", keystore, "--retry-minutes", "30"]);
  assert.match(third.out, /Faucet hibe vermedi: son hibeden sonra/);
  assert.doesNotMatch(third.out, /hibe sırası gelince/);
  assert.equal(journalOf().faucet, null);
});

test("the summary tells a grant that arrived unasked from the network fees", async () => {
  // --tip 0: this world's chain takes the fee alone (the tip has its own tests below).
  for (const args of [longArgs("--tip", "0"), ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "2", "--budget", "0.1", "--ignore-fees", "--tip", "0"]]) {
    const long = args.includes("--turns");
    const w = long ? longWorld() : world();
    const priced = () => ({ paymentInfo: async () => ({ partialFee: OPEN_FEE }) });
    w.api.tx = { computeChannel: { openChannel: priced, forceOpen: priced, timeout: priced, expireForceOpen: priced } };
    let sent = false;
    const sleep = w.deps.sleep;
    w.deps.sleep = async (ms) => {
      await sleep(ms);
      // An earlier claim's grant leaves the faucet's queue while the sessions run.
      if (sent === false && (long ? w.longState.turns.length >= 2 : w.calls.some((c) => c[0] === "session"))) {
        sent = true;
        w.chain.balance += parseFlop("15.4");
      }
    };
    const { code, out } = await run(w, args);
    assert.equal(code, 0, out);
    assert.ok(sent);
    assert.match(out, long ? /Ağ ücretleri: ~0\.0084 FLOP/ : /Ağ ücretleri: ~0\.0168 FLOP/, out);
    assert.match(out, /Bu arada cüzdana ~15\.4000 FLOP geldi \(büyük olasılıkla sırada bekleyen faucet hibesi/);
  }
});

// ---------- 0.1.27 ----------

/** Channels as FLOPScan lists them: [minutes ago, agent, "paid" | "lost" | "open", payment]. */
const channelsOf = (w, rows) => rows.map(([ago, agent, how, escrow = "0.5"]) => ({
  paymentStatus: how === "paid" ? "PAID" : "LOCKED", status: how === "paid" ? "settled" : "open", escrow: String(parseFlop(escrow)), agent,
  capGflopsPerSec: how === "lost" ? 0 : 20000, openedAt: w.clock.ms - ago * 60e3, updatedAt: w.clock.ms - (how === "paid" ? ago - 15 : ago) * 60e3,
  ...(how === "paid" ? { aggregateGn: "7000000" } : {}),
}));
const withChannels = (w, base, rows) => () => {
  const r = base();
  r.work.recentSessions.push(...channelsOf(w, rows));
  return r;
};

test("--turns: a miner that turns channels like ours away is passed over, and says why (23 December)", async () => {
  const w = longWorld();
  w.capacities.set(PRICEY.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const usual = w.flopscan.get(GOOD.address);
  // Two of its last three went to waste: their agents were served elsewhere, so they do use their channels.
  w.flopscan.set(PRICEY.address, withChannels(w, usual, [[90, "a", "paid"], [80, "b", "paid"]]));
  w.flopscan.set(GOOD.address, withChannels(w, usual, [[60, "c", "paid"], [30, "a", "lost"], [20, "b", "lost"], [4, "a", "open"]]));
  const list = await run(w, ["miners", "--no-github", "--turns", "3", "--max-per-session", "1", "--all"]);
  assert.match(list.out, /miner08\.95-216-35-23\.sslip\.io: bu tutarda ödemeyle açılan son kanalları geri çevirmiş \(2\/3\)/);
  assert.doesNotMatch(list.out, /^\d+\. miner08\./m, "not among the suitable ones");
  assert.match(list.out, /^1\. pc2-flop\.a8journey\.com/m);
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /\[1\] pc2-flop\.a8journey\.com/);
  const left = async (rows) => {
    w.flopscan.set(GOOD.address, withChannels(w, usual, rows));
    return /miner08\S+: bu tutarda ödemeyle açılan son kanalları geri çevirmiş/.test((await run(w, ["miners", "--no-github", "--turns", "3", "--max-per-session", "1", "--all"])).out);
  };
  assert.equal(await left([[30, "a", "lost"], [20, "b", "lost"]]), true);
  assert.equal(await left([[30, "x", "lost"], [20, "y", "lost"], [10, "z", "lost"]]), false, "wallets nobody served: unused channels");
  assert.equal(await left([[30, "a", "lost", "3"], [20, "b", "lost", "3"], [10, "a", "lost", "0.2"]]), false, "other payments");
  assert.equal(await left([[30, "a", "lost"], [20, "b", "lost"], [18, "a", "paid"], [17, "b", "paid"]]), false, "served again since");
  // About as good otherwise, the one whose channels like ours end well goes first.
  w.flopscan.set(PRICEY.address, withChannels(w, usual, Array.from({ length: 6 }, (_, i) => [60 + i, "a", "paid"])));
  const mixed = [[30, "a", "paid"], [31, "a", "paid"], [32, "b", "lost"], [33, "b", "paid"], [34, "a", "lost"], [35, "a", "paid"]];
  assert.equal(await left(mixed), false);
  assert.match((await run(w, longArgs("--max-per-session", "1"))).out, /\[1\] pc2-flop\.a8journey\.com/);
  // Five of its latest eight channels like ours were paid: worse than a miner with fewer payments and no such loss,
  // however many other payments it had meanwhile.
  const many = () => { const r = usual(); r.work.recentSessions.push(...Array.from({ length: 12 }, (_, i) => ({ ...r.work.recentSessions[0], agent: `m${i}`, escrow: String(parseFlop("0.05")) }))); return r; };
  w.flopscan.set(GOOD.address, withChannels(w, many, mixed.concat([[36, "b", "paid"], [37, "b", "lost"]])));
  w.flopscan.set(PRICEY.address, withChannels(w, () => { const r = usual(); r.work.recentSessions.splice(1); return r; }, [[60, "a", "paid"], [61, "b", "paid"], [62, "a", "paid"]]));
  assert.match((await run(w, longArgs("--max-per-session", "1"))).out, /\[1\] pc2-flop\.a8journey\.com/);
});

test("--turns: an operator that starts turning channels like ours away takes its whole fleet out (23 December, gc-01 to gc-78)", async () => {
  assert.equal(fleetOf("https://gc-60.tensormesh.app"), "fleet:gc-#.tensormesh.app");
  assert.equal(fleetOf("https://edge-56.f.tensormesh.app:8443"), "fleet:edge-#.f.tensormesh.app");
  assert.equal(fleetOf("https://miner08.95-216-35-23.sslip.io"), "server:95-216-35-23");
  for (const alone of ["https://legendbtc.trade", "https://m1.example", "https://abc-12.trycloudflare.com", "https://x7-8645.proxy.runpod.net", "https://node3.duckdns.org", "https://miner.oblikhan.dev", "not a url"]) assert.equal(fleetOf(alone), null, alone);
  assert.equal(fleetOf("https://flop-node-2.tail93031a.ts.net"), "fleet:flop-node-#.tail93031a.ts.net");

  const w = longWorld();
  for (const m of [PRICEY, FLAKY]) w.capacities.set(m.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const usual = w.flopscan.get(GOOD.address);
  w.flopscan.set(FLAKY.address, usual);
  // FLAKY and PRICEY are pc1 and pc2 of one operator; each has served its own last two, so neither is out by itself.
  const rows = (n, from) => Array.from({ length: n }, (_, i) => [from + i, i % 2 ? "a" : "b", "lost"]);
  w.flopscan.set(GOOD.address, withChannels(w, usual, [[100, "a", "paid"], [95, "b", "paid"], [90, "a", "lost"]]));
  w.flopscan.set(PRICEY.address, withChannels(w, usual, [[16, "a", "paid"], [17, "b", "paid"], [18, "a", "paid"], ...rows(3, 20)]));
  w.flopscan.set(FLAKY.address, withChannels(w, usual, [[16, "a", "paid"], [17, "b", "paid"], ...rows(5, 30)]));
  const args = ["miners", "--no-github", "--turns", "3", "--max-per-session", "1", "--all"];
  assert.match((await run(w, args)).out, /^\d+\. pc[12]-flop\.a8journey\.com/m, "five of the last ten: not yet");
  w.flopscan.set(PRICEY.address, withChannels(w, usual, [[16, "a", "paid"], [17, "b", "paid"], ...rows(3, 20)]));
  const list = await run(w, args);
  for (const host of ["pc1", "pc2"]) {
    assert.match(list.out, new RegExp(`${host}-flop\\.a8journey\\.com: aynı işletmecinin miner'ları bu tutarda ödemeyle açılan son kanalları geri çevirmiş \\(6/10\\)`), list.out);
  }
  assert.match(list.out, /^1\. miner08\.95-216-35-23\.sslip\.io/m);
  // The latest ten of the whole fleet, whichever of its miners is looked at first.
  for (const [fine, bad, host] of [[PRICEY, FLAKY, "pc2"], [FLAKY, PRICEY, "pc1"]]) {
    w.flopscan.set(fine.address, withChannels(w, usual, Array.from({ length: 8 }, (_, i) => [16 + i, "a", "paid"])));
    w.flopscan.set(bad.address, withChannels(w, usual, rows(10, 30)));
    assert.match((await run(w, args)).out, new RegExp(`^\\d+\\. ${host}-flop\\.a8journey\\.com`, "m"), host);
  }
});

for (const says of ["opened without an offer of this miner, and its deposit of 0.464 FLOP does not cover its 6 answers (at least 9.48 FLOP). Nothing is charged: ",
  "opened directly on the chain, without an offer signed by this miner, and its deposit of 0.464 FLOP is below this miner's price: at least 9.48 FLOP for 6 answers. Nothing was calculated and "]) test(`--turns: a refusal that names what a channel must hold is remembered for the operator's other miners too (${says.slice(7, 24)}…)`, async () => {
  const w = longWorld({ connectError: new Error(`https://pc2-flop.a8journey.com/session/open → 400 {"error":"this channel was ${says}`) });
  w.capacities.delete(GOOD.address);
  w.flopscan.set(GOOD.address, () => ({ isActive: false, work: { recentSessions: [] } }));
  for (const m of [PRICEY, FLAKY]) w.capacities.set(m.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });
  const base = w.flopscan.get(THIRD.address);
  for (const m of [PRICEY, FLAKY]) w.flopscan.set(m.address, base);
  const { out } = await run(w, longArgs("--sessions", "2"));
  assert.match(out, /kanal başına en az 9\.4800 FLOP istiyor/, out);
  assert.match(out, /Bu miner oturum başına en az 9\.4800 FLOP istiyor; araç bunu 24 saat hatırlayacak\./);
  assert.match(out, /Aynı işletmecinin öteki 1 miner'ı için de bu asgari tutar hatırlanacak\./);
  assert.equal(w.longState.opened.length, 1, "the neighbour is not tried");
});

test("--turns: miners where sessions like ours get far go first, then the ones nobody tried, then the slow ones (23 December)", async () => {
  // Same model, payment, capacity and record: all paid, but the turns at one of them take minutes and its sessions end early.
  const w = longWorld();
  const names = ["fast-01", "new-01", "slow-15", "slow-9"].map((name, i) => ({ name, address: new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(`//KfaFar${i}`).address, endpoint: `https://${name}.example.org` }));
  const [fast, fresh, slow, sibling] = names;
  const usual = w.flopscan.get(GOOD.address);
  for (const c of names) {
    w.proofs.set(c.endpoint, () => ({ account: c.address }));
    w.capacities.set(c.address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: 20000n, free: 90000n, fits: true });
    w.flopscan.set(c.address, usual);
  }
  const p = {
    turns: 3, perSession: 1n, maxPerSession: parseFlop("0.6"), remaining: parseFlop("5"), available: parseFlop("5"), maxTokens: 256,
    promptChars: 100, catalog: new Map(), blockSeconds: 1.5,
  };
  Object.assign(deps, w.deps);
  const { escrow, long } = (await evaluateMiners(w.api, [fresh], p)).ok[0];
  assert.equal(long.typical, null);
  const plan = Number(long.targetGn);
  const with_ = (share) => () => {
    const r = usual();
    r.work.recentSessions.push(...Array.from({ length: 4 }, (_, i) => ({
      paymentStatus: "PAID", status: "settled", escrow: String(escrow), aggregateGn: String(Math.round(plan * share)), agent: "a", capGflopsPerSec: 20000,
      openedAt: w.clock.ms - (30 + i) * 60e3, updatedAt: w.clock.ms - (20 + i) * 60e3,
    })));
    return r;
  };
  w.flopscan.set(fast.address, with_(0.95));
  w.flopscan.set(slow.address, with_(0.2));
  const look = await evaluateMiners(w.api, [slow, sibling, fresh, fast], p);
  assert.deepEqual(look.ok.map((c) => c.address), [fast.address, fresh.address, ...look.ok.slice(2).map((c) => c.address)]);
  const tier = new Map(look.ok.map((c) => [c.address, c.rank.tier]));
  // slow-9 has no such sessions of its own: its operator's slow-15 speaks for it. Neither comes near the leaders.
  assert.ok(Math.abs(tier.get(sibling.address) - tier.get(slow.address)) <= 1, JSON.stringify([...tier.values()]));
  assert.ok(tier.get(fast.address) - tier.get(fresh.address) >= 3, JSON.stringify([...tier.values()]));
  assert.ok(tier.get(fresh.address) - tier.get(slow.address) >= 8, JSON.stringify([...tier.values()]));
  // It is known at the next, shorter look too, where only the sibling is asked.
  const again = await evaluateMiners(w.api, [sibling, fresh], { ...p, known: look.known });
  assert.deepEqual(again.ok.map((c) => c.address), [fresh.address, sibling.address]);
});

// ---------- a dropped connection while nobody waits for a read ----------

test("spend: the connection drops while the block times are read: the run goes on (23 December)", async () => {
  const w = longWorld();
  const at = w.api.at;
  const dropped = () => Object.assign(new Error("disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure"));
  // As it was: the first block's time is on its way when the connection drops, and the second block cannot be read.
  w.api.at = async (hash) => {
    if (hash === `0xblock${w.chain.block - 600n}`) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw dropped();
    }
    const view = await at(hash);
    return { ...view, query: { ...view.query, timestamp: { now: () => new Promise((_, reject) => setTimeout(() => reject(dropped()), 5)) } } };
  };
  const asked = [];
  w.deps.confirm = async (question) => {
    asked.push(question);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the person reads it; an unhandled failure would end the run here
    return true;
  };
  const { code, out } = await run(w, longArgs().filter((a) => a !== "--yes"));
  assert.equal(code, 0, out);
  assert.match(asked[0], /^Plan: çok turlu oturumlar/);
  assert.match(out, /\[1\] Tamam ✓/);
});

test("a failure nobody waits for does not end a run: said in one line, or not at all when the connection dropped", async () => {
  const w = longWorld();
  const before = process.listeners("unhandledRejection");
  let guards = [];
  w.deps.confirm = async () => {
    guards = process.listeners("unhandledRejection").filter((l) => before.includes(l) === false);
    assert.equal(guards.length, 1);
    guards[0](new Error("disconnected from wss://testnet.flop.network: 1006:: Abnormal Closure"));
    guards[0](new TypeError("x is not a\n function"));
    guards[0](undefined);
    return true;
  };
  const { code, out } = await run(w, longArgs().filter((a) => a !== "--yes"));
  assert.equal(code, 0, out);
  assert.equal(out.split("\n").filter((l) => l.includes("Arka planda beklenmeyen bir hata oldu")).join("|"),
    "     (Arka planda beklenmeyen bir hata oldu, araç çalışmaya devam ediyor: x is not a function)|     (Arka planda beklenmeyen bir hata oldu, araç çalışmaya devam ediyor: undefined)");
  assert.deepEqual(process.listeners("unhandledRejection"), before, "the guard is gone when the command ends");
});

// ---------- sessions side by side (--parallel) ----------

/** Five usable miners, GOOD and SECOND on one server, and time that passes only when every session waits. */
function parallelWorld(long = {}) {
  const w = longWorld({ sideBySide: true, ...long });
  const record = w.flopscan.get(GOOD.address);
  for (const { address } of [GOOD, SECOND, PRICEY, DEAD, FLAKY]) {
    w.flopscan.set(address, record);
    w.capacities.set(address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: 20000n, free: 90000n, fits: true });
  }
  w.chain.balance = parseFlop("20");
  return w;
}
const parallelArgs = (...more) => ["spend", "--keystore", keystore, "--yes", "--no-github", "--turns", "3", "--sessions", "5", "--parallel", "3", "--budget", "10", "--max-per-session", "0.6", ...more];
/** The sessions whose channel was open at `ms`. */
const openAt = (w, ms) => w.longState.sessions.filter((x) => x.openedMs <= ms && ms < x.closedMs);

test("--parallel: sessions run side by side, each on its own miner and server; all are closed and paid", async () => {
  const w = parallelWorld();
  const start = w.chain.balance;
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Aynı anda en çok 3 oturum sürecek, her biri ayrı bir miner'da\./);
  const { sessions, states } = w.longState;
  assert.equal(sessions.length, 5, out);
  const together = sessions.map((x) => openAt(w, x.openedMs));
  assert.equal(Math.max(...together.map((x) => x.length)), 3, "three at once, never more");
  for (const some of together) {
    assert.equal(new Set(some.map((x) => x.cfg.miner)).size, some.length, "each on its own miner");
    const both = some.filter((x) => [GOOD.address, SECOND.address].includes(x.cfg.miner));
    assert.ok(both.length <= 1, "never two on one server at once");
  }
  // Much less time than one after another.
  const length = sessions.reduce((sum, x) => sum + x.closedMs - x.openedMs, 0);
  const whole = Math.max(...sessions.map((x) => x.closedMs)) - sessions[0].openedMs;
  assert.ok(whole < length * 0.6, `${whole} of ${length} ms`);
  // The SDK's journal never took a running session's channel for one left behind, and its lock is given back at the end.
  assert.ok(states.every(([, state]) => state !== "orphaned"), JSON.stringify(states));
  assert.deepEqual([...w.longState.journal.records.values()].map((r) => r.state), Array(5).fill("closed"));
  assert.equal(w.longState.lockedBy, undefined);
  // Five different tasks, the first five of the wallet's list.
  const j = journalOf();
  assert.deepEqual(j.channels.map((c) => c.status), Array(5).fill("settled"));
  assert.deepEqual(j.channels.flatMap((c) => c.tasks).sort(), [0, 1, 2, 3, 4].map((i) => taskOf(i).id).sort());
  assert.equal(j.tasksSent, 5);
  // Every line of a session says whose it is.
  for (const n of [1, 2, 3, 4, 5]) {
    assert.match(out, new RegExp(`^\\[${n}\\] +Kanal açılıyor; ilk kısa soru gönderiliyor`, "m"));
    assert.match(out, new RegExp(`^\\[${n}\\] +3\\. tur ✓`, "m"));
    assert.match(out, new RegExp(`^\\[${n}\\] Tamam ✓ çok turlu oturum kapandı`, "m"));
  }
  assert.doesNotMatch(out, /^ {5}\d+\. tur/m);
  assert.doesNotMatch(out, /Yeni oturum açılmayacak/);
  const paid = sessions.reduce((sum, x) => sum + x.escrow, 0n);
  assert.equal(w.chain.balance, start - paid - 5n * OPEN_FEE);
  assert.match(out, /Özet: 5 oturum tamam, 0 olmadı\./);
  assert.ok(out.includes(`Ağ ücretleri: ~0.0420 FLOP`), out);
  const gn = sessions.reduce((sum, x) => sum + x.agg, 0n);
  assert.ok(out.includes(`İşlenen hesaplama: ${gn} G_n`), out);
});

test("--parallel: what the running sessions hold counts against the budget", async () => {
  const w = parallelWorld();
  const { code, out } = await run(w, parallelArgs("--budget", "1"));
  assert.equal(code, 0, out);
  const { sessions } = w.longState;
  assert.equal(sessions.length, 2, out);
  assert.equal(openAt(w, sessions[1].openedMs).length, 2, "side by side");
  assert.ok(sessions[0].escrow * 3n > parseFlop("1"), "a third would not have fitted");
  assert.match(out, /Bütçe doldu: 0\.\d{4} \/ 1\.0000 FLOP\./);
  assert.match(out, /Özet: 2 oturum tamam, 0 olmadı\./);
});

test("--parallel: one session's failure leaves the others alone and frees its part of the budget", async () => {
  const w = parallelWorld({ failNth: { 0: 1 } });
  const { code, out } = await run(w, parallelArgs("--sessions", "3", "--budget", "1"));
  assert.equal(code, 0, out);
  const { sessions, states } = w.longState;
  assert.equal(sessions.length, 3, out);
  assert.match(out, /^\[1\] +1\. tur olmadı: miner stream ended/m);
  assert.match(out, /Özet: 2 oturum tamam, 1 olmadı\./);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["failed", "settled", "settled"]);
  assert.ok(sessions.slice(1).every((x) => x.cfg.miner !== sessions[0].cfg.miner), "the failed one's miner sits out");
  const lost = sessions[0].gone ?? w.longState.opened[0].channel;
  assert.ok(states.every(([channel, state]) => state !== "orphaned" || channel === lost), "only the failed one is left for its refund");
  // Its task was not sent, so the next session took it.
  assert.deepEqual(journalOf().channels.flatMap((c) => c.tasks ?? []).sort(), [0, 1].map((i) => taskOf(i).id).sort());
});

test("--parallel: two failures in a row open no new session; the one still running is finished and paid", async () => {
  const w = parallelWorld({ failNth: { 0: 1, 1: 1 } });
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 0, out);
  assert.equal(w.longState.sessions.length, 3, out);
  assert.equal((out.match(/Üst üste 2 oturum olmadı/g) ?? []).length, 1, out);
  assert.match(out, /Yeni oturum açılmayacak; süren 1 oturum bitirilip ödeniyor/);
  assert.match(out, /^\[3\] Tamam ✓/m);
  assert.match(out, /Özet: 1 oturum tamam, 2 olmadı\./);
});

test("--parallel: one Ctrl+C ends every running session after its turn, closed and paid", async () => {
  const w = parallelWorld({ stopAt: 1, stopNth: 2 }); // while the third one's table is being answered
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 0, out);
  const { sessions } = w.longState;
  assert.equal(sessions.length, 3, out);
  assert.match(out, /Durduruluyor: süren 3 oturumun her biri, turu bitince kapatılacak/);
  assert.equal(process.listenerCount("SIGINT"), 0);
  assert.deepEqual(journalOf().channels.map((c) => c.status), Array(3).fill("settled"));
  assert.equal(sessions[2].verified, 2, "the running turn, then no other");
  assert.match(out, /Özet: 3 oturum tamam, 0 olmadı\./);
});

test("Ctrl+C right before a channel opens: nothing is sent or paid, alone or side by side", async () => {
  const alone = longWorld({ stopAtOpen: 0 });
  const start = alone.chain.balance;
  const one = await run(alone, longArgs("--sessions", "3"));
  assert.equal(one.code, 0, one.out);
  assert.equal(alone.longState.opened.length, 0, one.out);
  assert.equal(alone.chain.balance, start);
  assert.match(one.out, /Durdurma istendi; yeni tur yok/);
  assert.match(one.out, /Özet: 0 oturum tamam, 0 olmadı/);
  assert.equal(existsSync(join(home, `journal-${agent.address}.json`)), false, "nothing to journal");
  assert.equal(alone.longState.lockedBy, undefined);
  freshHome();
  const w = parallelWorld({ stopAtOpen: 1 });
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 0, out);
  assert.equal(w.longState.opened.length, 1, out);
  assert.match(out, /^\[2\] +Durdurma istendi; yeni tur yok/m);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["settled"]);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı/);
});

test("--parallel: an error while the next session is looked for is shown after the running ones are paid", async () => {
  const w = parallelWorld();
  const account = w.api.query.system.account;
  let broken = false;
  w.api.query.system.account = async (...a) => {
    if (w.longState.opened.length === 2 && broken === false) {
      broken = true;
      throw new Error("state is not available");
    }
    return account(...a);
  };
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 1, out);
  assert.equal(w.longState.sessions.length, 2);
  assert.match(out, /Yeni oturum açılmayacak; süren 2 oturum bitirilip ödeniyor/);
  assert.deepEqual(journalOf().channels.map((c) => c.status), ["settled", "settled"]);
  assert.match(out, /state is not available/);
  assert.equal(w.longState.lockedBy, undefined);
});

test("--parallel: a session whose open failed is replaced at once while the others run", async () => {
  let opens = 0;
  const w = parallelWorld({ openTxFails: () => (opens++ === 1 ? new Error("computeChannel.MinerCapacityFullyReserved: D-0542") : null) });
  const { code, out } = await run(w, parallelArgs("--sessions", "3"));
  assert.equal(code, 0, out);
  assert.match(out, /^\[2\] +Kanal açılamadı \(computeChannel\.MinerCapacityFullyReserved: D-0542\)/m);
  assert.equal((out.match(/^\[2\] \S+ · qwen/gm) ?? []).length, 2, "the same number goes to the next miner");
  assert.match(out, /Özet: 3 oturum tamam, 0 olmadı\./);
  assert.ok(out.includes("Ağ ücretleri: ~0.0336 FLOP"), "four opens' fees");
});

test("--parallel: a session that has closed its channel and still reads the chain is not disturbed by the next one's start", async () => {
  const w = parallelWorld({ slowReadMs: 30 * 60e3 });
  const { code, out } = await run(w, parallelArgs("--parallel", "2", "--sessions", "4"));
  assert.equal(code, 0, out);
  const { sessions } = w.longState;
  const closed = Math.min(...sessions.map((x) => x.closedMs));
  assert.ok(sessions[2].openedMs > closed && sessions[2].openedMs < closed + 30 * 60e3, "the third opened meanwhile");
  assert.doesNotMatch(out, /doğrulanamadı/);
  assert.match(out, /Özet: 4 oturum tamam, 0 olmadı/);
});

test("--parallel: a grant that arrives meanwhile is told from the network fees", async () => {
  const w = parallelWorld();
  const priced = () => ({ paymentInfo: async () => ({ partialFee: OPEN_FEE }) });
  w.api.tx = { computeChannel: { openChannel: priced, forceOpen: priced, timeout: priced, expireForceOpen: priced } };
  const account = w.api.query.system.account;
  let came = false;
  w.api.query.system.account = async (...a) => {
    if (w.longState.opened.length === 2 && came === false) {
      came = true;
      w.chain.balance += parseFlop("15.4");
    }
    return account(...a);
  };
  const { code, out } = await run(w, parallelArgs("--sessions", "3", "--tip", "0"));
  assert.equal(code, 0, out);
  assert.match(out, /Özet: 3 oturum tamam, 0 olmadı\. .*Ağ ücretleri: ~0\.0252 FLOP/);
  assert.match(out, /Bu arada cüzdana ~15\.4000 FLOP geldi/);
});

test("--parallel: the sessions that start together share one look at the miners; the later ones look again", async () => {
  const w = parallelWorld({ busyMs: [20000, 140000, 140000, 140000] });
  const read = w.deps.sdk.computeChannel.readMinerCapacity;
  const looks = new Map(); // the finalized block each look's reads were made at → how many
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, readMinerCapacity: async (api, miner, hash) => {
    assert.ok(hash, "every read names its block");
    if (hash === "0xhead") looks.set(w.clock.ms, (looks.get(w.clock.ms) ?? 0) + 1);
    return read(api, miner, hash);
  } } };
  const { code, out } = await run(w, parallelArgs());
  assert.equal(code, 0, out);
  const lines = out.split("\n");
  const at = (re) => lines.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0);
  const scans = at(/^\d+ miner kontrol ediliyor/);
  assert.equal(scans.length, 2, "one look for the first three, one for the two that start when those end");
  const start = (n) => at(new RegExp(`^\\[${n}\\] \\S+ · qwen`))[0];
  assert.ok(scans[0] < start(1) && start(3) < scans[1] && scans[1] < start(4) && start(4) < start(5), out);
  assert.equal(looks.size, 2);
  // The three went to three different miners all the same.
  assert.equal(new Set(w.longState.sessions.slice(0, 3).map((x) => x.cfg.miner)).size, 3);
});

test("--parallel: when the shared look's miners have all filled up meanwhile, the miners are looked at again", async () => {
  const w = parallelWorld();
  const read = w.deps.sdk.computeChannel.readMinerCapacity;
  const full = { ...FULL(w), rate: 20000n };
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, readMinerCapacity: async (api, miner, hash) => {
    // Once the first channel is open every other miner is full, but for the one that was full before.
    const late = w.longState.opened.length > 0;
    return (miner === DEAD.address) === late ? read(api, miner, hash) : full;
  } } };
  const { code, out } = await run(w, parallelArgs("--sessions", "2"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/miner kontrol ediliyor/g) ?? []).length, 2, out);
  assert.ok((out.match(/kanal açılmadan doldu/g) ?? []).length >= 2, "the shared look's miners were asked for their places first");
  assert.equal(w.longState.sessions[1].cfg.miner, DEAD.address, out);
  assert.doesNotMatch(out, /Uygun miner yok/, "at once, not after a wait");
  assert.match(out, /Özet: 2 oturum tamam, 0 olmadı\./);
});

test("--parallel: a look at the miners is shared for five minutes, not longer", async () => {
  const looks = async (firstMs) => { // the first session's turns take this long; the second one is still running when the third starts
    const w = parallelWorld({ busyMs: (nth) => (nth === 0 ? firstMs : nth === 1 ? 120000 : 20000) });
    const { code, out } = await run(w, parallelArgs("--parallel", "2", "--sessions", "3"));
    assert.equal(code, 0, out);
    const [first, second, last] = w.longState.sessions;
    assert.ok(first.closedMs < last.openedMs && last.openedMs < second.closedMs, "the third one starts beside the second");
    return [(out.match(/miner kontrol ediliyor/g) ?? []).length, last.openedMs - first.openedMs];
  };
  const [early, earlyMs] = await looks(20000);
  const [late, lateMs] = await looks(100000);
  assert.ok(earlyMs < 5 * 60e3 && lateMs > 5 * 60e3, `${earlyMs} ${lateMs}`);
  assert.deepEqual([early, late], [1, 2]);
});

test("--parallel: chain reads the busy node turns away are asked again; the running sessions go on and are paid", async () => {
  const w = parallelWorld();
  const make = w.deps.sdk.computeChannel.createLongSessionRuntime;
  let turnedAway = 0;
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, createLongSessionRuntime: async (cfg) => {
    const rt = await make(cfg);
    const channel = rt.channel;
    let n = 0;
    rt.channel = async (id) => {
      if (++n % 3 === 0) {
        turnedAway++;
        throw new Error(NODE_IS_BUSY);
      }
      return channel.call(rt, id);
    };
    return rt;
  } } };
  const { code, out } = await run(w, parallelArgs("--sessions", "3"));
  assert.equal(code, 0, out);
  assert.ok(turnedAway > 10, `${turnedAway}`);
  assert.match(out, /Özet: 3 oturum tamam, 0 olmadı\./);
});

test("--parallel: 1 to 5, and only with --turns", async () => {
  for (const value of ["0", "6", "x", "2.5"]) {
    const { code, out } = await run(longWorld(), longArgs("--parallel", value));
    assert.equal(code, 1, out);
    assert.match(out, new RegExp(`--parallel için 1 ile 5 arasında bir tam sayı yazın \\(yazılan: ${value.replace(".", "\\.")}\\)`));
  }
  const plain = await run(world(), ["spend", "--keystore", keystore, "--yes", "--no-github", "--parallel", "2"]);
  assert.equal(plain.code, 1, plain.out);
  assert.match(plain.out, /--parallel yalnız çok turlu oturumlarla çalışır: komuta --turns 12 de ekle\./);
  const one = await run(world(), ["spend", "--keystore", keystore, "--yes", "--no-github", "--parallel", "1", "--sessions", "1"]);
  assert.equal(one.code, 0, one.out);
  assert.doesNotMatch(one.out, /Aynı anda en çok/);
});

// ---------- looking at the miners again (0.1.27) ----------

/** Fourteen of the 22 miners in miners.json can serve, all about as good as each other; the other eight were not paid lately. */
function wideWorld(long = {}) {
  const w = longWorld(long);
  const { miners: list } = JSON.parse(readFileSync(new URL("../miners.json", import.meta.url), "utf8"));
  assert.equal(list.length, 22);
  w.able = list.slice(0, 14);
  const [good, idle] = [w.flopscan.get(GOOD.address), w.flopscan.get(DEAD.address)];
  list.forEach((c, i) => {
    w.flopscan.set(c.address, i < 14 ? good : idle);
    w.proofs.set(c.endpoint, () => ({ account: c.address }));
    w.capacities.set(c.address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: 20000n, free: 90000n, fits: true });
  });
  w.good = good;
  w.idle = idle;
  w.rest = list.slice(14);
  w.chain.balance = parseFlop("20");
  return w;
}
const looksOf = (out) => [...out.matchAll(/^(?:(\d+) miner kontrol ediliyor|Son taramanın en iyi (\d+) miner'ı yeniden)/gm)].map((m) => (m[1] ? Number(m[1]) : -Number(m[2])));
/** Calls `then(n)` once after each of the first sessions, when its channel has been closed. */
function afterEach(w, then) {
  const { sleep } = w.deps;
  let done = 0;
  w.deps.sleep = async (ms) => {
    if (w.longState.closes.length > done) then(++done);
    return sleep(ms);
  };
}
const afterFirst = (w, then) => afterEach(w, (n) => { if (n === 1) then(); });

test("--turns: after one look at all the miners the next sessions look again only at its best ones", async () => {
  const w = wideWorld();
  const seen = [];
  afterFirst(w, () => seen.push(w.net.probes.length));
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3"));
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [22, -14, -14], out);
  assert.deepEqual([seen[0], w.net.probes.length], [22, 22 + 14 + 14]);
  const able = new Set(w.able.map((c) => c.endpoint));
  assert.ok(w.net.probes.slice(22).every((x) => able.has(x)));
  assert.match(out, /Özet: 3 oturum tamam, 0 olmadı\./);
});

test("--turns: all the miners are looked at again after 90 minutes, however many short looks there were", async () => {
  for (const [gaps, looks] of [[[60, 0], [22, -14, -14]], [[91, 0], [22, 22, -14]], [[45, 45], [22, -14, 22]]]) {
    freshHome();
    const w = wideWorld();
    afterEach(w, (n) => { w.clock.ms += (gaps[n - 1] ?? 0) * 60e3; });
    const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3"));
    assert.equal(code, 0, out);
    assert.deepEqual(looksOf(out), looks, out);
  }
});

test("--turns: a short look asks at most forty miners, the best ones first", async () => {
  const w = wideWorld();
  w.net.directory = Array.from({ length: 60 }, (_, i) => {
    const c = { address: new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(`//KfaMany${i}`).address, endpoint: `https://node${String.fromCharCode(97 + (i % 26))}${i}.example${i}.org` };
    w.flopscan.set(c.address, w.good);
    w.proofs.set(c.endpoint, () => ({ account: c.address }));
    // The last twenty are slower, so they come last in the list.
    w.capacities.set(c.address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: i < 40 ? 20000n : 9000n, free: 90000n, fits: true });
    return { miner: c.address, endpoint: c.endpoint, ready: true, model: "qwen/qwen3-14b" };
  });
  const lists = [];
  w.deps.spread = (list) => {
    lists.push(list.map((c) => c.address));
    return list;
  };
  const args = longArgs("--sessions", "2", "--budget", "2").filter((x) => x !== "--no-github");
  const { code, out } = await run(w, args);
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [82, -40], out);
  assert.equal(lists[0].length, 74);
  assert.deepEqual([...lists[1]].sort(), lists[0].slice(0, 40).sort());
});

test("--turns: a short look goes by what the whole look saw at the operator's other miners", async () => {
  const w = wideWorld();
  // pc1 took five channels like ours back; pc2, the operator's other miner, still served its own then.
  w.flopscan.set(FLAKY.address, withChannels(w, w.idle, Array.from({ length: 5 }, (_, i) => [30 + i, i % 2 ? "a" : "b", "lost"])));
  w.flopscan.set(PRICEY.address, withChannels(w, w.good, [[16, "a", "paid"], [17, "b", "paid"], [18, "a", "paid"], [19, "b", "paid"], [21, "a", "paid"]]));
  const listed = [];
  w.deps.spread = (list) => { // pc2 last at the first look, first from then on
    const [pc2, others] = [list.filter((c) => c.address === PRICEY.address), list.filter((c) => c.address !== PRICEY.address)];
    listed.push(pc2.length);
    return listed.length === 1 ? [...others, ...pc2] : [...pc2, ...others];
  };
  // By the second session pc2 has taken two back as well: too few by themselves.
  const later = [[6, "a", "lost"], [16, "b", "paid"], [17, "a", "paid"], [18, "b", "lost"], [19, "a", "paid"]];
  afterFirst(w, () => w.flopscan.set(PRICEY.address, withChannels(w, w.good, later)));
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [22, -13], out);
  assert.deepEqual(listed, [1, 0], "with pc1's channels it is seven of the operator's last ten");
  assert.notEqual(w.longState.sessions[1].cfg.miner, PRICEY.address);
});

test("--turns: when hardly any of the best miners can still serve, all are looked at again", async () => {
  const w = wideWorld();
  afterFirst(w, () => {
    for (const c of w.able.slice(2)) w.capacities.set(c.address, { ...FULL(w), rate: 20000n }); // two are left
    for (const c of w.rest) w.flopscan.set(c.address, w.good);
  });
  const lists = [];
  w.deps.spread = (list) => {
    lists.push(list.length);
    return list;
  };
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [22, -14, 22], out);
  assert.deepEqual(lists, [14, 2 + 8], "the session is taken from the whole look's miners");
  assert.match(out, /Özet: 2 oturum tamam, 0 olmadı\./);
});

test("--turns: with fewer than ten good miners every session looks at all of them", async () => {
  const w = wideWorld();
  for (const c of w.able.slice(9)) w.flopscan.set(c.address, w.idle);
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [22, 22], out);
});

test("--turns: the best miners all full right before the open: all the miners are looked at, at once", async () => {
  const w = wideWorld();
  const read = w.deps.sdk.computeChannel.readMinerCapacity;
  const able = new Set(w.able.map((c) => c.address));
  let late = false;
  let asked = 0;
  afterFirst(w, () => {
    late = true;
    for (const c of w.rest) w.flopscan.set(c.address, w.good);
  });
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, readMinerCapacity: async (api, miner, hash) => {
    // Free when the short look reads them, full at the check before the open and from then on.
    const full = late && able.has(miner) && ++asked > 14;
    return full ? { ...FULL(w), rate: 20000n } : read(api, miner, hash);
  } } };
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.deepEqual(looksOf(out), [22, -14, 22], out);
  assert.equal((out.match(/kanal açılmadan doldu/g) ?? []).length, 14, out);
  assert.doesNotMatch(out, /Uygun miner yok/);
  assert.ok(w.rest.some((c) => c.address === w.longState.sessions[1].cfg.miner), out);
});

test("--parallel: a session that starts later beside others looks again only at the best miners not in use", async () => {
  const w = wideWorld({ sideBySide: true, busyMs: (nth) => (nth === 0 ? 100000 : nth === 1 ? 120000 : 20000) });
  const { code, out } = await run(w, longArgs("--parallel", "2", "--sessions", "3", "--budget", "3"));
  assert.equal(code, 0, out);
  const [first, second, last] = w.longState.sessions;
  assert.ok(first.closedMs < last.openedMs && last.openedMs < second.closedMs, "the third one starts beside the second");
  const [all, again, ...more] = looksOf(out);
  assert.deepEqual([all, more], [22, []], out);
  assert.ok(again === -13 || again === -12, `${again}: without the one in use (and its neighbour on the same server)`);
  assert.notEqual(last.cfg.miner, second.cfg.miner);
});

test("spend takes equally good miners in the order deps.spread gives, at every look; the list of `miners` keeps its own", async () => {
  const w = wideWorld();
  const lists = [];
  w.deps.spread = (list) => {
    lists.push(list.map((c) => c.address));
    return [...list].reverse();
  };
  const listed = await run(w, ["miners", "--no-github", "--turns", "3", "--max-per-session", "0.6"]);
  assert.equal(listed.code, 0, listed.out);
  assert.equal(lists.length, 0);
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2"));
  assert.equal(code, 0, out);
  assert.deepEqual(lists.map((x) => x.length), [14, 14]);
  assert.deepEqual(w.longState.sessions.map((x) => x.cfg.miner), lists.map((x) => x.at(-1)));
  // As it comes: the same miners, the leaders shuffled.
  const list = lists[0].map((address) => ({ address, rank: { roomy: 1, tier: 3 }, long: { turns: 3 } }));
  const spread = original.spread(list);
  assert.deepEqual(new Set(spread), new Set(list));
  assert.equal(spread.length, 14);
});

test("a short look still counts the channels that the operator's other miners turned away", async () => {
  // Three miners of one operator; the look asks only the first again.
  const w = longWorld();
  const names = [1, 2, 3].map((i) => ({ address: new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(`//KfaFleet${i}`).address, endpoint: `https://gc-0${i}.example.org` }));
  const [one, two, three] = names;
  for (const c of names) {
    w.flopscan.set(c.address, w.flopscan.get(GOOD.address));
    w.proofs.set(c.endpoint, () => ({ account: c.address }));
    w.capacities.set(c.address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: 20000n, free: 90000n, fits: true });
  }
  const p = {
    turns: 3, perSession: 1n, maxPerSession: parseFlop("0.6"), remaining: parseFlop("5"), available: parseFlop("5"), maxTokens: 256,
    promptChars: 100, catalog: new Map(), blockSeconds: 1.5,
  };
  Object.assign(deps, w.deps);
  const alone = await evaluateMiners(w.api, [one], p);
  assert.deepEqual(alone.ok.map((c) => c.address), [one.address]);
  const { escrow } = alone.ok[0];
  const gone = (n) => Array.from({ length: n }, (_, i) => ({ at: w.clock.ms - (i + 1) * 60e3, escrow, agent: "served", end: "dropped" }));
  const paid = { at: w.clock.ms - 3600e3, escrow, agent: "served", end: "paid" };
  const known = new Map([[two.address, { endpoint: two.endpoint, ends: [...gone(4), paid], done: [] }], [three.address, { endpoint: three.endpoint, ends: gone(3), done: [] }]]);
  const again = await evaluateMiners(w.api, [one], { ...p, known });
  assert.deepEqual(again.ok, []);
  assert.equal(again.skipped[0].reason, "fleet_away:7/8");
  // What it learned goes on to the next look, the ones not asked included.
  assert.deepEqual([...again.known.keys()].sort(), names.map((c) => c.address).sort());
  assert.equal(known.has(one.address), false, "the earlier look's records are not written to");
});

// ---------- 0.1.28: opens that never got into a block (24 December: full blocks, 5 of 7 opens) ----------

const unconfirmedOpen = (status, hash) => Object.assign(new Error(`Transaction outcome unconfirmed (${status}, ${hash}); reconcile finalized state before retrying the original intent`), { code: "TRANSACTION_UNCONFIRMED" });
const INVALID_OPEN = () => unconfirmedOpen("Invalid", "0x5b1e07c9a4d2f3168e0b7c5d9a1f2e3b4c6d8e0f1a2b3c4d5e6f708192a3b4c5");
const TIMEOUT_OPEN = () => unconfirmedOpen("Timeout", "0x9c2d4e6f8a0b1c3d5e7f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d");
const ROOM = (w) => ({ block: w.chain.block, cap: 30000n, reserved: 0n, rate: 20000n, free: 30000n, fits: true });

for (const [title, extra] of [["the SDK's journal calls the open dead", {}], ["the SDK's journal does not say how the open ended", { noOpenEntries: true }]]) {
  test(`--turns: an open that never got into a block says nothing was paid and costs no fee in the summary; the next miner gets the session (${title})`, async () => {
    let opens = 0;
    const w = longWorld({ openDead: () => (opens++ === 0 ? INVALID_OPEN() : null), ...extra });
    w.capacities.set(PRICEY.address, ROOM(w));
    const start = w.chain.balance;
    const { code, out } = await run(w, longArgs("--max-per-session", "1"));
    assert.equal(code, 0, out);
    assert.match(out, /Kanal açılamadı: açma işlemi süresi içinde bloğa giremedi, ağ çok sıkışık \(Transaction outcome unconfirmed \(Invalid, 0x5b1e07c9.*\)\. Hiçbir şey ödenmedi; sıradaki miner deneniyor\./);
    assert.doesNotMatch(out, /ücreti ödendi|cüzdana ~|Tamamlanmayan|Kanal kayıtta|olmadı;/);
    assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
    assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./, "one open's fee: the dead one cost nothing");
    const paid = BigInt(journalOf().channels.find((c) => c.status === "settled").escrow);
    assert.equal(start - w.chain.balance, paid + OPEN_FEE);
  });
}

test("--turns: an unconfirmed open that did get into a block with an error (the SDK's journal says failed) still says its fee was paid", async () => {
  let opens = 0;
  const w = longWorld({ openTxFails: () => (opens++ === 0 ? TIMEOUT_OPEN() : null) });
  w.capacities.set(PRICEY.address, ROOM(w));
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılamadı \(Transaction outcome unconfirmed \(Timeout, 0x9c2d4e6f.*\); ödeme yapılmadı ama açma işleminin ücreti ödendi\. Sıradaki miner deneniyor\./);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0168 FLOP\./, "two opens' fees");
});

test("--turns: an unconfirmed open the chain never shows is waited out to the end of its era, then said to have cost nothing; the next miner gets the session", async () => {
  let opens = 0;
  const w = longWorld({ openLost: () => (opens++ === 0 ? TIMEOUT_OPEN() : null) });
  w.capacities.set(PRICEY.address, ROOM(w));
  const start = w.chain.balance;
  const from = w.chain.block;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açma işlemi gönderildi ama ağ blokları geç kesinleştiği için sonucu zamanında doğrulanamadı \(Transaction outcome unconfirmed \(Timeout, 0x9c2d4e6f/);
  assert.match(out, /Kanal zincirde görünmüyor\. Açma işleminin süresi dolana kadar bekleniyor \(~\d+ sn\); sonra kesin sonuç yazılacak\./);
  assert.match(out, /Kesinleşti: açma işlemi bloğa giremedi \(ağ çok sıkışık\), kanal açılmadı\. Hiçbir şey ödenmedi; sıradaki miner deneniyor\./);
  assert.ok(out.indexOf("Kesinleşti") < out.indexOf("Tamam ✓"), "then the next miner");
  assert.doesNotMatch(out, /Kanal açıldıysa|Kanal kayıtta|ücreti ödendi|cüzdana ~|Tamamlanmayan|olmadı;/);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  const journal = journalOf().channels;
  const paid = BigInt(journal.find((c) => c.status === "settled").escrow);
  assert.equal(start - w.chain.balance, paid + OPEN_FEE);
  // Kept in our journal as unfinished, so a later run asks the chain again before it forgets the channel.
  const lost = journal.find((c) => c.status === "failed");
  assert.match(lost.note, /never got into a block by the end of its era/);
  assert.notEqual(lost.seenOnChain, true);
  assert.ok(w.longState.turns[0].block - from >= 80n, `the era (64 blocks) and its slack were waited out: ${w.longState.turns[0].block - from}`);
});

test("--turns: four opens in a row that never got into a block stop the run without a word about wasted fees; the summary shows that nothing was paid", async () => {
  const w = wideWorld({ openLost: () => TIMEOUT_OPEN() });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/Kesinleşti: açma işlemi bloğa giremedi/g) ?? []).length, 4);
  assert.equal(new Set(w.longState.opened.map((x) => x.miner)).size, 4, "each on another miner");
  // Since the network upgrade of 31 December a higher tip goes first: the tool names twice the run's.
  assert.match(out, /Üst üste 4 kanal açılamadı; hiçbirinde ödeme ya da ücret çıkmadı\. Bloklar dolu ve bahşişin bloğa girmeye yetmiyor: komutun sonuna --tip 0\.2 ekleyip tekrar dene\./);
  assert.doesNotMatch(out, /bahşişin zaten yüksek/);
  assert.doesNotMatch(out, /Ücret boşa gitmesin|cüzdana ~|Tamamlanmayan|Kanal kayıtta/);
  assert.match(out, /Özet: 0 oturum tamam, 0 olmadı\. Harcanan: 0\.0000 FLOP\. Ağ ücretleri: ~0\.0000 FLOP\. Bakiye: 20\.0000 → 20\.0000 FLOP\./);
  assert.equal(w.chain.balance, start);
});

test("the summary of a run whose opens never landed says no fees and no arriving money, also when nobody could tell during the run", async () => {
  // 24 December, on a wallet whose balance did not move: "Ağ ücretleri: ~1.8862 FLOP" and "cüzdana ~4.1114 FLOP geldi".
  const w = wideWorld({ openLost: () => TIMEOUT_OPEN(), noFinalized: true });
  // Two opens' fees are above what the tool takes for a grant that arrived meanwhile (1.9 FLOP).
  const priced = () => ({ paymentInfo: async () => ({ partialFee: parseFlop("1.2") }) });
  w.api.tx = { computeChannel: { openChannel: priced, forceOpen: priced, timeout: priced, expireForceOpen: priced } };
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "6", "--max-per-session", "2", "--ignore-fees"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/Kanal açılışı doğrulanamadı; miner'ın suçu değil, ağ yavaş\. Kanal açıldıysa/g) ?? []).length, 2, "nobody can tell: said as before");
  assert.match(out, /Üst üste 2 oturum olmadı/);
  assert.match(out, /Özet: 0 oturum tamam, 2 olmadı\. Harcanan: 0\.0000 FLOP\. Ağ ücretleri: ~0\.0000 FLOP\. Bakiye: 20\.0000 → 20\.0000 FLOP\./);
  assert.doesNotMatch(out, /cüzdana ~|Tamamlanmayan/);
  assert.equal(w.chain.balance, start);
});

test("the summary does not count as returned the payment of an earlier open that never got into a block", async () => {
  const ghost = `0x${"7c".repeat(32)}`;
  const w = longWorld();
  w.chain.balance = parseFlop("5");
  // Its open was given up nine and a half minutes ago: still "young" when the run starts, forgotten when it ends.
  writeFileSync(join(home, `journal-${agent.address}.json`), JSON.stringify({ version: 1, address: agent.address, faucet: null, channels: [
    { id: "1-1", kind: "long", channelId: ghost, miner: PRICEY.address, endpoint: PRICEY.endpoint, model: "qwen/qwen3-8b", escrow: parseFlop("1.24").toString(), status: "failed", createdAt: "2026-11-30T14:50:30.000Z" },
  ] }));
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  assert.doesNotMatch(out, /eski kanallardan/);
  assert.equal(journalOf().channels.find((c) => c.channelId === ghost).status, "closed");
});

test("--turns: a session that broke off and whose miner settled it while the run went on counts as paid in the summary, not as fees", async () => {
  const w = longWorld({ failNth: { 0: 1 } });
  w.capacities.set(PRICEY.address, ROOM(w));
  w.chain.balance = parseFlop("5");
  const start = w.chain.balance;
  const sleep = w.deps.sleep;
  let armed = false;
  w.deps.sleep = async (ms) => {
    // Once the second session has its channel, the first one's miner settles the work it had done.
    if (armed === false && w.longState.opened.length >= 2) {
      armed = true;
      const [{ channel, miner }] = w.longState.opened;
      w.chain.settleAt = { ms: w.clock.ms + 1, id: channel, miner, escrow: w.chain.channels.get(channel).escrow, gn: 3000n };
    }
    await sleep(ms);
  };
  const { code, out } = await run(w, longArgs("--sessions", "2", "--budget", "2", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal(armed, true);
  assert.match(out, /1\. tur olmadı/);
  assert.match(out, /Özet: 2 oturum tamam, 0 olmadı\. Harcanan: (\d\.\d{4}) FLOP\. Ağ ücretleri: ~0\.0168 FLOP\./, "two opens' fees; both payments went to miners");
  assert.doesNotMatch(out, /Tamamlanmayan|cüzdana ~/);
  const escrows = journalOf().channels.filter((c) => c.status === "settled").map((c) => BigInt(c.escrow));
  assert.equal(escrows.length, 2);
  assert.equal(start - w.chain.balance, escrows[0] + escrows[1] + 2n * OPEN_FEE);
});

// ---------- 0.1.28: a tip on the tool's transactions ----------

/** A chain call as the SDK meets it: priced, and signed or sent with options that are kept for the test to read. */
const signable = (fee = OPEN_FEE) => (...args) => ({
  args,
  paymentInfo: async () => ({ partialFee: fee }),
  async signAsync(account, options) { this.signedWith = options; this.signedBy = account; return this; },
  async signAndSend(account, options, callback) { this.sentWith = options; this.sentBy = account; this.callback = callback; return () => {}; },
});
const tippingWorld = (make = longWorld) => {
  const w = make();
  w.api.tx = { computeChannel: { openChannel: signable(), forceOpen: signable(), timeout: signable(), expireForceOpen: signable() } };
  return w;
};

test("tippedApi: the tip goes into what the SDK signs and sends, for channel calls only; the rest of the api is the api", async () => {
  const openChannel = Object.assign(signable(), { meta: { name: "open_channel" } });
  const api = {
    tx: Object.assign((hex) => `decoded ${hex}`, { computeChannel: { openChannel, timeout: signable() }, system: { remark: signable() } }),
    registry: { id: 1 }, genesisHash: "0xgen", secret: 7,
    at(hash) { return { hash, mine: this === api }; },
  };
  const tip = parseFlop("0.1");
  const tipped = tippedApi(api, tip);
  assert.notEqual(tipped, api);
  // The open the SDK prepares: tx.signAsync(signer, { nonce, blockHash, era }).
  const open = tipped.tx.computeChannel.openChannel("miner", 5);
  assert.deepEqual(open.args, ["miner", 5]);
  assert.equal(await open.signAsync("pair", { nonce: "7", blockHash: "0xhead", era: "mortal" }), open, "signAsync still gives the transaction back");
  assert.deepEqual(open.signedWith, { nonce: "7", blockHash: "0xhead", era: "mortal", tip });
  assert.equal(open.signedBy, "pair");
  // The calls the SDK sends at once: tx.signAndSend(signer, callback), with options or without anything.
  const cb = () => {};
  const refund = tipped.tx.computeChannel.timeout("0xchannel");
  // (Since 0.1.29 they also get the tool's short lifetime: 32 blocks in place of the library's own.)
  await refund.signAndSend("pair", cb);
  assert.deepEqual(refund.sentWith, { era: 32, tip });
  assert.equal(refund.callback, cb);
  const withOptions = tipped.tx.computeChannel.timeout("0xchannel");
  await withOptions.signAndSend("pair", { nonce: 3, tip: 1n }, cb);
  assert.deepEqual(withOptions.sentWith, { nonce: 3, era: 32, tip }, "the run's tip, not another");
  assert.equal(withOptions.callback, cb);
  const bare = tipped.tx.computeChannel.timeout("0xchannel");
  await bare.signAndSend("pair");
  assert.deepEqual(bare.sentWith, { era: 32, tip });
  assert.equal(bare.callback, undefined);
  // Another pallet's calls are left alone, and so is everything else.
  const remark = tipped.tx.system.remark("x");
  await remark.signAsync("pair", { nonce: "1" });
  assert.deepEqual(remark.signedWith, { nonce: "1" });
  assert.equal(tipped.tx.computeChannel.openChannel.meta.name, "open_channel", "the call's own properties stay within reach");
  assert.equal(tipped.tx("0x01"), "decoded 0x01", "api.tx still decodes");
  assert.equal(tipped.registry, api.registry);
  assert.equal(tipped.genesisHash, "0xgen");
  assert.deepEqual(tipped.at("0xabc"), { hash: "0xabc", mine: true }, "the api's methods run on the api itself");
  // No tip and no lifetime of the tool's: the api itself, untouched. The lifetime alone is a reason to wrap.
  assert.equal(tippedApi(api, 0n, undefined, 0), api);
  assert.notEqual(tippedApi(api, 0n), api);
  // An api without calls (a chain that cannot build them) stays usable.
  assert.equal(tippedApi({ registry: 1 }, tip).tx, undefined);
});

test("--turns: the channel open carries the default tip of 0.1 FLOP; the run says so and the summary counts it with the fees", async () => {
  const w = tippingWorld();
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Bahşiş: kanal açma işlemine 0\.1000 FLOP eklenir \(ağ ücretine ek\)\. Bloklar doluyken bahşişsiz işlem bloğa giremiyor; daha yüksek bahşiş sırayı öne alır, ama 0\.1 çoğu zaman yeter\. Değiştirmek için komutun sonuna ör\. --tip 0\.2, kapatmak için --tip 0 ekle\./);
  assert.equal(w.longState.signed.length, 1);
  assert.deepEqual(w.longState.signed[0], { nonce: "7", blockHash: "0xhead", era: "mortal", tip: parseFlop("0.1") }, "what the SDK signs with, and the tip");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.1084 FLOP\./, "the open's fee and its tip");
  const paid = BigInt(journalOf().channels.find((c) => c.status === "settled").escrow);
  assert.equal(start - w.chain.balance, paid + OPEN_FEE + parseFlop("0.1"));
  assert.doesNotMatch(out, /cüzdana ~/);
});

test("--tip: another amount is used as given, 0 turns the tip off and says so; a bad one is refused before anything starts", async () => {
  const more = tippingWorld();
  const a = await run(more, longArgs("--tip", "0.25"));
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /Bahşiş: kanal açma işlemine 0\.2500 FLOP eklenir \(ağ ücretine ek\)\./);
  assert.equal(more.longState.signed[0].tip, parseFlop("0.25"));
  assert.match(a.out, /Ağ ücretleri: ~0\.2584 FLOP/);
  const off = tippingWorld();
  const b = await run(off, longArgs("--tip", "0"));
  assert.equal(b.code, 0, b.out);
  assert.match(b.out, /Bahşiş kapalı \(--tip 0\): bloklar doluyken işlemler bloğa giremeyebilir\./);
  assert.doesNotMatch(b.out, /kanal açma işlemine .* eklenir/);
  assert.deepEqual(off.longState.signed[0], { nonce: "7", blockHash: "0xhead", era: "mortal" }, "signed as the SDK alone signs it");
  assert.match(b.out, /Ağ ücretleri: ~0\.0084 FLOP/);
  for (const bad of [["--tip", "abc"], ["--tip", "2"], ["--tip", "-1"], ["--tip"]]) {
    const w = tippingWorld();
    const r = await run(w, longArgs(...bad));
    assert.equal(r.code, 1, `${bad.join(" ")}: ${r.out}`);
    assert.match(r.out, /--tip için 0 ile 1 arasında bir FLOP tutarı yaz, ör\. 0\.3 \(yazılan: "/);
    assert.equal(w.longState.opened.length, 0, "nothing was opened");
  }
  const en = await run(tippingWorld(), longArgs("--lang", "en"));
  assert.match(en.out, /Tip: 0\.1000 FLOP is added to a channel open \(on top of the network fee\)\. While blocks are full an untipped transaction does not get into one; a higher tip moves it further ahead, but 0\.1 is usually enough\. To change it add e\.g\. --tip 0\.2 to the command, to turn it off --tip 0\./);
});

test("--turns: an open that got into a block with an error paid its fee and its tip", async () => {
  let opens = 0;
  const w = tippingWorld(() => longWorld({ openTxFails: () => (opens++ === 0 ? new Error("computeChannel.MinerCapacityFullyReserved: D-0542") : null) }));
  w.capacities.set(PRICEY.address, ROOM(w));
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /ödeme yapılmadı ama açma işleminin ücreti ödendi/);
  assert.match(out, /Ağ ücretleri: ~0\.2168 FLOP/, "two opens: 2 × (0.0084 + 0.1)");
  const paid = BigInt(journalOf().channels.find((c) => c.status === "settled").escrow);
  assert.equal(start - w.chain.balance, paid + 2n * (OPEN_FEE + parseFlop("0.1")));
});

test("the tip and the 32-block lifetime reach every transaction the tool sends: a single-turn session's api and a refund's submitter build such calls", async () => {
  // A session without --turns: the SDK's direct session gets the api its transactions are built from.
  const single = tippingWorld(world);
  const direct = single.deps.sdk.runDirectSession;
  let seen = null;
  single.deps.sdk = { ...single.deps.sdk, runDirectSession: async (o) => {
    const tx = o.api.tx.computeChannel.forceOpen(o.miner);
    await tx.signAndSend(o.signer, () => {});
    seen = tx.sentWith;
    return direct(o);
  } };
  const s = await run(single, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--ignore-fees"]);
  assert.equal(s.code, 0, s.out);
  assert.deepEqual(seen, { era: 32, tip: parseFlop("0.1") });
  // A refund (recover --send): the chain client's submitter.
  const w = tippingWorld(() => longWorld({ failAt: 1 }));
  assert.equal((await run(w, longArgs())).code, 0);
  const entry = journalOf().channels.at(-1);
  const channel = w.chain.channels.get(entry.channelId);
  w.chain.block = channel.openedAt + channel.maxDuration + 1n;
  w.api.tx.computeChannel.timeout = signable(1n);
  const submitters = [];
  const Client = w.deps.sdk.computeChannel.ComputeChannelChainClient;
  w.deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, ComputeChannelChainClient: class extends Client {
    constructor(submitter) { super(); submitters.push(submitter); }
  } } };
  const back = await run(w, ["recover", "--keystore", keystore, "--send", "--tip", "0.05"]);
  assert.equal(back.code, 0, back.out);
  assert.equal(w.calls.filter((c) => c[0] === "timeout").length, 1);
  const refund = submitters.at(-1).api.tx.computeChannel.timeout(entry.channelId);
  await refund.signAndSend("pair", () => {});
  // A refund takes more of a block than an open: it carries twice the run's tip.
  assert.deepEqual(refund.sentWith, { era: 32, tip: parseFlop("0.1") });
  // It is in no hurry, though: whatever an open carries, it gets 0.2 FLOP at most, and that is what its worth is
  // weighed with (a whole FLOP would be more than this channel holds).
  const w2 = tippingWorld(() => longWorld({ failAt: 1 }));
  w2.capacities.set(PRICEY.address, ROOM(w2)); // the first world's miner is out for 6 hours
  assert.equal((await run(w2, longArgs("--max-per-session", "1"))).code, 0);
  const entry2 = journalOf().channels.at(-1);
  const channel2 = w2.chain.channels.get(entry2.channelId);
  assert.ok(channel2.escrow * 100n < parseFlop("1") * 130n);
  w2.chain.block = channel2.openedAt + channel2.maxDuration + 1n;
  w2.api.tx.computeChannel.timeout = signable(1n);
  const submitters2 = [];
  const Client2 = w2.deps.sdk.computeChannel.ComputeChannelChainClient;
  w2.deps.sdk = { ...w2.deps.sdk, computeChannel: { ...w2.deps.sdk.computeChannel, ComputeChannelChainClient: class extends Client2 {
    constructor(submitter) { super(); submitters2.push(submitter); }
  } } };
  const dear = await run(w2, ["recover", "--keystore", keystore, "--send", "--tip", "1"]);
  assert.equal(dear.code, 0, dear.out);
  assert.equal(w2.calls.filter((c) => c[0] === "timeout").length, 1, dear.out);
  const calm = submitters2.at(-1).api.tx.computeChannel.timeout(entry2.channelId);
  await calm.signAndSend("pair", () => {});
  assert.deepEqual(calm.sentWith, { era: 32, tip: parseFlop("0.2") });
});

test("tippedApi: a tip given as a function is asked each time a transaction is built", async () => {
  let tip = parseFlop("0.1");
  const api = { tx: { computeChannel: { openChannel: signable() } } };
  const tipped = tippedApi(api, () => tip);
  const first = tipped.tx.computeChannel.openChannel("m");
  await first.signAsync("pair", { nonce: "1" });
  tip = parseFlop("0.3");
  const second = tipped.tx.computeChannel.openChannel("m");
  await second.signAsync("pair", { nonce: "2" });
  tip = 0n;
  const third = tipped.tx.computeChannel.openChannel("m");
  await third.signAsync("pair", { nonce: "3" });
  assert.deepEqual([first.signedWith, second.signedWith, third.signedWith], [{ nonce: "1", tip: parseFlop("0.1") }, { nonce: "2", tip: parseFlop("0.3") }, { nonce: "3" }]);
});

test("--turns: opens that never get into a block do not make the tool pay more; the tool names a higher tip for the next run, up to 0.5", async () => {
  // Sent four times, never in a block: the tip stays what it was, and the tool names a higher one for the next run.
  const lost = tippingWorld(() => wideWorld({ openLost: () => TIMEOUT_OPEN() }));
  const start = lost.chain.balance;
  const a = await run(lost, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(a.code, 0, a.out);
  assert.deepEqual(lost.longState.signed.map((x) => x.tip), Array(4).fill(parseFlop("0.1")));
  assert.equal(lost.chain.balance, start);
  assert.match(a.out, /bahşişin bloğa girmeye yetmiyor: komutun sonuna --tip 0\.2 ekleyip tekrar dene\./);
  // A tip under the default, or none: the tool names the default.
  for (const low of ["0", "0.02"]) {
    const w = tippingWorld(() => wideWorld({ openLost: () => TIMEOUT_OPEN() }));
    const r = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1", "--tip", low));
    assert.match(r.out, /Üst üste 4 kanal açılamadı; hiçbirinde ödeme ya da ücret çıkmadı\. Bloklar dolu ve bahşişin bloğa girmeye yetmiyor: komutun sonuna --tip 0\.1 ekleyip tekrar dene\./, `--tip ${low}: ${r.out}`);
  }
  // One the user named is used as it is; twice that is named next, and never more than 0.5.
  const high = tippingWorld(() => wideWorld({ openLost: () => TIMEOUT_OPEN() }));
  const c = await run(high, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1", "--tip", "0.4"));
  assert.deepEqual(high.longState.signed.map((x) => x.tip), Array(4).fill(parseFlop("0.4")));
  assert.match(c.out, /bahşişin bloğa girmeye yetmiyor: komutun sonuna --tip 0\.5 ekleyip tekrar dene\./);
  // From 0.5 on the tool asks for no higher one: the network is what holds the opens up.
  const top = tippingWorld(() => wideWorld({ openLost: () => TIMEOUT_OPEN() }));
  const d = await run(top, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1", "--tip", "0.5"));
  assert.match(d.out, /Üst üste 4 kanal açılamadı; hiçbirinde ödeme ya da ücret çıkmadı\. Ağ şu an çok sıkışık; bahşişin zaten yüksek\. 30–60 dakika sonra tekrar dene; sürerse başka bir uç için komutun sonuna --rpc wss:\/\/flop-testnet-rpc\.publicnode\.com ekle\./);
  assert.doesNotMatch(d.out, /bahşişin bloğa girmeye yetmiyor/);
});

test("the summary tells a grant that arrived unasked from the fees also when the opens carried a tip", async () => {
  const w = tippingWorld();
  let sent = false;
  const sleep = w.deps.sleep;
  w.deps.sleep = async (ms) => {
    await sleep(ms);
    if (sent === false && w.longState.turns.length >= 2) {
      sent = true;
      w.chain.balance += parseFlop("15.4");
    }
  };
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.ok(sent);
  assert.match(out, /Ağ ücretleri: ~0\.1084 FLOP/, "the open's fee and its tip");
  assert.match(out, /Bu arada cüzdana ~15\.4000 FLOP geldi/);
});

// ---------- 0.1.28: a spend an earlier run left unresolved, on a node that keeps no old blocks (24 December) ----------

// What the official node answered an hour after an open that never got into a block; the SDK then opens nothing.
const DISCARDED = () => new Error("4003: Client error: Api called for an unknown Block: State already discarded for 0xe0677729a7b236bf7ddd381e453ccca1756ccdc623f97defdabc0418b02570b0");
const STUCK_TX = `0x${"c4".repeat(180)}`; // the transaction's bytes, as a block's body holds them
const stuckOpen = (more = {}) => ({
  kind: "open", channel: `0x${"7a".repeat(32)}`, status: "ambiguous", txHash: blake2AsHex(STUCK_TX), signer: agent.address,
  accountNonce: "7", eraBirth: "459000", eraPeriod: "64", reason: "Transaction outcome unconfirmed (Timeout)", ...more,
});

/** A chain for outcomeWithoutHistory(): the finalized block, the wallet's nonce there, the bodies of old blocks. */
function historyChain({ block = 461000n, nonce = 7, bodies = new Map(), channel = null } = {}) {
  const asked = [];
  const api = {
    rpc: { chain: {
      getFinalizedHead: async () => "0xhead",
      getHeader: async () => ({ number: block }),
      getBlockHash: async (n) => `0xblock${n}`,
      getBlock: Object.assign(async () => { throw DISCARDED(); }, {
        raw: async (hash) => {
          const n = Number(hash.replace("0xblock", ""));
          asked.push(n);
          return { block: { header: { number: `0x${n.toString(16)}` }, extrinsics: bodies.get(n) ?? [`0x${"11".repeat(40)}`, `0x${"22".repeat(300)}`] } };
        },
      }),
    } },
    at: async (hash) => {
      assert.equal(hash, "0xhead", "only the finalized head's state is asked for");
      return { query: { system: { account: async () => ({ nonce }) } } };
    },
  };
  return { api, asked, reader: { channel: async () => ({ block, channel }) } };
}

test("outcomeWithoutHistory: a spend whose nonce was never used is dead once its era is over, and no old block is read", async () => {
  const c = historyChain({ nonce: 7 });
  assert.equal(await outcomeWithoutHistory(c.api, c.reader, stuckOpen()), "dead");
  assert.deepEqual(c.asked, []);
  // While its era runs it may still get in.
  const early = historyChain({ block: 459010n, nonce: 7 });
  assert.equal(await outcomeWithoutHistory(early.api, early.reader, stuckOpen()), "unknown");
  assert.deepEqual(early.asked, Array.from({ length: 10 }, (_, i) => 459001 + i), "only the blocks that exist so far");
  // A counter of 0 is also what an emptied account starts over with: the blocks are searched.
  const fresh = historyChain({ nonce: 0 });
  assert.equal(await outcomeWithoutHistory(fresh.api, fresh.reader, stuckOpen({ accountNonce: "0" })), "dead");
  assert.equal(fresh.asked.length, 64);
});

test("outcomeWithoutHistory: when the nonce moved on, the era's blocks are searched by the hash of each transaction's bytes", async () => {
  // Another transaction used the nonce: this one is in none of its 64 blocks.
  const gone = historyChain({ nonce: 9 });
  assert.equal(await outcomeWithoutHistory(gone.api, gone.reader, stuckOpen()), "dead");
  assert.deepEqual([...gone.asked].sort((a, b) => a - b), Array.from({ length: 64 }, (_, i) => 459001 + i), "birth + 1 … birth + 64, each once");
  // A nonce below the spend's own (an earlier one of ours never landed either) proves nothing: the blocks say.
  const behind = historyChain({ nonce: 6 });
  assert.equal(await outcomeWithoutHistory(behind.api, behind.reader, stuckOpen()), "dead");
  assert.equal(behind.asked.length, 64);
  // Used by another transaction while this one's era still runs: it can no longer get in.
  const used = historyChain({ block: 459020n, nonce: 8 });
  assert.equal(await outcomeWithoutHistory(used.api, used.reader, stuckOpen()), "dead");
  assert.equal(Math.max(...used.asked), 459020);
});

test("outcomeWithoutHistory: a spend that is in a block is only settled by what the chain still shows", async () => {
  const bodies = new Map([[459037, [`0x${"11".repeat(40)}`, STUCK_TX, `0x${"33".repeat(90)}`]]]);
  // An open whose channel is there succeeded.
  const open = historyChain({ nonce: 8, bodies, channel: { state: "Open" } });
  assert.equal(await outcomeWithoutHistory(open.api, open.reader, stuckOpen()), "succeeded");
  assert.ok(Math.max(...open.asked) <= 459040, "the search stops at the group of blocks that had it");
  // No channel: it failed, or it opened and was closed since. That takes the block's events: not for this node.
  const closed = historyChain({ nonce: 8, bodies });
  assert.equal(await outcomeWithoutHistory(closed.api, closed.reader, stuckOpen()), null);
  // A top-up leaves nothing of its own on the chain to look at.
  const topUp = historyChain({ nonce: 8, bodies, channel: { state: "Open" } });
  assert.equal(await outcomeWithoutHistory(topUp.api, topUp.reader, stuckOpen({ kind: "topUp" })), null);
  // Not a transaction hash: nothing to look for.
  const odd = historyChain({ nonce: 9 });
  assert.equal(await outcomeWithoutHistory(odd.api, odd.reader, stuckOpen({ txHash: "0x1234" })), null);
  // A body that is not the block asked for is no proof of anything.
  const wrong = historyChain({ nonce: 9 });
  wrong.api.rpc.chain.getBlock.raw = async () => ({ block: { header: { number: "0x1" }, extrinsics: [] } });
  await assert.rejects(outcomeWithoutHistory(wrong.api, wrong.reader, stuckOpen()), /could not be read/);
});

test("--turns: a channel open an earlier run left unresolved is settled on a node without old blocks, and the session opens", async () => {
  // 24 December: the last open of the run before never got into a block; an hour later every open stopped at
  // "State already discarded", four miners in a row.
  const asked = [];
  const w = longWorld({ savedEntries: [stuckOpen()], txOutcome: (entry) => { asked.push(entry.txHash); throw DISCARDED(); } });
  w.chain.nonce = 7;
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Önceki çalıştırmadan kalan bir kanal açma kaydı kapatıldı: o işlem hiçbir bloğa girmemiş, bir şey ödenmemiş\./);
  assert.doesNotMatch(out, /State already discarded|Kanal açılmadı|artık tutmuyor/);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\./);
  assert.deepEqual(asked, [stuckOpen().txHash], "the SDK's own look was tried first, once");
  const settledSpend = w.longState.journal.entries.find((e) => e.txHash === stuckOpen().txHash);
  assert.equal(settledSpend.status, "dead");
  assert.equal(w.chain.rawAsked, undefined, "the nonce said it: no old block was read");
  assert.equal(start - w.chain.balance, BigInt(journalOf().channels.find((c) => c.status === "settled").escrow) + OPEN_FEE, "one channel and its fee");
});

test("--turns: an unresolved spend this node cannot settle stops the run at the first miner, with the endpoint that keeps old blocks", async () => {
  const w = wideWorld({ savedEntries: [stuckOpen()], txOutcome: () => { throw DISCARDED(); } });
  // The nonce moved on and the transaction is in a block; whether it succeeded is in that block's events.
  w.chain.nonce = 9;
  w.chain.rawBlock = (n) => ({ block: { header: { number: `0x${n.toString(16)}` }, extrinsics: n === 459003 ? [STUCK_TX] : [] } });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/Kanal açılmadı: önceki bir işlemin kaydı kapatılamadı, çünkü bağlanılan düğüm o saatin bloklarını artık tutmuyor\. Hiçbir şey ödenmedi\. Eski blokları tutan bir düğümle bir kez çalıştır: komutun sonuna --rpc wss:\/\/flop-testnet-rpc\.publicnode\.com ekle\./g) ?? []).length, 1, out);
  assert.doesNotMatch(out, /sıradaki miner deneniyor|Üst üste|bahşişi yükselt|State already discarded/);
  assert.equal(w.longState.opened.length, 0, "no open was tried");
  assert.equal(w.longState.journal.entries[0].status, "ambiguous", "left as it was");
  assert.match(out, /Özet: 0 oturum tamam, 0 olmadı\. Harcanan: 0\.0000 FLOP\. Ağ ücretleri: ~0\.0000 FLOP\./);
  assert.equal(w.chain.balance, start);
  const en = wideWorld({ savedEntries: [stuckOpen()], txOutcome: () => { throw DISCARDED(); } });
  en.chain.nonce = 9;
  en.chain.rawBlock = w.chain.rawBlock;
  const english = await run(en, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1", "--lang", "en"));
  assert.match(english.out, /No channel was opened: the record of an earlier transaction could not be settled, because the connected node no longer keeps the blocks of that time\. Nothing was paid\. Run once through a node that keeps old blocks: add --rpc wss:\/\/flop-testnet-rpc\.publicnode\.com to the end of the command\./);
});

test("--turns: an open that never got into a block is settled in the SDK's journal in the same run, the last one too", async () => {
  // Each open's record used to wait for the next session's reconcile; the last one of a run waited for the next run,
  // which on 24 December could no longer read its blocks.
  const w = wideWorld({ openLost: () => TIMEOUT_OPEN(), journalTx: true });
  w.longState.txOutcome = (entry) => (w.chain.block >= BigInt(entry.eraBirth) + 64n ? "dead" : "unknown");
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/Kesinleşti: açma işlemi bloğa giremedi/g) ?? []).length, 4);
  assert.doesNotMatch(out, /henüz kesinleşmedi; yeni kanal açılmadı/, "no later open was frozen by an earlier one");
  const spends = w.longState.journal.entries;
  assert.equal(spends.length, 4);
  assert.deepEqual(spends.map((e) => e.status), ["dead", "dead", "dead", "dead"], "none is left for a later run");
  assert.equal(w.longState.reconciles, 4, "once after each era was waited out");
  assert.match(out, /Üst üste 4 kanal açılamadı; hiçbirinde ödeme ya da ücret çıkmadı\. Bloklar dolu ve bahşişin bloğa girmeye yetmiyor: komutun sonuna --tip 0\.2/);
});

test("--turns: four opens in a row that were not even sent stop the run without blaming full blocks", async () => {
  const w = wideWorld({ openError: () => new Error("miner is not registered at finality") });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--sessions", "3", "--budget", "3", "--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.equal((out.match(/Kanal açılmadı \(miner is not registered at finality\); ödeme yapılmadı, sıradaki miner deneniyor\./g) ?? []).length, 4);
  assert.match(out, /Üst üste 4 kanal açılamadı; hiçbiri ağa gönderilemedi, ödeme ya da ücret çıkmadı\. Sorun bağlanılan düğümde ya da miner'larda olabilir: birkaç dakika sonra tekrar dene; sürerse başka bir uç için komutun sonuna --rpc wss:\/\/flop-testnet-rpc\.publicnode\.com ekle\./);
  assert.doesNotMatch(out, /bahşişi yükselt|çok sıkışık|Ücret boşa gitmesin/);
  assert.equal(w.chain.balance, start);
});

// ---------- 0.1.29: the skip list, the directory's busy miners, the long window, a close answered 503 ----------

const SPEND_TWO = () => ["spend", "--keystore", keystore, "--yes", "--no-github", "--budget", "0.21", "--sessions", "2", "--max-per-session", "0.2"];
const paidMiners = (w) => w.calls.filter((c) => c[0] === "session").map((c) => c[1]);

test("--skip-miner: a named miner is not asked, not ranked and not paid; the next one is", async () => {
  const w = world();
  const plain = await run(w, ["miners", "--no-github"]);
  assert.match(plain.out, /^1\. miner08\.95-216-35-23\.sslip\.io/m);
  assert.doesNotMatch(plain.out, /atlanan miner/);
  w.net.probes.length = 0;
  const skipped = await run(w, ["miners", "--no-github", "--all", "--skip-miner", GOOD.address]);
  assert.equal(skipped.code, 0, skipped.out);
  assert.match(skipped.out, /İsteğinle atlanan miner: 1 adres \(1 tanesi aday listesindeydi\)\. Bunlara istek gönderilmez, ödeme yapılmaz\./);
  assert.doesNotMatch(skipped.out, /miner08\.95-216-35-23/, "in neither list");
  assert.equal(w.net.probes.includes(GOOD.endpoint), false, "not even asked who it is");
  assert.match(skipped.out, /^1\. miner02\.95-216-35-23\.sslip\.io/m);
  // Paid sessions go past it too.
  const { code, out } = await run(w, [...SPEND_TWO(), "--skip-miner", GOOD.address]);
  assert.equal(code, 0, out);
  assert.equal(paidMiners(w).length, 2, out);
  assert.ok(paidMiners(w).every((miner) => miner === SECOND.address), out);
  assert.equal(journalOf().channels.some((c) => c.miner === GOOD.address), false);
  assert.equal(w.net.probes.includes(GOOD.endpoint), false);
  // Without the option the same run pays it first.
  const usual = world();
  await run(usual, SPEND_TWO());
  assert.equal(paidMiners(usual)[0], GOOD.address);
});

test("--skip-miner: several addresses, one that is on no list, and a mistyped one", async () => {
  const w = world();
  const stranger = new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri("//KfaNobodysMiner").address;
  const both = await run(w, ["miners", "--no-github", "--skip-miner", `${GOOD.address},${SECOND.address}, ${stranger}`]);
  assert.match(both.out, /İsteğinle atlanan miner: 3 adres \(2 tanesi aday listesindeydi\)/);
  assert.doesNotMatch(both.out, /miner0[28]\.95-216-35-23/);
  assert.match((await run(w, ["miners", "--no-github", "--lang", "en", "--skip-miner", stranger])).out, /Miners skipped at your request: 1 \(0 of them were among the candidates\)\. They are not asked and not paid\./);
  // A wrong character fails the address's own checksum: nothing is looked up and nobody is asked.
  w.net.probes.length = 0;
  const typo = `${GOOD.address.slice(0, -1)}${GOOD.address.endsWith("V") ? "W" : "V"}`;
  assert.equal(minerKeyOf(typo), null, "the changed address is none");
  for (const value of [typo, "5short", `${GOOD.address},oops`, `0x${"11".repeat(32)}`]) {
    const bad = await run(w, ["miners", "--no-github", "--skip-miner", value]);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /--skip-miner için geçerli bir miner adresi yaz: 5 ile başlayan 48 karakterlik adres, eksiksiz \(yazılan: /);
  }
  const none = await run(w, ["miners", "--no-github", "--skip-miner"]);
  assert.equal(none.code, 1);
  assert.match(none.out, /--skip-miner için geçerli bir miner adresi yaz.*\(yazılan: -\)\./);
  const spent = await run(w, [...SPEND_TWO(), "--skip-miner", typo]);
  assert.equal(spent.code, 1);
  assert.match(spent.out, /--skip-miner için geçerli bir miner adresi yaz/);
  assert.equal(w.net.probes.length, 0);
  assert.equal(paidMiners(w).length, 0);
});

test("skip: the kept list is shown, added to and taken from, and every later run leaves its miners out", async () => {
  const w = world();
  const cmd = (...args) => run(w, ["skip", ...args]);
  const file = () => join(home, "skip-miners.json");
  const kept = () => JSON.parse(readFileSync(file(), "utf8")).miners;
  const empty = await cmd();
  assert.equal(empty.code, 0);
  assert.match(empty.out, /Atlama listen boş\. Eklemek için: node kfa\.mjs skip --add <miner adresi>/);
  assert.equal(existsSync(file()), false, "looking writes nothing");
  const added = await cmd("--add", GOOD.address);
  assert.equal(added.code, 0, added.out);
  assert.match(added.out, new RegExp(`Eklendi: ${GOOD.address}`));
  assert.match(added.out, /Atlama listen \(1 miner\)\. Araç bunları hiç seçmez \(miners ve spend\):/);
  assert.match(added.out, new RegExp(`^  ${GOOD.address}  \\(eklendi: 2026-11-30\\)$`, "m"));
  assert.match(added.out, /Liste bu bilgisayarda tutulur: .*skip-miners\.json/);
  assert.equal(statSync(file()).mode & 0o777, 0o600);
  assert.deepEqual(kept().map((m) => m.address), [GOOD.address]);
  assert.match((await cmd("--add", GOOD.address)).out, /Zaten listede/);
  assert.equal(kept().length, 1);
  // No option names it: the list alone keeps it out of the look and of the payments.
  w.net.probes.length = 0;
  const { code, out } = await run(w, SPEND_TWO());
  assert.equal(code, 0, out);
  assert.match(out, /İsteğinle atlanan miner: 1 adres \(1 tanesi aday listesindeydi\)/);
  assert.equal(w.net.probes.includes(GOOD.endpoint), false);
  assert.equal(paidMiners(w).length, 2, out);
  assert.ok(paidMiners(w).every((miner) => miner === SECOND.address), out);
  // The list and the option add up; one address named twice counts once.
  assert.match((await run(w, ["miners", "--no-github", "--skip-miner", `${SECOND.address},${GOOD.address}`])).out, /İsteğinle atlanan miner: 2 adres \(2 tanesi/);
  assert.match((await cmd("--lang", "en")).out, /Your skip list \(1 miners\)\. The tool never picks them/);
  assert.match((await cmd("--remove", SECOND.address)).out, /Listede yok/);
  assert.equal(kept().length, 1);
  const removed = await cmd("--remove", GOOD.address);
  assert.match(removed.out, new RegExp(`Listeden çıkarıldı: ${GOOD.address}`));
  assert.match(removed.out, /Atlama listen boş/);
  assert.match((await run(w, ["miners", "--no-github"])).out, /^1\. miner08\.95-216-35-23\.sslip\.io/m);
  // Two in one go, then mistakes: they change nothing.
  assert.match((await cmd("--add", `${GOOD.address},${SECOND.address}`)).out, /Atlama listen \(2 miner\)/);
  const before = readFileSync(file(), "utf8");
  assert.equal((await cmd("--add", GOOD.address, "--remove", GOOD.address)).code, 2);
  for (const args of [["--add", "5short"], ["--add"], ["--remove"], ["--remove", `${SECOND.address},nope`]]) {
    const wrong = await cmd(...args);
    assert.equal(wrong.code, 1, wrong.out);
    assert.match(wrong.out, /için geçerli bir miner adresi yaz/);
  }
  assert.equal(readFileSync(file(), "utf8"), before);
});

test("skip: a list that cannot be read stops the run instead of picking the miners it names", async () => {
  const w = world();
  const file = join(home, "skip-miners.json");
  for (const text of ["{broken", '{"miners":"none"}', '{"miners":[{"address":"5short"}]}', '{"miners":[{}]}', "null"]) {
    writeFileSync(file, text);
    for (const args of [["miners", "--no-github"], SPEND_TWO(), ["skip"], ["skip", "--add", GOOD.address], ["skip", "--remove", GOOD.address]]) {
      w.net.probes.length = 0;
      const { code, out } = await run(w, args);
      assert.equal(code, 1, out);
      assert.match(out, /Atlama listesi okunamadı: .*skip-miners\.json\. Araç bu listeyi okuyamadan miner seçmez/);
      assert.equal(w.net.probes.length, 0);
    }
    assert.equal(readFileSync(file, "utf8"), text, "left as it is");
  }
  assert.equal(paidMiners(w).length, 0);
  // Commands that pick no miner go on.
  assert.equal((await run(w, ["status", "--keystore", keystore])).code, 0);
});

test("skip: even a look that still names a skipped miner does not get it paid", async () => {
  const keys = new Set([minerKeyOf(GOOD.address)]);
  assert.equal(pickable(GOOD.address, keys), false);
  assert.equal(pickable(SECOND.address, keys), true);
  assert.equal(pickable("5short", keys), true, "what is no address is on no list; its own proof keeps it out");
  assert.equal(minerKeyOf(GOOD.address), u8aToHex(decodeAddress(GOOD.address)));
  const w = world();
  // As if a miner on the skip list had got into the ranking after all: first in it, with places to spare.
  w.deps.spread = (miners) => [{ ...miners[0], address: GOOD.address, endpoint: GOOD.endpoint }, ...miners];
  const { code, out } = await run(w, [...SPEND_TWO(), "--skip-miner", GOOD.address]);
  assert.equal(code, 0, out);
  assert.equal(paidMiners(w).length, 2, out);
  assert.ok(paidMiners(w).every((miner) => miner === SECOND.address), out);
  // The same look without the list pays whoever is first in it.
  const usual = world();
  usual.deps.spread = w.deps.spread;
  await run(usual, SPEND_TWO());
  assert.equal(paidMiners(usual)[0], GOOD.address);
});

test("--turns: the directory's full list adds the miners it calls busy; without it the ready ones stand", async () => {
  const w = world({ github: "no miners here" });
  const other = (n) => new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(`//KfaBusy${n}`).address;
  const busy = (n, more = {}) => ({ miner: other(n), endpoint: `https://busy${n}.example.org`, ready: false, statusReason: "max_concurrency", settled6h: 40, model: "qwen/qwen3-14b", ...more });
  w.net.directory = [{ miner: other(1), endpoint: "https://busy1.example.org", ready: true, model: "qwen/qwen3-14b" }];
  w.net.directoryAll = [
    busy(1, { ready: true, statusReason: "ok" }), busy(2), busy(3, { statusReason: "slots_full" }), busy(4, { statusReason: "temporarily_paused", settled6h: "12" }),
    busy(5, { statusReason: "timeout" }), busy(6, { settled6h: 0 }), busy(7, { model: "qwen/qwen3-8b" }), busy(8, { endpoint: "http://busy8.example.org" }),
    busy(9, { statusReason: undefined }), busy(10, { settled6h: undefined }), busy(11, { statusReason: "worker_not_ready" }), busy(12, { model: "qwen/qwen3-32b-fp8" }),
    null, "text", busy(2),
  ];
  const asked = () => [...new Set(w.net.probes)].filter((u) => u.includes("example.org")).sort();
  const first = await run(w, minersLong());
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /Topluluk miner rehberinden 5 yeni miner adresi eklendi \(büyük modeller\)\./);
  assert.deepEqual(asked(), [1, 12, 2, 3, 4].map((n) => `https://busy${n}.example.org`).sort());
  assert.ok(w.net.asked.some((u) => u === "https://hayesfloptribe.com/api/miners?all=1"));
  // An answer that is no list, one that fails, one that is far too long: the ready ones are looked at as before.
  const big = `{"data":[${JSON.stringify(busy(2))}],"pad":"${"x".repeat(33 * 1024 * 1024)}"}`;
  for (const answer of [() => new Response("<html>busy</html>"), () => new Response("{}", { status: 503 }), () => new Response('{"data":"none"}'), () => new Response(big)]) {
    w.clock.ms += 61 * 60e3;
    w.net.probes.length = 0;
    w.net.directoryAll = answer;
    const out = (await run(w, minersLong())).out;
    assert.match(out, /Topluluk miner rehberinden 1 yeni miner adresi eklendi/);
    assert.deepEqual(asked(), ["https://busy1.example.org"]);
  }
  // A single question needs no more miners: the directory is not asked at all.
  const before = w.net.asked.length;
  w.clock.ms += 61 * 60e3;
  await run(w, ["miners"]);
  assert.ok(w.net.asked.slice(before).every((u) => u.startsWith("https://api.github.com/")));
});

test("spend --turns uses a miner the directory lists as busy, once its own proof, the chain and FLOPScan agree", async () => {
  const w = world({ github: "no miners here" });
  w.api.consts.computeChannel.unconsentedReservationTariff = TARIFF;
  w.chain.balance = parseFlop("10");
  w.net.directory = [];
  w.net.directoryAll = [{ miner: THIRD.address, endpoint: THIRD.endpoint, ready: false, statusReason: "max_concurrency", settled6h: 77, model: "qwen/qwen3-14b" }];
  w.capacities.set(THIRD.address, PLENTY(w));
  const args = ["spend", "--keystore", keystore, "--yes", "--turns", "3", "--sessions", "1", "--budget", "1", "--max-per-session", "0.6"];
  // On the skip list it is left alone, busy or not.
  const skipped = await run(w, [...args, "--skip-miner", THIRD.address]);
  assert.equal(w.longState.opened.length, 0, skipped.out);
  assert.equal(w.net.probes.includes(THIRD.endpoint), false);
  const { code, out } = await run(w, args);
  assert.equal(code, 0, out);
  assert.deepEqual(w.longState.opened.map((o) => o.miner), [THIRD.address], out);
  assert.match(out, /Tamam ✓/);
});

test("--long-window: a channel's window may be twice as long, as far as the runtime lets it, and more turns fit", async () => {
  const plan = async (allowed, ...more) => {
    const w = longWorld();
    w.chain.balance = parseFlop("50");
    if (allowed === null) delete w.api.consts.computeChannel.maxUnconsentedSessionBlocks;
    else w.api.consts.computeChannel.maxUnconsentedSessionBlocks = allowed;
    w.capacities.set(GOOD.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 4000n, free: 30000n, fits: true });
    const { code, out } = await run(w, longArgs("--turns", "40", "--max-per-session", "20", "--budget", "20", ...more));
    assert.equal(code, 0, out);
    const said = /çok turlu: (\d+) tur planlandı · pencere (\d+) blok/.exec(out);
    assert.ok(said, out);
    return { out, cfg: w.longState.cfg, turns: Number(said[1]), window: Number(said[2]) };
  };
  const usual = await plan(14336);
  assert.ok(usual.window > 3000 && usual.window <= 3600 && usual.cfg.windowSeconds === usual.window, `${usual.window}`);
  assert.doesNotMatch(usual.out, /Uzun pencere/);
  const long = await plan(14336, "--long-window");
  // Three hours hold 6171 blocks of 1.75 s: the window stops there, below the 7200 the switch allows, and the line says so.
  assert.ok(long.window > 3600 && long.window <= 6171 && long.cfg.windowSeconds === long.window, `${long.window}`);
  assert.ok(long.turns >= usual.turns + 5, `${usual.turns} → ${long.turns} turns`);
  assert.equal(long.cfg.maxTurns, long.turns + 3);
  assert.ok(long.cfg.minChannelPlanck > usual.cfg.minChannelPlanck, "the longer window costs its own floor");
  assert.match(long.out, /Uzun pencere açık: bir oturumun kanalı en çok 6171 blok \(~3\.0 saat\) açık kalabilir\. Daha çok tur sığar; oturum ödemesi büyüyebilir, sınırı yine --max-per-session\./);
  // The runtime's own limit stands above ours; a runtime that names none keeps the usual window.
  const capped = await plan(5000, "--long-window");
  assert.ok(capped.window > 3600 && capped.window <= 5000, `${capped.window}`);
  assert.match(capped.out, /en çok 5000 blok \(~2\.4 saat\)/);
  const short = await plan(3000, "--long-window");
  assert.ok(short.window <= 3000, `${short.window}`);
  const unnamed = await plan(null, "--long-window");
  assert.ok(unnamed.window <= 3600, `${unnamed.window}`);
  // The next command starts from the usual window again.
  const after = await plan(14336);
  assert.equal(after.window, usual.window);
});

test("--long-window is a switch for multi-turn sessions: a value after it, or no --turns, is said and nothing starts", async () => {
  const w = longWorld();
  w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 14336;
  const noTurns = await run(w, ["spend", "--keystore", keystore, "--yes", "--no-github", "--long-window"]);
  assert.equal(noTurns.code, 1);
  assert.match(noTurns.out, /--long-window yalnız çok turlu oturumlarla çalışır: komuta --turns 12 de ekle\./);
  const valued = await run(w, longArgs("--long-window", "7200"));
  assert.equal(valued.code, 1);
  assert.match(valued.out, /--long-window değer almaz: yalnız --long-window yaz \(yazılan: 7200\)\./);
  assert.match((await run(w, ["miners", "--no-github", "--long-window", "--lang", "en"])).out, /--long-window works with multi-turn sessions only: add --turns 12 to the command too\./);
  assert.equal(w.longState.opened.length, 0);
  assert.equal(paidMiners(w).length, 0);
  // What the plan asks: how long a session may take, never more than the three hours a session is sized for.
  const asked = [];
  w.deps.confirm = async (question) => {
    asked.push(question);
    return false;
  };
  await run(w, longArgs().filter((a) => a !== "--yes"));
  await run(w, longArgs("--long-window").filter((a) => a !== "--yes"));
  assert.match(asked[0], /^Plan: çok turlu oturumlar \(her biri yaklaşık 3 tur, en çok 1\.8 saat\)/);
  assert.match(asked[1], /^Plan: çok turlu oturumlar \(her biri yaklaşık 3 tur, en çok 3\.0 saat\)/);
  // miners shows the same plans without paying.
  const rate = { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 4000n, free: 30000n, fits: true };
  w.capacities.set(GOOD.address, rate);
  const turnsOf = (out) => Number(/miner08.* (\d+) tur ~\d+ dk, voucher/.exec(out)?.[1]);
  const usual = turnsOf((await run(w, ["miners", "--no-github", "--turns", "40", "--max-per-session", "20"])).out);
  const longer = turnsOf((await run(w, ["miners", "--no-github", "--turns", "40", "--max-per-session", "20", "--long-window"])).out);
  assert.ok(usual >= 2 && longer >= usual + 5, `${usual} → ${longer}`);
});

test("a close the worker answers with 503 goes back to the SDK at once: from 0.19.0 it sends the same close again itself", async () => {
  const { computeChannel: cc } = await import("@flop-labs/sdk");
  assert.equal(typeof cc.MinerHttpError, "function", "the SDK that tells a refused close's status (0.19.0)");
  const asked = [];
  const answers = [];
  const w = world();
  Object.assign(deps, w.deps, {
    fetch: async (url) => {
      asked.push(new URL(url).pathname);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return new Response(answer[1], { status: answer[0], headers: answer[2] ?? {} });
    },
  });
  deps.sdk = { ...w.deps.sdk, computeChannel: { ...w.deps.sdk.computeChannel, signSessionRequest: cc.signSessionRequest } };
  const channelId = new Uint8Array(32).fill(7);
  const key = { publicKey: new Uint8Array(32).fill(8), sign: () => new Uint8Array(64).fill(9) };
  const wire = minerFetch({ key, channelId, challenge: null });
  const send = (path) => wire(`https://miner.example.com/session/${path}`, { method: "POST", body: "{}", headers: cc.signSessionRequest(key, channelId, "POST", `/session/${path}`, "{}", "aa".repeat(32)) });
  const stopping = [503, '{"error":"running turn is still stopping; retry the close"}', { "retry-after": "5" }];
  answers.push(stopping, [200, "{}"]);
  const from = w.clock.ms;
  const first = await send("close");
  assert.equal(first.status, 503);
  assert.equal(await first.text(), stopping[1], "with what the worker said");
  assert.deepEqual(asked, ["/session/close"], "asked once");
  assert.equal(w.clock.ms, from, "and not waited out here");
  assert.equal((await send("close")).status, 200);
  // A miner that is away in another way is still waited for here: the SDK takes those answers for the last word.
  asked.length = 0;
  answers.push([502, "bad gateway"], new TypeError("fetch failed"), [429, "slow down"], [200, "{}"]);
  assert.equal((await send("close")).status, 200);
  assert.deepEqual(asked, Array(4).fill("/session/close"));
  // An open and an ack are repeated through a 503 as before.
  for (const path of ["open", "ack"]) {
    asked.length = 0;
    answers.push([503, "{}"], [200, "{}"]);
    assert.equal((await send(path)).status, 200, path);
    assert.deepEqual(asked, [`/session/${path}`, `/session/${path}`]);
  }
  assert.equal(answers.length, 0);
});

// ---------- 0.1.29: a miner is priced by its model, also when the gateway catalog does not name it ----------

const planOf = (out) => {
  const said = /çok turlu: (\d+) tur planlandı · pencere (\d+) blok.*?hedef ~(\d+) G_n/.exec(out);
  assert.ok(said, out);
  return { turns: Number(said[1]), window: Number(said[2]), targetGn: Number(said[3]) };
};
// One planned turn of a multi-turn session as kfa sizes it: the table, its question, most of the history room and a 256-token reply.
const plannedTurnGn = (model, gnPerToken, context = 40960) => {
  const promptTokens = longTableTokens(context, 256, null) + 600 + Math.round(3500 * 0.75);
  return Number(turnGnEstimate({ gnPerToken: BigInt(gnPerToken), attention: attentionPerMillion(model, BigInt(gnPerToken)), promptTokens, completionTokens: 256 }));
};
const priced = (address, gn) => ({ miner_address: address, flop_per_gn: "0.00000002", gn_per_completion_token: String(gn), gn_per_prompt_token: String(gn) });

test("--turns: a miner the gateway catalog does not price is planned at its model's G_n per token, a 4B one at 9 and not at the 14B figure", async () => {
  const plan = async (model, catalog) => {
    const w = longWorld();
    w.proofs.set(GOOD.endpoint, () => ({ account: GOOD.address, model }));
    w.net.catalog = catalog;
    const { code, out } = await run(w, longArgs());
    assert.equal(code, 0, out);
    return planOf(out);
  };
  // Named by no catalog: the network's figure for the model's name. Until 0.1.29 this was the 14B figure for every model.
  assert.equal(plannedTurnGn("qwen/qwen3-4b", 9), 690716);
  assert.equal(plannedTurnGn("qwen/qwen3-4b", 30), 1435817);
  const small = await plan("qwen/qwen3-4b", { data: [] });
  assert.deepEqual([small.turns, small.targetGn], [3, 3 * 690716]);
  const large = await plan("qwen/qwen3-14b", { data: [] });
  assert.equal(large.targetGn, 3 * plannedTurnGn("qwen/qwen3-14b", 30));
  assert.ok(small.window < large.window, `${small.window} < ${large.window}: fewer G_n need a shorter window`);
  const mid = await plan("qwen/qwen3-8b", { data: [] });
  assert.equal(mid.targetGn, 3 * plannedTurnGn("qwen/qwen3-8b", 17));
  // A catalog that cannot be read at all: the same figures.
  assert.equal((await plan("qwen/qwen3-4b", () => { throw new TypeError("fetch failed"); })).targetGn, 3 * 690716);
  // The catalog prices the model for other miners: what most of them charge, whatever the case of the model's name there.
  const others = (...gn) => ({ data: [{ id: "Qwen/Qwen3-4B", "x-flop": { price_sources: gn.map((g, i) => priced([SECOND, THIRD, DEAD][i].address, g)) } }] });
  assert.equal((await plan("qwen/qwen3-4b", others(11, 13, 11))).targetGn, 3 * plannedTurnGn("qwen/qwen3-4b", 11));
  assert.equal((await plan("qwen/qwen3-4b", others(11, 13))).targetGn, 3 * plannedTurnGn("qwen/qwen3-4b", 13), "one against one: the higher figure");
  // Its own entry there comes first.
  const own = { data: [{ id: "qwen/qwen3-4b", "x-flop": { price_sources: [priced(GOOD.address, 20), priced(SECOND.address, 11), priced(THIRD.address, 11)] } }] };
  assert.equal((await plan("qwen/qwen3-4b", own)).targetGn, 3 * plannedTurnGn("qwen/qwen3-4b", 20));
  // A model neither the catalog nor the table knows keeps the default, with the context of an unknown model.
  assert.equal((await plan("acme/mystery-9b", { data: [] })).targetGn, 3 * plannedTurnGn("acme/mystery-9b", 30, 16384));
});

test("priceOf: the miner's own catalog entry, else its model's price there, else the model's figure by name, else the default; one question is sized by it too", async () => {
  const own = { flopPerGn: 20000000000n, gnPerToken: 21n };
  const catalog = new Map([["5Fminer|qwen/qwen3-4b", own]]);
  catalog.models = new Map([["qwen/qwen3-4b", { flopPerGn: 20000000000n, gnPerToken: 11n }]]);
  assert.equal(priceOf(catalog, "5Fminer", "qwen/qwen3-4b"), own);
  assert.equal(priceOf(catalog, "5Fother", "qwen/qwen3-4b").gnPerToken, 11n);
  assert.equal(priceOf(catalog, "5Fother", "Qwen/Qwen3-4B").gnPerToken, 11n, "the model's name in any case");
  assert.equal(priceOf(catalog, "5Fother", "qwen/qwen3-8b").gnPerToken, 17n, "a model the catalog does not price: by its name");
  for (const none of [undefined, null, new Map()]) {
    assert.equal(priceOf(none, "5Fother", "qwen/qwen3-4b").gnPerToken, 9n);
    assert.equal(priceOf(none, "5Fother", "qwen/qwen3-32b-fp8").gnPerToken, 66n);
    assert.equal(priceOf(none, "5Fother", "qwen/qwen3-14b").gnPerToken, 30n);
    assert.deepEqual(priceOf(none, "5Fother", "acme/mystery-9b"), { flopPerGn: 20000000000n, gnPerToken: 30n });
    assert.equal(priceOf(none, "5Fother", "qwen/qwen3-4b").flopPerGn, 20000000000n);
  }
  // The table of a single question: a 4B channel of a slow rate has room for all of it, a 32B one for less than the 14B figure gave it.
  const s = { inputTokens: 16000, maxTokens: 1024 };
  const slow = { block: 1n, cap: 76139n, reserved: 0n, rate: 2238n, free: 76139n, fits: true };
  const byRate = (gn) => Math.floor((2238 * 240 * 10) / (gn * 13)) - 1024;
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-14b", capacity: slow }, s, undefined), byRate(30));
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-4b", capacity: slow }, s, undefined), 16000);
  assert.equal(inputTokensFor({ address: "5Fother", model: "qwen/qwen3-32b-fp8", capacity: slow }, s, undefined), byRate(66));
  assert.ok(byRate(66) < byRate(30) && byRate(30) < 16000);
  // And the payment of a single question covers twice its worst turn at the model's price.
  const w = world();
  const one = { address: new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri("//KfaPricedByModel").address, endpoint: "https://priced-01.example.org" };
  w.capacities.set(one.address, { block: w.chain.block, cap: 90000n, reserved: 0n, rate: 20000n, free: 90000n, fits: true });
  w.flopscan.set(one.address, () => {
    const r = w.flopscan.get(GOOD.address)();
    for (const x of r.work.recentSessions) x.escrow = "1000"; // nobody paid it much: the worst turn decides
    return r;
  });
  Object.assign(deps, w.deps);
  const p = { turns: 1, perSession: 1n, maxPerSession: parseFlop("5"), remaining: parseFlop("5"), available: parseFlop("5"), maxTokens: 1024, promptTokens: 16600, promptChars: 100, catalog: new Map() };
  const worst = (gn) => 2n * (BigInt(w.api.consts.computeChannel.basePerTurn) + 17624n * BigInt(gn) * 20000000000n);
  for (const [model, gn] of [["qwen/qwen3-4b", 9], ["qwen/qwen3-14b", 30], ["qwen/qwen3-32b-fp8", 66]]) {
    w.proofs.set(one.endpoint, () => ({ account: one.address, model }));
    const found = await evaluateMiners(w.api, [one], p);
    assert.equal(found.ok.length, 1, JSON.stringify(found.skipped.map((c) => c.reason)));
    assert.equal(found.ok[0].escrow, worst(gn), model);
  }
});

// ---------- 0.1.29: a spend the SDK stopped watching, and transactions that live 32 blocks ----------
// 27 December: blocks of 2.0-2.2 s, and the chain took every transaction in the last block or two of its era. The
// SDK's 64-block open then lands after its own 120 s watch has ended: every open "unconfirmed", every channel opened
// a few seconds later and left to its timeout.

test("--turns: an open the SDK stopped watching is looked for until its era ends: found in a finalized block, the session goes on and is paid", async () => {
  const w = longWorld({ lateOpen: () => ({ landsAfter: 62 }) });
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs());
  assert.equal(code, 0, out);
  assert.match(out, /Kanal işlemi 120 sn içinde kesinleşmedi \(ağ yoğun\)\. Vazgeçilmedi: işlemin ömrü bitene kadar zincire bakılıyor \(en çok ~\d+ sn\)…/);
  assert.match(out, /İşlem kesinleşti; oturum devam ediyor\./);
  assert.ok(out.indexOf("Vazgeçilmedi") < out.indexOf("İşlem kesinleşti") && out.indexOf("İşlem kesinleşti") < out.indexOf("Tamam ✓"), out);
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.doesNotMatch(out, /doğrulanamadı|onayı geç geldiği|Kanal zincirde görünmüyor|Kesinleşti: açma|Kanal açılamadı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  // Broadcast once; it got into its era's 62nd block, after the SDK's watch (50 blocks of this world) had ended.
  assert.equal(w.longState.sent.length, 1);
  const [sent] = w.longState.sent;
  assert.equal(sent.landsAt - sent.eraBirth, 62n);
  assert.equal(sent.sentAt, sent.eraBirth);
  // The era's finalized blocks were read from its first one on, each once, and no further than the one it was in.
  const scans = w.longState.scans;
  assert.ok(scans.length >= 2, "it was not there at the first look");
  assert.equal(scans[0].from, sent.eraBirth + 1n);
  assert.ok(scans[0].to >= sent.eraBirth + 50n && scans[0].to < sent.landsAt);
  for (let i = 1; i < scans.length; i++) assert.equal(scans[i].from, scans[i - 1].to + 1n, "no block twice, none left out");
  assert.ok(scans.at(-1).to >= sent.landsAt && scans.at(-1).to <= sent.eraBirth + 64n);
  // The SDK's journal: the spend as prepare() gave it, now succeeded. Ours: a paid channel.
  const entry = w.longState.journal.entries.find((e) => e.txHash === sent.txHash);
  assert.equal(entry.status, "succeeded");
  assert.equal(entry.eraPeriod, "64", "the SDK's own era: this stand-in signed nothing through the tool's api");
  assert.equal(signedEraOf(sent.txHash), null);
  const saved = journalOf().channels.find((c) => c.kind === "long");
  assert.equal(saved.status, "settled");
  assert.equal(start - w.chain.balance, BigInt(saved.escrow) + OPEN_FEE);
  assert.equal(w.longState.closed.turns, 4, "the short first turn and the three asked for");
});

test("--turns: an open that is in no block when its era ends is known to be lost right then, from the open's own era; the next miner gets the session", async () => {
  let opens = 0;
  let chain = null;
  const w = longWorld({
    lateOpen: () => (opens++ === 0 ? { landsAfter: null } : null),
    // The SDK's own reconcile: dead once the finalized head has passed the era.
    txOutcome: (entry) => (chain.block >= BigInt(entry.eraBirth) + BigInt(entry.eraPeriod) ? "dead" : "unknown"),
  });
  chain = w.chain;
  w.capacities.set(PRICEY.address, ROOM(w));
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal işlemi 120 sn içinde kesinleşmedi \(ağ yoğun\)\. Vazgeçilmedi: işlemin ömrü bitene kadar zincire bakılıyor \(en çok ~\d+ sn\)…/);
  assert.doesNotMatch(out, /İşlem kesinleşti; oturum devam ediyor/);
  assert.match(out, /Kanal açma işlemi gönderildi ama ağ blokları geç kesinleştiği için sonucu zamanında doğrulanamadı \(Transaction outcome unconfirmed \(Timeout, 0x/);
  assert.match(out, /Kesinleşti: açma işlemi bloğa giremedi \(ağ çok sıkışık\), kanal açılmadı\. Hiçbir şey ödenmedi; sıradaki miner deneniyor\./);
  // The era was over when the look for the transaction ended: it is not waited for a second time.
  assert.doesNotMatch(out, /Açma işleminin süresi dolana kadar bekleniyor/);
  assert.ok(out.indexOf("Kesinleşti") < out.indexOf("Tamam ✓"), "then the next miner");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.doesNotMatch(out, /Kanal açıldıysa|Kanal kayıtta|ücreti ödendi|cüzdana ~|Tamamlanmayan|olmadı;/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0084 FLOP\./);
  const [sent] = w.longState.sent;
  assert.equal(w.longState.sent.length, 1, "the second open went the plain way");
  const scans = w.longState.scans;
  assert.equal(scans[0].from, sent.eraBirth + 1n);
  for (let i = 1; i < scans.length; i++) assert.equal(scans[i].from, scans[i - 1].to + 1n);
  assert.equal(scans.at(-1).to, sent.eraBirth + 64n, "read through the era's last block, and no further");
  // The SDK's journal settled the spend as dead, so the next open was let through; nothing but that open was paid.
  assert.equal(w.longState.journal.entries.find((e) => e.txHash === sent.txHash).status, "dead");
  const journal = journalOf().channels;
  const paid = BigInt(journal.find((c) => c.status === "settled").escrow);
  assert.equal(start - w.chain.balance, paid + OPEN_FEE);
  const lost = journal.find((c) => c.status === "failed");
  assert.match(lost.note, /never got into a block by the end of its era/);
  assert.notEqual(lost.seenOnChain, true);
  // The next miner's first turn came right after the era's 64 blocks: the 16 blocks of slack that a guessed era needs
  // were not waited for.
  const waited = w.longState.turns[0].block - sent.eraBirth;
  assert.ok(waited >= 64n && waited < 80n, `${waited}`);
});

test("--turns: an open found in a finalized block with a failed call is a failed open: its fee is paid, nothing is locked, the next miner gets the session", async () => {
  let opens = 0;
  const w = longWorld({ lateOpen: () => (opens++ === 0 ? { landsAfter: 30, failed: true } : null) });
  w.capacities.set(PRICEY.address, ROOM(w));
  const start = w.chain.balance;
  const { code, out } = await run(w, longArgs("--max-per-session", "1"));
  assert.equal(code, 0, out);
  assert.match(out, /Kanal açılamadı \(the call failed in a finalized block\); ödeme yapılmadı ama açma işleminin ücreti ödendi\. Sıradaki miner deneniyor\./);
  assert.doesNotMatch(out, /Vazgeçilmedi|İşlem kesinleşti|doğrulanamadı|Kesinleşti: açma/, "it was there at the first look: nothing to wait for");
  assert.match(out, /Tamam ✓ çok turlu oturum kapandı/);
  assert.match(out, /Özet: 1 oturum tamam, 0 olmadı\. Harcanan: 0\.\d{4} FLOP\. Ağ ücretleri: ~0\.0168 FLOP\./, "two opens' fees");
  const [sent] = w.longState.sent;
  assert.equal(w.longState.journal.entries.find((e) => e.txHash === sent.txHash).status, "failed");
  assert.equal(w.longState.scans.length, 1);
  const paid = BigInt(journalOf().channels.find((c) => c.status === "settled").escrow);
  assert.equal(start - w.chain.balance, paid + 2n * OPEN_FEE);
});

test("tippedApi: an open's 64-block era is cut to the run's lifetime at its own birth block, unless the node's best block is a quarter of that past it or the chain cannot say", async () => {
  const text = (value) => ({ toString: () => String(value) });
  let n = 0;
  /** Signs an open the way the SDK does, on a chain whose finalized head is `birth` and best block `best`. */
  const signed = async ({ birth = 1000, best = 1001, period = 64, phase = birth % period, blocks, blockHash = "0xhead", down = false, tip = parseFlop("0.1") } = {}) => {
    const hash = `0x${(++n).toString(16).padStart(64, "0")}`;
    const asked = [];
    const api = {
      rpc: { chain: { getHeader: async (at) => {
        asked.push(at);
        if (down) throw new Error("node did not answer");
        return { number: text(at === undefined ? best : birth) };
      } } },
      registry: { createType: (type, value) => ({ type, ...value }) },
      tx: { computeChannel: { openChannel: () => ({ hash: { toHex: () => hash }, async signAsync(account, options) { this.signedWith = options; return this; } }) } },
    };
    const era = { isMortalEra: true, asMortalEra: { period: text(period), phase: text(phase) } };
    const tx = (blocks === undefined ? tippedApi(api, tip) : tippedApi(api, tip, undefined, blocks)).tx.computeChannel.openChannel("miner");
    await tx.signAsync("pair", { nonce: "7", ...(blockHash === null ? {} : { blockHash }), era });
    return { with: tx.signedWith, era, noted: signedEraOf(hash), asked };
  };
  // Cut: the same birth block, 32 blocks, everything else as the SDK gave it, and the tip.
  const cut = await signed();
  assert.deepEqual(cut.with, { nonce: "7", blockHash: "0xhead", era: { type: "ExtrinsicEra", current: 1000, period: 32 }, tip: parseFlop("0.1") });
  assert.equal(cut.noted, 32);
  assert.deepEqual(cut.asked.sort(), ["0xhead", undefined].sort(), "the block the era was born at, and the best block");
  // Without a tip too.
  const tipless = await signed({ tip: 0n });
  assert.deepEqual(tipless.with, { nonce: "7", blockHash: "0xhead", era: { type: "ExtrinsicEra", current: 1000, period: 32 } });
  // The best block may be up to 7 past the birth; at 8 a quarter of the 32 blocks is gone, and the SDK's era stays.
  assert.equal((await signed({ best: 1007 })).noted, 32);
  for (const left of [await signed({ best: 1008 }), await signed({ best: 1030 }), await signed({ best: 999 }), await signed({ down: true }),
    await signed({ phase: 41 }), await signed({ period: 32 }), await signed({ period: 16 }), await signed({ period: 48, phase: 1000 % 48 }), await signed({ blockHash: null, best: 1000 }), await signed({ blocks: 64 })]) {
    assert.ok(left.with.era === left.era, "the SDK's own era, untouched");
    assert.equal(left.with.tip, parseFlop("0.1"));
    assert.equal(left.noted, null);
  }
  // A run that asked for 16: a quarter is 4 blocks.
  assert.deepEqual((await signed({ blocks: 16, best: 1003 })).with.era, { type: "ExtrinsicEra", current: 1000, period: 16 });
  assert.equal((await signed({ blocks: 16, best: 1003 })).noted, 16);
  assert.equal((await signed({ blocks: 16, best: 1004 })).noted, null);
  // Turned off: the chain is not even asked.
  const off = await signed({ blocks: 0 });
  assert.ok(off.with.era === off.era);
  assert.deepEqual(off.asked, []);
});

test("KFA_TX_ERA: a run signs for 32 blocks unless it says 0 (the SDK's and the library's own lifetimes), 16 or 64", async () => {
  const sentWith = async (value) => {
    if (value === undefined) delete process.env.KFA_TX_ERA;
    else process.env.KFA_TX_ERA = value;
    freshHome();
    const single = tippingWorld(world);
    const direct = single.deps.sdk.runDirectSession;
    let seen = null;
    single.deps.sdk = { ...single.deps.sdk, runDirectSession: async (o) => {
      const tx = o.api.tx.computeChannel.forceOpen(o.miner);
      await tx.signAndSend(o.signer, () => {});
      seen = tx.sentWith;
      return direct(o);
    } };
    const s = await run(single, ["spend", "--keystore", keystore, "--yes", "--no-github", "--sessions", "1", "--ignore-fees"]);
    assert.equal(s.code, 0, s.out);
    return seen;
  };
  const tip = parseFlop("0.1");
  try {
    assert.deepEqual(await sentWith(undefined), { era: 32, tip });
    assert.deepEqual(await sentWith("0"), { tip });
    assert.deepEqual(await sentWith("16"), { era: 16, tip });
    assert.deepEqual(await sentWith("64"), { era: 64, tip });
    assert.deepEqual(await sentWith("five"), { era: 32, tip });
    // And the next run without it is back at 32: the setting is read by every run.
    assert.deepEqual(await sentWith(undefined), { era: 32, tip });
  } finally {
    delete process.env.KFA_TX_ERA;
  }
});

// Keep this test the last one of the file: the block time it lets the tool measure stays for the whole process.
test("--long-window: on a chain with fast blocks the window stops at 7200 blocks, before the three hours do", async () => {
  const w = longWorld();
  w.chain.balance = parseFlop("50");
  w.api.consts.computeChannel.maxUnconsentedSessionBlocks = 14336;
  w.capacities.set(GOOD.address, { block: w.chain.block, cap: 30000n, reserved: 0n, rate: 4000n, free: 30000n, fits: true });
  // 600 blocks in 720 seconds: 1.2 s a block, so three hours would hold 9000 blocks.
  const at = w.api.at;
  const now = 1798300000000;
  w.api.at = async (hash) => {
    const view = await at(hash);
    return { ...view, query: { ...view.query, timestamp: { now: async () => (hash === "0xhead" ? now : now - 720000) } } };
  };
  const { code, out } = await run(w, longArgs("--turns", "40", "--max-per-session", "20", "--budget", "20", "--long-window"));
  assert.equal(code, 0, out);
  assert.match(out, /Uzun pencere açık: bir oturumun kanalı en çok 7200 blok \(~2\.4 saat\) açık kalabilir\./);
  const said = /çok turlu: (\d+) tur planlandı · pencere (\d+) blok/.exec(out);
  assert.ok(said, out);
  const window = Number(said[2]);
  assert.ok(window > 6171 && window <= 7200 && w.longState.cfg.windowSeconds === window, `${window}`);
});
