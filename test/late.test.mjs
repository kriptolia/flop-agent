// A spend the SDK stopped watching (0.1.29): lateSpendResult() and patientSubmitter() against the SDK's own scan of
// finalized blocks (@flop-labs/sdk as the tool ships it) on a stand-in chain. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TypeRegistry } from "@polkadot/types";
import { hexToU8a, u8aToHex } from "@polkadot/util";
import { blake2AsHex, cryptoWaitReady } from "@polkadot/util-crypto";
import * as sdk from "@flop-labs/sdk";
import { deps, lateSpendResult, patientSubmitter, signedEraOf, tippedApi } from "../kfa.mjs";

const original = { ...deps };
test.afterEach(() => Object.assign(deps, original));

const HASH = (n) => `0x${n.toString(16).padStart(64, "0")}`;
const TX = `0x${"7a".repeat(32)}`;
const OTHER = `0x${"3c".repeat(32)}`;
const CALL = `0x${"ab".repeat(32)}`;
const SIGNER = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY";
const CHANNEL = `0x${"c1".repeat(32)}`;
const text = (value) => ({ toString: () => String(value) });

/**
 * A chain of finalized blocks the way the SDK's scan reads it. `txs`: block number -> [{ hash, events?, failed? }].
 * `finalized` moves by `step` blocks at every pause (deps.sleep); `nonce` is the signer's at the finalized head.
 */
function chainOf({ finalized, step = 1, txs = {}, nonce = 5, failingReads = new Set(), stall = false } = {}) {
  const state = { finalized, nonce, reads: [], sleeps: [], ms: 1_000_000, views: 0, failed: [] };
  const extrinsicsAt = (n) => [{ hash: { toHex: () => HASH(900000 + n) } }, ...(txs[n] ?? []).map((tx) => ({ hash: { toHex: () => tx.hash } }))];
  const record = (index, section, method, names, values) => ({
    phase: { isApplyExtrinsic: true, asApplyExtrinsic: { toNumber: () => index } },
    event: { section, method, data: Object.assign(values, { names }) },
  });
  const eventsAt = (n) => (txs[n] ?? []).flatMap((tx, i) => {
    const index = i + 1;
    if (tx.failed) return [record(index, "system", "ExtrinsicFailed", ["dispatch_error", "dispatch_info"], [{ toJSON: () => tx.failed }, { toJSON: () => ({}) }])];
    return [
      ...(tx.events ?? [["computeChannel", "ChannelOpened", ["channel_id", "agent", "escrow"], [{ toJSON: () => CHANNEL }, SIGNER, { toJSON: () => "2000000000000000000" }]]]).map(([s, m, names, values]) => record(index, s, m, names, values)),
      record(index, "system", "ExtrinsicSuccess", ["dispatch_info"], [{ toJSON: () => ({}) }]),
    ];
  });
  const numberOf = (hash) => Number(BigInt(hash));
  const api = {
    rpc: { chain: {
      getFinalizedHead: async () => { state.views++; return HASH(state.finalized); },
      getHeader: async (hash) => ({ number: text(hash === undefined ? state.finalized + 2 : numberOf(hash)) }),
      getBlockHash: async (height) => HASH(Number(height)),
      getBlock: async (hash) => {
        const n = numberOf(hash);
        if (n > state.finalized) throw new Error(`block ${n} is not finalized in this stand-in`);
        if (failingReads.has(n)) {
          failingReads.delete(n);
          state.failed.push(n);
          throw new Error("node did not answer");
        }
        state.reads.push(n);
        return { block: { extrinsics: extrinsicsAt(n) } };
      },
    } },
    at: async (hash) => ({ query: { system: {
      events: async () => eventsAt(numberOf(hash)),
      account: async () => ({ nonce: text(state.nonce) }),
    } } }),
    registry: { findMetaError: (bytes) => {
      state.metaError = [...bytes];
      return { section: "computeChannel", name: "MinerCapacityFullyReserved", docs: ["The miner has no free capacity", "for another channel."] };
    } },
  };
  deps.sdk = sdk;
  deps.now = () => state.ms;
  deps.sleep = async (ms) => {
    state.sleeps.push(ms);
    state.ms += ms;
    if (stall === false) state.finalized += step;
  };
  return { api, state };
}
const spendAt = (birth, period = 64n, more = {}) => ({ txHash: TX, signer: SIGNER, accountNonce: 5n, eraBirth: birth, eraPeriod: period, ...more });

test("lateSpendResult: a transaction that got into the last blocks of its era is found once that block is finalized; every block of the era is read once", async () => {
  const { api, state } = chainOf({ finalized: 1060, step: 3, txs: { 1062: [{ hash: OTHER }, { hash: TX }] } });
  const waits = [];
  const late = await lateSpendResult(api, spendAt(1000n), { onWait: (left) => waits.push(left) });
  assert.equal(late.txHash, TX);
  assert.equal(late.blockHash, HASH(1062));
  // The events of this transaction only, in the SDK's own shape (what its send would have returned).
  assert.deepEqual(late.events.map((e) => `${e.section}.${e.method}`), ["computeChannel.ChannelOpened", "system.ExtrinsicSuccess"]);
  assert.equal(late.events[0].data.channelId, CHANNEL);
  assert.equal(late.events[0].data.escrow, "2000000000000000000");
  assert.equal(sdk.computeChannel.spendEventMatches("open", CHANNEL, 2000000000000000000n, late.events), true, "the SDK's journal takes them as this open's success");
  assert.equal(sdk.computeChannel.spendEventMatches("open", CHANNEL, 1n, late.events), false);
  assert.deepEqual(waits, [4], "told once: four blocks of the era were left");
  assert.deepEqual(state.sleeps, [4000]);
  // 1001..1060 in the first look, 1061..1063 in the second; none twice, none past the finalized head.
  assert.deepEqual([...state.reads].sort((a, b) => a - b), Array.from({ length: 63 }, (_, i) => 1001 + i));
  assert.equal(new Set(state.reads).size, state.reads.length);
});

test("lateSpendResult: found at the first look, nothing is waited for", async () => {
  const { api, state } = chainOf({ finalized: 1040, txs: { 1031: [{ hash: TX }] } });
  let told = 0;
  const late = await lateSpendResult(api, spendAt(1000n, 32n), { onWait: () => told++ });
  assert.equal(late.blockHash, HASH(1031));
  assert.equal(told, 0);
  assert.deepEqual(state.sleeps, []);
  assert.ok(state.reads.every((n) => n >= 1001 && n <= 1032), "only the blocks its 32-block era allows");
});

test("lateSpendResult: a block that is not finalized yet does not count; the transaction is taken when its block is", async () => {
  const { api, state } = chainOf({ finalized: 1010, step: 2, txs: { 1015: [{ hash: TX }] } });
  const late = await lateSpendResult(api, spendAt(1000n, 32n));
  assert.equal(late.blockHash, HASH(1015));
  assert.equal(state.sleeps.length, 3, "1010 -> 1012 -> 1014 -> 1016");
  assert.ok(state.finalized >= 1015);
});

test("lateSpendResult: the era ends without the transaction: null, after its last block was read and not before", async () => {
  for (const period of [64n, 32n]) {
    const { api, state } = chainOf({ finalized: 1000 + Number(period) - 6, step: 4 });
    const waits = [];
    const late = await lateSpendResult(api, spendAt(1000n, period), { onWait: (left) => waits.push(left) });
    assert.equal(late, null);
    assert.deepEqual(waits, [6]);
    assert.equal(Math.max(...state.reads), 1000 + Number(period), `read through the era's end (${period})`);
    assert.equal(Math.min(...state.reads), 1001);
    assert.equal(state.sleeps.length, 2, "two pauses: the head had to pass the era's end");
  }
});

test("lateSpendResult: a scan that gives no verdict once the era is over ends the wait: there is no later block to look at", async () => {
  const { api, state } = chainOf({ finalized: 1040 });
  let asked = 0;
  deps.sdk = { ...sdk, computeChannel: { ...sdk.computeChannel, finalizedTransactionOutcome: async () => { asked++; return { phase: "pending" }; } } };
  assert.equal(await lateSpendResult(api, spendAt(1000n, 32n)), null);
  assert.equal(asked, 1);
  assert.deepEqual(state.sleeps, []);
});

test("lateSpendResult: the nonce went to another transaction: it can never land, and that is known before the era ends", async () => {
  const { api, state } = chainOf({ finalized: 1010, nonce: 6 });
  const late = await lateSpendResult(api, spendAt(1000n));
  assert.equal(late, null);
  assert.deepEqual(state.sleeps, []);
  assert.equal(Math.max(...state.reads), 1010);
});

test("lateSpendResult: found with a failed call, it is thrown as the SDK throws it, with the chain's words", async () => {
  const { api, state } = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX, failed: { module: { index: 51, error: "0x05000000" } } }] } });
  let built = 0;
  const call = () => { built++; return { method: { hash: { toHex: () => CALL } } }; };
  await assert.rejects(lateSpendResult(api, spendAt(1000n), { call }), (error) => {
    assert.ok(error instanceof sdk.FinalizedTransactionError, "the SDK's own error: its journal takes it as a final failure");
    assert.equal(error.code, "TRANSACTION_FINALIZED_FAILED");
    assert.equal(error.message, "computeChannel.MinerCapacityFullyReserved: The miner has no free capacity for another channel.");
    assert.equal(error.txHash, TX);
    assert.equal(error.blockHash, HASH(1063));
    assert.equal(error.callHash, CALL);
    assert.equal(error.signerAddress, SIGNER);
    return true;
  });
  assert.deepEqual(state.metaError, [51, 5], "pallet and error index");
  assert.equal(built, 1);
  // Without the call (or the SDK's class) it is still a final failure, in plain form; an error that is no module's keeps its JSON.
  const plain = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX, failed: { token: "FundsUnavailable" } }] } });
  await assert.rejects(lateSpendResult(plain.api, spendAt(1000n)), (error) => {
    assert.equal(error instanceof sdk.FinalizedTransactionError, false);
    assert.equal(error.code, "TRANSACTION_FINALIZED_FAILED");
    assert.equal(error.message, 'Tx failed: {"token":"FundsUnavailable"}');
    assert.equal(error.txHash, TX);
    return true;
  });
});

test("lateSpendResult: a read the node did not answer is asked again; the block it failed on is not skipped", async () => {
  const { api, state } = chainOf({ finalized: 1020, step: 1, txs: { 1017: [{ hash: TX }] }, failingReads: new Set([1017]) });
  const late = await lateSpendResult(api, spendAt(1000n, 32n));
  assert.equal(late.blockHash, HASH(1017));
  assert.deepEqual(state.failed, [1017]);
  assert.equal(state.sleeps.length, 1, "one pause, then the same blocks again");
});

test("lateSpendResult: a chain that stops finalizing is not waited for longer than the limit; without the SDK's scan nothing is waited for at all", async () => {
  const { api, state } = chainOf({ finalized: 1030, stall: true });
  const late = await lateSpendResult(api, spendAt(1000n), { giveUpMs: 20_000 });
  assert.equal(late, null);
  assert.equal(state.sleeps.length, 5, "4 s steps until 20 s have passed");
  assert.equal(state.reads.length, 30, "the blocks that were there, once");
  // An SDK without the scan (an older one, a stand-in): the SDK's own error stands.
  const bare = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX }] } });
  deps.sdk = { ...sdk, computeChannel: { ...sdk.computeChannel, finalizedTransactionOutcome: undefined } };
  assert.equal(await lateSpendResult(bare.api, spendAt(1000n)), null);
  assert.deepEqual([bare.state.reads, bare.state.sleeps, bare.state.views], [[], [], 0], "not a read, not a pause");
});

// ---------- patientSubmitter ----------

const timeout = (status = "Timeout") => new sdk.TransactionUnconfirmedError(TX, status);
/** A submitter whose prepare() hands out one signed spend; `send` is how its broadcast ends. */
function submitterOf(send, prepared = {}) {
  const calls = [];
  const submitter = {
    api: { tx: { computeChannel: { openChannel: (...args) => ({ args, method: { hash: { toHex: () => CALL } } }) } } },
    signer: { address: SIGNER },
    get payer() { return this.signer.address; },
    whoAmI() { return this; },
    async prepare(pallet, method, args, ...more) {
      calls.push([pallet, method, args, ...more]);
      return { txHash: TX, signer: SIGNER, accountNonce: 5n, eraBirth: 1000n, eraPeriod: 64n, feeBound: undefined, send, ...prepared };
    },
  };
  return { submitter, calls };
}

test("patientSubmitter: an open whose watch ended with Timeout is waited for and the session gets what the SDK's send would have given", async () => {
  const { api, state } = chainOf({ finalized: 1061, step: 2, txs: { 1063: [{ hash: TX }] } });
  let sends = 0;
  const { submitter, calls } = submitterOf(async () => { sends++; throw timeout(); });
  const heard = [];
  const patient = patientSubmitter(submitter, api, (what, info) => heard.push([what, info]));
  // The rest of the submitter is the submitter.
  assert.equal(patient.payer, SIGNER);
  assert.ok(patient.api === submitter.api);
  assert.ok(patient.whoAmI() === submitter, "its methods run on the submitter itself");
  const prepared = await patient.prepare("computeChannel", "openChannel", ["miner", 2n]);
  assert.deepEqual(calls, [["computeChannel", "openChannel", ["miner", 2n]]]);
  assert.equal(prepared.txHash, TX);
  assert.equal(prepared.eraBirth, 1000n);
  assert.equal(prepared.eraPeriod, 64n, "the SDK's era: the tool signed nothing shorter here");
  assert.equal(prepared.accountNonce, 5n);
  const result = await prepared.send();
  assert.equal(sends, 1, "broadcast once");
  assert.equal(result.txHash, TX);
  assert.equal(result.blockHash, HASH(1063));
  assert.equal(result.events[0].data.channelId, CHANNEL);
  assert.deepEqual(heard.map(([what]) => what), ["prepared", "late", "landed"]);
  assert.deepEqual(heard[0][1], { method: "openChannel", txHash: TX, eraBirth: 1000n, eraPeriod: 64n });
  assert.deepEqual(heard[1][1], { method: "openChannel", status: "Timeout", blocksLeft: 3 });
  assert.deepEqual(heard[2][1], { method: "openChannel", blockHash: HASH(1063) });
  assert.equal(state.sleeps.length, 1);
});

test("patientSubmitter: a send that was confirmed in time is passed on untouched, with no look at the chain", async () => {
  const { api, state } = chainOf({ finalized: 1010 });
  const given = { txHash: TX, events: [{ section: "computeChannel", method: "ChannelOpened", data: {} }], blockHash: HASH(1005) };
  const { submitter } = submitterOf(async () => given);
  const heard = [];
  const prepared = await patientSubmitter(submitter, api, (what) => heard.push(what)).prepare("computeChannel", "openChannel", ["miner"]);
  assert.ok((await prepared.send()) === given);
  assert.deepEqual(heard, ["prepared"]);
  assert.equal(state.views, 0);
});

test("patientSubmitter: the era ended without the transaction, or the node never took it, or the call failed: the SDK's own error stands", async () => {
  // Never included: the same error object the SDK threw, once the era is over.
  const gone = chainOf({ finalized: 1060, step: 5 });
  const error = timeout();
  const heard = [];
  const lost = await patientSubmitter(submitterOf(async () => { throw error; }).submitter, gone.api, (what) => heard.push(what)).prepare("computeChannel", "openChannel", ["miner"]);
  await assert.rejects(lost.send(), (thrown) => thrown === error);
  assert.deepEqual(heard, ["prepared", "late"]);
  assert.ok(gone.state.finalized >= 1064);
  // The status sits in a cause: still found.
  const wrapped = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX }] } });
  const inCause = await patientSubmitter(submitterOf(async () => { throw new Error("open failed", { cause: timeout("Dropped") }); }).submitter, wrapped.api).prepare("computeChannel", "openChannel", ["miner"]);
  assert.equal((await inCause.send()).blockHash, HASH(1063));
  // SubmissionError: the node refused the transaction, it is in no pool. And any other error is an outcome already.
  for (const thrown of [timeout("SubmissionError"), new sdk.FinalizedTransactionError("computeChannel.X: y", TX, HASH(1001), SIGNER, CALL), new Error("refusing to sign a spend")]) {
    const quiet = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX }] } });
    const prepared = await patientSubmitter(submitterOf(async () => { throw thrown; }).submitter, quiet.api).prepare("computeChannel", "openChannel", ["miner"]);
    await assert.rejects(prepared.send(), (e) => e === thrown);
    assert.equal(quiet.state.views, 0, "the chain was not asked");
  }
  // Found with a failed call: the SDK's final-failure error, not the timeout.
  const failed = chainOf({ finalized: 1070, txs: { 1063: [{ hash: TX, failed: { module: { index: 51, error: "0x05000000" } } }] } });
  const bad = await patientSubmitter(submitterOf(async () => { throw timeout(); }).submitter, failed.api).prepare("computeChannel", "openChannel", ["miner", 1n]);
  await assert.rejects(bad.send(), (e) => e instanceof sdk.FinalizedTransactionError && e.callHash === CALL && /MinerCapacityFullyReserved/.test(e.message));
});

test("patientSubmitter: the spend is handed to the SDK with the lifetime the tool really signed it for, and the wait ends with that era", async () => {
  // A transaction signed through tippedApi the way the SDK signs an open: its 64-block era is cut to 32 and noted by hash.
  const SHORT = `0x${"5e".repeat(32)}`;
  const made = [];
  const chainApi = {
    rpc: { chain: { getHeader: async (hash) => ({ number: text(hash === undefined ? 1001 : 1000) }) } },
    registry: { createType: (type, value) => { made.push([type, value]); return { type, ...value }; } },
    tx: { computeChannel: { openChannel: () => ({ hash: { toHex: () => SHORT }, async signAsync(account, options) { this.signedWith = options; return this; } }) } },
  };
  const tx = tippedApi(chainApi, 0n).tx.computeChannel.openChannel("miner");
  await tx.signAsync("pair", { nonce: "5", blockHash: "0xhead", era: { isMortalEra: true, asMortalEra: { period: text(64), phase: text(1000 % 64) } } });
  assert.deepEqual(made, [["ExtrinsicEra", { current: 1000, period: 32 }]]);
  assert.deepEqual(tx.signedWith.era, { type: "ExtrinsicEra", current: 1000, period: 32 });
  assert.equal(signedEraOf(SHORT), 32);
  // The SDK still says 64 (it asked for 64); what goes to its journal is 32.
  const { api, state } = chainOf({ finalized: 1030, step: 1 });
  const { submitter } = submitterOf(async () => { throw new sdk.TransactionUnconfirmedError(SHORT, "Timeout"); }, { txHash: SHORT });
  const heard = [];
  const prepared = await patientSubmitter(submitter, api, (what, info) => heard.push([what, info])).prepare("computeChannel", "openChannel", ["miner"]);
  assert.equal(prepared.eraPeriod, 32n);
  assert.equal(heard[0][1].eraPeriod, 32n);
  await assert.rejects(prepared.send(), /Transaction outcome unconfirmed/);
  assert.equal(Math.max(...state.reads), 1032, "nothing was read past the 32-block era");
  assert.equal(state.sleeps.length, 2, "1030 -> 1031 -> 1032: over");
  assert.equal(heard[1][1].blocksLeft, 2);
});

test("patientSubmitter: what is not a journaled spend is left alone", async () => {
  const { api } = chainOf({ finalized: 1010 });
  assert.equal(patientSubmitter(null, api), null);
  const plain = { submit: async () => "sent" };
  assert.ok(patientSubmitter(plain, api) === plain, "a submitter without prepare()");
  // A prepared spend that does not say its era (not the SDK's shape): handed on as it came.
  const odd = { txHash: TX, send: async () => "x" };
  const prepared = await patientSubmitter({ prepare: async () => odd }, api).prepare("computeChannel", "openChannel", []);
  assert.ok(prepared === odd);
});

// ---------- the SDK's own session on top of it ----------

const MINER = "5FNcP6DJeVoxipbzDsv77sHPQQnB93JcRK4yWnA4857pnJhU";
const GENESIS = `0x${"9e".repeat(32)}`;
const IDENTITY = { requestedSlug: "qwen/qwen3-14b", modelHash: new Uint8Array(32).fill(1), measuredRoot: new Uint8Array(32).fill(2), decodePolicyHash: new Uint8Array(32).fill(3), precision: "FP16" };

/**
 * The SDK's LongSession, FlopChainSubmitter, FileSpendJournal and 120 s watch, all real, on a stand-in chain and miner.
 * The chain takes a transaction in block `landsAt(era)` of its lifetime (null: never) and makes `blocksIn120s` blocks
 * while the SDK watches. The session's first turn buys the channel; the miner's connection is where the test stops it.
 */
async function realSession(t, { patient, blocksIn120s, landsAt }) {
  await cryptoWaitReady();
  const dir = mkdtempSync(join(tmpdir(), "kfa-late-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = { finalized: 1000, ms: 5_000_000, sent: [], sleeps: 0 };
  const registry = new TypeRegistry();
  const hashOf = (n) => ({ toHex: () => HASH(n), toString: () => HASH(n) });
  const numberOf = (hash) => Number(BigInt(String(hash)));
  const landed = (n) => state.sent.filter((x) => x.block === n);
  const field = (value) => ({ toJSON: () => value });
  const api = {
    registry, consts: { system: { blockHashCount: text(4096) }, babe: { expectedBlockTime: text(1000) } },
    rpc: {
      chain: {
        getFinalizedHead: async () => hashOf(state.finalized),
        getHeader: async (hash) => ({ number: text(hash === undefined ? state.finalized + 2 : numberOf(hash)) }),
        getBlockHash: async (height) => hashOf(Number(height)),
        getBlock: async (hash) => ({ block: { extrinsics: [{ hash: { toHex: () => OTHER } }, ...landed(numberOf(hash)).map((x) => ({ hash: { toHex: () => x.txHash } }))] } }),
      },
      system: { accountNextIndex: async () => text(5) },
    },
    at: async (hash) => ({ query: {
      timestamp: { now: async () => text(Date.now()) },
      system: {
        events: async () => landed(numberOf(hash)).map((x, i) => ({
          phase: { isApplyExtrinsic: true, asApplyExtrinsic: { toNumber: () => i + 1 } },
          event: { section: "computeChannel", method: "ChannelOpened", data: Object.assign([field(x.channel), field(x.measuredRoot), field(x.escrow)], { names: ["channel_id", "measured_root", "escrow"] }) },
        })),
        account: async () => ({ nonce: text(landed(state.finalized).length > 0 || state.sent.some((x) => x.block !== null && x.block <= state.finalized) ? 6 : 5) }),
      },
    } }),
    tx: { computeChannel: { openChannel: (...args) => {
      const tx = {
        args, method: { hash: { toHex: () => CALL } }, hash: { toHex: () => tx.txHash },
        async signAsync(_account, options) {
          tx.options = options;
          tx.txHash = blake2AsHex(`${options.nonce}|${options.era.toHex()}|${options.tip ?? 0}`);
          return tx;
        },
        // Taken by the node, then two minutes without a word: the SDK's watch ends with "Timeout".
        async send() {
          const mortal = tx.options.era.asMortalEra;
          const birth = mortal.birth(state.finalized);
          const at = landsAt(mortal.period.toNumber());
          const entry = journal.state().entries.at(-1);
          state.sent.push({ txHash: tx.txHash, birth, period: mortal.period.toNumber(), block: at === null ? null : birth + at, channel: entry.channel, escrow: entry.amount, measuredRoot: u8aToHex(args[2]), agentKey: args[6], options: tx.options });
          setImmediate(() => {
            state.finalized += blocksIn120s;
            t.mock.timers.tick(120_000);
          });
          return () => {};
        },
      };
      return tx;
    } } },
  };
  deps.sdk = sdk;
  deps.now = () => state.ms;
  deps.sleep = async (ms) => {
    state.sleeps++;
    state.ms += ms;
    state.finalized += 2;
  };
  const cc = sdk.computeChannel;
  const journal = new cc.FileSpendJournal(join(dir, "sessions"), GENESIS, SIGNER, { payersRoot: join(dir, "payers") });
  const signer = { address: SIGNER };
  const heard = [];
  const submitter = patient
    ? patientSubmitter(new cc.FlopChainSubmitter(tippedApi(api, 100000000000000000n), signer, true), api, (what) => heard.push(what))
    : new cc.FlopChainSubmitter(api, signer, true);
  const enclaveKey = new Uint8Array(32).fill(7);
  const reader = cc.createJournalChainReader({ ...api, at: async (hash) => ({ query: { ...(await api.at(hash)).query, computeChannel: { channels: async () => ({ isSome: false }) } } }) });
  const runtime = {
    genesisHash: hexToU8a(GENESIS), blockMs: 1000n, basePerTurn: 1000n, maxSettlementTurns: 512, unconsented: { maxBlocks: 7200n, tariff: 41335978835n },
    assertModelIdentity: async () => {}, assertMinerAdmitted: async () => 128000n, modelPricePerGn: async () => 20000000000n,
    capacity: async () => ({ fits: true, rate: 8000n, cap: 128000n }), finalizedBlock: async () => BigInt(state.finalized),
    offers: async () => [], offerFeeProfile: async () => "none", offerNonceUsed: async () => false, pause: async () => {},
    infoProof: async () => ({ minerAddress: MINER, enclaveKey, maxUnackedGn: 1n }),
    txOutcome: reader.txOutcome,
    channel: async (id) => {
      const x = state.sent.find((one) => one.channel === u8aToHex(id) && one.block !== null && one.block <= state.finalized);
      return { block: BigInt(state.finalized), channel: x === undefined ? null : {
        state: "Open", miner: MINER, agentKey: x.agentKey, enclaveKey, modelHash: IDENTITY.modelHash, measuredRoot: IDENTITY.measuredRoot, decodePolicyHash: IDENTITY.decodePolicyHash,
        precision: IDENTITY.precision, escrow: BigInt(x.escrow), snapshotCap: 8000n, currentCap: 128000n, openedAt: BigInt(x.block), authoredOpenedAt: BigInt(x.block), maxDuration: 3600n, pricePerGn: 20000000000n,
      } };
    },
    connect: async () => { throw new Error("the miner is asked: the test ends here"); },
  };
  const session = await cc.LongSession.open({
    api, submitter, journal, miner: MINER, endpoint: "https://miner.example.org", modelIdentity: IDENTITY, windowSeconds: 3600, maxLockSeconds: 3601, maxTurns: 40, turnTimeoutSeconds: 300,
    maxChannelPlanck: 3n * 10n ** 18n, topUpPlanck: "required", minChannelPlanck: 2n * 10n ** 18n, budgetPlanck: 4n * 10n ** 18n, worstCaseTurnGn: () => 1500000n, enclaveKey, runtime, maxFeeMultiplierRaw: 0n,
  });
  const ended = await session.turn({ version: "flop.chat-turn.v1", model: "qwen/qwen3-14b", messages: [{ role: "user", content: "hello" }], max_tokens: 16 }, { requestId: "one-1" }).then(() => null, (error) => error);
  return { state, journal, session, heard, ended };
}
const LAST_BLOCKS = (period) => period - 2; // what this network does with every transaction while it is full

test("the SDK's own session, blocks of 2.1 s, without the change: the open is given up five blocks before it lands, and its channel is left behind", async (t) => {
  // 27 December as it was: 57 blocks in the SDK's 120 s, a 64-block open that lands in its 62nd block.
  const before = await realSession(t, { patient: false, blocksIn120s: 57, landsAt: LAST_BLOCKS });
  assert.match(before.ended.message, /^Transaction outcome unconfirmed \(Timeout, 0x/);
  assert.equal(before.state.sent[0].period, 64);
  assert.deepEqual([before.state.finalized, before.state.sent[0].block], [1057, 1062], "given up at 1057; the channel opens at 1062");
  assert.equal(before.journal.state().entries[0].status, "ambiguous");
  assert.equal(before.journal.state().entries[0].eraPeriod, "64");
  await before.session.close().catch(() => {});
});

test("the SDK's own session, blocks of 2.1 s, with the change: 32 blocks are over well inside the SDK's watch, and one that is still late is found", async (t) => {
  // The open now lives 32 blocks. Here the SDK hears nothing for its 120 s all the same: the chain is asked, and it is there.
  const { state, journal, session, heard, ended } = await realSession(t, { patient: true, blocksIn120s: 57, landsAt: LAST_BLOCKS });
  assert.equal(ended.message, "the miner is asked: the test ends here", "the session went on past its open");
  assert.equal(state.sent.length, 1, "broadcast once");
  const [sent] = state.sent;
  assert.deepEqual([sent.period, sent.birth, sent.block], [32, 1000, 1030]);
  assert.equal(sent.options.tip, 100000000000000000n);
  assert.equal(sent.options.nonce, "5");
  assert.deepEqual(heard, ["prepared", "landed"], "found at the first look");
  assert.equal(state.sleeps, 0);
  const [entry] = journal.state().entries;
  assert.equal(entry.status, "succeeded", "the SDK's journal took it as this open's success");
  assert.deepEqual([entry.eraBirth, entry.eraPeriod, entry.txHash], ["1000", "32", sent.txHash]);
  assert.match(journal.state().channels[0].note, /the miner is asked: the test ends here/);
  await session.close();
});

test("the SDK's own session, blocks of 4 s: a 32-block open outlives the SDK's watch too; it is waited for and the session reaches the miner", async (t) => {
  const { state, journal, session, heard, ended } = await realSession(t, { patient: true, blocksIn120s: 28, landsAt: LAST_BLOCKS });
  assert.equal(ended.message, "the miner is asked: the test ends here");
  assert.deepEqual(heard, ["prepared", "late", "landed"]);
  assert.equal(state.sleeps, 1, "1028 -> 1030");
  assert.equal(journal.state().entries[0].status, "succeeded");
  await session.close();
});

test("the SDK's own session: an open that gets into no block is dead after its 32 blocks, and the SDK's journal is free for the next one", async (t) => {
  const { state, journal, session, heard, ended } = await realSession(t, { patient: true, blocksIn120s: 28, landsAt: () => null });
  assert.match(ended.message, /^Transaction outcome unconfirmed \(Timeout, 0x/, "the SDK's own error");
  assert.deepEqual(heard, ["prepared", "late"]);
  assert.equal(state.finalized, 1032, "watched to the end of its era, and no further");
  assert.equal(journal.state().entries[0].status, "ambiguous");
  // The SDK's own reconcile reads the same 32 blocks and settles the spend: nothing was paid, no channel was opened.
  const report = await session.close();
  assert.deepEqual(report.unresolved, []);
  assert.equal(report.channels[0].state, "closed");
  await journal.acquire();
  assert.equal(journal.state().entries[0].status, "dead");
  await journal.release();
});
