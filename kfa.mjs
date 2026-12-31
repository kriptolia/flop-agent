#!/usr/bin/env node
// kfa.mjs: Kriptolia FLOP Agent for FLOP Testnet.
// Spends your test FLOP on verified inference from your own wallet: it picks the least busy working
// miner, pays it through a direct compute channel with the official @flop-labs/sdk, journals every
// channel before it is submitted, and refunds (or finalizes) channels that get stuck.
// Commands: miners | status | claim | spend | recover. See README.md.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, decodeAddress, blake2AsHex } from "@polkadot/util-crypto";
import { hexToU8a, u8aToHex } from "@polkadot/util";
import * as sdk from "@flop-labs/sdk";
import {
  TESTNET_GENESIS, PROMPTS, parseFlop, formatFlop, maxBig, minBig, parseArgs, positiveInt, extractMinerPairs,
  summarizeFlopscan, flopscanGate, rankCandidates, sizeEscrow, recoveryAction, promptFor, cleanReply, makeT, reasonText, summarizeSkipped,
  parseMinimumEscrow, unknownOptions, nextClaimNonce, nonceFloorFrom, claimFetch, receiptAnswerCount, deadReceiptMinutes, newerVersion, multiplierText,
  LONG_BRIEF, LONG_FIRST_BRIEF, LONG_NO_ANSWER, planLongSession, attentionPerMillion, turnGnEstimate, turnMessages, historyText, identityFromWire, valueTier, longSessionOutlook, servedAgents, spreadLeaders, endsLikeOurs, turnedAway, typicalGn, expectedGn,
  minerAddressesIn, busyDirectoryRow, modelGnPerToken,
} from "./lib.mjs";
import { taskAt, taskOffset, taskSummary, followUpsFor, warmUpFor, estimateTokens } from "./tasks.mjs";

export const VERSION = "0.1.31";
const RPC_DEFAULT = "wss://testnet.flop.network";
// Community WebSocket endpoints, tried in this order only when the official one does not connect and no --rpc was
// given (the official one dropped about a third of its connections from 20 December). The SDK refuses any chain but
// the FLOP Testnet, and transactions are signed on this computer, so an endpoint only relays them. flop-fast-index is
// left out: it takes transactions only for sessions with its own miners.
const RPC_BACKUPS = ["wss://flop-testnet-rpc.publicnode.com", "wss://flop-testnet-rpc.rubynodes.io"];
const FLOPSCAN = "https://testnet.flopscan.io";
const GATEWAY = "https://gateway.testnet.flop.network";
const GITHUB_ISSUES = [1884, 1338];
const GITHUB_MAX_PAGES = 12; // 100 comments each; 8 on 22 December
const DIRECTORY = "https://hayesfloptribe.com"; // the community's miner endpoint directory (flop-labs/network #2919)
const DIRECTORY_PAGE = 500;
const DIRECTORY_MAX = 3000;
const DIRECTORY_FULL_TIMEOUT_MS = 45000; // the directory's full list: 6.5 MB on 26 December
const DIRECTORY_FULL_BYTES = 32 * 1024 * 1024;
const LARGE_MODEL = /(?:14|27|30|32)b/i; // the models whose turns are worth a multi-turn session
const CAPACITY_RETRY_MS = 60e3;
const CHAIN_READS = 8; // miners whose capacity is read at the same time
const CHAIN_READS_BESIDE = 4; // while sessions run: they read the same node
const LOOK_FRESH_MS = 5 * 60e3; // the sessions that start side by side share one look at the miners for this long
// A look at all the miners (800 on 23 December) takes minutes, four to five beside running sessions, and keeps the one
// RPC node busy. For this long after one, a new multi-turn session looks again only at that many of its best miners, each
// checked in full. With fewer to look at, or fewer left that can serve, all are looked at.
const LOOK_WHOLE_MS = 90 * 60e3;
const LOOK_AGAIN = 40;
const LOOK_AGAIN_LEAST = 10;
const LOOK_AGAIN_LEFT = 3;
const PROBES_AT_ONCE = 24;
const PROBE_TIMEOUT_MS = 10000; // a miner slower than this to say who it is is no choice for a paid session
const SILENT_ENDPOINT_MS = 60 * 60e3; // one that did not answer at all is asked again after this long, in the same run
const SESSION_SECONDS = 1200;
const BLOCK_SECONDS = 1.16;
const FEE_RESERVE = parseFlop("0.03");
const YOUNG_MS = 10 * 60e3;
const STALL_BLOCKS = 300n;
const FLOPSCAN_CACHE_MS = 30 * 60e3;
const MINIMUM_MEMORY_MS = 24 * 3600e3;
const FAUCET_ATTEMPTS = 4;
// One faucet try a minute: the claims reported to land on 1 Dec (flop-labs/network#2203) came at this pace, and
// with /chain read once per run it is about one request a minute, far below the edge rate limit (15 s drew a 429).
const CLAIM_SPACING_SECONDS = 60;
const MAX_RETRY_MINUTES = 720; // --retry-minutes: long enough for a night
// "Capacity full" in front of the faucet: the same signed request goes again after the faucet's Retry-After, but not
// sooner than its per-IP cooldown (10 s, /limits) and not later than once a minute.
const IP_COOLDOWN_SECONDS = 10;
// The fee ceiling a user may set with --max-fee-multiplier: the runtime caps the multiplier at 100x (1014049).
const MAX_FEE_CEILING = 100;
const FIXED = 10n ** 18n; // FixedU128 scale of the fee multiplier
// FLOP's SDK opens no new session above 50x by default; we do not recommend spending above it either.
const RECOMMENDED_FEE_CEILING_RAW = 50n * FIXED;
// The tip the tool adds to a channel open. When the network is busy its blocks fill with tipped transactions and one
// without a tip waits out its life in the pool (24 December: 2,859 of the 2,860 transactions in 14 blocks carried a tip,
// and nine of our eleven untipped opens never got into a block). Until the network upgrade of 31 December (runtime
// 1014062) a tip above 0.047 FLOP moved an open no further ahead: its priority was kept in 64 bits and stopped there.
// Since then a larger tip does go first, weighed against how much of a block the call takes. Measured that morning over
// 61 blocks: opens with 0.09 to 0.11 FLOP got in after 7 blocks in the median, nine in ten within 12; with 0.2 to 0.5
// after 5. So the default stays, and a run whose opens do not get in is told a higher one, up to ENOUGH_TIP.
const DEFAULT_TIP = "0.1";
const ENOUGH_TIP = "0.5";
const MAX_TIP = "1";
// A refund takes more of a block than an open, so it needs more to go equally far ahead: of 422 refunds that got into a
// block that morning the lowest tip was 0.108, and a tenth had less than 0.17. It gets twice the run's tip and at most
// this: one that does not get in costs nothing and goes out again in the next run, and a large tip would make the refund
// of a small channel never worth sending.
const REFUND_TIP = "0.2";
let txTipRaw = 0n; // this run's tip on a channel open, from --tip
const refundTip = () => minBig(txTipRaw * 2n, parseFlop(REFUND_TIP));
const shortFlop = (raw) => formatFlop(raw, 2).replace(/\.?0+$/, "");
/** The tip to name when opens do not get into a block: the default, else twice the run's; null when that is high already. */
const moreTip = () => {
  if (txTipRaw >= parseFlop(ENOUGH_TIP)) return null;
  return txTipRaw < parseFlop(DEFAULT_TIP) ? DEFAULT_TIP : shortFlop(minBig(txTipRaw * 2n, parseFlop(ENOUGH_TIP)));
};

/** --tip: the FLOP added as a tip to a channel open; 0 turns tips off. */
function tipOption(opts, t) {
  const value = opts.tip ?? DEFAULT_TIP;
  try {
    if (typeof value !== "string") throw new Error("--tip without an amount");
    const raw = parseFlop(value, "--tip");
    if (raw > parseFlop(MAX_TIP)) throw new Error("--tip above the most the tool adds");
    return raw;
  } catch {
    throw new Error(t("badTip", { value: String(value), max: MAX_TIP }));
  }
}

// A transaction's lifetime, in blocks. Under load this chain takes a transaction in the last block or two of its era,
// whatever its tip: on 26 and 27 December 64-block eras got in at 62-63 blocks, 32 at 31, 16 at 14-15, 512 at 510,
// without exception. The SDK signs a multi-turn open for 64 blocks and watches it for 120 seconds; @polkadot/api gives
// every other call 512 here (five minutes at the runtime's block time of 1 s). With blocks of 2 s that is over two
// minutes for the open, so the watch ended before it landed every time, and seventeen for a single-question open or a
// refund. 32 blocks is about a minute, and the SDK's own short era (LOCAL_DELEGATE_ERA_PERIOD). KFA_TX_ERA=0 leaves
// the lifetimes as the SDK and the library set them; 16 and 64 are taken too.
export const TX_ERA_BLOCKS = 32;
let txEraBlocks = TX_ERA_BLOCKS;
/** KFA_TX_ERA as a number of blocks: 0, 16, 32 or 64; anything else is the tool's own. */
export function txEraSetting(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return ["0", "16", "32", "64"].includes(text) ? Number(text) : TX_ERA_BLOCKS;
}
// The lifetimes the tool put on what the SDK signed, by transaction hash: what a spend's journal entry and the wait
// for it go by.
const signedEras = new Map();
const SIGNED_ERAS_KEPT = 64;
function noteSignedEra(hash, blocks) {
  if (typeof hash !== "string") return;
  signedEras.set(hash, blocks);
  while (signedEras.size > SIGNED_ERAS_KEPT) signedEras.delete(signedEras.keys().next().value);
}
/** The lifetime in blocks the tool signed transaction `hash` for; null when it left the SDK's. */
export const signedEraOf = (hash) => signedEras.get(hash) ?? null;

/**
 * The era to sign with in place of the SDK's (`options.era`: mortal, born at the block `options.blockHash` names): the
 * same birth block, `blocks` long. Null leaves the SDK's: it is no longer than that, it is not born where the options
 * say, the node's best block is already a quarter of the short era past its birth (finality lags, and a short era
 * would be half spent before the transaction is out), or the chain could not be asked.
 */
async function shorterEra(api, options, blocks) {
  try {
    const era = options?.era;
    if (!(blocks > 0) || era === null || typeof era !== "object" || era.isMortalEra !== true) return null;
    if (options.blockHash === undefined || options.blockHash === null) return null;
    const period = Number(era.asMortalEra.period.toString());
    const phase = Number(era.asMortalEra.phase.toString());
    if (!Number.isSafeInteger(period) || !Number.isSafeInteger(phase) || period <= blocks || period % blocks !== 0) return null;
    const [born, best] = await Promise.all([api.rpc.chain.getHeader(options.blockHash), api.rpc.chain.getHeader()]);
    const birth = Number(born.number.toString());
    const head = Number(best.number.toString());
    if (!Number.isSafeInteger(birth) || !Number.isSafeInteger(head) || birth % period !== phase) return null;
    if (head < birth || head - birth >= blocks / 4) return null;
    return api.registry.createType("ExtrinsicEra", { current: birth, period: blocks });
  } catch {
    return null;
  }
}

/**
 * The api the SDK builds this wallet's channel transactions from, with a tip on each of them (the run's tip on an open,
 * unless `tip` says otherwise: an amount, or a function asked each time) and a short lifetime (`era` blocks, the run's
 * unless given; 0 leaves it alone); with neither, the api itself. The SDK signs a channel open with
 * tx.signAsync(signer, { nonce, blockHash, era }) and sends the other calls with tx.signAndSend(signer, callback): the
 * tip and the lifetime go into those options, and nothing else is touched. An open keeps the block its era was born
 * at (see shorterEra); the other calls get theirs from the library, as before. The transaction itself is not wrapped
 * (its hash is read from private state), it gets two methods of its own.
 * FLOP's SDK (0.18.0) insists on a tipless open only in two modes the tool does not use: a browser's local delegate
 * (prepareMortal, 32-block era) and wallet fee evidence (createJournalChainReader with walletEvidence).
 */
export function tippedApi(api, tip = () => txTipRaw, pallets = ["computeChannel"], era = () => txEraBlocks) {
  const tips = typeof tip === "function" || (typeof tip === "bigint" && tip > 0n);
  const eraNow = typeof era === "function" ? era : () => era;
  const lifetime = () => {
    const blocks = Number(eraNow());
    return Number.isSafeInteger(blocks) && blocks > 0 ? blocks : 0;
  };
  if (tips === false && lifetime() === 0) return api;
  const now = typeof tip === "function" ? tip : () => (tips ? tip : 0n);
  const withTip = (tx) => {
    if (tx === null || typeof tx !== "object" || typeof tx.signAsync !== "function") return tx;
    const tipRaw = now(); // read when the transaction is built: a run may raise its tip between two opens
    const tipped = typeof tipRaw === "bigint" && tipRaw > 0n ? { tip: tipRaw } : {};
    const blocks = lifetime();
    if (tipped.tip === undefined && blocks === 0) return tx;
    const signAsync = tx.signAsync.bind(tx);
    tx.signAsync = async (account, options) => {
      const short = blocks > 0 ? await shorterEra(api, options, blocks) : null;
      const signed = await signAsync(account, { ...(options ?? {}), ...(short === null ? {} : { era: short }), ...tipped });
      if (short !== null) noteSignedEra(tx.hash?.toHex?.(), blocks);
      return signed;
    };
    if (typeof tx.signAndSend === "function") {
      const signAndSend = tx.signAndSend.bind(tx);
      // A lifetime the caller chose stands.
      const lived = (options) => (blocks > 0 && options?.era === undefined ? { era: blocks } : {});
      tx.signAndSend = (account, first, second) => (typeof first === "function" || first === undefined || first === null
        ? signAndSend(account, { ...lived(null), ...tipped }, first ?? undefined)
        : signAndSend(account, { ...first, ...lived(first), ...tipped }, second));
    }
    return tx;
  };
  const section = (calls) => new Proxy(calls, {
    get(target, method) {
      const make = Reflect.get(target, method);
      if (typeof make !== "function") return make;
      // Still the chain's own function (its meta and call index stay within reach); only what it returns gets the tip.
      return new Proxy(make, { apply: (fn, _self, args) => withTip(Reflect.apply(fn, target, args)) });
    },
  });
  const calls = (tx) => new Proxy(tx, {
    get(target, pallet) {
      const own = Reflect.get(target, pallet);
      return pallets.includes(pallet) && own !== null && typeof own === "object" ? section(own) : own;
    },
    apply: (fn, _self, args) => Reflect.apply(fn, api, args),
  });
  return new Proxy(api, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (prop === "tx") return value !== null && (typeof value === "object" || typeof value === "function") ? calls(value) : value;
      // The api's own methods run on the api itself, and keep whatever hangs on them.
      return typeof value === "function" ? new Proxy(value, { apply: (fn, _self, args) => Reflect.apply(fn, target, args) }) : value;
    },
  });
}
// A dropped connection to the public RPC: the provider reconnects by itself; chain reads wait this long for it.
const RPC_RETRY_MS = 15 * 60e3;
const RPC_RETRY_STEP_MS = 15000;
// The public node also turns requests away when a client (or everyone) asks too much: "-32999: RPC rate limit exceeded".
const RPC_TOO_MANY = /-32999|rate limit exceeded|too many (?:connections|requests)/i;
const TRANSIENT_RPC = new RegExp(`WebSocket is not connected|disconnected from|No response received from RPC|Abnormal Closure|\\b1006\\b|socket hang up|ECONNRESET|ETIMEDOUT|${RPC_TOO_MANY.source}`, "i");
// The first connection: the SDK makes three quick attempts; when the public RPC drops handshakes (15 Dec: 3 of 8
// opened), the tool tries again with growing pauses for this long before it gives up.
const CONNECT_RETRY_MS = 5 * 60e3;
// While a channel's escrow waits for its refund, an RPC outage is waited out this long (15 Dec: over an hour).
const REFUND_RPC_RETRY_MS = 60 * 60e3;
// A miner that never acknowledged a force-open is skipped by later runs for this long (FLOPScan does not list a
// channel that was never acknowledged, so its refund ratio does not show it).
const MINER_COOLDOWN_MS = 6 * 3600e3;
// A queued claim whose later answers are "capacity full" never says it was paid; a balance this much higher than at the
// start shows the grant arrived (the faucet pays at least 2 FLOP within the daily allowance).
const GRANT_SEEN_RAW = parseFlop("1.9");
// The SDK (0.17.2) sends async claims when the faucet offers them and follows the receipt for at most this long per
// call; a claim still queued after that is asked again with the same signed request (same answer, never paid twice).
const CLAIM_TIMEOUT_MS = 120000;
const CLAIM_FOLLOW_MS = 5 * 60e3; // --retry-minutes: how long one claim is followed by its receipt before the next look around
// A receipt the faucet answers with a bare HTTP 502, time after time, is taken for a claim it dropped unpaid.
// flop.network/llms.txt lists 502 on the status read as transfer_failed (final, unpaid: sign a higher nonce), but the
// answer can come without its reason, and the SDK then reports "still pending" for as long as it is asked. On 24–25
// December a claim the faucet took during its signing holds stayed "queued" overnight while the faucet paid others; a
// new nonce was paid in its first run. Until 0.1.29 the tool waited half an hour. On 27–28 December the faucet took
// eight of one wallet's claims in 13.7 hours and paid none; in others' logs (flop-labs/network #4279, #4422) a claim
// turned to 502 about two minutes after the faucet took it, and most grants came within four minutes. Following a dead
// receipt sends fewer than half as many claims as asking anew, so five minutes and five such answers, with no "pending"
// or "paid" between them, are enough. Now and then a claim is paid after its 502s: the balance goes on being watched for
// it (`dropped`). The count is kept with the claim, so it carries from one run to the next.
const DEAD_RECEIPT_MS = 5 * 60e3;
const DEAD_RECEIPT_READS = 5;
// The faucet out of funds (HTTP 503 low_balance, Retry-After 600): the same request goes again after its Retry-After,
// up to this long. The IP's 3 grants a day (HTTP 429 ip_daily_budget): waited until the slot frees, or this long.
const EMPTY_WAIT_SECONDS = 600;
const IP_CAP_WAIT_SECONDS = 1800;
// FLOPScan can show a settled channel a little after it leaves the chain; a payment the SDK could not confirm is
// looked up for this long before the run moves on (later runs look again).
const OUTCOME_WAIT_MS = 120e3;
// The SDK (0.17.2) waits up to 255 s for a miner's text reply; longer replies than this can run out of time on slow miners.
const LONG_REPLY_TOKENS = 4096;
// The table each session sends (tasks.mjs): its default and largest length in tokens, and the length below which it
// is left out. The pallet settles a channel's compute at no more than its reserved rate per block since it opened, so
// a session's compute is kept within about SETTLE_BLOCKS of that rate: the payment then settles within minutes.
const DEFAULT_INPUT_TOKENS = 16000;
const MAX_INPUT_TOKENS = 30000;
const MIN_INPUT_TOKENS = 2000;
const SETTLE_BLOCKS = 240n;
// Miners acknowledge a force-open within a few minutes; one that took this long and then failed sits out like a
// miner that never acknowledged.
const SLOW_ACK_MS = 8 * 60e3;
// The network is too busy to start when, over the last two hours of the servable miners (at least this many sessions),
// fewer than this share were paid.
const BUSY_MIN_SAMPLE = 40;
const BUSY_MIN_PAID_PCT = 40;
// The context each model's serving profile pins (gateway catalog, 17 Dec), for when the catalog cannot be read.
// Multi-turn sessions (--turns): one bare-opened channel, a short first turn, then the table and follow-up questions.
const MAX_TURNS = 40;
const MAX_PARALLEL = 5; // multi-turn sessions side by side (--parallel), each on its own miner
const LONG_TURN_TIMEOUT_SECONDS = 300; // one turn's deadline; the SDK starts no turn in a window's last turn timeout
const LONG_SAFETY_BLOCKS = 40n;
const LONG_MAX_MINUTES = 180; // the longest session we size (wall time)
// A multi-turn channel's longest window, in blocks: the network's own bare-open window (3600, as FLOP's launch lanes and
// standing offers use), or twice that with --long-window, where the runtime lets a bare open have it. On 26 December a
// 7200-block channel of another agent's got 39 turns (52 million G_n) done at a miner whose price bought our tool 3600
// blocks at most: the open fee and a miner's minimum buy twice the room.
const BARE_WINDOW_BLOCKS = 3600n;
const LONG_WINDOW_BLOCKS = 7200n;
let bareWindowLimit = BARE_WINDOW_BLOCKS; // this command's (settings().longWindow)
const LONG_HISTORY_TOKENS = 3500; // room kept in the context for the latest questions and answers
const LONG_CONTEXT_MARGIN = 1500; // chat template and token-count slack
const LONG_WARM_UP_TOKENS = 64;
const LONG_MAX_TOKENS = 256; // --max-tokens default with --turns
// A turn that kept the miner busy longer than this ends the session after it, paid. A failed turn ends a session
// unpaid (the SDK does not co-sign a close after it, and on 20 December the miner did not claim 12 verified turns
// either), and busy miners stop turns at their own inference deadline (~4 min): 209 s passed, the next one did not.
const LONG_SLOW_TURN_SECONDS = 150;
// One such turn does not end the session yet when it stayed well under that deadline: the next ones go on with a table
// that would have taken about LONG_EASE_SECONDS, roughly half. (On 23 December a session was closed after its first turn,
// 169 s: a twelfth of the work for all of the payment.) A second one does.
const LONG_EASE_MOST_SECONDS = 200;
const LONG_EASE_SECONDS = 90;
const LONG_FIRST_TURN = 0; // the warm-up turn's number; the table goes in turn 1
const DEFAULT_BLOCK_SECONDS = 1.75; // FLOP Testnet's real block time in December 2026 (the runtime says 1 s)
const LONG_WAIT_STEP_MS = 15000;
const LONG_NOTE_MS = 120e3;
// A miner with this many free places (channels it can still take) is picked first. Busy miners fill up while an open is
// on its way: over 45 minutes on 22 December, of the listed miners with one place left 20% were full 10 blocks later,
// with two 5%, with three or more under 1%; and an open sent to a full miner fails and still pays its fee.
const ROOMY_PLACES = 3;
const LONG_HOUR_FLOP = 10n ** 18n; // an hour of a multi-turn session counts like this much more payment when miners are compared
const LONG_SEEN_MIN = 3; // a miner's own pace counts from this many multi-turn sessions settled in the last two hours
const LIKE_OURS_MIN = 5; // from this many channels like ours on, their ends are a miner's (or its operator's) record
const LIKE_OURS_LATEST = 20; // as many of the latest ones
const LONG_TASK_TURNS = 8; // turns on one table (its own question and the follow-ups), then the next task's table
const LONG_CLOSE_BLOCKS = 100n; // left in the window for the close once the channel can pay for everything
// A channel settles only while its miner has a live capacity on chain. While that is being measured again (GPU probes,
// from 21 December) the chain shows none: a multi-turn session waits this long for it to come back before it gives up.
const LONG_CAPACITY_WAIT_MS = 15 * 60e3;
const LONG_AWAY_WAIT_MS = 15 * 60e3; // a miner that stopped answering is waited for this long, its turn unsent
const LONG_AWAY_TRIES = 8; // times in a row a miner may leave the same turn unanswered while it otherwise answers

const KNOWN_CONTEXTS = {
  "qwen/qwen3-1.7b": 40960, "qwen/qwen3-4b": 40960, "qwen/qwen3-8b": 40960, "qwen/qwen3-14b": 40960,
  "qwen/qwen3-coder-30b-a3b-instruct-fp8": 40960, "qwen/qwen3-32b-fp8": 16384,
  "qwen/qwen2.5-7b-instruct": 32768, "qwen/qwen2.5-14b-instruct": 32768,
};
const RATE_LIMIT_PAUSE_SECONDS = 300; // --retry-minutes: after a 429, wait at least this long, then send the same request
const MAX_RATE_LIMIT_PAUSE_SECONDS = 900; // a longer 429 ends the run (the request is kept for later)
const CHAIN_CACHE_MS = 30 * 60e3;
const MAX_FINALITY_LAG = 30n;
const PENDING = ["prepared", "failed", "settling"];
const RECOVERY_CALLS = ["timeout", "expireForceOpen", "finalize"];
// A refund goes out only when it returns at least this much more than its fee now: the fee follows the network's load
// until the block that takes it. On 22 December one priced at ~82x cost 1.39 FLOP at 100x and returned 1.15.
const REFUND_WORTH_PCT = 130n;
const DEFAULT_PRICE = { flopPerGn: parseFlop("0.00000002"), gnPerToken: 30n };
// Since runtime 1014057 (17 Dec) an agent earns vouchers for the compute it buys: processed G_n × this fixed price,
// capped at what it paid (seen on chain: 2,809 G_n → 0.00005618 vouchers for a 3 FLOP session).
const VOUCHER_PRICE_PER_GN = DEFAULT_PRICE.flopPerGn;
// New-version notice: the package.json on GitHub main, read at most once every 6 hours (KFA_NO_UPDATE_CHECK=1 or
// --no-github turn it off).
const UPDATE_URL = "https://api.github.com/repos/kriptolia/flop-agent/contents/package.json?ref=main";
const UPDATE_CHECK_MS = 6 * 3600e3;
const UPDATE_WAIT_MS = 3000;
// Network fee probe. The agent pays one channel open per session (the miner submits the cooperative close) and one
// refund when a session fails. Both are priced on the real calls (forceOpen, timeout); if the chain cannot price
// them, a 400-byte remark is scaled by the ratios measured on Testnet on 14 Dec (open ≈ 5×, refund ≈ 8×).
const FEE_SAMPLE_BYTES = 400;
const OPEN_FALLBACK_FACTOR = 5n;
const REFUND_FALLBACK_FACTOR = 8n;
const HERE = dirname(fileURLToPath(import.meta.url));
const UA = `kriptolia-flop-agent/${VERSION}`;

/** Swappable for tests: the SDK, HTTP, clock and sleep. */
export const deps = {
  sdk,
  fetch: (...args) => globalThis.fetch(...args),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  keepAwake: () => keepMacAwake(),
  confirm: (question) => askYesNo(question),
  spread: (miners) => spreadLeaders(miners),
};

const log = (line = "") => console.log(line);
const hostOf = (url) => String(url).replace(/^https:\/\//, "");
const stateDir = () => process.env.KFA_HOME ?? join(homedir(), ".kriptolia-flop-agent");
const isoNow = () => new Date(deps.now()).toISOString();
const ceilDiv = (a, b) => (a + b - 1n) / b;

/** A chain read that waits out a dropped connection (the provider reconnects by itself), for up to RPC_RETRY_MS. */
async function rpcRetry(fn, t, maxMs = RPC_RETRY_MS) {
  const stopAt = deps.now() + maxMs;
  let noted = false;
  for (;;) {
    try {
      return await fn();
    } catch (error) {
      if (TRANSIENT_RPC.test(String(error?.message ?? error)) === false || deps.now() >= stopAt) throw error;
      if (noted === false) {
        log(t("rpcWait", { min: Math.round(maxMs / 60e3) }));
        noted = true;
      }
      await deps.sleep(RPC_RETRY_STEP_MS);
    }
  }
}

async function getJson(url, timeoutMs = 15000) {
  const res = await deps.fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (res.ok === false) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

/** Like getJson, for a long answer: read up to `limit` bytes, within `timeoutMs` in all; a longer one is an error. */
async function getJsonLimited(url, timeoutMs, limit) {
  const res = await deps.fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (res.ok === false) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  const text = await readLimited(res, limit);
  if (text === null) throw new Error(`answer longer than ${limit} bytes`);
  return JSON.parse(text);
}

/** Body text up to `limit` bytes, or null when it is larger. */
async function readLimited(res, limit) {
  if (res.body === null || res.body === undefined) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Runs what it is given at most `n` at a time, in order. */
function slots(n) {
  const waiting = [];
  let busy = 0;
  return async (fn) => {
    if (busy >= n) await new Promise((resolve) => waiting.push(resolve)); // the slot is handed over
    else busy++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next === undefined) busy--;
      else next();
    }
  };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---------- wallet, connection, journal ----------

async function askHidden(question) {
  if (process.stdin.isTTY !== true) throw new Error("FLOP_KEY_PASSWORD is not set and there is no terminal to ask");
  process.stdout.write(question);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let buf = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(buf);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function askYesNo(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim().toLowerCase();
  rl.close();
  return ["e", "evet", "y", "yes"].includes(answer);
}

async function loadWallet(keystorePath, t) {
  let pair;
  try {
    pair = new Keyring({ ss58Format: 42 }).addFromJson(JSON.parse(readFileSync(keystorePath, "utf8")));
  } catch (error) {
    if (["ENOENT", "EISDIR", "ENOTDIR"].includes(error?.code)) throw new Error(t("walletMissing", { path: keystorePath }));
    if (error?.code === undefined) throw new Error(t("walletNotKeystore", { path: keystorePath })); // not JSON, or JSON that is not a keystore
    throw error;
  }
  const password = process.env.FLOP_KEY_PASSWORD ?? await askHidden(t("passwordPrompt"));
  try {
    pair.unlock(password);
  } catch {
    throw new Error(t("badPassword"));
  }
  return pair;
}

const rpcHost = (url) => String(url).replace(/^wss?:\/\//, "").replace(/\/+$/, "");

/** The endpoints a connection tries, in order: the --rpc the user gave alone, else the official one, then the backups. */
function rpcEndpoints(opts) {
  return opts.rpcNamed === true ? [opts.rpc] : [opts.rpc, ...RPC_BACKUPS.filter((url) => url !== opts.rpc)];
}

/**
 * The first connection. Each round tries the endpoints in order (the official one first); when none connects, the
 * round is tried again with growing pauses (10 s, 20 s, 40 s, then a minute) for up to CONNECT_RETRY_MS while the RPC
 * drops handshakes. A runtime this SDK does not know is not retried, nor the first endpoint serving another chain; a
 * backup serving another chain is left out for this run. Connected, opts.rpc names the endpoint in use.
 */
async function connectWithRetry(opts, open, t) {
  const endpoints = rpcEndpoints(opts);
  const wrongChain = new Set();
  opts.rpcTried = endpoints;
  const stopAt = deps.now() + CONNECT_RETRY_MS;
  let pause = 10000;
  for (let round = 0; ; round++) {
    let failure = null;
    const usable = endpoints.filter((url) => wrongChain.has(url) === false);
    for (const [i, url] of usable.entries()) {
      try {
        const connection = await open(url);
        if (url !== endpoints[0]) log(t("rpcBackup", { rpc: url }));
        opts.rpc = url;
        return connection;
      } catch (error) {
        const message = String(error?.message ?? error);
        if (error?.code === "RUNTIME_INCOMPATIBLE") throw error;
        if (error?.code === "GENESIS_MISMATCH") {
          if (url === endpoints[0]) throw error;
          wrongChain.add(url);
          log(t("rpcWrongChain", { rpc: rpcHost(url) }));
        } else if (/RPC unreachable/i.test(message) || TRANSIENT_RPC.test(message)) failure = error;
        else throw error;
        if (round === 0 && i + 1 < usable.length) log(t("rpcTryBackup", { from: rpcHost(url), to: usable[i + 1] }));
      }
    }
    if (deps.now() + pause > stopAt) throw failure;
    log(t("connectRetry", { sec: Math.round(pause / 1000), min: Math.max(1, Math.ceil((stopAt - deps.now()) / 60e3)) }));
    await deps.sleep(pause);
    pause = Math.min(60000, pause * 2);
  }
}

async function connectReadOnly(opts, t) {
  return connectWithRetry(opts, (rpc) => deps.sdk.connectFlopApi(rpc, undefined, { expectedGenesisHash: TESTNET_GENESIS }), t);
}

async function connectSigner(opts, pair, t) {
  return connectWithRetry(opts, (rpc) => deps.sdk.FlopClient.createWithKeypair(rpc, pair, { expectedGenesisHash: TESTNET_GENESIS }), t);
}

/**
 * What a session's own transactions cost right now: opening the channel (every session) and the refund (only when a
 * session fails), priced by the chain on the real calls with this account; null when the chain cannot say. A
 * multi-turn session (`long`) opens with openChannel, which costs more than the single-question sessions' forceOpen
 * (0.943 against 0.851 FLOP at 100x on 22 December).
 */
export async function channelFeesNow(api, address, long = false) {
  const price = async (tx) => {
    const info = await tx.paymentInfo(address);
    const fee = BigInt(info.partialFee.toString());
    return fee > 0n ? fee : null;
  };
  try {
    const cc = api.tx.computeChannel;
    const zero = new Uint8Array(32);
    const sla = { max_turns: 1, max_duration: SESSION_SECONDS, reattest_every: 1 };
    let open = null;
    if (long) {
      try {
        open = await price(cc.openChannel(address, zero, zero, zero, 0, zero, zero, sla, 10n ** 18n, 1, "Standard"));
      } catch {
        // Another shape of the call: the force-open below is the nearest price.
      }
    }
    open ??= await price(cc.forceOpen(address, zero, zero, zero, 0, zero, sla, 10n ** 18n, 1));
    const refund = await price(cc.timeout(zero));
    if (open !== null && refund !== null) return { open, refund };
  } catch {
    // An older runtime or a chain that cannot price the calls: fall back to the remark below.
  }
  const fee = await txFeeNow(api, address);
  return fee === null ? null : { open: fee * OPEN_FALLBACK_FACTOR, refund: fee * REFUND_FALLBACK_FACTOR };
}

/** The chain's fee multiplier now (FixedU128 raw units, 1x = 10^18), or null when the chain cannot say. */
export async function feeMultiplierNow(api) {
  try {
    const raw = await api.query.transactionPayment.nextFeeMultiplier();
    const value = BigInt(raw.toString());
    return value > 0n ? value : null;
  } catch {
    return null;
  }
}

/** Spendable balance: free minus frozen. */
export async function freeBalance(api, address) {
  const acc = await api.query.system.account(address);
  const free = BigInt(acc.data.free.toString());
  const frozen = acc.data.frozen === undefined ? 0n : BigInt(acc.data.frozen.toString());
  return free > frozen ? free - frozen : 0n;
}

/**
 * Waits up to `ms` until the wallet holds `least`: true, or false when it did not get there, or null when the balance
 * could not be read at all (the connection is down). The SDK's own wait prints every failed read with its stack.
 */
async function balanceReached(api, address, least, ms = 120000) {
  const end = deps.now() + ms;
  let read = false;
  for (;;) {
    const balance = await freeBalance(api, address).catch(() => null);
    if (balance !== null) read = true;
    if (balance !== null && balance >= least) return true;
    if (deps.now() >= end) return read ? false : null;
    await deps.sleep(3000);
  }
}

/**
 * What one ordinary signed transaction costs on the network right now (a FEE_SAMPLE_BYTES remark from this
 * account, priced by the chain with its current fee multiplier), or null when the chain cannot say.
 */
export async function txFeeNow(api, address) {
  try {
    const info = await api.tx.system.remark(new Uint8Array(FEE_SAMPLE_BYTES)).paymentInfo(address);
    const fee = BigInt(info.partialFee.toString());
    return fee > 0n ? fee : null;
  } catch {
    return null;
  }
}

const updateCacheFile = () => join(stateDir(), "update-check.json");

/** The newest released version on GitHub (cached for UPDATE_CHECK_MS), or null when unknown. Never throws. */
export async function latestVersion() {
  try {
    const cached = JSON.parse(readFileSync(updateCacheFile(), "utf8"));
    if (typeof cached.version === "string" && deps.now() - cached.checkedAt < UPDATE_CHECK_MS) return cached.version;
  } catch {
    // No cache yet, or an unreadable one: ask GitHub.
  }
  try {
    const res = await deps.fetch(UPDATE_URL, {
      headers: { accept: "application/vnd.github.raw+json", "user-agent": UA },
      signal: AbortSignal.timeout(UPDATE_WAIT_MS + 2000),
    });
    if (res.ok === false) return null;
    const version = JSON.parse(await res.text())?.version;
    if (typeof version !== "string" || /^\d+\.\d+\.\d+$/.test(version) === false) return null;
    mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
    writeFileSync(updateCacheFile(), JSON.stringify({ version, checkedAt: deps.now() }));
    return version;
  } catch {
    return null;
  }
}

/** One JSON file per wallet: every channel before its open is submitted, and an unsettled faucet nonce. */
export function openJournal(address) {
  const dir = stateDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `journal-${address}.json`);
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { version: 1, address, channels: [], faucet: null };
  const save = () => {
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  };
  const upsert = (entry) => {
    const i = data.channels.findIndex((c) => c.id === entry.id);
    if (i === -1) data.channels.push(entry);
    else data.channels[i] = entry;
    save();
  };
  return { data, save, upsert, file };
}

const pendingEntries = (journal) => journal.data.channels.filter((c) => c.channelId && PENDING.includes(c.status));

// ---------- miners the user never wants picked (their own miner, above all) ----------

const skipFile = () => join(stateDir(), "skip-miners.json");

/** The public key behind a miner address, as hex, or null when it is no address: the checksum is checked here. */
export function minerKeyOf(address) {
  try {
    const key = decodeAddress(String(address));
    return key.length === 32 ? u8aToHex(key) : null;
  } catch {
    return null;
  }
}

/**
 * The skip list kept on this computer: [{ address, addedAt }]. A list that is there and cannot be read stops the command:
 * going on without it would pick the very miners it names.
 */
function loadSkipList(t) {
  const file = skipFile();
  if (existsSync(file) === false) return [];
  let miners = null;
  try {
    miners = JSON.parse(readFileSync(file, "utf8"))?.miners;
  } catch {
    // Said below.
  }
  if (Array.isArray(miners) === false || miners.some((m) => typeof m?.address !== "string" || minerKeyOf(m.address) === null)) {
    throw new Error(t("skipUnreadable", { file }));
  }
  return miners.map((m) => ({ address: m.address, addedAt: typeof m.addedAt === "string" ? m.addedAt : null }));
}

function saveSkipList(miners) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const file = skipFile();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, miners }, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

/** The addresses an option names, each one a real address (shape and checksum); the user's message otherwise. */
function addressesOption(value, name, t) {
  const { addresses, bad } = minerAddressesIn(value === true ? "" : value);
  const wrong = bad ?? addresses.find((a) => minerKeyOf(a) === null) ?? null;
  if (wrong !== null) throw new Error(t("badMinerAddress", { name, value: wrong === "" ? "-" : wrong }));
  return addresses;
}

/** The keys of the miners this run must not pick: the kept list and --skip-miner. */
function skippedMiners(opts, t) {
  const keys = new Set(loadSkipList(t).map((m) => minerKeyOf(m.address)));
  if (opts["skip-miner"] !== undefined) {
    for (const address of addressesOption(opts["skip-miner"], "--skip-miner", t)) keys.add(minerKeyOf(address));
  }
  return keys;
}

// The miners this command must not pick (skippedMiners), kept for the last look before a channel is bought.
let neverPick = new Set();

/** False for a miner the user said never to pick. The candidates are sifted long before; this is the last look before one is paid. */
export function pickable(address, keys = neverPick) {
  const key = minerKeyOf(address);
  return key === null || keys.has(key) === false;
}

/** `skip`: shows the kept list; --add and --remove change it. Returns the exit code. */
function cmdSkip(opts, t) {
  if (opts.add !== undefined && opts.remove !== undefined) {
    log(t("skipOneAtATime"));
    return 2;
  }
  let miners = loadSkipList(t);
  if (opts.add !== undefined) {
    for (const address of addressesOption(opts.add, "--add", t)) {
      const key = minerKeyOf(address);
      if (miners.some((m) => minerKeyOf(m.address) === key)) log(t("skipAlready", { address }));
      else {
        miners.push({ address, addedAt: isoNow() });
        log(t("skipAdded", { address }));
      }
    }
    saveSkipList(miners);
  } else if (opts.remove !== undefined) {
    for (const address of addressesOption(opts.remove, "--remove", t)) {
      const key = minerKeyOf(address);
      const left = miners.filter((m) => minerKeyOf(m.address) !== key);
      log(t(left.length < miners.length ? "skipRemoved" : "skipNotListed", { address }));
      miners = left;
    }
    saveSkipList(miners);
  }
  if (miners.length === 0) {
    log(t("skipEmpty"));
    return 0;
  }
  log(t("skipHeader", { count: miners.length }));
  for (const m of miners) log(t("skipRow", { address: m.address, date: String(m.addedAt ?? "?").slice(0, 10) }));
  log(t("skipFile", { file: skipFile() }));
  return 0;
}

// ---------- miner discovery and checks ----------

/** A list of miners from `load()`, kept in the state folder for `hours`. */
async function cachedMiners(name, hours, load) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const file = join(stateDir(), name);
  try {
    const cache = JSON.parse(readFileSync(file, "utf8"));
    if (deps.now() - cache.at < hours * 3600e3 && Array.isArray(cache.miners)) return cache.miners;
  } catch {
    // Not read yet, or not readable: load it.
  }
  const miners = await load();
  writeFileSync(file, JSON.stringify({ at: deps.now(), miners }), { mode: 0o600 });
  return miners;
}

/** The (address, endpoint) pairs operators posted in FLOP's two GitHub threads for direct sessions. */
const discoverFromGithub = () => cachedMiners("github-miners-all.json", 6, async () => {
  let text = "";
  for (const n of GITHUB_ISSUES) {
    const base = `https://api.github.com/repos/flop-labs/network/issues/${n}`;
    const issue = await getJson(base);
    text += `\n${issue.body ?? ""}`;
    for (let page = 1; page <= GITHUB_MAX_PAGES; page++) {
      const comments = await getJson(`${base}/comments?per_page=100&page=${page}`);
      for (const c of comments) text += `\n${c.body ?? ""}`;
      if (comments.length < 100) break;
    }
  }
  return extractMinerPairs(text);
});

/**
 * More miners for multi-turn sessions, from the community's endpoint directory (flop-labs/network #2919): those it
 * lists as ready with a large model. Only addresses and endpoints are taken from it. Each miner is then checked like
 * any other: its own signed proof for that address, the chain's capacity and FLOPScan's record.
 */
const discoverFromDirectory = () => cachedMiners("directory-miners-v2.json", 1, async () => {
  const miners = [];
  for (let offset = 0; offset < DIRECTORY_MAX; offset += DIRECTORY_PAGE) {
    const page = await getJson(`${DIRECTORY}/api/miner-endpoints?includeAlliance=1&limit=${DIRECTORY_PAGE}&offset=${offset}`, 20000);
    const rows = Array.isArray(page?.data) ? page.data : [];
    for (const row of rows) {
      if (row?.ready !== true || LARGE_MODEL.test(String(row.model ?? "")) === false) continue;
      miners.push(...extractMinerPairs(`${row.miner} ${row.endpoint}`));
    }
    if (rows.length < DIRECTORY_PAGE) break;
  }
  // The endpoint list leaves out most miners that have no free place by the directory's count, and those are the busier
  // and the more reliable ones (see busyDirectoryRow). They are in the directory's full list. One more source, not a
  // needed one: without it the ready ones above are what earlier versions looked at.
  try {
    const full = await getJsonLimited(`${DIRECTORY}/api/miners?all=1`, DIRECTORY_FULL_TIMEOUT_MS, DIRECTORY_FULL_BYTES);
    const rows = Array.isArray(full?.data) ? full.data : Array.isArray(full?.miners) ? full.miners : [];
    for (const row of rows) {
      if (busyDirectoryRow(row, LARGE_MODEL)) miners.push(...extractMinerPairs(`${row.miner} ${row.endpoint}`));
    }
  } catch {
    // Too slow, too large or not there: the ready ones stand.
  }
  // A miner the two lists both name (ready in one, busy a moment later in the other) is one miner: the first one stands.
  const byAddress = new Map();
  for (const m of miners) if (byAddress.has(m.address) === false) byAddress.set(m.address, m);
  return [...byAddress.values()];
});

async function loadCandidates(opts, t, long = false, skip = new Set()) {
  const bundled = JSON.parse(readFileSync(join(HERE, "miners.json"), "utf8")).miners;
  let discovered = [];
  if (opts["no-github"] !== true) {
    try {
      discovered = await discoverFromGithub();
      log(t("githubFound", { count: discovered.length }));
    } catch (error) {
      log(t("githubFail", { error: error.message }));
    }
    if (long) {
      try {
        const listed = await discoverFromDirectory();
        const known = new Set([...bundled, ...discovered].map((m) => m.address));
        log(t("directoryFound", { count: listed.filter((m) => known.has(m.address) === false).length }));
        discovered = [...discovered, ...listed];
      } catch {
        // One more source, not a needed one.
      }
    }
  }
  const byAddress = new Map();
  for (const m of [...bundled, ...discovered]) {
    if (byAddress.has(m.address) === false) byAddress.set(m.address, { address: m.address, endpoint: m.endpoint.replace(/\/+$/, "") });
  }
  const all = [...byAddress.values()];
  if (skip.size === 0) return all;
  // The user's own miner, say: taken out here, so it is neither asked who it is nor ranked nor paid.
  const kept = all.filter((c) => skip.has(minerKeyOf(c.address)) === false);
  log(t("skipActive", { count: skip.size, hit: all.length - kept.length }));
  return kept;
}

/**
 * Per-miner prices from the gateway catalog, and per model what most of its miners there charge (`models`); a miner the
 * catalog does not name is priced by its model (priceOf).
 */
async function loadCatalog() {
  const byMiner = new Map();
  byMiner.contexts = new Map(); // model -> the context length its serving profile pins
  byMiner.models = new Map(); // model (lower case) -> the price most of its sources give
  let catalog;
  try {
    catalog = await getJson(`${GATEWAY}/v1/models`, 30000);
  } catch {
    return byMiner;
  }
  for (const model of catalog?.data ?? []) {
    const context = Number(model?.["x-flop"]?.serving_profile?.max_model_len ?? model?.context_length);
    if (Number.isSafeInteger(context) && context > 0) byMiner.contexts.set(model.id, context);
    const seen = new Map(); // "flopPerGn|gnPerToken" -> { price, count }
    for (const p of model?.["x-flop"]?.price_sources ?? []) {
      try {
        const gnPerToken = maxBig(BigInt(p.gn_per_completion_token ?? 30), BigInt(p.gn_per_prompt_token ?? 30));
        const price = { flopPerGn: parseFlop(p.flop_per_gn), gnPerToken };
        byMiner.set(`${p.miner_address}|${model.id}`, price);
        const key = `${price.flopPerGn}|${price.gnPerToken}`;
        seen.set(key, { price, count: (seen.get(key)?.count ?? 0) + 1 });
      } catch {
        // This source keeps the default price.
      }
    }
    // What most of the model's miners charge; among equals the higher figure (the longer window).
    const most = [...seen.values()].sort((a, b) => b.count - a.count || (a.price.gnPerToken < b.price.gnPerToken ? 1 : a.price.gnPerToken > b.price.gnPerToken ? -1 : 0))[0];
    if (most !== undefined && typeof model?.id === "string") byMiner.models.set(model.id.toLowerCase(), most.price);
  }
  return byMiner;
}

/**
 * What a turn at this miner is metered at: its own entry in the gateway catalog; else what the catalog's other miners
 * of the same model charge; else the network's figure for the model by its name; else the default (the 14B figure).
 * The G_n per token belongs to the model, not to the miner: a 4B miner the catalog does not name is still a 4B one.
 */
export function priceOf(catalog, address, model) {
  const own = catalog?.get?.(`${address}|${model}`);
  if (own !== undefined) return own;
  const shared = catalog?.models?.get(String(model).toLowerCase());
  if (shared !== undefined) return shared;
  const known = modelGnPerToken(model);
  return known === null ? DEFAULT_PRICE : { flopPerGn: DEFAULT_PRICE.flopPerGn, gnPerToken: known };
}

const flopscanCacheFile = () => join(stateDir(), "flopscan-cache.json");

function loadFlopscanCache() {
  try {
    return JSON.parse(readFileSync(flopscanCacheFile(), "utf8"));
  } catch {
    return {};
  }
}

function saveFlopscanCache(cache) {
  try {
    mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
    const now = deps.now();
    for (const [k, v] of Object.entries(cache)) if (now - v.at > FLOPSCAN_CACHE_MS) delete cache[k];
    writeFileSync(`${flopscanCacheFile()}.tmp`, JSON.stringify(cache), { mode: 0o600 });
    renameSync(`${flopscanCacheFile()}.tmp`, flopscanCacheFile());
  } catch {
    // The cache only helps when FLOPScan is down.
  }
}

/** Only what the ranking reads, so the cache stays small. */
function slimRecord(r) {
  return {
    isActive: r?.isActive, blacklisted: r?.blacklisted, availability: r?.availability,
    calibration: { leaseState: r?.calibration?.leaseState ?? null }, workerBuild: { version: r?.workerBuild?.version ?? null },
    work: {
      settled: r?.work?.settled, inFlight: r?.work?.inFlight,
      recentSessions: (r?.work?.recentSessions ?? []).map((x) => ({
        paymentStatus: x.paymentStatus, status: x.status, escrow: x.escrow, openedAt: x.openedAt, updatedAt: x.updatedAt, agent: x.agent,
        capGflopsPerSec: x.capGflopsPerSec, aggregateGn: x.aggregateGn,
      })),
    },
  };
}

/**
 * A miner's FLOPScan summary: live (retried on server errors), else a record cached within the last
 * 30 minutes, else null. After 8 failures in a row the explorer counts as down for this pass.
 */
async function fetchFlopscan(address, now, cache, breaker) {
  if (breaker.down === false) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const record = await getJson(`${FLOPSCAN}/api/miners/${address}`);
        breaker.failures = 0;
        cache[address] = { at: deps.now(), record: slimRecord(record) };
        return summarizeFlopscan(record, now);
      } catch (error) {
        if (error?.status === 404) {
          breaker.failures = 0;
          return null; // FLOPScan does not know this miner
        }
        breaker.failures++;
        if (breaker.failures >= 8) {
          breaker.down = true;
          break;
        }
        if (attempt < 3) await deps.sleep(1500 * attempt);
      }
    }
  }
  const hit = cache[address];
  if (hit && deps.now() - hit.at < FLOPSCAN_CACHE_MS) return { ...summarizeFlopscan(hit.record, now), cached: true };
  return null;
}

const minimumsFile = () => join(stateDir(), "miner-minimums.json");

/** Minimum escrows miners named when they refused a session, kept for 24 hours: address -> base units. */
function loadMinimums() {
  try {
    const raw = JSON.parse(readFileSync(minimumsFile(), "utf8"));
    const out = {};
    for (const [address, v] of Object.entries(raw)) if (deps.now() - v.at < MINIMUM_MEMORY_MS) out[address] = BigInt(v.min);
    return out;
  } catch {
    return {};
  }
}

function rememberMinimum(address, min) {
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(minimumsFile(), "utf8"));
  } catch {
    raw = {};
  }
  raw[address] = { min: min.toString(), at: deps.now() };
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(`${minimumsFile()}.tmp`, JSON.stringify(raw, null, 2), { mode: 0o600 });
  renameSync(`${minimumsFile()}.tmp`, minimumsFile());
}

const cooldownFile = () => join(stateDir(), "miner-cooldown.json");

/** Miners that never acknowledged a force-open, skipped until their time is up: address -> until (ms). */
function loadCooldowns() {
  try {
    const raw = JSON.parse(readFileSync(cooldownFile(), "utf8"));
    const out = new Map();
    for (const [address, until] of Object.entries(raw)) if (Number(until) > deps.now()) out.set(address, Number(until));
    return out;
  } catch {
    return new Map();
  }
}

/**
 * The server behind an endpoint, when its name says it: the IP of an sslip.io / nip.io name, or a bare IP. One
 * operator's miners on one server fail together: a miner there that left a channel unacknowledged, acknowledged late
 * or was not ready puts its neighbours out for the same time. A domain name says nothing of the server (a hosting
 * platform serves many operators under one domain), so it groups nothing.
 */
export function serverOf(endpoint) {
  let host;
  try {
    host = new URL(endpoint).hostname.toLowerCase();
  } catch {
    return null;
  }
  const named = /(\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3})\.(?:sslip|nip)\.io$/.exec(host);
  if (named) return `server:${named[1]}`;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return `server:${host.replaceAll(".", "-")}`;
  return null;
}

// Hosting names that many operators share.
const SHARED_DOMAIN = /(?:^|\.)(?:trycloudflare\.com|ngrok(?:-free)?\.(?:app|dev|io)|runpod\.net|duckdns\.org|loca\.lt|lhr\.life|serveo\.net)$/;

/**
 * The miners one operator runs with one setting, when the endpoint's name shows it: numbered hosts under one domain
 * (gc-07 and gc-60 under tensormesh.app), or one server (serverOf). Null when the name says nothing.
 */
export function fleetOf(endpoint) {
  const server = serverOf(endpoint);
  if (server !== null) return server;
  let host;
  try {
    host = new URL(endpoint).hostname.toLowerCase();
  } catch {
    return null;
  }
  const [name, ...rest] = host.split(".");
  const domain = rest.join(".");
  return rest.length < 2 || /\d/.test(name) === false || SHARED_DOMAIN.test(domain) ? null : `fleet:${name.replace(/\d+/g, "#")}.${domain}`;
}

function rememberCooldown(address, endpoint) {
  const live = loadCooldowns();
  live.set(address, deps.now() + MINER_COOLDOWN_MS);
  const server = endpoint ? serverOf(endpoint) : null;
  if (server !== null) live.set(server, deps.now() + MINER_COOLDOWN_MS);
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(`${cooldownFile()}.tmp`, JSON.stringify(Object.fromEntries(live), null, 2), { mode: 0o600 });
  renameSync(`${cooldownFile()}.tmp`, cooldownFile());
}

function sameAccount(claimed, miner) {
  try {
    const want = u8aToHex(decodeAddress(miner));
    const s = String(claimed ?? "").trim();
    const got = /^(0x)?[0-9a-fA-F]{64}$/.test(s) ? `0x${s.replace(/^0x/i, "").toLowerCase()}` : u8aToHex(decodeAddress(s));
    return got === want;
  } catch {
    return false;
  }
}

/** POST a fresh challenge to <endpoint>/session/info-proof: right network, right miner, ready, which model. */
export async function probeEndpoint(endpoint, miner) {
  let res;
  try {
    res = await deps.fetch(`${endpoint}/session/info-proof`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: { "content-type": "application/json", "user-agent": UA },
      body: JSON.stringify({ challenge: randomBytes(32).toString("hex") }),
    });
  } catch (error) {
    return { ok: false, reason: error?.name === "TimeoutError" ? "timeout" : "unreachable" };
  }
  try {
    if (res.status !== 200) {
      await res.body?.cancel?.().catch(() => {});
      return { ok: false, reason: `proof_http:${res.status}` };
    }
    const text = await readLimited(res, 16384);
    if (text === null) return { ok: false, reason: "proof_too_large" };
    const proof = JSON.parse(text);
    const bare = (h) => String(h ?? "").toLowerCase().replace(/^0x/, "");
    if (bare(proof.genesis_hash) !== bare(TESTNET_GENESIS)) return { ok: false, reason: "wrong_network" };
    if (sameAccount(proof.account_id, miner) === false) return { ok: false, reason: "endpoint_of_another_account" };
    if (proof.ready !== true) return { ok: false, reason: "not_ready" };
    const model = proof.model_identity?.requested_slug;
    if (typeof model !== "string" || model === "") return { ok: false, reason: "no_model" };
    // A multi-turn session binds its bare open to this session key and buys exactly this identity (the SDK checks both again).
    const enclaveKey = /^(?:0x)?[0-9a-fA-F]{64}$/.test(String(proof.enclave_key ?? "")) ? `0x${bare(proof.enclave_key)}` : null;
    return { ok: true, model, worker: proof.image?.version ?? null, enclaveKey, identity: proof.model_identity };
  } catch (error) {
    return { ok: false, reason: error?.name === "TimeoutError" ? "timeout" : "bad_proof" };
  }
}

function chainConstants(api) {
  const cc = api.consts.computeChannel ?? {};
  const big = (v, fallback) => (v === undefined || v === null ? fallback : BigInt(v.toString()));
  const blockMs = big(api.consts.babe?.expectedBlockTime, 1000n);
  const sessionBlocks = (BigInt(SESSION_SECONDS) * 1000n + blockMs - 1n) / blockMs;
  return {
    windowBlocks: minBig(sessionBlocks, big(cc.maxUnconsentedSessionBlocks, sessionBlocks)),
    tariff: big(cc.unconsentedReservationTariff, 0n),
    basePerTurn: big(cc.basePerTurn, 0n),
    blockMs,
    // Multi-turn sessions keep to this command's window limit (see BARE_WINDOW_BLOCKS), under the runtime's own.
    maxBareBlocks: minBig(bareWindowLimit, big(cc.maxUnconsentedSessionBlocks, BARE_WINDOW_BLOCKS)),
    turnBlocks: (BigInt(LONG_TURN_TIMEOUT_SECONDS) * 1000n + blockMs - 1n) / blockMs,
  };
}

/**
 * Check every candidate (FLOPScan record, signed endpoint proof, chain capacity), size its escrow
 * (force-open floor = reservation rate × window × tariff), and rank the usable ones.
 */
export async function evaluateMiners(api, candidates, p) {
  const now = deps.now();
  const consts = chainConstants(api);
  const promptTokens = p.promptTokens !== undefined ? BigInt(p.promptTokens) : BigInt(Math.ceil(p.promptChars / 2) + 16);
  const wantModel = typeof p.model === "string" ? p.model.toLowerCase() : null;
  const long = p.turns >= 2;
  const gateOptions = { allowUnproven: p.allowUnproven === true, long };
  // 1) The miner's own signed proof and its chain capacity: most candidates stop here. Miners are asked many at a time,
  // the one RPC node only a few. A dropped connection is waited out for up to a minute in all (it comes back by itself):
  // the miners read meanwhile would look as if they had no capacity.
  const chainTurn = slots(p.chainReads ?? CHAIN_READS);
  let downSince = null;
  let pause = null; // one wait for all the reads that failed
  // The reads of 15 seconds share one finalized block: with a block of its own each miner costs about twice the requests.
  let head = null;
  const headNow = () => {
    if (head === null || deps.now() - head.at >= 15e3) head = { at: deps.now(), hash: api.rpc.chain.getFinalizedHead() };
    return head.hash;
  };
  const capacityOf = async (address) => {
    for (;;) {
      try {
        const capacity = await deps.sdk.computeChannel.readMinerCapacity(api, address, await headNow());
        downSince = null;
        return capacity ?? null;
      } catch (error) {
        head = null;
        if (TRANSIENT_RPC.test(String(error?.message ?? error)) === false) return null;
        downSince ??= deps.now();
        if (deps.now() - downSince >= CAPACITY_RETRY_MS) return null;
        pause ??= deps.sleep(5000).finally(() => { pause = null; });
        await pause;
      }
    }
  };
  const silent = p.silent ?? new Map(); // endpoints that did not answer earlier in this run, not asked again for a while
  const checked = await mapLimit(candidates, PROBES_AT_ONCE, async (c) => {
    const out = { ...c, flopscan: null, proof: null, capacity: null, floor: 0n, model: null, escrow: null, escrowReason: null };
    const before = silent.get(c.endpoint);
    if (before !== undefined && now - before.at < SILENT_ENDPOINT_MS) {
      out.proof = before.proof;
      return out;
    }
    out.proof = await probeEndpoint(c.endpoint, c.address);
    if (["timeout", "unreachable"].includes(out.proof.reason)) silent.set(c.endpoint, { at: now, proof: out.proof });
    if (out.proof.ok === false) return out;
    out.model = out.proof.model;
    if (wantModel !== null && out.model.toLowerCase() !== wantModel) {
      out.proof = { ok: false, reason: `other_model:${out.model}` };
      return out;
    }
    out.capacity = await chainTurn(() => capacityOf(c.address));
    out.floor = (out.capacity?.rate ?? 0n) * consts.windowBlocks * consts.tariff;
    return out;
  });
  // 2) FLOPScan, gently, only for miners that can serve; one slower pass again if it was down.
  const servable = checked.filter((c) => c.proof?.ok === true && (c.capacity === null || c.capacity.fits !== false));
  const cache = loadFlopscanCache();
  const breaker = { failures: 0, down: false };
  await mapLimit(servable, 6, async (c) => {
    c.flopscan = await fetchFlopscan(c.address, now, cache, breaker);
  });
  if (breaker.down) {
    await deps.sleep(10000);
    Object.assign(breaker, { failures: 0, down: false });
    const missing = servable.filter((c) => c.flopscan === null || c.flopscan.cached);
    await mapLimit(missing, 2, async (c) => {
      const f = await fetchFlopscan(c.address, now, cache, breaker);
      if (f !== null && (c.flopscan === null || f.cached === false)) c.flopscan = f;
    });
  }
  saveFlopscanCache(cache);
  // 3) Escrow: what the user pays, raised to the force-open floor and to what the miner serves.
  const minimums = loadMinimums();
  for (const c of servable) {
    if (flopscanGate(c.flopscan, gateOptions) !== null) continue;
    if (p.turns >= 2) {
      sizeLongSession(c, p, consts, minimums[c.address] ?? c.flopscan?.minPaidEscrow ?? 0n);
      continue;
    }
    const price = priceOf(p.catalog, c.address, c.model);
    const worstTurn = consts.basePerTurn + (promptTokens + BigInt(p.maxTokens)) * price.gnPerToken * price.flopPerGn;
    const minEscrow = minimums[c.address] ?? c.flopscan?.minPaidEscrow ?? 0n;
    const sized = sizeEscrow({
      perSession: p.perSession, floor: c.floor, worstTurn, maxPerSession: p.maxPerSession, remaining: p.remaining, available: p.available, minEscrow,
    });
    c.escrow = sized.escrow;
    if (sized.escrow === null) c.escrowReason = `${sized.reason}:${formatFlop(sized.need, 4)}`;
  }
  // The network's state, from every servable miner's last two hours: paid sessions against refunded and stuck ones.
  const network = { paid: 0, bad: 0 };
  for (const c of servable) {
    if (c.flopscan === null) continue;
    network.paid += c.flopscan.paid2h;
    network.bad += c.flopscan.refunded2h + (long ? c.flopscan.stuckLong : c.flopscan.stuck20m);
  }
  const ranked = rankCandidates(checked, gateOptions);
  const known = new Map(p.known ?? []); // how channels went lately, by miner; from the last look for those not asked now
  // Multi-turn: miners with free places to spare first, then the most vouchers for the FLOP and the time a session
  // costs (payment, open fee, minutes; a 14B miner at 1.15 FLOP beats a 4B one at 1.6, and one three times as fast at
  // about the same price beats both), then the best record among about equals.
  if (long) {
    const roomy = (c) => (freePlaces(c.capacity) >= ROOMY_PLACES ? 1 : 0);
    for (const c of ranked.ok) {
      c.long.outlook = longSessionOutlook({
        targetGn: c.long.targetGn, allowRate: c.long.allowRate, blockSeconds: p.blockSeconds, window: c.long.window,
        seenPerMin: (c.flopscan?.long2h ?? 0) >= LONG_SEEN_MIN ? c.flopscan.longPerMin : null,
      });
    }
    // What became of channels like the one we would open, at the miner and at its operator's others.
    for (const c of servable) if (c.flopscan !== null) known.set(c.address, { endpoint: c.endpoint, ends: c.flopscan.ends, done: c.flopscan.done });
    const served = servedAgents([...known.values()].map(({ ends }) => ends));
    const fleets = new Map();
    for (const { endpoint, ends, done } of known.values()) {
      const fleet = fleetOf(endpoint);
      if (fleet === null) continue;
      const all = fleets.get(fleet) ?? { ends: [], done: [] };
      fleets.set(fleet, { ends: [...all.ends, ...ends], done: [...all.done, ...done] });
    }
    for (const { ends, done } of fleets.values()) for (const list of [ends, done]) list.sort((a, b) => b.at - a.at);
    const passed = [];
    for (const c of ranked.ok) {
      const own = endsLikeOurs(c.flopscan?.ends ?? [], c.escrow, served);
      const operator = fleets.get(fleetOf(c.endpoint)) ?? { ends: [], done: [] };
      const fleet = endsLikeOurs(operator.ends, c.escrow, served);
      const away = turnedAway(own);
      const fleetAway = turnedAway([], fleet);
      if (away !== null || fleetAway !== null) {
        ranked.skipped.push({ ...c, reason: away !== null ? `turned_away:${away}` : `fleet_away:${fleetAway}` });
        continue;
      }
      // Its record: channels like ours when there are enough of them (its own, else its operator's), else all payments.
      const like = [own, fleet].find((ends) => ends.length >= LIKE_OURS_MIN)?.slice(0, LIKE_OURS_LATEST);
      const paid = like === undefined ? c.flopscan?.paid2h ?? 0 : like.filter((x) => x.end === "paid").length;
      const failed = like === undefined ? (c.flopscan?.refunded2h ?? 0) + own.filter((x) => x.end === "dropped").length : like.length - paid;
      c.record = { paid, failed: failed + (c.flopscan?.stuckLong ?? 0) };
      // How far sessions like ours get: at the miner, else at its operator's others.
      c.long.typical = typicalGn(c.flopscan?.done ?? [], c.escrow, served) ?? typicalGn(operator.done, c.escrow, served);
      passed.push(c);
    }
    ranked.ok = passed;
    for (const c of ranked.ok) {
      c.rank = { roomy: roomy(c), tier: valueTier({
        targetGn: expectedGn(c.long.outlook.gn, c.long.typical), pricePerGn: VOUCHER_PRICE_PER_GN, escrow: c.escrow ?? 0n, openFee: p.openFee ?? 0n,
        hours: c.long.outlook.minutes / 60, hourFlop: LONG_HOUR_FLOP, ...c.record,
      }) };
    }
    ranked.ok.sort((x, y) => y.rank.roomy - x.rank.roomy || y.rank.tier - x.rank.tier || (y.long?.turns ?? 0) - (x.long?.turns ?? 0) || y.score - x.score);
  }
  return { ...ranked, flopscanDown: breaker.down, network, known };
}

/**
 * A multi-turn session's plan for miner `c` (c.long, c.escrow), or the reason it cannot have one (c.escrowReason).
 * `minEscrow` is the least the miner takes for a channel: what it named when it refused one, else the smallest escrow
 * FLOPScan saw it paid for. Miners raise it with the network fee (1.5 FLOP at 100x on 20 December).
 */
function sizeLongSession(c, p, consts, minEscrow) {
  c.escrow = null;
  if (c.proof.enclaveKey === null || c.proof.enclaveKey === undefined || identityFromWire(c.proof.identity, hexToU8a) === null) {
    c.escrowReason = "no_identity";
    return;
  }
  if (c.capacity === null || !(c.capacity.rate > 0n)) {
    c.escrowReason = "no_rate";
    return;
  }
  const price = priceOf(p.catalog, c.address, c.model);
  const context = p.catalog?.contexts?.get(c.model) ?? KNOWN_CONTEXTS[String(c.model).toLowerCase()] ?? 16384;
  const table = longTableTokens(context, p.maxTokens, p.inputTokensSet ? p.inputTokens : null);
  const attention = attentionPerMillion(c.model, price.gnPerToken);
  // A typical turn: the table, its question and most of the history room, then a full reply.
  const promptTokens = table + 600 + Math.round(LONG_HISTORY_TOKENS * 0.75);
  const turnGn = turnGnEstimate({ gnPerToken: price.gnPerToken, attention, promptTokens, completionTokens: p.maxTokens });
  const maxEscrow = minBig(p.maxPerSession, p.remaining, p.available);
  const plan = table === 0 ? { reason: "no_rate", need: 0n } : planLongSession({
    rate: c.capacity.rate, cap: c.capacity.cap ?? null, turnGn, turns: p.turns, tariff: consts.tariff,
    maxBlocks: consts.maxBareBlocks, maxWallBlocks: BigInt(Math.floor((LONG_MAX_MINUTES * 60) / p.blockSeconds)),
    turnBlocks: consts.turnBlocks, safetyBlocks: LONG_SAFETY_BLOCKS, maxEscrow, minEscrow, maxTurns: p.turns,
  });
  if (plan.reason !== undefined) {
    if (plan.reason !== "escrow") c.escrowReason = plan.reason;
    else if (plan.need > p.maxPerSession) c.escrowReason = `escrow_above_cap:${formatFlop(plan.need, 4)}`;
    else if (plan.need > p.remaining) c.escrowReason = `over_budget:${formatFlop(plan.need, 4)}`;
    else c.escrowReason = `low_balance:${formatFlop(plan.need, 4)}`;
    return;
  }
  // The channel's turn limit: the warm-up, the planned turns and two more if the estimate ran high.
  const maxTurns = plan.turns + 3;
  c.escrow = plan.escrow;
  c.long = { ...plan, maxTurns, cap: maxEscrow, table, context, attention, gnPerToken: price.gnPerToken, flopPerGn: price.flopPerGn, turnGn };
}

/** The cheapest miner left out only by the per-session cap, to suggest a cap that reaches it. */
function cheapestAboveCap(ranking) {
  let best = null;
  for (const c of ranking.skipped) {
    if (c.reason.startsWith("escrow_above_cap:") === false) continue;
    const need = parseFlop(c.reason.split(":")[1]);
    if (best === null || need < best.need) best = { host: hostOf(c.endpoint), need };
  }
  return best;
}

function printCheapestHint(ranking, t, cap) {
  const best = cheapestAboveCap(ranking);
  if (best !== null) log(t("cheapestHint", { cap: formatFlop(cap, 4), host: best.host, need: formatFlop(best.need, 4) }));
}

/** What a multi-turn session at this miner is expected to do, for its line in the ranking. */
function planNote(c, t) {
  if (c.long?.outlook === undefined) return "";
  const { gn, minutes } = c.long.outlook;
  const turns = minBig(BigInt(c.long.turns), ceilDiv(gn, c.long.turnGn)); // as many as get done in the window
  return t("rankPlan", { turns, min: Math.round(minutes), voucher: formatFlop(minBig(gn * VOUCHER_PRICE_PER_GN, c.escrow), 3) });
}

function printRanking(ranking, t, limit = 10, all = false) {
  if (ranking.ok.length > 0) {
    log(t("rankHeader"));
    ranking.ok.slice(0, limit).forEach((c, i) => {
      const f = c.flopscan;
      log(t("rankRow", {
        i: i + 1, host: hostOf(c.endpoint), model: c.model, paid: f ? f.paid2h : "?", refunded: f ? f.refunded2h : "?",
        last: f && f.lastPaidMin !== null ? t("minutesAgo", { n: f.lastPaidMin }) : "-",
        inflight: f ? f.inFlight : "?", escrow: formatFlop(c.escrow, 4), score: c.score, note: `${planNote(c, t)}${f?.cached ? t("cachedNote") : ""}`,
      }));
    });
  }
  if (ranking.skipped.length === 0) return;
  if (all) {
    log(t("skippedHeader"));
    for (const c of ranking.skipped) log(t("skippedRow", { host: hostOf(c.endpoint), reason: reasonText(t, c.reason) }));
    return;
  }
  const parts = summarizeSkipped(ranking.skipped).map(([group, n]) => `${n} ${t(`group_${group}`)}`).join(", ");
  log(t("skippedSummary", { n: ranking.skipped.length, parts }));
}

// ---------- channels: inspect, refund, finalize ----------

/** A channel at the finalized head: state, refund deadlines, challenge end. */
export async function inspectChannel(api, channelId, { deadlines = true } = {}) {
  const head = await api.rpc.chain.getFinalizedHead();
  const [at, header] = await Promise.all([api.at(head), api.rpc.chain.getHeader(head)]);
  const block = BigInt(header.number.toString());
  const raw = await at.query.computeChannel.channels(channelId);
  if (raw.isNone) return { block, state: null, end: 0n, ackDeadline: null, challengeEnd: null };
  const ch = raw.unwrap();
  const state = ch.state.type;
  const openedAt = BigInt(ch.openedAt.toString());
  const end = openedAt + BigInt(ch.sla.maxDuration.toString());
  let ackDeadline = null;
  let challengeEnd = null;
  if (state === "Settling") challengeEnd = BigInt(ch.state.asSettling.challengeEnd.toString());
  if (state === "PendingAck" && deadlines) {
    try {
      const opened = await api.at(await api.rpc.chain.getBlockHash(openedAt));
      for (const { event } of await opened.query.system.events()) {
        if (event.section === "computeChannel" && event.method === "ForceOpenRequested"
          && event.data.channelId.toHex() === channelId) ackDeadline = BigInt(event.data.ackDeadline.toString());
      }
    } catch {
      ackDeadline = null; // pruned history: fall back to the channel's end block
    }
  }
  return { block, state, end, ackDeadline, challengeEnd };
}

/** The network fee of a refund call (timeout or expireForceOpen) now; null when the chain cannot price it. */
async function refundFeeNow(api, address, action) {
  try {
    const zero = new Uint8Array(32);
    const call = action === "expireForceOpen" ? api.tx.computeChannel.expireForceOpen(zero) : api.tx.computeChannel.timeout(zero);
    const fee = BigInt((await call.paymentInfo(address)).partialFee.toString());
    return fee > 0n ? fee : null;
  } catch {
    return null;
  }
}

async function submitRecovery(client, channelId, action) {
  const cc = deps.sdk.computeChannel;
  const chain = new cc.ComputeChannelChainClient(new cc.FlopChainSubmitter(tippedApi(client.api, refundTip), client.signer, true));
  const id = hexToU8a(channelId);
  if (action === "timeout") return chain.timeout(id);
  if (action === "expireForceOpen") return chain.expireForceOpen(id);
  if (action === "finalize") return chain.finalize(id);
  throw new Error(`no recovery call for ${action}`);
}

/** FLOPScan's record of one channel: the channel's own page, else the miner's recent sessions; null when not there. */
async function channelRecord(entry) {
  const closed = (x) => (["PAID", "REFUNDED"].includes(x?.paymentStatus) ? x : null); // LOCKED: not final yet
  try {
    const own = closed(await getJson(`${FLOPSCAN}/api/compute-channels/${entry.channelId}`));
    if (own !== null) return own;
  } catch {
    // Not indexed yet, or the explorer is busy: the miner's page may still have it.
  }
  try {
    const record = await getJson(`${FLOPSCAN}/api/miners/${entry.miner}`);
    return closed((record?.work?.recentSessions ?? []).find((x) => String(x.channelId).toLowerCase() === entry.channelId.toLowerCase()));
  } catch {
    return null;
  }
}

/**
 * How FLOPScan saw a closed channel end: paid to the miner or refunded; null when it cannot tell. The explorer can
 * show a settlement a little after the channel leaves the chain, so it is asked again for up to `waitMs`.
 */
async function channelOutcome(entry, waitMs = 0) {
  const stopAt = deps.now() + waitMs;
  for (;;) {
    const s = await channelRecord(entry);
    if (s !== null) {
      const gn = /^\d+$/.test(String(s.aggregateGn ?? "")) ? BigInt(s.aggregateGn) : null;
      return { paid: s.paymentStatus === "PAID", minerPaid: s.minerPaid ?? null, status: s.paymentStatus, gn };
    }
    if (deps.now() >= stopAt) return null;
    await deps.sleep(Math.min(20000, stopAt - deps.now()));
  }
}

/** The compute a settled channel processed (FLOPScan's record when the SDK could not confirm it): kept and shown. */
function noteCompute(entry, gn, t) {
  if (gn === null || gn === undefined) return;
  entry.aggregateGn = gn.toString();
  const vouchers = minBig(gn * VOUCHER_PRICE_PER_GN, BigInt(entry.escrow ?? 0));
  log(t("computeLanded", { gn: gn.toString(), voucher: formatFlop(vouchers, 6) }));
}

/** Closed channels (up to a week old) whose payment was unclear are looked up again; a settled one counts as done. */
async function recheckUnclear(journal, t) {
  const recent = (c) => deps.now() - Date.parse(c.createdAt ?? "") < 7 * 24 * 3600e3;
  for (const entry of journal.data.channels.filter((c) => c.status === "closed" && c.outcomeUnknown === true && c.channelId && recent(c))) {
    const outcome = await channelOutcome(entry);
    if (outcome === null) continue;
    delete entry.outcomeUnknown;
    if (outcome.paid) {
      entry.status = "settled";
      if (outcome.minerPaid) entry.minerPaid = String(outcome.minerPaid);
      log(t("paymentLandedLater", { channel: `${entry.channelId.slice(0, 10)}…`, paid: outcome.minerPaid ? formatFlop(outcome.minerPaid, 4) : "?" }));
      noteCompute(entry, outcome.gn, t);
    }
    journal.upsert(entry);
  }
}

/**
 * One recovery step for a journaled channel: inspect, and with `send` submit the call that applies. `dear` collects
 * the refunds that cost more than they return, for the caller to say in one line; without it each has its own.
 */
export async function recoverOnce(client, journal, entry, send, t, outcomeWaitMs = 0, dear = null) {
  const info = await inspectChannel(client.api, entry.channelId);
  if (info.state !== null && entry.seenOnChain !== true) {
    entry.seenOnChain = true;
    journal.upsert(entry);
  }
  const young = entry.seenOnChain !== true && deps.now() - Date.parse(entry.createdAt) < YOUNG_MS;
  const plan = recoveryAction({ ...info, young });
  if (plan.action === "done") {
    entry.status = entry.status === "settling" ? "settled" : "closed";
    if (entry.paymentPending === true && entry.status === "closed") {
      const outcome = await channelOutcome(entry, outcomeWaitMs);
      if (outcome?.paid) {
        entry.status = "settled";
        if (outcome.minerPaid) entry.minerPaid = String(outcome.minerPaid);
        log(t("paymentLanded", { paid: outcome.minerPaid ? formatFlop(outcome.minerPaid, 4) : "?" }));
        noteCompute(entry, outcome.gn, t);
      } else if (outcome === null) entry.outcomeUnknown = true;
    }
    entry.closedAt = isoNow();
    delete entry.intent;
    journal.upsert(entry);
  } else if (send && RECOVERY_CALLS.includes(plan.action)) {
    // A refund that hardly pays for its network fee is not sent: the escrow waits in the channel (it does not expire)
    // until fees fall. On 20 December a timeout cost ~0.7–1.4 FLOP at 100x, more than a small channel holds.
    if (plan.action !== "finalize") {
      const fee = await refundFeeNow(client.api, client.signer?.address, plan.action);
      const amount = BigInt(entry.escrow ?? 0);
      // The refund carries a tip too: what it costs is its fee and that.
      if (fee !== null && (fee + refundTip()) * REFUND_WORTH_PCT > amount * 100n) {
        if (dear === null) log(t("refundUneconomic", { fee: formatFlop(fee, 4), amount: formatFlop(amount, 4) }));
        else dear.push({ fee, amount });
        return { plan: { action: "uneconomic" }, info };
      }
    }
    const r = await submitRecovery(client, entry.channelId, plan.action);
    if (plan.action === "finalize") {
      entry.status = "settled";
      entry.minerPaid = r.minerPaid.toString();
      entry.finalizeTx = String(r.txHash);
      log(t("finalized", { paid: formatFlop(r.minerPaid, 4), tx: entry.finalizeTx }));
    } else {
      entry.status = "refunded";
      entry.refunded = r.refunded.toString();
      entry.refundTx = String(r.txHash);
      log(t("refunded", { amount: formatFlop(r.refunded, 4), tx: entry.refundTx }));
    }
    entry.closedAt = isoNow();
    delete entry.intent;
    journal.upsert(entry);
  }
  return { plan, info };
}

/** One recovery step for every channel earlier runs left unfinished, before a run starts. */
async function recoverEarlier(client, journal, t) {
  const dear = [];
  for (const entry of pendingEntries(journal)) {
    try {
      await recoverOnce(client, journal, entry, true, t, 0, dear);
    } catch (error) {
      // Left for `recover`.
      if (unconfirmedSend(error)) log(t("refundUnconfirmed", { channel: `${entry.channelId.slice(0, 10)}…` }));
    }
  }
  if (dear.length === 0) return;
  const fee = formatFlop(maxBig(...dear.map((x) => x.fee)), 4);
  const amount = formatFlop(dear.reduce((sum, x) => sum + x.amount, 0n), 4);
  log(dear.length === 1 ? t("refundUneconomic", { fee, amount }) : t("refundsUneconomic", { n: dear.length, fee, amount }));
}

/** What came back from earlier channels (`entries`) that closed on chain since they were listed, without our refund. */
async function returnedMeanwhile(client, journal, entries, t) {
  let sum = 0n;
  for (const entry of entries) {
    try {
      if (PENDING.includes(entry.status)) await recoverOnce(client, journal, entry, false, t);
      if (entry.status !== "closed") continue;
      const outcome = await channelOutcome(entry);
      if (outcome?.paid) { // the miner settled it after all
        entry.status = "settled";
        if (outcome.minerPaid) entry.minerPaid = String(outcome.minerPaid);
        noteCompute(entry, outcome.gn, t);
        journal.upsert(entry);
      } else if (outcome !== null || entry.seenOnChain === true) sum += BigInt(entry.escrow ?? 0);
      // Else the chain never showed it: an open that did not get into a block. Nothing left the wallet, so nothing
      // came back.
    } catch {
      break; // the chain does not answer now: a later run looks again
    }
  }
  return sum;
}

/** Keep checking a stuck channel; submit the refund (or finalize) as soon as the chain allows it. */
export async function waitAndRefund(client, journal, entry, t, maxWaitMs = 45 * 60e3) {
  const stopAt = deps.now() + maxWaitMs;
  let lastNote = -Infinity;
  let failingSince = null;
  let lastError = -Infinity;
  for (;;) {
    let step = null;
    try {
      step = await recoverOnce(client, journal, entry, true, t, OUTCOME_WAIT_MS);
      failingSince = null;
    } catch (error) {
      // A dropped connection is waited out (the provider reconnects), for up to an hour while escrow is locked: the
      // refund goes out as soon as the network is back. A longer outage leaves it for `recover --wait`.
      failingSince ??= deps.now();
      if (deps.now() - lastError >= 120e3) {
        log(t("rpcError", { error: String(error?.message ?? error).split("\n")[0].slice(0, 160) }));
        lastError = deps.now();
      }
      if (deps.now() - failingSince >= REFUND_RPC_RETRY_MS) {
        log(t("refundLater"));
        return entry.status;
      }
    }
    if (step !== null) {
      if (step.plan.action === "done") {
        if (entry.status !== "settled") log(t(entry.outcomeUnknown === true ? "paymentUnclear" : "channelClosed"));
        return entry.status;
      }
      if (PENDING.includes(entry.status) === false) return entry.status;
      if (step.plan.action === "uneconomic") return entry.status;
      if (step.plan.action !== "wait") {
        log(t("refundLater"));
        return entry.status;
      }
      if (deps.now() - lastNote >= 120e3) {
        if (step.plan.until === null) log(t("waitChain"));
        else {
          const left = Number(step.plan.until - step.info.block);
          log(t("waitRefund", { block: step.info.block, until: step.plan.until, min: Math.max(1, Math.ceil((left * BLOCK_SECONDS) / 60)) }));
        }
        lastNote = deps.now();
      }
      // The overall bound applies while the chain answers; an outage is bounded by REFUND_RPC_RETRY_MS above.
      if (deps.now() > stopAt) {
        log(t("refundLater"));
        return entry.status;
      }
    }
    await deps.sleep(30000);
  }
}

/**
 * While a session runs: a progress line every minute, and a stall signal when the channel is
 * past its refund point by STALL_BLOCKS but the SDK has not returned.
 */
function startHeartbeat(api, entry, t, onStall, everyMs = 60000) {
  const started = deps.now();
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      let state = "unknown";
      let block = "?";
      if (entry.channelId) {
        const info = await inspectChannel(api, entry.channelId, { deadlines: false });
        state = info.state ?? "none";
        block = String(info.block);
        if (info.state !== null) entry.seenOnChain = true;
        if (info.state !== null) entry.lastState = info.state; // PendingAck until the miner acknowledges
        if (info.state === "Open" && entry.openSeenAt === undefined) entry.openSeenAt = isoNow();
        if ((info.state === "Open" || info.state === "PendingAck") && info.block > info.end + STALL_BLOCKS) onStall();
      }
      const minutes = Math.round((deps.now() - started) / 60000);
      if (minutes <= 5 || minutes % 3 === 0) log(t("heartbeat", { min: minutes, state: t(`state_${state}`), block }));
    } catch {
      // Progress lines are best effort.
    } finally {
      busy = false;
    }
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** Best block minus finalized block: how far finality trails the chain. */
export async function finalityLag(api) {
  const [best, finalizedHash] = await Promise.all([api.rpc.chain.getHeader(), api.rpc.chain.getFinalizedHead()]);
  const finalized = await api.rpc.chain.getHeader(finalizedHash);
  return BigInt(best.number.toString()) - BigInt(finalized.number.toString());
}

/**
 * A channel is opened only while finality keeps up: the SDK waits up to two minutes for its open to
 * finalize, and a stall past that leaves a channel nobody uses until its refund point.
 */
async function waitForFinality(api, t, maxWaitMs = 10 * 60e3) {
  const start = deps.now();
  let lastNote = -Infinity;
  for (;;) {
    let lag = null;
    try {
      lag = await finalityLag(api);
    } catch {
      lag = null;
    }
    if (lag !== null && lag <= MAX_FINALITY_LAG) return true;
    if (deps.now() - start >= maxWaitMs) {
      log(t("finalityStuck", { min: Math.round(maxWaitMs / 60000) }));
      return false;
    }
    if (deps.now() - lastNote >= 120e3) {
      log(t("finalityWait", { lag: lag ?? "?" }));
      lastNote = deps.now();
    }
    await deps.sleep(20000);
  }
}

// ---------- faucet ----------

/** What a faucet answer says beyond its outcome: reason, HTTP status, when to retry. HTML pages are not printed. */
function faucetDetail(r) {
  const clean = (x) => (/<!doctype html|<html/i.test(String(x)) ? String(x).replace(/\s*-?\s*<!doctype html[\s\S]*$|\s*-?\s*<html[\s\S]*$/i, " (Cloudflare HTML)") : x);
  const parts = [r.reason, r.error, r.status ? `HTTP ${r.status}` : null,
    r.retryAfterSeconds ? `retry after ${r.retryAfterSeconds} s` : null,
    r.nextEligibleAt ? `next eligible ${r.nextEligibleAt}` : null, r.nextFreeAt ? `next free ${r.nextFreeAt}` : null];
  const text = parts.filter((x) => x !== undefined && x !== null && x !== "").map((x) => String(clean(x))).join(", ");
  return text === "" ? "-" : text.slice(0, 300);
}

const isRateLimited = (r) => r.status === 429 || /HTTP 429/.test(`${r.error ?? ""} ${r.reason ?? ""}`);
const isFaucetBusy = (r) => r.reason === "faucet_busy" || /faucet busy/i.test(String(r.error ?? ""));
/** The faucet's own words for a refusal, short; "queue full" when it says so. */
function busyDetail(t, r) {
  const text = String(r.error ?? r.reason ?? "").replace(/^Faucet request failed: HTTP \d+ - /i, "");
  if (/queue is full/i.test(text)) return t("queueFull");
  if (r.queue === "busy" || /capacity full|not forwarded/i.test(text)) return t("capacityFull");
  return /<html|<!doctype|HTML error page/i.test(text) ? `HTTP ${r.status ?? "?"}` : text.slice(0, 90);
}
const isNonceReused = (r) => r.status === 409 || r.reason === "nonce_reused" || /nonce already used/i.test(String(r.error ?? ""));
/** Refusals the faucet means, whatever their HTTP status (they can come as a 429): retrying does not help. */
const CAP_REASONS = ["agent_daily_cap", "daily_cap", "agent_spend_missing"];
const capReason = (r) => (CAP_REASONS.includes(r.reason) ? r.reason : null);
/** HTTP 403 in front of the faucet (Cloudflare error 1010, "browser_signature_banned"): the claim never got there. */
const isBlocked = (r) => r.success !== true && (r.status === 403 || /HTTP 403\b/.test(String(r.error ?? "")));
/** A faucet time (ISO) on the user's own clock and in their language; else now + Retry-After; else "?". */
function whenText(iso, retryAfterSeconds, t) {
  let d = new Date(String(iso ?? ""));
  if (Number.isNaN(d.getTime()) && Number(retryAfterSeconds) > 0) d = new Date(deps.now() + Number(retryAfterSeconds) * 1000);
  return Number.isNaN(d.getTime()) ? "?" : d.toLocaleString(t("locale"), { dateStyle: "short", timeStyle: "short" });
}
/** No answer came back: the connection failed before the claim was sent. Our own checks do not count. */
const isNoAnswer = (r) => r.success !== true && r.outcome === "refused" && r.status === undefined
  && /nonce must be|signature must be|expected a Testnet faucet/i.test(String(r.error ?? "")) === false;
/** The faucet took the claim (an async receipt) and has not sent the grant yet, or its status could not be read. */
const isQueued = (r) => r.success !== true && r.outcome === "unknown"
  && (r.reason === "grant_pending" || r.status === 202 || /grant still pending/i.test(String(r.error ?? "")));
/** Capacity full in front of the faucet (queue "busy"): the claim was not forwarded; the same signed request goes again. */
const isCapacityFull = (r) => isFaucetBusy(r) && r.queue === "busy";
/** Final and unpaid: the faucet could not send (or prepare) the grant; the next try signs a higher nonce. */
const isTransferFailed = (r) => r.reason === "transfer_failed" || r.reason === "transfer_preparation_failed";
/** The faucet itself is out of funds (HTTP 503 low_balance, 15–16 Dec): it pays again after an operator refills it. */
const isFaucetEmpty = (r) => r.reason === "low_balance" || /faucet is out of funds/i.test(String(r.error ?? ""));
/** The faucet pays nobody for now (its signer is held; minutes on 22 December). It reserved nothing: the same request can go again. */
const isFaucetPaused = (r) => r.reason === "signing_held";
/** This IP used its 3 grants of the last 24 hours (HTTP 429 ip_daily_budget): every wallet on the connection counts. */
const isIpCap = (r) => r.reason === "ip_daily_budget" || /ip_daily_budget/i.test(String(r.error ?? ""));

/**
 * What a claim answer means for the next try (flop.network/llms.txt, "Get Testnet FLOP"): "queued", "full", "empty",
 * "paused", "ipCap", "noAnswer" and "unclear" repeat the same signed request; "busy" and "failed" sign a higher nonce;
 * the rest stop.
 */
function claimKind(r) {
  if (r.success === true) return "ok";
  // A receipt outranks how its status read went (a 403 or 429 there says nothing about the reserved grant).
  if (isQueued(r)) return "queued";
  if (capReason(r) !== null) return "cap";
  if (isBlocked(r)) return "blocked";
  if (isIpCap(r)) return "ipCap";
  if (isRateLimited(r)) return "limited";
  if (isTransferFailed(r)) return "failed";
  if (isCapacityFull(r)) return "full";
  if (isFaucetBusy(r)) return "busy";
  if (isFaucetEmpty(r)) return "empty";
  if (isFaucetPaused(r)) return "paused";
  if (isNoAnswer(r)) return "noAnswer";
  if (r.outcome === "unknown") return "unclear";
  return "refused";
}

/** macOS: keep the computer awake while a long claim runs; caffeinate exits together with this process. */
function keepMacAwake() {
  if (process.platform !== "darwin") return false;
  try {
    const child = spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Seconds before the next try: "capacity full" follows the faucet's Retry-After (10–60 s); the rest waits at least a minute. */
function claimPace(kind, r) {
  const after = Number(r.retryAfterSeconds);
  if (kind === "full") return Number.isFinite(after) && after > 0 ? Math.min(CLAIM_SPACING_SECONDS, Math.max(IP_COOLDOWN_SECONDS, after)) : CLAIM_SPACING_SECONDS;
  return Math.max(CLAIM_SPACING_SECONDS, Number.isFinite(after) ? after : 0);
}

/** Watches the balance for up to two minutes for a grant that was just paid; the amount, or null when none is seen. */
async function grantSeen(balanceProbe, startBalance) {
  for (let i = 0; i < 8; i++) {
    const now = await balanceProbe();
    if (now !== null && now - startBalance >= GRANT_SEEN_RAW) return now - startBalance;
    await deps.sleep(15000);
  }
  return null;
}

async function claimGrant(pair, journal, t, retryMinutes = 0, balanceProbe = null) {
  // A saved nonce belongs to a claim with no final answer yet (unknown, or queued at the faucet): it is repeated as it
  // is, with its saved signature, and the faucet answers it again without paying twice.
  // A new nonce is always above the last one this wallet sent (the faucet wants each claim's nonce above the previous).
  const lastSent = /^\d+$/.test(String(journal.data.lastClaimNonce ?? "")) ? BigInt(journal.data.lastClaimNonce) : 0n;
  let nonce = journal.data.faucet?.nonce ?? nextClaimNonce(deps.now(), lastSent);
  let raised = false;
  let queued = false; // the faucet took this nonce: it stays until a final answer
  let dropped = false; // a claim the faucet took was given up in this run: its grant can still come late
  let answered = null; // the last answer about a queued claim that was neither "queued" nor "busy", shown once
  let aboutReceipt = null; // the faucet's last answer to the receipt that was neither "pending" nor "paid", as it was
  let attempt = 1;
  let r;
  let kind;
  const patient = retryMinutes > 0;
  const deadline = deps.now() + retryMinutes * 60e3;
  let noted = -Infinity;
  let emptyNoted = -Infinity;
  // A request the faucet may already hold (queued now, or saved by an earlier run) can be paid while its later answers
  // only say "capacity full": the balance shows it.
  const startedWithSaved = journal.data.faucet !== null && journal.data.faucet !== undefined;
  const startBalance = balanceProbe === null ? null : await balanceProbe();
  let landed = null;
  log(patient ? t("claimingPatient", { min: retryMinutes }) : t("claiming"));
  if (patient && deps.keepAwake() === true) log(t("keepAwake"));
  // One signature per nonce, kept with it in the journal: a repeat sends the same signed bytes.
  const sign = (message) => {
    const saved = journal.data.faucet;
    if (typeof saved?.signature === "string") return saved.signature;
    const signature = u8aToHex(pair.sign(message));
    journal.data.faucet = { ...saved, signature };
    journal.save();
    return signature;
  };
  const receipts = {
    get: (of) => (journal.data.faucet?.nonce === of ? journal.data.faucet.receipt : undefined),
    set: (of, receipt) => {
      if (journal.data.faucet?.nonce !== of) return;
      const { unanswered: _old, ...kept } = journal.data.faucet; // a new receipt starts its own count
      journal.data.faucet = { ...kept, receipt };
      journal.save();
      aboutReceipt = null;
      log(t("claimTaken"));
    },
    forget: (receipt) => {
      if (journal.data.faucet?.receipt !== receipt) return;
      delete journal.data.faucet.receipt;
      journal.save();
    },
    heard: (status, body) => {
      // An answer about the saved claim's receipt. A bare 502 is counted (DEAD_RECEIPT_MS). "Pending" and "paid" show that
      // the faucet knows the claim, and a 502 with its reason or a 404 is an answer of its own: each ends the count. A
      // busy, limited or blocked answer says nothing about the claim either way and leaves the count as it is.
      const saved = journal.data.faucet;
      if (typeof saved?.receipt !== "string") return;
      const count = receiptAnswerCount(saved.unanswered, status, body, deps.now());
      if (count === saved.unanswered) return;
      if (count === undefined) delete saved.unanswered;
      else saved.unanswered = count;
      journal.save();
    },
    told: (status, body) => {
      let said = {};
      try {
        said = JSON.parse(body) ?? {};
      } catch { /* a proxy's page: its status says enough */ }
      if (said.queue === "busy" || said.reason === "transfer_failed") return; // the SDK tells these two apart itself
      aboutReceipt = [said.reason, said.error, `HTTP ${status}`].filter((x) => typeof x === "string").join(", ").slice(0, 200);
    },
  };
  /** Minutes of bare 502s about this claim's receipt once that is past doubt (DEAD_RECEIPT_MS, DEAD_RECEIPT_READS), else null. */
  const deadFor = () => (journal.data.faucet?.nonce === nonce
    ? deadReceiptMinutes(journal.data.faucet.unanswered, deps.now(), { ms: DEAD_RECEIPT_MS, reads: DEAD_RECEIPT_READS }) : null);
  /** Drops the claim the faucet dropped: says so, and the next request signs a higher nonce. */
  const dropDead = (min) => {
    log(t("claimDead", { min }));
    nonce = nextClaimNonce(deps.now(), BigInt(nonce));
    queued = false;
    dropped = true;
    answered = null;
    aboutReceipt = null;
  };
  let expectSaid = false; // what the tool will do about the 502s, said once
  const realFetch = globalThis.fetch;
  globalThis.fetch = claimFetch(realFetch, receipts, { ttlMs: CHAIN_CACHE_MS, now: deps.now });
  try {
    for (;;) {
      const kept = journal.data.faucet;
      journal.data.faucet = { ...(kept?.nonce === nonce ? kept : {}), nonce, at: isoNow() };
      journal.save();
      const askedAt = deps.now();
      const timeout = patient ? Math.min(CLAIM_FOLLOW_MS, Math.max(30e3, deadline - askedAt)) : CLAIM_TIMEOUT_MS;
      r = await deps.sdk.claimTestnetAgentFunds(pair.address, { nonce, sign, timeout, retryBusy: true });
      kind = claimKind(r);
      // About one request a minute; the minutes a claim was followed by its receipt count.
      const pace = () => Math.max(IP_COOLDOWN_SECONDS, Math.ceil(claimPace(kind, r) - (["queued", "failed"].includes(kind) ? deps.now() - askedAt : 0) / 1000));
      if (kind === "ok") break;
      if (kind === "queued") queued = true;
      if ((queued || dropped || startedWithSaved) && startBalance !== null) {
        const now = await balanceProbe();
        if (now !== null && now - startBalance >= GRANT_SEEN_RAW) {
          landed = now - startBalance;
          break;
        }
      }
      if (kind === "failed") queued = false; // the queued claim's final answer: unpaid
      // Checked right after an answer about the receipt, never on an earlier run's count alone: the look just taken
      // is part of it, so a claim the faucet has answered properly since is not given up.
      const dead = kind === "queued" ? deadFor() : null;
      if (dead !== null) {
        dropDead(dead);
        await deps.sleep(IP_COOLDOWN_SECONDS * 1000);
        attempt = patient ? attempt + 1 : 1; // a new claim: a plain run gives it its own tries
        continue;
      }
      if (isNonceReused(r) && (raised === false || queued)) {
        // The faucet wants a nonce above the address's previous one (DID Studio signs nanosecond nonces), or it dropped
        // a claim from its queue: a paid claim is answered with its transaction, a dropped one is used up and unpaid.
        raised = true;
        nonce = nextClaimNonce(deps.now(), nonceFloorFrom(r.error) ?? BigInt(nonce));
        log(t(queued ? "claimDropped" : "nonceRaised"));
        if (queued) await deps.sleep(IP_COOLDOWN_SECONDS * 1000);
        queued = false;
        continue;
      }
      if (kind === "cap" && (queued || dropped)) {
        // "No spend since the last grant" right after a queued claim usually means that claim was just paid.
        if (r.reason === "agent_spend_missing" && startBalance !== null) landed = await grantSeen(balanceProbe, startBalance);
        if (landed !== null) break;
        queued = false; // the faucet's answer about this wallet is the news, not the queue
      }
      // This wallet's 24-hour cap, the shared daily cap, no settled spend since the last grant, a block at the edge
      // (403) or a plain refusal: none of them passes by retrying, so stop now in either mode. A claim the faucet holds
      // is different: it can be paid whatever the later answers say, so a patient run goes on watching the balance.
      const held = patient && queued && ["blocked", "refused", "limited", "ipCap"].includes(kind);
      if (["cap", "blocked", "refused"].includes(kind) && held === false) break;
      let wait;
      if (held) {
        wait = RATE_LIMIT_PAUSE_SECONDS;
        if (deps.now() + wait * 1000 > deadline) break;
        const detail = faucetDetail(r);
        if (detail !== answered) log(t("claimHeld", { detail, min: Math.round(wait / 60), left: Math.max(1, Math.round((deadline - deps.now()) / 60e3)) }));
        answered = detail;
      } else if (patient) {
        // Ask about once a minute until the deadline. A lost connection, an unclear answer or a short rate limit does
        // not end the run; a refusal the faucet means does.
        if (kind === "limited") {
          wait = Math.max(RATE_LIMIT_PAUSE_SECONDS, Number(r.retryAfterSeconds ?? 0));
          if (wait > MAX_RATE_LIMIT_PAUSE_SECONDS || deps.now() + wait * 1000 > deadline) break;
          log(t("rateLimitedPause", { min: Math.ceil(wait / 60) }));
        } else if (kind === "ipCap") {
          // The slot frees when this IP's oldest grant of the last 24 hours turns a day old: wait for it, not every minute.
          const after = Number(r.retryAfterSeconds);
          const known = Number.isFinite(after) && after > 0;
          wait = known ? Math.ceil(after) + 5 : IP_CAP_WAIT_SECONDS;
          if (deps.now() + wait * 1000 > deadline) break;
          log(known ? t("ipCapWait", { at: whenText(undefined, wait, t) }) : t("ipCapWaitRetry", { min: Math.ceil(wait / 60) }));
        } else if (kind === "empty") {
          // Out of funds until an operator refills it: ask again after its Retry-After (600 s), with a line every half hour.
          const after = Number(r.retryAfterSeconds);
          wait = Math.min(EMPTY_WAIT_SECONDS, Math.max(CLAIM_SPACING_SECONDS, Number.isFinite(after) && after > 0 ? after : EMPTY_WAIT_SECONDS));
          if (deps.now() + wait * 1000 > deadline) break;
          if (deps.now() - emptyNoted >= 30 * 60e3) {
            log(t("faucetEmptyRetry", { min: Math.ceil(wait / 60), left: Math.max(1, Math.round((deadline - deps.now()) / 60e3)) }));
            emptyNoted = deps.now();
          }
        } else {
          wait = Math.min(300, pace());
          if (deps.now() + wait * 1000 > deadline) break;
          const left = Math.max(1, Math.round((deadline - deps.now()) / 60e3));
          if (kind === "failed") log(t("claimUnpaid", { detail: busyDetail(t, r) }));
          else if (kind === "paused") log(t("signingHeldRetry", { sec: wait, left }));
          else if (kind === "noAnswer") log(t("faucetUnreachableRetry", { detail: faucetDetail(r), sec: wait }));
          else if (kind === "unclear") log(t("faucetUnknownRetry", { detail: faucetDetail(r), sec: wait }));
          else if (kind === "queued") {
            log(t("claimQueuedPatient", { n: attempt, left }));
            if (aboutReceipt !== null && aboutReceipt !== answered) {
              answered = aboutReceipt;
              log(t("claimLastAnswer", { detail: answered }));
              if (expectSaid === false && journal.data.faucet?.unanswered !== undefined) {
                expectSaid = true;
                log(t("claimUnansweredPatient", { limit: Math.round(DEAD_RECEIPT_MS / 60e3) }));
              }
            }
          }
          else if (deps.now() - noted >= 60e3) {
            log(t("claimPatientProgress", { n: attempt, left, detail: busyDetail(t, r) }));
            noted = deps.now();
          }
        }
      } else {
        const again = ["queued", "full", "busy", "failed"].includes(kind) || (kind === "unclear" && (r.status ?? 0) >= 500);
        if (again === false || attempt >= FAUCET_ATTEMPTS) break;
        wait = Math.min(120, pace());
        // A busy answer while the faucet holds this nonce goes again as it is ("faucetRetry" says so).
        const line = (queued && kind === "busy") ? "faucetRetry"
          : { queued: "claimQueuedRetry", full: "faucetFullRetry", busy: "faucetBusy", failed: "transferFailedRetry" }[kind] ?? "faucetRetry";
        log(t(line, { sec: wait, attempt, max: FAUCET_ATTEMPTS }));
      }
      await deps.sleep(wait * 1000);
      // A new nonce only after a final, unpaid answer, and never while the faucet holds this one.
      if (kind === "failed" || (kind === "busy" && queued === false)) nonce = nextClaimNonce(deps.now(), BigInt(nonce));
      attempt++;
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  const forget = () => {
    journal.data.lastClaimNonce = String(nonce);
    journal.data.faucet = null; // a final answer: the next claim signs a new nonce
    journal.save();
  };
  if (kind === "ok") {
    forget();
    log(t("claimOk", { amount: r.amount ?? "?", tx: r.txHash ?? "?" }));
    return true;
  }
  if (landed !== null) {
    forget(); // paid: the next claim signs a new nonce
    log(t("claimLanded", { amount: formatFlop(landed, 4) }));
    return true;
  }
  if (queued) {
    // The faucet holds the claim: the grant arrives when its turn comes, and the same request shows the result.
    log(t("claimQueued"));
    if (["blocked", "refused", "limited", "ipCap"].includes(kind) && answered === null) log(t("claimLastAnswer", { detail: faucetDetail(r) }));
    // Bare 502s about the receipt, not yet past doubt: say what the tool will do, and how not to wait for it.
    const u = journal.data.faucet?.unanswered;
    if (u?.reads >= 2 && Number.isFinite(u.since)) log(t("claimUnanswered", { min: Math.max(1, Math.round((deps.now() - u.since) / 60e3)), limit: Math.round(DEAD_RECEIPT_MS / 60e3) }));
    return false;
  }
  const cap = capReason(r);
  if (cap !== null) {
    // daily_cap: wait, then repeat the same nonce (flop.network/llms.txt). The others start afresh next time.
    if (cap !== "daily_cap") forget();
    if (cap === "agent_spend_missing") log(t("needFinalSpend"));
    else if (cap === "daily_cap") log(t("faucetDailyCap", { at: whenText(r.nextFreeAt, r.retryAfterSeconds, t) }));
    else log(t("walletCap", { at: whenText(r.nextEligibleAt, r.retryAfterSeconds, t) }));
    return false;
  }
  if (kind === "blocked") {
    if (r.reason !== undefined) forget();
    log(t("faucetBlocked", { detail: faucetDetail(r) }));
    return false;
  }
  if (kind === "empty") {
    log(t("faucetEmpty")); // nothing was reserved or paid: the same request is kept for the next claim
    return false;
  }
  if (kind === "ipCap") {
    const after = Number(r.retryAfterSeconds);
    log(Number.isFinite(after) && after > 0 ? t("ipCap", { at: whenText(undefined, after, t) }) : t("ipCapLater"));
    return false; // the request never reached a grant: keep its nonce
  }
  if (kind === "limited") {
    const after = Number(r.retryAfterSeconds ?? 0);
    log(after >= 60 ? t("faucetLimitedFor", { min: Math.ceil(after / 60) }) : t("faucetLimited"));
    return false; // the request never reached the faucet: keep its nonce
  }
  if (kind === "failed") {
    forget();
    log(t("transferFailed"));
    return false;
  }
  if (kind === "full" || kind === "busy" || kind === "paused") {
    forget(); // refused and nothing paid
    if (kind === "paused") log(t("signingHeld"));
    else log(t(patient ? "faucetBusyFinalPatient" : "faucetBusyFinal", { n: attempt, detail: busyDetail(t, r) }));
    return false;
  }
  if (r.outcome === "unknown") {
    log(t("claimUnknown", { nonce, detail: faucetDetail(r) }));
    return false;
  }
  forget();
  log(kind === "noAnswer" ? t("claimUnreachable", { detail: faucetDetail(r) }) : t("claimFail", { error: faucetDetail(r) }));
  return false;
}

// ---------- commands ----------

/** What the rest of a command reads from here: its window limit and the miners it must not pick. */
function useSettings(s) {
  bareWindowLimit = s.longWindow ? LONG_WINDOW_BLOCKS : BARE_WINDOW_BLOCKS;
  neverPick = s.skip;
}

function settings(opts, t) {
  const amount = (name, fallback) => {
    try {
      return parseFlop(opts[name] ?? fallback, `--${name}`);
    } catch {
      throw new Error(t("badAmount", { name: `--${name}`, value: String(opts[name]) }));
    }
  };
  const whole = (name, fallback) => {
    try {
      return positiveInt(opts[name], name, fallback);
    } catch {
      throw new Error(t("badInt", { name: `--${name}`, value: String(opts[name]) }));
    }
  };
  const perSession = amount("per-session", "0.05");
  const turns = turnsOption(opts, t);
  return {
    budget: amount("budget", "0.2"),
    perSession,
    // The cap is at least the payment the user asked for: --per-session 3 alone means sessions of 3 (the plan line
    // already said so; before 0.1.19 the default 0.5 cap then left every miner out).
    maxPerSession: maxBig(perSession, amount("max-per-session", "0.5")),
    sessions: whole("sessions", 10),
    // A multi-turn session wants long prompts and short replies: a reply token takes far longer to make than a prompt
    // token to read, and a busy miner stops a turn at its own inference deadline (20 December: a 1024-token reply
    // after a 35k-token table hit it), which ends the session.
    maxTokens: whole("max-tokens", turns >= 2 ? LONG_MAX_TOKENS : 1024),
    inputTokens: inputTokensOption(opts, t),
    // Without --input-tokens a multi-turn session sends the longest table its model's context leaves room for.
    inputTokensSet: opts["input-tokens"] !== undefined,
    turns,
    parallel: parallelOption(opts, turns, t),
    longWindow: longWindowOption(opts, turns, t),
    skip: skippedMiners(opts, t),
    pauseSeconds: whole("pause", 10),
    model: typeof opts.model === "string" ? opts.model : undefined,
    allowUnproven: opts["allow-unproven"] === true,
    maxFeeMultiplierRaw: feeCeiling(opts, t),
  };
}

/** --turns: 1 (one question per session, the default) or 2 to MAX_TURNS for multi-turn sessions. */
function turnsOption(opts, t) {
  const value = opts.turns;
  if (value === undefined) return 1;
  const text = String(value).trim();
  const n = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
  if (n === 1) return 1;
  if (Number.isSafeInteger(n) === false || n < 2 || n > MAX_TURNS) throw new Error(t("badTurns", { max: MAX_TURNS, value: text }));
  return n;
}

/** --parallel: how many multi-turn sessions run side by side: 1 (the default) to MAX_PARALLEL. */
function parallelOption(opts, turns, t) {
  const value = opts.parallel;
  if (value === undefined) return 1;
  const text = String(value).trim();
  const n = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
  if (Number.isSafeInteger(n) === false || n < 1 || n > MAX_PARALLEL) throw new Error(t("badParallel", { max: MAX_PARALLEL, value: text }));
  if (n > 1 && turns < 2) throw new Error(t("parallelNeedsTurns"));
  return n;
}

/** --long-window: a switch for multi-turn sessions (see BARE_WINDOW_BLOCKS). A value after it is a mistake, said as one. */
function longWindowOption(opts, turns, t) {
  const value = opts["long-window"];
  if (value === undefined) return false;
  if (value !== true) throw new Error(t("badLongWindow", { value: String(value) }));
  if (turns < 2) throw new Error(t("longWindowNeedsTurns"));
  return true;
}

/** The longest window a multi-turn session of this command can get, in blocks: its window limit, and never more blocks than LONG_MAX_MINUTES hold (as planLongSession counts them). */
function longestBlocks(api, blockSecondsNow) {
  return minBig(chainConstants(api).maxBareBlocks, BigInt(Math.floor((LONG_MAX_MINUTES * 60) / blockSecondsNow)));
}

/** The longest a multi-turn session of this command can take, in hours (see longestBlocks). */
function longestHours(api, blockSecondsNow) {
  return (Number(longestBlocks(api, blockSecondsNow)) * blockSecondsNow) / 3600;
}

/** A multi-turn session's table: the context, less a full reply, the latest questions and answers, and slack. */
export function longTableTokens(context, maxTokens, cap = null) {
  const fit = Math.min(32000, context - maxTokens - LONG_CONTEXT_MARGIN - LONG_HISTORY_TOKENS - 600);
  const n = cap === null ? fit : Math.min(fit, cap);
  return n >= MIN_INPUT_TOKENS ? n : 0;
}

/** --input-tokens: the table's length in tokens (0 leaves it out). */
function inputTokensOption(opts, t) {
  const value = opts["input-tokens"];
  if (value === undefined) return DEFAULT_INPUT_TOKENS;
  const text = String(value).trim();
  if (/^0+(?:[.,]0+)?$/.test(text)) return 0;
  let n;
  try {
    n = positiveInt(value, "input-tokens", DEFAULT_INPUT_TOKENS);
  } catch {
    throw new Error(t("badInt", { name: "--input-tokens", value: text }));
  }
  if (n > MAX_INPUT_TOKENS) throw new Error(t("badInputTokens", { max: MAX_INPUT_TOKENS, value: text }));
  return n;
}

/**
 * The table length for this miner: within its model's context (the catalog's serving profile), and no more compute
 * than its channel's reserved rate settles in SETTLE_BLOCKS (about 1.3 × the catalog's G_n per token: attention over
 * a long context adds about a quarter). Below MIN_INPUT_TOKENS the table is left out.
 */
export function inputTokensFor(chosen, s, catalog) {
  if (s.inputTokens <= 0) return 0;
  const context = catalog?.contexts?.get(chosen.model) ?? KNOWN_CONTEXTS[String(chosen.model).toLowerCase()] ?? 16384;
  const byContext = context - s.maxTokens - 1500;
  const price = priceOf(catalog, chosen.address, chosen.model);
  const rate = chosen.capacity?.rate ?? 0n;
  const byRate = rate > 0n ? Number((rate * SETTLE_BLOCKS * 10n) / (price.gnPerToken * 13n)) - s.maxTokens : s.inputTokens;
  const n = Math.min(s.inputTokens, byContext, byRate);
  return n >= MIN_INPUT_TOKENS ? n : 0;
}

/** --max-fee-multiplier: the SDK's pre-open fee ceiling (default 50x), as FixedU128 raw units; undefined when not set. */
function feeCeiling(opts, t) {
  const value = opts["max-fee-multiplier"];
  if (value === undefined) return undefined;
  const x = Number(String(value).replace(",", "."));
  if (typeof value !== "string" || Number.isFinite(x) === false || x < 1 || x > MAX_FEE_CEILING) {
    throw new Error(t("badFeeCeiling", { value: String(value), max: MAX_FEE_CEILING }));
  }
  return BigInt(Math.round(x * 100)) * 10n ** 16n;
}

function journalSummary(journal) {
  // A "settling" payment (the miner did not co-sign the close) counts only once it is finalized.
  const settled = journal.data.channels.filter((c) => c.status === "settled");
  const settling = journal.data.channels.filter((c) => c.status === "settling").length;
  return { settled: settled.length, settling, open: pendingEntries(journal).length, spent: settled.reduce((s, c) => s + BigInt(c.escrow), 0n) };
}

function actionText(t, plan) {
  if (plan.action === "wait") return plan.until === null ? t("action_wait_chain") : t("action_wait", { until: plan.until });
  return t(`action_${plan.action}`);
}

async function cmdMiners(opts, t) {
  const s = settings(opts, t);
  useSettings(s);
  log(t("connecting", { rpc: opts.rpc }));
  const api = await connectReadOnly(opts, t);
  try {
    const long = s.turns >= 2;
    const candidates = await loadCandidates(opts, t, long, s.skip);
    log(t(long ? "loadingMinersLong" : "loadingMiners", { count: candidates.length }));
    const ranking = await evaluateMiners(api, candidates, {
      ...s, remaining: s.maxPerSession, available: s.maxPerSession, promptChars: 80, catalog: await loadCatalog(),
      ...(long ? { blockSeconds: await blockSeconds(api), openFee: (await channelFeesNow(api, candidates[0]?.address, true))?.open ?? 0n } : {}),
    });
    if (ranking.flopscanDown) log(t("flopscanDown"));
    printRanking(ranking, t, positiveInt(opts.limit, "limit", 10), opts.all === true);
    if (ranking.ok.length === 0) printCheapestHint(ranking, t, s.maxPerSession);
  } finally {
    await api.disconnect();
  }
}

const lockFile = (address) => join(stateDir(), `lock-${address}.json`);
const pidAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
};

/** The command and process holding this wallet's lock, when that process is still running; else null. */
function lockHolder(address) {
  try {
    const held = JSON.parse(readFileSync(lockFile(address), "utf8"));
    return held.pid !== process.pid && Number.isInteger(held.pid) && pidAlive(held.pid) ? held : null;
  } catch {
    return null;
  }
}

/**
 * One writing command per wallet at a time: the journal is read once and written whole, so a claim and a spend run
 * side by side would overwrite each other's records. A lock left by a run that ended is taken over.
 */
function lockWallet(address, command, t) {
  const held = lockHolder(address);
  if (held !== null) throw Object.assign(new Error(t("walletBusy", { command: held.command ?? "?", pid: held.pid })), { code: "WALLET_BUSY" });
  const file = lockFile(address);
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify({ pid: process.pid, command, at: isoNow() }), { mode: 0o600 });
  const release = () => {
    try {
      if (JSON.parse(readFileSync(file, "utf8")).pid === process.pid) unlinkSync(file);
    } catch {
      // Already gone.
    }
  };
  process.once("exit", release);
  return () => {
    process.removeListener("exit", release);
    release();
  };
}

async function withWallet(opts, t, fn, command = null) {
  const pair = await loadWallet(opts.keystore, t);
  const unlock = command === null ? () => {} : lockWallet(pair.address, command, t);
  try {
    log(t("connecting", { rpc: opts.rpc }));
    const client = await connectSigner(opts, pair, t);
    try {
      const journal = openJournal(pair.address);
      log(t("wallet", { address: pair.address }));
      if (command !== null) await adoptSessionChannels(client, journal, t);
      return await fn(client, pair, journal);
    } finally {
      await client.disconnect();
    }
  } finally {
    unlock();
  }
}

async function cmdStatus(opts, t) {
  await withWallet(opts, t, async (client, pair, journal) => {
    log(t("balance", { free: formatFlop(await rpcRetry(() => freeBalance(client.api, pair.address), t)) }));
    const busy = lockHolder(pair.address);
    if (busy !== null) log(t("walletBusyStatus", { command: busy.command ?? "?", pid: busy.pid }));
    else await recheckUnclear(journal, t);
    const s = journalSummary(journal);
    log(t("journal", { settled: s.settled, spent: formatFlop(s.spent), open: s.open }));
    if (s.settling > 0) log(t("spendNotFinal", { n: s.settling }));
    for (const e of pendingEntries(journal)) {
      log(t("pendingRow", { channel: e.channelId, status: e.status, host: hostOf(e.endpoint), at: e.createdAt }));
    }
    if (journal.data.faucet) log(t("faucetPending", { nonce: journal.data.faucet.nonce }));
  });
}

async function cmdClaim(opts, t) {
  let retryMinutes;
  try {
    retryMinutes = Math.min(MAX_RETRY_MINUTES, positiveInt(opts["retry-minutes"], "retry-minutes", 0));
  } catch {
    throw new Error(t("badInt", { name: "--retry-minutes", value: String(opts["retry-minutes"]) }));
  }
  await withWallet(opts, t, async (client, pair, journal) => {
    // The 10 FLOP refill needs a settled payment to a miner since the last grant. A session whose miner did not
    // co-sign the close ends in "settling" and counts once finalized, so pending channels are handled first.
    await recoverEarlier(client, journal, t);
    await recheckUnclear(journal, t);
    const settling = journal.data.channels.filter((c) => c.status === "settling").length;
    if (settling > 0) log(t("spendNotFinal", { n: settling }));
    const before = await rpcRetry(() => freeBalance(client.api, pair.address), t);
    const probe = async () => {
      try {
        return await freeBalance(client.api, pair.address);
      } catch {
        return null;
      }
    };
    const arrived = () => balanceReached(client.api, pair.address, before + parseFlop("0.5"));
    // A request saved by an earlier run may have been paid back then: the faucet then answers "accepted" again for the
    // old grant and nothing arrives. In that case a new request (new nonce) asks for the latest spending.
    // --new: the saved request is given up (a claim the faucet neither pays nor ends); the next one signs a higher nonce.
    if (opts.new === true && journal.data.faucet !== null && journal.data.faucet !== undefined) {
      const old = String(journal.data.faucet.nonce ?? "");
      const last = String(journal.data.lastClaimNonce ?? "");
      if (/^\d+$/.test(old) && (/^\d+$/.test(last) === false || BigInt(old) > BigInt(last))) journal.data.lastClaimNonce = old;
      journal.data.faucet = null;
      journal.save();
      log(t("claimNewForced"));
    }
    const startedWithSaved = journal.data.faucet !== null && journal.data.faucet !== undefined;
    if (await claimGrant(pair, journal, t, retryMinutes, probe)) {
      if (await arrived() === false && startedWithSaved) {
        log(t("claimAlreadyPaid"));
        if (await claimGrant(pair, journal, t, retryMinutes, probe)) await arrived();
      }
    }
    log(t("balance", { free: formatFlop(await rpcRetry(() => freeBalance(client.api, pair.address), t)) }));
  }, "claim");
}

async function cmdRecover(opts, t) {
  await withWallet(opts, t, async (client, pair, journal) => {
    const pending = pendingEntries(journal);
    if (pending.length === 0) {
      log(t("recoverNone"));
      return;
    }
    for (const entry of pending) {
      if (opts.wait === true) {
        log(t("recoverRow", { channel: entry.channelId, status: entry.status, action: "…" }));
        await waitAndRefund(client, journal, entry, t);
        continue;
      }
      const { plan } = await recoverOnce(client, journal, entry, opts.send === true, t);
      log(t("recoverRow", { channel: entry.channelId, status: entry.status, action: actionText(t, plan) }));
      if (opts.send !== true && RECOVERY_CALLS.includes(plan.action)) log(t("recoverDryRun"));
    }
  }, "recover");
}

/** How many more channels a capacity reading (the SDK's readMinerCapacity) leaves room for; 0 when it is unknown. */
function freePlaces(capacity) {
  if (!capacity || capacity.fits === false) return 0;
  const share = minBig(capacity.rate, capacity.cap ?? capacity.rate);
  return share > 0n ? Math.max(1, Number(capacity.free / share)) : 1;
}

/**
 * A miner's free places at the best block, or null when the chain cannot say. The SDK looks at the finalized head and
 * waits for a place when there is none, together with every other agent; whoever loses that race pays the fee of an
 * open that fails on chain (22 December: three of our eight opens, all into miners that had been full until seconds
 * before).
 */
async function placesNow(api, address) {
  try {
    const capacity = await deps.sdk.computeChannel.readMinerCapacity(api, address, await api.rpc.chain.getBlockHash());
    return capacity ? freePlaces(capacity) : null;
  } catch {
    return null; // unread now: the earlier read stands
  }
}
const minerIsFull = async (api, address) => (await placesNow(api, address)) === 0;

const capacityGone = () => Object.assign(new Error("miner capacity filled before the open"), { capacityGone: true });

/** Run one session; resolves with the SDK result, or rejects with the SDK error or a stall. */
async function runSession(client, journal, entry, chosen, prompt, maxTokens, t, maxFeeMultiplierRaw) {
  let stalled;
  const stall = new Promise((_, reject) => { stalled = () => reject(Object.assign(new Error("session stalled past the refund point"), { stalled: true })); });
  const stopHeartbeat = startHeartbeat(client.api, entry, t, () => stalled());
  const run = deps.sdk.runDirectSession({
    api: tippedApi(client.api), signer: client.signer, miner: chosen.address, model: chosen.model, prompt: promptFor(chosen.model, prompt),
    maxFlop: chosen.escrow, maxTokens, maxDurationSeconds: SESSION_SECONDS, via: "force", endpoint: chosen.endpoint,
    ...(maxFeeMultiplierRaw === undefined ? {} : { maxFeeMultiplierRaw }),
    // The miner's capacity was read a minute or two ago; busy miners fill up in between, and a channel acknowledged
    // with no free capacity can neither be served nor paid. Read it again just before the open: if it is gone,
    // nothing is submitted.
    beforeOpen: async () => {
      if (await minerIsFull(client.api, chosen.address)) throw capacityGone();
    },
    onPrepared: async (intent) => {
      entry.channelId = intent.channelId;
      entry.status = "prepared";
      entry.intent = intent;
      journal.upsert(entry);
    },
  });
  run.catch(() => {}); // a stalled run may still settle or fail later; the journal covers it
  try {
    return await Promise.race([run, stall]);
  } finally {
    stopHeartbeat();
  }
}

// ---------- multi-turn sessions (--turns) ----------

let blockSecondsSeen = null;

/** Seconds per block over the last 600 finalized blocks (the runtime's own figure is 1 s); DEFAULT_BLOCK_SECONDS if unread. */
async function blockSeconds(api) {
  if (blockSecondsSeen !== null) return blockSecondsSeen;
  const timeAt = async (hash) => Number((await (await api.at(hash)).query.timestamp.now()).toString());
  try {
    const head = await api.rpc.chain.getFinalizedHead();
    const n = BigInt((await api.rpc.chain.getHeader(head)).number.toString());
    const back = await api.rpc.chain.getBlockHash(n - 600n);
    const [now, then] = await Promise.all([timeAt(head), timeAt(back)]);
    const seconds = (now - then) / 600000;
    if (seconds >= 0.5 && seconds <= 10) blockSecondsSeen = seconds;
  } catch {
    // An older node or pruned history: the default stands.
  }
  return blockSecondsSeen ?? DEFAULT_BLOCK_SECONDS;
}

/** A chain read of a running session: tried again through a dropped connection or a busy node for up to 3 minutes. */
async function steadily(read) {
  const stopAt = deps.now() + 3 * 60e3;
  for (;;) {
    try {
      return await read();
    } catch (error) {
      if (TRANSIENT_RPC.test(String(error?.message ?? error)) === false || deps.now() >= stopAt) throw error;
      await deps.sleep(5000);
    }
  }
}

/** True when the model's backend takes structured (flop.chat-turn.v2) turns only, as the SDK's single-turn path checks. */
async function structuredOnly(api, modelHash) {
  try {
    return await steadily(async () => {
      const at = await api.at(await api.rpc.chain.getFinalizedHead());
      const archHashes = at.query.modelRegistry?.modelArchHashes;
      const profiles = at.query.meteringVerifier?.hybridProfiles;
      if (!archHashes || !profiles) return false;
      const arch = await archHashes(modelHash);
      return arch?.isSome === true && (await profiles(arch.unwrap()))?.isSome === true;
    });
  } catch {
    return false;
  }
}

/**
 * The SDK runtime's chain reads, each retried like that: a read that fails while a turn's receipt is checked would end the
 * session and leave the channel to its timeout. Side by side it matters more: the look for the next miner asks the same
 * node hundreds of times while the other sessions go on.
 */
function steadyRuntime(rt) {
  const names = ["channel", "finalizedBlock", "capacity", "assertMinerAdmitted", "assertModelIdentity", "modelPricePerGn", "offerFeeProfile", "nextFeeMultiplier", "txOutcome"];
  for (const name of names) {
    const fn = rt[name];
    if (typeof fn !== "function") continue;
    rt[name] = (...args) => steadily(async () => fn.apply(rt, args));
  }
  return rt;
}

/** Kinds of the refusals minerFetch() hands to the SDK, as MinerTurnRejectedError.kind gives them back. */
const UNANSWERED = "kfa_unanswered";
const RETIRING = "kfa_retiring";
/** How long a request other than a turn is asked again; all of them within the SDK's own limit for it. */
const ASK_AGAIN_MS = { ack: 120e3, checkpoint: 120e3, open: 45e3, close: 45e3 };
const ASK_AGAIN_DEFAULT_MS = 20e3;
const JSON_TYPE = { "content-type": "application/json" };

/**
 * The SDK's fetch for one multi-turn session. A miner can be away for a few minutes (a restart, its proxy): on
 * 22 December edge-39 answered our third turn with 503 "miner session port unavailable", and the SDK gave up the channel
 * with its two verified turns (flop-labs/network#4060), while other sessions on that miner went on three minutes later.
 * And its worker answers 401 to a rightly signed request when it cannot read the channel from its own node
 * (flop-labs/network#3185): that day edge-08 refused a checkpoint so, and four served turns went unpaid.
 * - A turn that got no answer, or a 5xx, 429 or 401 in its place, was not served. The SDK gets it as the refusal it
 *   knows for that (HTTP 400): it keeps the channel, and the turn can be sent again. 409 "channel is retiring" the same
 *   way: the session is closed for the work so far. A gateway timeout (504, 524) is a plain refusal: once more, shorter.
 * - The ack and the checkpoint of a served turn are asked again; what the miner still has not taken after two minutes is
 *   kept and goes ahead of the next turn or the close (it takes a repeated one as the same, and a later checkpoint
 *   covers the earlier ones).
 * - The connection, the open notice and the close are asked again while the SDK waits for them.
 * `auth` holds the channel's session key once the SDK has connected: a repeated request is signed anew (the signature
 * carries its time), with the challenge a restarted worker asks for. A worker allows 30 unaccepted signed requests a
 * minute, so the pauses grow to 20 s. `answers()` says whether the worker takes signed requests right now.
 */
export function minerFetch(auth) {
  const isSigned = (init) => new Headers(init.headers).has("x-flop-challenge");
  const canSign = () => auth.key !== null && typeof deps.sdk.computeChannel.signSessionRequest === "function";
  const signed = (url, init) => {
    if (canSign() === false || isSigned(init) === false) return init;
    const headers = new Headers(init.headers);
    const fresh = deps.sdk.computeChannel.signSessionRequest(
      auth.key, auth.channelId, init.method ?? "GET", new URL(url).pathname, init.body ?? "", auth.challenge ?? headers.get("x-flop-challenge"),
    );
    for (const [name, value] of Object.entries(fresh)) headers.set(name, value);
    return { ...init, headers };
  };
  const isAway = (status, init) => status === 429 || (status >= 500 && status !== 504 && status !== 524) || (status === 401 && isSigned(init));
  const isLate = (status) => status === 504 || status === 524;
  const drop = (res) => res?.body?.cancel().catch(() => {});
  const saidBy = async (res) => {
    const text = (await readLimited(res, 16384).catch(() => null)) ?? "";
    return { text, said: `${res.status} ${/^\s*</.test(text) ? "" : text}` }; // a proxy's error page is left out
  };
  const lost = (error) => [error.message, error.cause?.code].filter(Boolean).join(" ");
  /** One request, signed anew when it is a repeated one; a worker that asks for another challenge gets it at once. */
  const ask = async (url, init, again = false) => {
    let request = again || auth.challenge !== null ? signed(url, init) : init;
    for (let renewed = false; ; renewed = true) {
      const res = await deps.fetch(url, request);
      const challenge = res.status === 401 ? res.headers.get("x-flop-session-challenge") : null;
      const used = new Headers(request.headers).get("x-flop-challenge");
      if (!challenge || used === null || used === challenge || renewed || canSign() === false) return res;
      await drop(res);
      auth.challenge = challenge;
      request = signed(url, init);
    }
  };
  const owed = []; // acks and checkpoints the miner has not taken yet, in order
  let why = ""; // what it said to the last one
  /** Hands them over until `stopAt`. True: all taken. Null: the miner is away. Else its answer to one it does not take. */
  const settleOwed = async (stopAt, signal) => {
    let pause = 3000;
    while (owed.length > 0) {
      const next = owed[0];
      let res = null;
      try {
        res = await ask(next.url, { ...next.init, signal: AbortSignal.timeout(30000) }, next.again);
      } catch (error) {
        why = lost(error);
      }
      next.again = true;
      if (res !== null && isAway(res.status, next.init) === false && isLate(res.status) === false) {
        owed.shift();
        if (res.ok === false) return res;
        await drop(res);
        continue;
      }
      if (res !== null) why = (await saidBy(res)).said;
      if (signal?.aborted || deps.now() + pause >= stopAt) return null;
      await deps.sleep(pause);
      pause = Math.min(pause * 2, 20000);
    }
    return true;
  };
  const refusal = (reason, kind) => new Response(JSON.stringify({ error: reason.replace(/\s+/g, " ").trim().slice(0, 200), kind }), { status: 400, headers: JSON_TYPE });
  const turn = async (url, init) => {
    if (owed.length > 0) {
      const taken = await settleOwed(0, init.signal);
      if (taken === null) return refusal(why, UNANSWERED);
      if (taken !== true) return taken;
    }
    let res;
    try {
      res = await ask(url, init);
    } catch (error) {
      if (init.signal?.aborted) throw error; // the SDK stopped waiting
      return refusal(lost(error), UNANSWERED);
    }
    if (res.ok || res.status === 400 || res.status === 413) return res;
    const { text, said } = await saidBy(res);
    if (isAway(res.status, init)) return refusal(said, UNANSWERED);
    if (isLate(res.status)) return refusal(said);
    if (res.status === 409 && /retiring/i.test(text)) return refusal(said, RETIRING);
    return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "text/plain" } });
  };
  const call = async (url, init = {}) => {
    const what = new URL(url).pathname.replace(/^.*\/session\//, "");
    if (what === "turn") return turn(url, init);
    const stopAt = deps.now() + (ASK_AGAIN_MS[what] ?? ASK_AGAIN_DEFAULT_MS);
    if (what === "ack" || what === "checkpoint") {
      const behind = owed.length > 0; // the ack was waited for already
      const { signal, ...rest } = init;
      owed.push({ url, init: rest, again: false });
      const taken = await settleOwed(behind ? 0 : stopAt, signal);
      return taken instanceof Response ? taken : new Response("{}", { status: 200, headers: JSON_TYPE });
    }
    if (what === "close" && owed.length > 0) await settleOwed(deps.now() + 10e3, init.signal);
    for (let pause = 3000, again = false; ; pause = Math.min(pause * 2, 20000), again = true) {
      let res = null;
      let failure = null;
      try {
        res = await ask(url, init, again);
      } catch (error) {
        failure = error;
      }
      if (failure === null && isAway(res.status, init) === false && isLate(res.status) === false) return res;
      // "Still stopping the turn, send the close again" is the worker's 503 to a close. From 0.19.0 the SDK does that
      // itself, every five seconds for up to ten minutes, and looks at the channel in between; waited out here as well,
      // each of its tries would take 45 seconds more.
      if (failure === null && what === "close" && res.status === 503) return res;
      if (init.signal?.aborted || deps.now() + pause >= stopAt) {
        if (failure !== null) throw failure;
        return res;
      }
      await drop(res);
      await deps.sleep(pause);
      if (init.signal?.aborted) throw init.signal.reason ?? new Error("aborted");
    }
  };
  /** An unsigned request is answered with 401 and the worker's challenge; one signed with it, once it can read the channel. */
  call.answers = async (endpoint, enclaveKey) => {
    const url = `${endpoint}/session/info`;
    const init = () => ({ redirect: "error", signal: AbortSignal.timeout(15000), headers: { "x-flop-session-key": enclaveKey, "user-agent": UA } });
    try {
      const probe = await deps.fetch(url, init());
      const challenge = probe.headers.get("x-flop-session-challenge");
      await drop(probe);
      if (probe.status >= 500 || probe.status === 429) return false;
      if (canSign() === false || !challenge) return true;
      auth.challenge = challenge;
      const request = init();
      const res = await deps.fetch(url, signed(url, { ...request, headers: { ...request.headers, "x-flop-challenge": challenge } }));
      await drop(res);
      return res.ok;
    } catch {
      return false;
    }
  };
  return call;
}

/**
 * Wait for finalized block `target`; false as soon as the user asked to stop. `look` reads the block; null from it ends
 * the wait early (there is nothing left to wait for).
 */
async function waitForBlock(rt, target, note, stop = { requested: false }, look = () => rt.finalizedBlock()) {
  let lastNote = -Infinity;
  for (;;) {
    if (stop.requested) return false;
    const block = await look();
    if (block === null || block >= target) return true;
    if (deps.now() - lastNote >= LONG_NOTE_MS) {
      note(block);
      lastNote = deps.now();
    }
    await deps.sleep(LONG_WAIT_STEP_MS);
  }
}

const allowRateOf = (ch) => (ch.snapshotCap === null || ch.currentCap === null ? 0n : minBig(ch.snapshotCap, ch.currentCap));
/** The channel holds a share of the miner's capacity, but the chain shows no live capacity for the miner right now. */
const lacksLiveCap = (ch) => ch.snapshotCap !== null && ch.snapshotCap > 0n && allowRateOf(ch) <= 0n;
/** The miner took back the capacity it held for this open channel (dropCapacityReservation): it can never settle. */
const wasDropped = (ch) => ch?.state === "Open" && ch.snapshotCap === 0n;
const isFeeCeiling = (error) => error?.code === "FEE_MULTIPLIER_EXCEEDED";
const isFrozen = (error) => error?.code === "SPENDING_FROZEN" || error?.code === "JOURNAL_LOCKED";

// The SDK's submitter refuses to sign, or to send what it signed, when the RPC node's view of the chain is unusable: its
// finalized head stale in wall time (over 16 s on 21 December, while the official node lagged) or too far behind the
// best block, or a quote window closed. All of these are thrown before anything is broadcast.
const UNSIGNED_SPEND = /refusing to sign|to sign a spend|No payment was (requested|sent)|no longer has a usable mortal era|nonce changed during signing/i;
const UNSIGNED_RETRY_SECONDS = 30;
const UNSIGNED_LIMIT = 5;

/**
 * A transaction that was sent but whose outcome the SDK could not confirm in time (finality lagged): it may well have
 * landed. Searched in the error and its causes.
 */
function unconfirmedSend(error) {
  for (let e = error, depth = 0; e !== undefined && e !== null && depth < 5; e = e.cause, depth++) {
    if (e?.code === "TRANSACTION_UNCONFIRMED" || /Transaction outcome unconfirmed/i.test(String(e?.message ?? e))) return true;
  }
  return false;
}

/** The SDK's own words when it refused to sign or send a spend (in the error or its causes), else null: nothing was paid. */
function refusedBeforeSending(error) {
  for (let e = error, depth = 0; e !== undefined && e !== null && depth < 5; e = e.cause, depth++) {
    for (const one of [e, ...(Array.isArray(e?.errors) ? e.errors : [])]) {
      const message = String(one?.message ?? one);
      if (UNSIGNED_SPEND.test(message)) return message;
    }
  }
  return null;
}

// A channel open can get into a block until its era ends: 64 blocks after the finalized block it was signed at (the
// SDK's SPEND_ERA_PERIOD). The slack covers the moment between our look at that block and the SDK's signing.
const OPEN_ERA_BLOCKS = 64n;
const OPEN_ERA_SLACK = 16n;
const OPEN_FATE_WAIT_MS = 5 * 60e3;

/**
 * What the SDK's journal concluded about a channel's open transaction: "failed" (it got into a block with an error, so
 * its fee was paid), "dead" (it never got into a block before its era ended: nothing was paid), another status, or null
 * when the journal does not say.
 */
async function openFate(spendJournal, channelId) {
  if (spendJournal === null || !channelId) return null;
  try {
    await spendJournal.acquire();
    try {
      const same = (x) => String(x).toLowerCase() === String(channelId).toLowerCase();
      return spendJournal.state().entries?.find((e) => e.kind === "open" && same(e.channel))?.status ?? null;
    } finally {
      await spendJournal.release();
    }
  } catch {
    return null;
  }
}

// How often the chain is asked about a spend the SDK stopped watching.
const LATE_SPEND_STEP_MS = 4000;

/**
 * The status in the SDK's "outcome unconfirmed" error ("Timeout", "Dropped", "SubmissionError", ...), looked for in
 * the error and its causes; null for any other error.
 */
function unconfirmedStatus(error) {
  for (let e = error, depth = 0; e !== undefined && e !== null && depth < 5; e = e.cause, depth++) {
    if (e?.code === "TRANSACTION_UNCONFIRMED") return typeof e.status === "string" ? e.status : "";
  }
  return null;
}

/** The chain's words for a failed call, the way the SDK gives them: "pallet.Error: what its documentation says". */
function dispatchErrorText(api, dispatchError) {
  if (dispatchError === undefined || dispatchError === null) return null;
  try {
    const module = dispatchError.module;
    if (module !== undefined && module !== null) {
      const meta = api.registry.findMetaError(new Uint8Array([Number(module.index), hexToU8a(String(module.error))[0]]));
      return `${meta.section}.${meta.name}: ${meta.docs.join(" ")}`;
    }
  } catch {
    // the plain form below
  }
  return `Tx failed: ${JSON.stringify(dispatchError)}`;
}

/** The error for a spend found in finalized block `blockHash` with a failed call: the SDK's own, when it can be built. */
async function finalizedFailure(api, spend, blockHash, call) {
  let message = "the call failed in a finalized block";
  try {
    const block = await api.rpc.chain.getBlock(blockHash);
    const index = block.block.extrinsics.findIndex((item) => item.hash.toHex() === spend.txHash);
    const events = index < 0 ? [] : await deps.sdk.computeChannel.finalizedExtrinsicEvents(api, blockHash, index);
    const failed = events.find((event) => event.section === "system" && event.method === "ExtrinsicFailed");
    message = dispatchErrorText(api, failed?.data?.dispatchError) ?? message;
  } catch {
    // the plain words stand
  }
  let callHash = null;
  try {
    callHash = call?.().method.hash.toHex() ?? null;
  } catch {
    // without it the plain error below
  }
  const Failed = deps.sdk.FinalizedTransactionError;
  if (typeof Failed === "function" && typeof callHash === "string") return new Failed(message, spend.txHash, blockHash, spend.signer, callHash);
  return Object.assign(new Error(message), { code: "TRANSACTION_FINALIZED_FAILED", outcome: "finalized_failed", txHash: spend.txHash, blockHash });
}

/**
 * What became of a journaled spend (a channel open, a top-up) after the SDK stopped watching it. The SDK waits 120
 * seconds for a transaction to be finalized and then calls its outcome unknown, which ends the session; but a signed
 * transaction can get into a block until its era ends, and under load this chain takes one in the last blocks of its
 * era. So the finalized blocks of that era are read, each once, with the SDK's own scan (the one its journal settles a
 * spend by). Resolves with what the SDK's send would have returned once the transaction is found in one of them; null
 * when the era ended without it or its nonce went to another transaction (it can never land: nothing was paid), or
 * when the chain could not say within `giveUpMs`. A transaction found with a failed call is thrown the way the SDK
 * throws it. `onWait(blocksLeft)` is told once, before the first pause; `call()` builds the call again (for its hash).
 */
export async function lateSpendResult(api, spend, { onWait = () => {}, giveUpMs = OPEN_FATE_WAIT_MS, call = null } = {}) {
  const cc = deps.sdk.computeChannel;
  if (typeof cc?.finalizedView !== "function" || typeof cc?.finalizedTransactionOutcome !== "function") return null;
  const death = spend.eraBirth + spend.eraPeriod;
  const giveUpAt = deps.now() + giveUpMs;
  let through = spend.eraBirth; // every finalized block up to this one was read, and the transaction is in none of them
  let told = false;
  for (;;) {
    let ended = false;
    let left = null;
    try {
      const view = await cc.finalizedView(api);
      const last = view.block < death ? view.block : death;
      if (last > through) {
        let events = null;
        const rest = {
          txHash: spend.txHash, signer: spend.signer, accountNonce: spend.accountNonce.toString(),
          eraBirth: through.toString(), eraPeriod: (death - through).toString(),
        };
        const outcome = await cc.finalizedTransactionOutcome(api, view, rest, (mapped) => {
          events = mapped;
          return true;
        });
        if (outcome.phase === "finalized") return { txHash: spend.txHash, events: events ?? [], blockHash: outcome.blockHash };
        if (outcome.phase === "failed") throw await finalizedFailure(api, spend, outcome.blockHash, call);
        if (outcome.phase === "dead") return null;
        through = last;
      }
      ended = view.block >= death;
      left = ended ? 0 : Number(death - view.block);
    } catch (error) {
      if (error?.code === "TRANSACTION_FINALIZED_FAILED") throw error;
      // the node did not answer: asked again
    }
    if (ended || deps.now() >= giveUpAt) return null;
    if (told === false) {
      told = true;
      onWait(left);
    }
    await deps.sleep(LATE_SPEND_STEP_MS);
  }
}

/**
 * `submitter` for one session, patient with the spends the SDK journals (its prepare(): a channel open, a top-up).
 * When the SDK's watch of one ends without an outcome, the transaction is looked for until its era ends
 * (lateSpendResult), and the session goes on if it landed; the SDK's error stands when it did not, and when the node
 * never took the transaction at all. The spend is handed on with the lifetime the tool really signed it for, so the
 * SDK's journal and that wait go by the same blocks. `hear(what, info)` is told "prepared" ({ method, txHash,
 * eraBirth, eraPeriod }), "late" ({ method, status, blocksLeft }) and "landed" ({ method, blockHash }).
 */
export function patientSubmitter(submitter, api, hear = () => {}) {
  if (submitter === null || typeof submitter !== "object" || typeof submitter.prepare !== "function") return submitter;
  const prepare = async (pallet, method, args, ...more) => {
    const prepared = await submitter.prepare(pallet, method, args, ...more);
    if (prepared === null || typeof prepared !== "object" || typeof prepared.send !== "function" || typeof prepared.txHash !== "string"
      || typeof prepared.eraBirth !== "bigint" || typeof prepared.eraPeriod !== "bigint") return prepared;
    const blocks = signedEraOf(prepared.txHash);
    const spend = { ...prepared, ...(blocks === null ? {} : { eraPeriod: BigInt(blocks) }) };
    hear("prepared", { method, txHash: spend.txHash, eraBirth: spend.eraBirth, eraPeriod: spend.eraPeriod });
    const send = async () => {
      try {
        return await prepared.send();
      } catch (error) {
        const status = unconfirmedStatus(error);
        // Any other error is an outcome; and a transaction the node never took cannot land.
        if (status === null || status === "SubmissionError") throw error;
        const late = await lateSpendResult(api, spend, {
          onWait: (blocksLeft) => hear("late", { method, status, blocksLeft }),
          call: () => submitter.api.tx[pallet][method](...args),
        });
        if (late === null) throw error;
        hear("landed", { method, blockHash: late.blockHash });
        return late;
      }
    };
    return { ...spend, send };
  };
  return new Proxy(submitter, {
    get(target, prop) {
      if (prop === "prepare") return prepare;
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

// A node that keeps only recent state (on 24 December the official one no longer had that of blocks an hour old) cannot
// read an older block the way polkadot-js does: before it decodes a block it asks for the runtime version at its parent.
const NO_OLD_STATE = /State already discarded/i;

/** True when a chain read failed because the node no longer keeps that block's state (in the error or its causes). */
function noOldState(error) {
  for (let e = error, depth = 0; e !== undefined && e !== null && depth < 5; e = e.cause, depth++) {
    for (const one of [e, ...(Array.isArray(e?.errors) ? e.errors : [])]) {
      if (NO_OLD_STATE.test(String(one?.message ?? one))) return true;
    }
  }
  return false;
}

/**
 * What happened to a journaled spend, from a node that no longer keeps the state of the blocks it could have been in:
 * "dead", "succeeded", "unknown" (its era is still running), or null when this node cannot say. The SDK reads those
 * blocks decoded, which needs their state. On 24 December, an hour after a channel open that never got into a block,
 * the official node answered "State already discarded" and no channel could be opened any more: the SDK lets no new
 * spend through while an earlier one is unresolved. What needs no old state:
 * - the wallet's transaction counter at the finalized head still stands at the spend's own nonce after its era ended:
 *   the transaction was never included, and no longer can be (a counter of 0 says less: an emptied account starts
 *   over at 0, so there the blocks are searched);
 * - its hash is in none of the blocks its era allowed. Block bodies are kept; they are compared undecoded, as the hash
 *   of each transaction's bytes (the SDK's own scan, minus the decoding).
 * A spend that is in a block needs that block's events to tell success from a failed call: only a channel the chain
 * still shows proves an open. Anything else is left to a node that keeps history.
 */
export async function outcomeWithoutHistory(api, reader, entry) {
  const birth = BigInt(entry.eraBirth);
  const death = birth + BigInt(entry.eraPeriod);
  const wanted = String(entry.txHash).toLowerCase();
  if (/^0x[0-9a-f]{64}$/.test(wanted) === false) return null;
  const head = await api.rpc.chain.getFinalizedHead();
  const [at, header] = await Promise.all([api.at(head), api.rpc.chain.getHeader(head)]);
  const block = BigInt(header.number.toString());
  const nonce = BigInt((await at.query.system.account(entry.signer)).nonce.toString());
  const own = BigInt(entry.accountNonce);
  if (block >= death && nonce === own && own > 0n) return "dead";
  const last = block < death ? block : death;
  let found = false;
  for (let start = birth + 1n; start <= last && found === false; start += 8n) {
    const heights = [];
    for (let height = start; height < start + 8n && height <= last; height++) heights.push(height);
    const hits = await Promise.all(heights.map(async (height) => {
      const hash = await api.rpc.chain.getBlockHash(height.toString());
      const body = (await api.rpc.chain.getBlock.raw(hash))?.block;
      if (!body || Array.isArray(body.extrinsics) === false || BigInt(body.header.number) !== height) throw new Error(`block ${height} could not be read`);
      return body.extrinsics.some((bytes) => blake2AsHex(bytes) === wanted);
    }));
    found = hits.includes(true);
  }
  if (found === false) return block >= death || nonce > own ? "dead" : "unknown";
  if (entry.kind === "open" && (await reader.channel(hexToU8a(entry.channel))).channel) return "succeeded";
  return null;
}

/**
 * The runtime's txOutcome with that second way: asked when the SDK's own look fails, whatever the reason. A proof stands
 * on its own; without one the SDK's error is passed on. `settled(outcome)` hears of a record closed this way.
 */
function withoutHistory(rt, api, settled = () => {}) {
  const ask = rt.txOutcome;
  if (typeof ask !== "function") return rt;
  rt.txOutcome = async (entry) => {
    try {
      return await ask.call(rt, entry);
    } catch (error) {
      const outcome = await steadily(() => outcomeWithoutHistory(api, rt, entry)).catch(() => null);
      if (outcome === null) throw error;
      if (outcome !== "unknown") settled(outcome);
      return outcome;
    }
  };
  return rt;
}

/**
 * Has the SDK's journal settle the spends it still calls unresolved, by its own reconcile (what a session does when it
 * opens and when it closes). Asked after an open that was sent and not confirmed, once the chain can say how it ended:
 * the journal lets no new spend through before that, and a later run would have to read those blocks from a node that
 * may no longer keep them. Best effort: true when it ran.
 */
async function settleSpends(spendJournal, reader) {
  const reconcile = deps.sdk.computeChannel.reconcileSpendJournal;
  if (spendJournal === null || typeof reconcile !== "function") return false;
  try {
    await spendJournal.acquire();
    try {
      await reconcile(spendJournal, reader);
    } finally {
      await spendJournal.release();
    }
    return true;
  } catch {
    return false;
  }
}

/** The SDK's own journal of multi-turn sessions (under KFA_HOME), and the submitter whose spends it records. */
function sessionJournal(client) {
  const cc = deps.sdk.computeChannel;
  const submitter = new cc.FlopChainSubmitter(tippedApi(client.api), client.signer, true);
  const spendJournal = new cc.FileSpendJournal(join(stateDir(), "sessions"), TESTNET_GENESIS, submitter.payer, { payersRoot: join(stateDir(), "payers") });
  return { submitter, spendJournal };
}

/**
 * That journal for sessions that run side by side. It has one lock per wallet, which the SDK takes when a session opens
 * and gives back when it closes: here the last one gives it back. And a session does not see the channels the others are
 * using, because its reconcile records every open channel but its own as left behind ("not live in this process").
 */
function sharedJournal(client) {
  const { submitter, spendJournal } = sessionJournal(client);
  const users = new Map(); // a channel in use → the session using it
  let holders = 0;
  /** One session's view of it; `onChannel` hears of every channel record the session writes. */
  const forSession = (onChannel) => {
    let holds = false;
    const others = (x) => users.has(x.channel) && users.get(x.channel) !== own;
    const own = {
      async acquire() {
        if (holds) return;
        holds = true;
        holders++; // counted before the wait: a session closing meanwhile must not give the lock back
        try {
          await spendJournal.acquire();
        } catch (error) {
          holds = false;
          holders--;
          throw error;
        }
      },
      async release() {
        if (holds === false) return;
        holds = false;
        holders--;
        if (holders === 0) await spendJournal.release();
      },
      state() {
        const state = spendJournal.state();
        return { ...state, entries: state.entries?.filter((e) => others(e) === false), channels: state.channels.filter((c) => others(c) === false) };
      },
      async putChannel(record) {
        if (record.state === "opening") users.set(record.channel, own);
        await spendJournal.putChannel(record);
        onChannel(record);
      },
      // Drops closed channels, also the one of a session that has just closed it and still reads how it ended: left for
      // the next session that starts alone.
      async clearTerminal() {
        if ([...users.values()].every((user) => user === own)) await spendJournal.clearTerminal();
      },
    };
    const journal = new Proxy(spendJournal, {
      get(target, prop) {
        if (Object.hasOwn(own, prop)) return own[prop];
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const leave = () => {
      for (const [channel, user] of users) if (user === own) users.delete(channel);
    };
    return { journal, leave };
  };
  return { submitter, forSession };
}

/**
 * The run's place in the list of tasks: each table takes the next task, and wallets start at different ones. A task
 * counts once it was sent; one a session took and did not send (it ended before) goes to the next session.
 */
function taskQueue(journal, address) {
  journal.data.tasksSent ??= journal.data.channels.length;
  const first = journal.data.tasksSent;
  const taken = new Set();
  return {
    take() {
      let at = first;
      while (taken.has(at)) at++;
      taken.add(at);
      return { at, task: taskAt(taskOffset(address) + at) };
    },
    sent({ at }) {
      journal.data.tasksSent = Math.max(journal.data.tasksSent, at + 1);
      journal.save();
    },
    back({ at }) {
      taken.delete(at);
    },
  };
}

/** A channel only the SDK's journal knows joins ours, to be refunded like any other; true when it was added. */
function adoptChannel(journal, record) {
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  if (record.state === "closed" || journal.data.channels.some((c) => same(c.channelId, record.channel))) return false;
  const kin = journal.data.channels.find((c) => c.miner === record.miner && c.endpoint);
  journal.upsert({
    id: `sdk-${record.channel}`, kind: "long", channelId: record.channel, miner: record.miner, endpoint: kin?.endpoint ?? record.miner,
    model: kin?.model ?? null, escrow: String(record.escrow), status: "failed", seenOnChain: record.state !== "opening", createdAt: isoNow(),
    ...(record.endBlock === undefined ? {} : { endBlock: String(record.endBlock) }), note: "from the SDK's session journal",
  });
  return true;
}

/**
 * Channels the SDK's session journal still holds and ours does not know (up to 0.1.24 the SDK could open a second
 * channel in a session, which the tool never saw): added to ours, so they are refunded too. Best effort.
 */
async function adoptSessionChannels(client, journal, t) {
  let records;
  try {
    const { spendJournal } = sessionJournal(client);
    if (typeof spendJournal.path !== "string" || existsSync(spendJournal.path) === false) return; // no multi-turn session yet
    await spendJournal.acquire();
    try {
      records = spendJournal.state().channels;
    } finally {
      await spendJournal.release();
    }
  } catch {
    return; // locked or unreadable now: a later run looks again
  }
  for (const record of records) {
    if (adoptChannel(journal, record)) log(t("channelAdopted", { channel: record.channel, amount: formatFlop(record.escrow, 4) }));
  }
}

/**
 * One multi-turn session on `chosen` (sized in chosen.long). The channel is bought with a bare open, bound to the key
 * the miner's own proof names, so there is no acknowledgement to wait for; a short first turn buys it and shows the
 * miner answers. Then tasks: a data table with its question and follow-ups about it. The channel settles at most
 * min(rate, cap) × elapsed blocks, so each turn goes out once that covers the work before it, and the close waits until
 * it covers everything.
 * The first table goes right after the short turn: miners take back the capacity of channels that look unused (their own
 * dropCapacityReservation call; flop-labs/network#2177), and such a channel can never pay. On 22 December two of ours
 * were lost that way 5 and 8 minutes after they opened, with only the short turn served. Of 589 such drops at 50 miners
 * that day 570 channels had served nothing, 15 one turn and 4 more, three of those after 20 idle minutes.
 * Never more than one channel: the SDK would buy another one from the same miner when a channel cannot take a further
 * turn, and leave the first to its timeout. The SDK's LongSession journals every spend before it is broadcast (its
 * journal lives under KFA_HOME); our journal keeps the channel for `recover`.
 * With --parallel several run side by side: ctx.opened() is called once the channel is open, after which this session
 * signs no transaction, and its lines go through ctx.say.
 * Returns { status: "settled" | "open" | "noSpend" | "frozen" | "fee", turns, gn, capacityGone?, stopped?, error?, note?, end? }.
 */
async function runLongSession(client, journal, entry, chosen, ctx) {
  const { t, lang, s, stop, say: log } = ctx;
  const cc = deps.sdk.computeChannel;
  const plan = chosen.long;
  const identity = identityFromWire(chosen.proof.identity, hexToU8a);
  const model = identity.requestedSlug;
  const result = { status: "open", turns: 0, gn: 0n, end: null };
  const consts = chainConstants(client.api);
  let opens = 0; // channel opens the SDK was let through to sign
  let signedAt = null; // the finalized block right before the SDK signed the open: its era cannot be born earlier
  let openTx = null; // the open as it was signed: its hash, the block its era was born at and how many blocks it lives
  let spendView = null; // the SDK's journal as this session sees it
  let session;
  try {
    // Our journal learns the channel the moment the SDK journals it, before the open is broadcast.
    const mirror = (record) => {
      if (entry.channelId === null && record.state === "opening") entry.channelId = record.channel;
      if (record.channel !== entry.channelId) {
        adoptChannel(journal, record); // not expected (one channel per session), but never left out of our journal
        return;
      }
      if (record.state === "opening") entry.status = "prepared";
      if (record.state === "open") {
        entry.seenOnChain = true;
        entry.endBlock = String(record.endBlock);
        ctx.opened();
      }
      if (record.state === "orphaned" && record.note) entry.note = String(record.note).slice(0, 300);
      journal.upsert(entry);
    };
    const shared = ctx.sdkJournal();
    const { journal: spendJournal, leave } = shared.forSession(mirror);
    spendView = spendJournal;
    ctx.leaveJournal = leave;
    // The SDK's lifetime budget is kept per session: what its journal already debited, plus this session's cap.
    await spendJournal.acquire();
    let prior;
    try {
      await spendJournal.clearTerminal();
      prior = BigInt(spendJournal.budgetDebit());
    } finally {
      await spendJournal.release();
    }
    const windowSeconds = Number(ceilDiv(plan.window * consts.blockMs, 1000n));
    const auth = { key: null, channelId: null, challenge: null };
    const fetchImpl = minerFetch(auth);
    ctx.minerAnswers = () => fetchImpl.answers(chosen.endpoint, chosen.proof.enclaveKey);
    const rt = withoutHistory(steadyRuntime(await cc.createLongSessionRuntime({
      api: client.api, endpoint: chosen.endpoint, miner: chosen.address, turnTimeoutSeconds: LONG_TURN_TIMEOUT_SECONDS, fetchImpl,
    })), client.api, (outcome) => { if (outcome === "dead") log(t("oldRecordSettled")); });
    const connect = rt.connect;
    rt.connect = (channelId, key, ...rest) => {
      Object.assign(auth, { channelId, key });
      return connect.call(rt, channelId, key, ...rest);
    };
    ctx.rt = rt;
    // The SDK gives a spend 120 seconds to be finalized; this one looks for it until its era ends (patientSubmitter).
    const submitter = patientSubmitter(shared.submitter, client.api, (what, info) => {
      if (what === "prepared" && String(info.method).startsWith("openChannel")) openTx = info;
      if (what === "late") {
        const seconds = info.blocksLeft === null ? null : Math.max(5, Math.ceil(info.blocksLeft * (blockSecondsSeen ?? DEFAULT_BLOCK_SECONDS)));
        log(t(seconds === null ? "longSpendLateUnread" : "longSpendLate", { sec: seconds }));
      }
      if (what === "landed") log(t("longSpendLanded"));
    });
    session = await cc.LongSession.open({
      api: client.api, submitter, journal: spendJournal, miner: chosen.address, endpoint: chosen.endpoint, modelIdentity: identity,
      windowSeconds, maxLockSeconds: windowSeconds + Number(ceilDiv(consts.blockMs, 1000n)) + 1, maxTurns: plan.maxTurns,
      turnTimeoutSeconds: LONG_TURN_TIMEOUT_SECONDS, maxChannelPlanck: plan.cap, topUpPlanck: "required",
      // One channel: the budget holds this channel's payment and half as much for a top-up, and a channel is never
      // opened for less than the payment (the window's floor, or the miner's minimum above it), so the SDK refuses a
      // second one before it gives up the first.
      minChannelPlanck: plan.escrow, budgetPlanck: prior + minBig(plan.cap, plan.escrow + plan.escrow / 2n),
      // Asked right before the SDK signs a spend: a miner that filled up in the meantime costs no fee.
      beforeSpend: async (kind) => {
        if (kind !== "open") return;
        if (opens > 0) throw Object.assign(new Error("one channel per session"), { secondChannel: true });
        if (await minerIsFull(client.api, chosen.address)) throw capacityGone();
        if (stop.requested) throw Object.assign(new Error("stopped before the open"), { stoppedEarly: true });
        opens++;
        signedAt = await rt.finalizedBlock().then((block) => (typeof block === "bigint" ? block : null), () => null);
      },
      worstCaseTurnGn: (envelope) => ctx.worst(envelope), enclaveKey: hexToU8a(chosen.proof.enclaveKey), runtime: rt,
      ...(ctx.sdkCeiling === undefined ? {} : { maxFeeMultiplierRaw: ctx.sdkCeiling }),
    });
  } catch (error) {
    return { ...result, status: isFrozen(error) ? "frozen" : isFeeCeiling(error) ? "fee" : "noSpend", error };
  }
  const rt = ctx.rt;
  const spb = await blockSeconds(client.api);
  const version = (await structuredOnly(client.api, identity.modelHash)) ? "flop.chat-turn.v2" : "flop.chat-turn.v1";
  const envelope = (messages, maxTokens) => ({ version, model, messages, max_tokens: maxTokens });
  const envelopeBytes = (env) => cc.encodeChatTurnEnvelope(env).length;
  // A turn's G_n as the miner meters it, scaled by what the receipts showed; its prompt is the envelope's bytes times
  // the tokens per byte (first estimated from the table's text, then what the receipts showed).
  let factor = 1;
  let perByte = 1;
  const estimate = (promptTokens, completionTokens) => {
    const gn = turnGnEstimate({ gnPerToken: plan.gnPerToken, attention: plan.attention, promptTokens, completionTokens });
    return (gn * BigInt(Math.round(factor * 1000))) / 1000n;
  };
  ctx.worst = (env) => estimate(Math.min(plan.context, Math.ceil(envelopeBytes(env) * perByte * 1.05)), env.max_tokens);
  const channelView = () => rt.channel(hexToU8a(entry.channelId));
  const minutesTo = (target, block) => Math.max(1, Math.ceil((Number(target - block) * spb) / 60));
  // A wait on the channel ends at once when its miner gives it up.
  const blockUnlessDropped = async () => {
    const { block, channel } = await channelView();
    return wasDropped(channel) ? null : block;
  };
  let agg = 0n;
  let failure = null;
  let endReason = "longEndTurns";
  // Whether the channel can take a turn of `need` G_n: from which block on (`readyAt`), or why it cannot (`reason`).
  const roomFor = async (need) => {
    const { block, channel: ch } = await channelView();
    if (!ch || ch.state !== "Open") return { reason: "longEndClosed" };
    result.end = ch.openedAt + ch.maxDuration;
    const allowRate = allowRateOf(ch);
    if (allowRate <= 0n) return { reason: lacksLiveCap(ch) ? "longEndNoCapacity" : wasDropped(ch) ? "longEndDropped" : "longEndAllowance" };
    // The channel could settle this turn too from `closeAt` on: the window must have room for a close then. And its
    // escrow must cover the force-settle tariff (a turn base fee plus the model's price per G_n) of everything served,
    // or the SDK would top it up.
    const closeAt = ch.authoredOpenedAt + ceilDiv(agg + need, allowRate);
    const tariffSoFar = BigInt(result.turns + 1) * consts.basePerTurn + ((agg + need) * plan.flopPerGn * 105n) / 100n;
    if (closeAt > result.end - LONG_CLOSE_BLOCKS || tariffSoFar > ch.escrow) return { reason: "longEndAllowance" };
    // Sent once the channel could settle the work so far: one turn ahead at most, so a close is never far away.
    const readyAt = ch.authoredOpenedAt + ceilDiv(agg, allowRate);
    if (maxBig(readyAt, block) > result.end - consts.turnBlocks - LONG_SAFETY_BLOCKS) return { reason: "longEndWindow" };
    return { block, readyAt };
  };
  // The chain shows no live capacity for the miner (it is being measured again): a close now would leave the channel to
  // its timeout. True when the capacity came back within LONG_CAPACITY_WAIT_MS and the channel's window.
  const capacityBack = async () => {
    if (stop.requested) return false;
    const stopAt = deps.now() + LONG_CAPACITY_WAIT_MS;
    log(t("longCapacityWait", { min: Math.round(LONG_CAPACITY_WAIT_MS / 60e3) }));
    while (deps.now() < stopAt && stop.requested === false) {
      await deps.sleep(LONG_WAIT_STEP_MS);
      const { block, channel: ch } = await channelView();
      if (!ch || ch.state !== "Open" || wasDropped(ch) || block > ch.openedAt + ch.maxDuration) return false;
      if (allowRateOf(ch) > 0n) {
        log(t("longCapacityBack"));
        return true;
      }
    }
    return false;
  };
  // The miner is away: its worker, its proxy or the connection is down for a moment. True once it answers again, within
  // LONG_AWAY_WAIT_MS and while the channel can still be used. `tries`: how often in a row it did not take the turn.
  const minerBack = async (tries = 1, untilStop = true) => {
    const stopAt = deps.now() + LONG_AWAY_WAIT_MS;
    while (deps.now() < stopAt) {
      await deps.sleep(LONG_WAIT_STEP_MS * Math.min(tries, 4));
      if (untilStop && stop.requested) return false;
      const view = await channelView().catch(() => null); // the chain may be out of reach too: keep waiting
      const ch = view?.channel;
      if (view !== null && (!ch || ch.state !== "Open" || wasDropped(ch) || view.block > ch.openedAt + ch.maxDuration)) return false;
      if (view !== null && await ctx.minerAnswers()) {
        log(t("longAwayBack"));
        return true;
      }
    }
    return false;
  };
  const refusedAs = (error, kind) => typeof cc.MinerTurnRejectedError === "function" && error instanceof cc.MinerTurnRejectedError && (kind === undefined || error.kind === kind);
  // Whether to send a turn again that the miner did not take: it was not processed, and the miner is back.
  const goesAgain = async (error, tries) => {
    if (tries > LONG_AWAY_TRIES) return false;
    log(t("longAway", { detail: String(error.reason ?? "-").slice(0, 120), min: Math.round(LONG_AWAY_WAIT_MS / 60e3) }));
    return minerBack(tries);
  };
  const send = async (k, env) => {
    const started = deps.now();
    const r = await session.turn(env, { requestId: `${entry.id}-${k}` });
    const gn = BigInt(r.receipt.gN);
    agg += gn;
    result.turns++;
    result.gn = agg;
    entry.turns = result.turns;
    entry.aggregateGn = agg.toString();
    journal.upsert(entry);
    const text = new TextDecoder().decode(cc.decodeTextTurnOutput(r.receipt.output));
    return { gn, text, receipt: r.receipt, sec: Math.max(1, Math.round((deps.now() - started) / 1000)) };
  };
  const voucherOf = (gn) => minBig(gn * VOUCHER_PRICE_PER_GN, BigInt(entry.escrow));
  try {
    log(t("longOpening"));
    const seed = (deps.now() + 7919) >>> 0;
    const warmUp = envelope([{ role: "user", content: promptFor(model, warmUpFor(lang, seed)) }], LONG_WARM_UP_TOKENS);
    let warm = null;
    for (let tries = 1; warm === null; tries++) {
      try {
        warm = await send(LONG_FIRST_TURN, warmUp);
      } catch (error) {
        if (refusedAs(error, UNANSWERED) === false || await goesAgain(error, tries) === false) throw error;
      }
    }
    const opened = (await channelView()).channel;
    if (opened) {
      entry.escrow = opened.escrow.toString();
      result.end = opened.openedAt + opened.maxDuration;
    }
    journal.upsert(entry);
    log(t("longOpened", { channel: entry.channelId, reply: cleanReply(warm.text).slice(0, 80) || "-" }));
    const tokensOf = (text) => Math.ceil(Buffer.byteLength(String(text)) * perByte) + 8;
    let task = null;
    let taskSeed = seed;
    let follow = [];
    let tableTokens = plan.table;
    let table = null;
    const pairs = [];
    let asked = 0;
    let refused = false;
    let unanswered = 0;
    let eased = false; // a slow turn made the tables smaller
    let endVars = {};
    // The session ends after its planned turns and is closed, paid: a cut turn loses all of a session's work, so it is
    // banked every --turns turns (the channel's own turn limit leaves room for a refused turn sent again).
    for (let k = 1; k <= plan.turns; k++) {
      if (stop.requested) {
        endReason = "longEndStop";
        break;
      }
      // A task: its table and question, then follow-ups. After LONG_TASK_TURNS turns the next one, so that a long
      // session does not ask the same things over again.
      if (task === null || (table !== null && asked + 1 >= LONG_TASK_TURNS)) {
        ctx.held = ctx.tasks.take();
        task = ctx.held.task;
        taskSeed = (taskSeed + 104729) >>> 0;
        follow = followUpsFor(task, lang, taskSeed);
        table = null;
        pairs.length = 0;
        asked = 0;
      }
      const question = table === null ? promptFor(model, `${task.build(lang, tableTokens, taskSeed)}\n\n${LONG_FIRST_BRIEF[lang] ?? LONG_FIRST_BRIEF.tr}`)
        : promptFor(model, `${follow[asked % follow.length]} ${LONG_BRIEF[lang] ?? LONG_BRIEF.tr}`);
      if (table === null) perByte = Math.min(1.5, Math.max(0.2, estimateTokens(question) / Buffer.byteLength(question)));
      const messages = table === null ? [{ role: "user", content: question }]
        : turnMessages({ table, pairs, question, budgetTokens: plan.context - s.maxTokens - LONG_CONTEXT_MARGIN, tokensOf }).messages;
      const env = envelope(messages, s.maxTokens);
      const need = ctx.worst(env);
      let room = await roomFor(need);
      // The miner's capacity can change while the allowance is waited for, so the channel is read again before the turn:
      // the SDK would open another channel for a turn this one can no longer settle.
      while (room.reason === undefined && room.block < room.readyAt) {
        const { readyAt } = room;
        const note = (block) => log(t("longWait", { k, min: minutesTo(readyAt, block), block, until: readyAt }));
        room = await waitForBlock(rt, readyAt, note, stop, blockUnlessDropped) ? await roomFor(need) : { reason: "longEndStop" };
      }
      if (room.reason === "longEndNoCapacity" && await capacityBack()) {
        k--; // the same turn, looked at again
        continue;
      }
      if (room.reason !== undefined) {
        endReason = room.reason;
        break;
      }
      if (table === null) log(t("longTask", { task: t("promptData", { question: taskSummary(task, lang), tokens: tableTokens }) }));
      log(t("longSend", { k, tokens: Math.round(envelopeBytes(env) * perByte) }));
      let turn;
      try {
        turn = await send(k, env);
      } catch (error) {
        // This channel cannot settle the turn any more, and the SDK would need another one: nothing was sent, and the
        // session ends with the one it has.
        if (error?.secondChannel === true || ["CHANNEL_BUDGET_EXCEEDED", "CALIBRATED_ALLOWANCE_TOO_SMALL"].includes(error?.code)) {
          endReason = "longEndAllowance";
          break;
        }
        // Refused before it was served (no frame, no receipt): the channel serves on.
        if (refusedAs(error, RETIRING)) {
          endReason = "longEndRetiring";
          break;
        }
        if (refusedAs(error, UNANSWERED)) {
          if (await goesAgain(error, ++unanswered)) {
            k--; // the same turn, once the channel was looked at again
            continue;
          }
          endReason = stop.requested ? "longEndStop" : "longEndAway";
          break;
        }
        // Too long for it, most likely: once more, shorter.
        if (refusedAs(error) && refused === false) {
          refused = true;
          log(t("longShrink"));
          if (table === null) tableTokens = Math.floor(tableTokens * 0.7);
          else pairs.splice(0);
          k--;
          continue;
        }
        throw error;
      }
      refused = false;
      unanswered = 0;
      // What the receipt says about our estimates: tokens per byte, and G_n against the meter's formula.
      const promptTokens = typeof turn.receipt.promptTokens === "bigint" ? Number(turn.receipt.promptTokens) : 0;
      const completionTokens = typeof turn.receipt.completionTokens === "bigint" ? Number(turn.receipt.completionTokens) : 0;
      if (promptTokens > 0) {
        perByte = Math.min(1.5, Math.max(0.2, promptTokens / envelopeBytes(env)));
        const metered = turnGnEstimate({ gnPerToken: plan.gnPerToken, attention: plan.attention, promptTokens, completionTokens });
        if (metered > 0n) factor = Math.min(3, Math.max(0.9, Number((turn.gn * 1000n) / metered) / 1000));
      }
      const answer = historyText(turn.text);
      if (table === null) {
        table = { question, answer: answer || (LONG_NO_ANSWER[lang] ?? LONG_NO_ANSWER.tr) };
        entry.tasks = [...(entry.tasks ?? []), task.id];
        ctx.tasks.sent(ctx.held);
        ctx.held = null;
      } else {
        if (answer !== "") pairs.push({ question, answer }); // noise is not repeated to the model
        asked++;
      }
      log(t("longTurn", { k, gn: turn.gn.toString(), total: agg.toString(), voucher: formatFlop(voucherOf(agg), 6), sec: turn.sec }));
      log(t("longAnswer", { reply: cleanReply(turn.text).slice(0, 140) || "-" }));
      // How long the miner held the turn (its signed receive and done times), else the wall time: past the limit, the
      // work so far is banked with a close rather than risked on another turn.
      const r = turn.receipt;
      const minerMs = typeof r.minerDoneMs === "bigint" && typeof r.minerRecvMs === "bigint" ? Number(r.minerDoneMs - r.minerRecvMs) : null;
      const busySec = minerMs !== null && minerMs > 0 && minerMs <= (turn.sec + 10) * 1000 ? Math.round(minerMs / 1000) : turn.sec;
      if (busySec > LONG_SLOW_TURN_SECONDS) {
        if (eased || k === plan.turns || busySec > LONG_EASE_MOST_SECONDS) {
          endReason = "longEndSlow";
          endVars = { sec: busySec };
          break;
        }
        eased = true;
        tableTokens = Math.max(MIN_INPUT_TOKENS, Math.floor((tableTokens * LONG_EASE_SECONDS) / busySec));
        task = null; // the table is sent with every turn: a smaller one comes with the next task
        if (stop.requested === false) log(t("longEase", { sec: busySec }));
      }
    }
    // A channel its miner gave up looks like one without room or capacity: the chain says which it was.
    if (["longEndAllowance", "longEndNoCapacity"].includes(endReason) && wasDropped((await channelView()).channel)) endReason = "longEndDropped";
    log(t(endReason, endVars));
    result.slow = eased || endReason === "longEndSlow";
    result.away = endReason === "longEndAway";
  } catch (error) {
    failure = error;
  }
  // The channel pays the work only up to min(rate, cap) × elapsed blocks: close once that covers all of it.
  if (failure === null && agg > 0n && entry.channelId) {
    try {
      let view = await channelView();
      if (view.channel?.state === "Open" && lacksLiveCap(view.channel) && endReason !== "longEndNoCapacity" && await capacityBack()) view = await channelView();
      const ch = view.channel;
      const allowRate = ch && ch.state === "Open" ? allowRateOf(ch) : 0n;
      if (allowRate > 0n) {
        const target = ch.authoredOpenedAt + ceilDiv(agg, allowRate) + 2n;
        if (view.block < target && target <= ch.openedAt + ch.maxDuration) {
          const note = (block) => log(t("longSettleWait", { min: minutesTo(target, block), block, until: target }));
          await waitForBlock(rt, target, note, undefined, blockUnlessDropped);
        }
      }
      result.dropped = wasDropped((await channelView()).channel);
      if (result.dropped && endReason !== "longEndDropped") log(t("longEndDropped"));
    } catch {
      // close() checks the allowance again
    }
  }
  let report = null;
  if (entry.channelId && failure === null && result.dropped !== true) {
    // The close needs the miner: one that is away right now is waited for, while the window lasts.
    if (agg > 0n && result.away !== true && await ctx.minerAnswers() === false) {
      log(t("longAwayClose", { min: Math.round(LONG_AWAY_WAIT_MS / 60e3) }));
      await minerBack(1, false);
    }
    log(t("longClosing"));
  }
  try {
    report = await session.close();
  } catch (error) {
    failure ??= error;
  }
  if (entry.channelId === null) {
    const status = isFrozen(failure) ? "frozen" : isFeeCeiling(failure) ? "fee" : "noSpend";
    return {
      ...result, status, capacityGone: failure?.capacityGone === true, stopped: failure?.stoppedEarly === true,
      unsigned: status === "noSpend" && refusedBeforeSending(failure) !== null, error: failure,
    };
  }
  const record = report?.channels?.find((c) => c.channel === entry.channelId) ?? null;
  entry.finishedAt = isoNow();
  if (record?.state === "closed" && result.turns === 0) {
    // The open never landed (the chain has no such channel): nothing is locked, but its transaction may have been
    // included and failed (e.g. the miner's capacity filled first), which costs its fee, unless the SDK refused to
    // sign or send it at all.
    const onChain = await rt.channel(hexToU8a(entry.channelId)).then((v) => v.channel).catch(() => undefined);
    if (onChain === null) {
      const unsigned = refusedBeforeSending(failure) !== null;
      // Was the open's fee paid? The SDK's journal says "failed" for an open that got into a block with an error (fee
      // paid) and "dead" for one that never got into a block before its era ended (nothing paid). When it does not
      // say, a send whose outcome was never confirmed counts as never included. On 24 December, with full blocks, five
      // of seven opens ended that way and the tool said their fee had been paid.
      const fate = unsigned ? null : await openFate(spendView, entry.channelId);
      const unpaid = unsigned === false && (fate === "dead" || (fate !== "failed" && unconfirmedSend(failure)));
      entry.status = "closed";
      if (unsigned) entry.note = "not sent: the SDK refused to sign";
      else if (unpaid) entry.note = "the open never got into a block: nothing was paid";
      journal.upsert(entry);
      return { ...result, status: "noSpend", submitted: unsigned === false, unsigned, unpaid, error: failure };
    }
  }
  if (record?.state === "closed" && result.turns > 0) {
    entry.status = "settled";
    entry.cooperative = true;
    entry.minerPaid = entry.escrow;
    delete entry.note;
    journal.upsert(entry);
    return { ...result, status: "settled", error: failure };
  }
  entry.status = "failed";
  // The open was sent but its outcome was not confirmed in time (finality lagged): the miner was asked nothing, so it is
  // not at fault, and the channel may well be open.
  const unconfirmed = result.turns === 0 && unconfirmedSend(failure);
  if (failure) {
    entry.error = String(failure?.message ?? failure).slice(0, 400);
    // The warm-up is turn 0: with no verified turn the miner never served the channel.
    const detail = entry.error.replace(/\s+/g, " ").trim().slice(0, 300) || "-";
    log(unconfirmed ? t("longOpenUnconfirmed", { error: detail }) : result.turns === 0 ? t("longOpenFail", { error: detail }) : t("longTurnFail", { k: result.turns, error: detail }));
  }
  let onChain = null; // whether the chain shows the channel: true, false, or null when it could not be read
  let lost = false; // an unconfirmed open that never got into a block before its era ended: nothing was paid
  if (result.end === null) {
    const look = () => rt.channel(hexToU8a(entry.channelId)).catch(() => null);
    let view = await look();
    // An unconfirmed open the chain does not show may still be on its way: it can get into a block until its era ends,
    // and that block then has to be finalized. So the channel is looked for once more when the finalized head has
    // passed the era's end; only then "not there" means it never opened and nothing was paid.
    if (unconfirmed && view !== null && view.channel === null && (openTx !== null || signedAt !== null) && typeof view.block === "bigint") {
      // The open's own era when the SDK told it (the block it was born at, and how long it lives); else a bound on it.
      const deadAt = openTx !== null ? openTx.eraBirth + openTx.eraPeriod : signedAt + OPEN_ERA_BLOCKS + OPEN_ERA_SLACK;
      if (view.block < deadAt) {
        log(t("longOpenSettling", { sec: Math.max(5, Math.ceil(Number(deadAt - view.block) * spb)) }));
        const giveUpAt = deps.now() + OPEN_FATE_WAIT_MS;
        await waitForBlock(rt, deadAt, () => {}, stop, async () => (deps.now() >= giveUpAt ? null : rt.finalizedBlock().catch(() => 0n)));
        view = await look();
      }
      lost = view !== null && view.channel === null && typeof view.block === "bigint" && view.block >= deadAt;
    }
    // The SDK's journal still calls that open unresolved (its close looked before the chain could say). Settled now,
    // while the node still keeps those blocks: left open, it stops every later open, in this run and the next.
    if (unconfirmed) await settleSpends(spendView, rt);
    const opened = view?.channel ?? null;
    if (view !== null) onChain = opened !== null;
    // The window, when the chain already shows the channel: what the refund waits for.
    if (opened && typeof opened.openedAt === "bigint" && typeof opened.maxDuration === "bigint") {
      result.end = opened.openedAt + opened.maxDuration;
      entry.endBlock = result.end.toString();
    }
  } else onChain = true;
  if (onChain === true) entry.seenOnChain = true;
  if (lost) {
    // Left "failed" in our journal, not closed: a later run looks at the chain again before it forgets the channel.
    entry.note = "the open never got into a block by the end of its era: nothing was paid";
    journal.upsert(entry);
    return { ...result, status: "noSpend", submitted: true, unsigned: false, unpaid: true, lost: true, error: failure };
  }
  journal.upsert(entry);
  return { ...result, status: "open", unconfirmed, onChain, error: failure, note: record?.note ?? null };
}

async function cmdSpend(opts, t, lang) {
  const s = settings(opts, t);
  useSettings(s);
  const prompts = typeof opts.prompt === "string" ? [opts.prompt] : PROMPTS[lang] ?? PROMPTS.tr;
  // Without --prompt every session sends a task with a long data table (most of the compute; --input-tokens 0 leaves it out).
  const useTable = typeof opts.prompt !== "string" && s.inputTokens > 0;
  const long = s.turns >= 2;
  if (long && useTable === false) throw new Error(t("longNeedsTable"));
  // Ctrl+C quits at once, except while multi-turn sessions run: then the first one asks them to stop after the running
  // turn and close their channels (so the work is paid), and a second one quits.
  const stop = { requested: false, running: 0 };
  const onSigint = () => {
    if (stop.running > 0 && stop.requested === false) {
      stop.requested = true;
      log();
      log(stop.running === 1 ? t("longStopping") : t("longStoppingMany", { n: stop.running }));
      process.once("SIGINT", onSigint);
      return;
    }
    log();
    log(t("interrupted"));
    process.exit(130);
  };
  process.once("SIGINT", onSigint);
  try {
    await spendWith(opts, t, lang, s, prompts, useTable, long, stop);
  } finally {
    process.removeListener("SIGINT", onSigint);
  }
}

async function spendWith(opts, t, lang, s, prompts, useTable, long, stop) {
  await withWallet(opts, t, async (client, pair, journal) => {
    await recoverEarlier(client, journal, t);
    await recheckUnclear(journal, t);
    // Network fees go up and down with load (from ~0.01 to over 1 FLOP a session). They are shown before anything is
    // paid; while one session's fees (about two transactions) would exceed a quarter of its payment, an unattended run
    // (--yes) does not start and no run goes on, unless the user accepted them (--ignore-fees or "e" at the prompt).
    let ignoreFees = opts["ignore-fees"] === true;
    let reserve = FEE_RESERVE;
    let lastFees = null;
    const feesNow = async () => {
      const fees = await channelFeesNow(client.api, pair.address, long);
      if (fees === null) return null;
      reserve = maxBig(FEE_RESERVE, fees.open + fees.refund + txTipRaw + refundTip()); // this session's open, and its refund if it fails (each with its tip)
      lastFees = { ...fees, session: fees.open, high: fees.open * 4n > s.perSession };
      return lastFees;
    };
    const balanceNow = async () => {
      const balance = await rpcRetry(() => freeBalance(client.api, pair.address), t);
      return { balance, available: balance > reserve ? balance - reserve : 0n };
    };
    const startBalance = await rpcRetry(() => freeBalance(client.api, pair.address), t);
    const waiting = pendingEntries(journal); // earlier channels whose money can come back while this run goes on
    log(t("balance", { free: formatFlop(startBalance) }));
    if (s.maxTokens > LONG_REPLY_TOKENS) log(t("longReply", { n: s.maxTokens }));
    const fees = await feesNow();
    if (fees !== null) log(t("feeNow", { open: formatFlop(fees.open, 4), refund: formatFlop(fees.refund, 4) }));
    if (txTipRaw <= 0n) log(t("tipOff"));
    else log(t("tipNote", { tip: formatFlop(txTipRaw, 4), usual: DEFAULT_TIP }));
    // Above the fee ceiling (50x unless --max-fee-multiplier says otherwise) the SDK opens no session. We do not
    // recommend spending there: an attended run says so with the fee and asks; a "yes" lifts the ceiling to the
    // runtime's 100x cap for this run. An unattended run (--yes) does not go on unless the user set the ceiling.
    if (s.maxFeeMultiplierRaw !== undefined) ignoreFees = true; // a ceiling the user set accepts the fees under it
    let ceiling = s.maxFeeMultiplierRaw ?? RECOMMENDED_FEE_CEILING_RAW;
    let sdkCeiling = s.maxFeeMultiplierRaw;
    const feeCeilingOk = async () => {
      const multiplier = await feeMultiplierNow(client.api);
      if (multiplier === null || multiplier <= ceiling) return true;
      log(t("feeAbove", {
        now: multiplierText(multiplier), open: lastFees ? formatFlop(lastFees.open, 4) : "?", refund: lastFees ? formatFlop(lastFees.refund, 4) : "?",
      }));
      if (opts.yes === true || ceiling >= BigInt(MAX_FEE_CEILING) * FIXED) {
        log(t("feeAboveYes", { max: MAX_FEE_CEILING }));
        return false;
      }
      if (await deps.confirm(t("feeAboveAsk")) === false) {
        log(t("aborted"));
        return false;
      }
      ceiling = BigInt(MAX_FEE_CEILING) * FIXED;
      sdkCeiling = ceiling;
      ignoreFees = true; // seen and accepted
      return true;
    };
    if (await feeCeilingOk() === false) return;
    if (fees?.high && ignoreFees === false) {
      log(t("feeHigh"));
      if (opts.yes === true) {
        log(t("feeHighYes"));
        return;
      }
    }
    const spb = long ? await blockSeconds(client.api) : DEFAULT_BLOCK_SECONDS;
    if (s.longWindow) log(t("longWindowOn", { blocks: longestBlocks(client.api, spb).toString(), hours: longestHours(client.api, spb).toFixed(1) }));
    if (s.parallel > 1) log(t("planParallel", { n: s.parallel }));
    if (opts.yes !== true) {
      const ok = await deps.confirm(long ? t("planLong", {
        turns: s.turns, hours: longestHours(client.api, spb).toFixed(1), max: formatFlop(s.maxPerSession, 4),
        budget: formatFlop(s.budget, 4), sessions: s.sessions,
      }) : t("plan", {
        budget: formatFlop(s.budget, 4), per: formatFlop(s.perSession, 4), max: formatFlop(maxBig(s.perSession, s.maxPerSession), 4), sessions: s.sessions,
      }));
      if (ok === false) {
        log(t("aborted"));
        return;
      }
      if (fees?.high) ignoreFees = true; // seen and accepted
    }
    const tasks = taskQueue(journal, pair.address);
    const candidates = await loadCandidates(opts, t, long, s.skip);
    const catalog = await loadCatalog();
    const silent = new Map();
    const cooldown = new Set();
    // Miners that left a force-open unacknowledged in an earlier run sit out their time (MINER_COOLDOWN_MS).
    const cooling = loadCooldowns();
    const isCooling = (c) => cooling.has(c.address) || cooling.has(serverOf(c.endpoint));
    const coolingHere = candidates.filter(isCooling).length;
    if (coolingHere > 0) log(t("minersCooling", { n: coolingHere }));
    for (const c of candidates) if (isCooling(c)) cooldown.add(c.address);
    // Neighbours on the server of a miner that just failed that way sit out too, in this run as in later ones.
    const coolServer = (c, say = log) => {
      const server = serverOf(c.endpoint);
      if (server === null) return;
      const near = candidates.filter((x) => x.address !== c.address && serverOf(x.endpoint) === server && cooldown.has(x.address) === false);
      for (const x of near) cooldown.add(x.address);
      if (near.length > 0) say(t("operatorCooledDown", { n: near.length }));
    };
    let spent = 0n;
    let granted = 0n; // faucet grants that arrived during the run (--claim)
    let openFees = 0n; // what this run's channel opens cost by themselves, at the fee shown before each
    const openCost = () => (lastFees?.open ?? 0n) + txTipRaw; // an open's network fee and its tip
    const openSent = (fee = openCost()) => { openFees += fee; };
    // Opens whose channel the chain had not shown when they were given up: their fee counts once the chain shows it.
    const openFeeOf = new Map();
    const givenUp = new Set(); // of those, the ones whose era was waited out: the chain was asked and had no channel
    const runEntries = []; // this run's channels, to tell network fees from escrow still locked
    let settled = 0;
    let failed = 0;
    let failStreak = 0;
    let costlyStreak = 0; // failures in a row that sent a channel open, so paid network fees
    let sentStreak = 0; // failures in a row whose channel open was sent at all (paid or not)
    // Opens that cost nothing: a higher tip helps only while the run's is under what it takes.
    const freeWord = () => (moreTip() !== null ? "tooManyFree" : "tooManyFreeTipped");
    const otherRpc = () => [...RPC_BACKUPS, RPC_DEFAULT].find((url) => url !== opts.rpc);
    let unsignedStreak = 0; // opens in a row the SDK refused to sign: nothing paid, but the RPC node is unusable
    // The SDK refused to sign the open because the RPC node's view of the chain was unusable: nothing was sent or paid
    // and the miner is not at fault, so the same session is tried again (same miner, if it still ranks first) after a
    // short wait. Several in a row stop the run. True when the run goes on.
    const unsignedPause = async (reason, say = log) => {
      unsignedStreak++;
      if (unsignedStreak >= UNSIGNED_LIMIT) {
        log(t("unsignedStop", { n: unsignedStreak, rpc: otherRpc() }));
        return false;
      }
      say(t("unsignedSpend", { error: String(reason).replace(/\s+/g, " ").trim().slice(0, 300) || "-", sec: UNSIGNED_RETRY_SECONDS }));
      await deps.sleep(UNSIGNED_RETRY_SECONDS * 1000);
      return true;
    };
    let busyChecked = false;
    let computeGn = 0n; // processed compute of this run's settled sessions: what vouchers follow
    let computeVouchers = 0n;
    let idleRounds = 0;
    let firstRound = true;
    let awake = false;
    // Multi-turn sessions under way: one, or up to --parallel of them, each on its own miner. Only one opens at a time:
    // the SDK takes no new spend while an earlier one is not final.
    const running = new Set();
    const oneEnds = () => Promise.race([...running].map((job) => job.done));
    const inFlight = () => [...running].reduce((sum, job) => sum + BigInt(job.entry.escrow), 0n);
    let noMore = false; // a session's end said to open no new one
    let broken = null; // the error that stopped the run: thrown once the sessions under way are over
    let sdkJournal = null;
    // The latest look at the miners: when it was made, when all of them were looked at last and which were the best then
    // (`whole`, `best`), their records (`known`) and the ranking the next session is taken from.
    let look = null;
    const startLong = (n, chosen, entry) => {
      // Side by side, the session's number takes the place of its lines' indent.
      const say = s.parallel === 1 ? log : (line) => log(String(line).replace(/^ {5}/gm, `[${n}]`.padEnd(5)));
      const job = { n, chosen, entry, say, openFee: openCost() };
      const ctx = { t, lang, s, stop, sdkCeiling, say, tasks, held: null, sdkJournal: () => (sdkJournal ??= sharedJournal(client)) };
      job.opened = new Promise((resolve) => { ctx.opened = () => resolve(null); });
      stop.running++;
      job.ended = runLongSession(client, journal, entry, chosen, ctx).finally(() => {
        stop.running--;
        ctx.leaveJournal?.();
        if (ctx.held !== null) tasks.back(ctx.held);
      });
      return job;
    };
    // What a multi-turn session's end means for the run: "next", "again" (nothing was escrowed: its number goes to the
    // next miner) or "stop" (no new session).
    const finishLong = async (job, r) => {
      const { n, chosen, entry, say } = job;
      const detail = String(r.error?.message ?? r.error ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
      const gaveUp = () => {
        if (costlyStreak < 2 && failStreak < 4) return false;
        // Four in a row that cost nothing: said as such, not as wasted fees. Opens that were sent and never got into a
        // block point at full blocks (a higher tip helps); when none was even sent, the node or the miners are it.
        if (noMore === false) log(t(costlyStreak > 0 ? "tooManyFails" : sentStreak > 0 ? freeWord() : "tooManyUnsent", { n: failStreak, more: moreTip(), rpc: otherRpc() }));
        return true;
      };
      if (r.status === "fee") {
        log(t("feeCap", { now: multiplierText(r.error.multiplierRaw), max: multiplierText(r.error.maxMultiplierRaw) }));
        if (sdkCeiling === undefined) {
          log(lastFees ? t("feeCapHint", { session: formatFlop(lastFees.session, 4), max: MAX_FEE_CEILING }) : t("feeCapHintPlain", { max: MAX_FEE_CEILING }));
        }
        runEntries.splice(runEntries.indexOf(entry), 1);
        return "stop";
      }
      if (r.status === "frozen") {
        log(t("longFrozen"));
        if (detail !== "") log(t("errorDetail", { stage: "journal", detail }));
        runEntries.splice(runEntries.indexOf(entry), 1);
        return "stop";
      }
      if (r.status === "noSpend") {
        // An open that was given up as never included stays in the list: the summary looks at the chain once more.
        if (r.lost !== true) runEntries.splice(runEntries.indexOf(entry), 1);
        if (r.stopped) {
          say(t("longEndStop"));
          return "stop";
        }
        if (r.capacityGone) {
          // Nothing was sent or paid: the same session number goes to the next miner.
          say(t("capacityGone", { host: hostOf(chosen.endpoint) }));
          cooldown.add(chosen.address);
          return "again";
        }
        if (r.unsigned) return (await unsignedPause(refusedBeforeSending(r.error) ?? detail, say)) ? "again" : "stop";
        unsignedStreak = 0;
        if (r.submitted !== true && noOldState(r.error)) {
          // An earlier spend's record could not be settled on this node, and the SDK opens nothing before it is: every
          // miner would stop at the same place. Nothing was sent or paid.
          say(t("longOldRecord", { rpc: RPC_BACKUPS[0] }));
          return "stop";
        }
        // Nothing was escrowed: the same session number goes to the next miner. An open that got into a block with an
        // error paid its fee; one that never got into a block (full blocks, its two minutes ran out) paid nothing.
        const feePaid = r.submitted === true && r.unpaid !== true;
        if (feePaid) openSent(job.openFee);
        else if (r.lost === true) {
          openFeeOf.set(entry, job.openFee); // counted only if the chain shows the channel after all
          givenUp.add(entry);
        }
        say(r.lost === true ? t("longOpenLost") : t(r.submitted !== true ? "longNoOpen" : feePaid ? "longOpenFailedTx" : "longOpenDead", { error: detail || "-" }));
        cooldown.add(chosen.address);
        failStreak++;
        if (r.submitted === true) sentStreak++;
        if (feePaid) costlyStreak++; // its fee was paid, like a session that failed after its open
        return gaveUp() ? "stop" : "again";
      }
      unsignedStreak = 0;
      // The open's fee: paid when the channel is on chain. An unconfirmed open the chain could not be asked about is
      // settled by the summary, which looks again.
      if (r.unconfirmed === true && r.onChain !== true) openFeeOf.set(entry, job.openFee);
      else openSent(job.openFee);
      const escrow = BigInt(entry.escrow);
      if (r.status === "settled") {
        spent += escrow;
        settled++;
        failStreak = 0;
        costlyStreak = 0;
        computeGn += r.gn;
        computeVouchers += minBig(r.gn * VOUCHER_PRICE_PER_GN, escrow);
        say(t("longOk", {
          n, turns: Math.max(0, r.turns - 1), gn: r.gn.toString(), voucher: formatFlop(minBig(r.gn * VOUCHER_PRICE_PER_GN, escrow), 6),
          paid: formatFlop(escrow, 4), channel: entry.channelId,
        }));
        if (r.slow) {
          // Out for 6 hours: in later runs (the file) and for the rest of this one.
          rememberCooldown(chosen.address, chosen.endpoint);
          cooldown.add(chosen.address);
          say(t("minerCooledDownSlowTurn", { host: hostOf(chosen.endpoint) }));
        }
        return "next";
      }
      failed++;
      failStreak++;
      costlyStreak++;
      cooldown.add(chosen.address);
      const head = await client.api.rpc.chain.getHeader(await client.api.rpc.chain.getFinalizedHead()).then((h) => BigInt(h.number.toString())).catch(() => null);
      const end = r.end ?? (/^\d+$/.test(String(entry.endBlock ?? "")) ? BigInt(entry.endBlock) : null);
      // Unknown end (the chain did not show the channel yet): it opened just now, so about the planned window is left.
      const left = end !== null && head !== null && end > head ? Number(end - head) : end === null ? Number(chosen.long.window) : 0;
      const min = Math.max(1, Math.ceil((left * spb) / 60));
      // A miner that refused for a minimum above this channel's escrow (402 escrow_below_miner_minimum) is not
      // broken: the minimum is kept for it and its server's neighbours (one operator, one setting), and later
      // sessions pay it or skip them. Any other refusal puts the miner and its neighbours out for 6 hours.
      const named = parseMinimumEscrow(detail);
      const belowMinimum = named !== null && named > escrow;
      if (r.unconfirmed) {
        // The chain shows the channel: it opened, only too late for the session. Else nobody could tell yet.
        say(t(r.onChain === true ? "longOpenedLate" : "longUnconfirmed", { n, min }));
      } else if (r.turns === 0) {
        say(belowMinimum ? t("longBelowMinimum", { n, min: formatFlop(named, 4), paid: formatFlop(escrow, 4), left: min }) : t("longUnserved", { n, min }));
      } else if (r.dropped) {
        say(t("longDropped", { n, turns: Math.max(0, r.turns - 1), gn: r.gn.toString(), paid: formatFlop(escrow, 4), min }));
      } else {
        say(t("longOrphaned", {
          n, note: String(r.note ?? detail ?? "-").slice(0, 160) || "-", turns: Math.max(0, r.turns - 1), gn: r.gn.toString(), min,
        }));
      }
      if (named !== null) {
        const fleet = fleetOf(chosen.endpoint);
        const near = fleet === null ? [] : candidates.filter((x) => x.address !== chosen.address && fleetOf(x.endpoint) === fleet);
        for (const x of [chosen, ...near]) rememberMinimum(x.address, named);
        say(t("minLearned", { min: formatFlop(named, 4) }));
        if (near.length > 0) say(t("minLearnedServer", { n: near.length }));
      }
      if (r.unconfirmed) {
        // Not the miner's doing: it sits out only the rest of this run.
      } else if (r.turns === 0 && belowMinimum === false) {
        rememberCooldown(chosen.address, chosen.endpoint);
        say(t("minerCooledDownUnserved", { host: hostOf(chosen.endpoint) }));
        coolServer(chosen, say);
      } else if (r.turns > 0) {
        rememberCooldown(chosen.address, chosen.endpoint);
        say(t(r.dropped ? "minerCooledDownDropped" : r.away ? "minerCooledDownAway" : "minerCooledDownCut", { host: hostOf(chosen.endpoint) }));
      }
      say(t("channelSaved", { channel: entry.channelId }));
      return gaveUp() ? "stop" : "next";
    };
    let n = 1;
    const openSessions = async () => {
      while (n <= s.sessions) {
        if (running.size >= s.parallel) {
          await oneEnds();
          if (noMore || stop.requested) break;
          await deps.sleep(s.pauseSeconds * 1000);
        }
        if (noMore || stop.requested) break;
        const remaining = s.budget - spent - inFlight();
        if (remaining < s.perSession) {
          if (running.size > 0) { // one that fails leaves its part of the budget to another
            await oneEnds();
            continue;
          }
          log(t("budgetDone", { spent: formatFlop(spent, 4), budget: formatFlop(s.budget, 4) }));
          break;
        }
        if (firstRound === false) {
          const now = await feesNow();
          if (now?.high && ignoreFees === false) {
            log(t("feeRose", { session: formatFlop(now.session, 4) }));
            break;
          }
          if (await feeCeilingOk() === false) break;
        }
        firstRound = false;
        let { balance, available } = await balanceNow();
        if (available < s.perSession && opts.claim === true) {
          const before = balance;
          if (await claimGrant(pair, journal, t)) {
            await balanceReached(client.api, pair.address, balance + parseFlop("0.5"));
          }
          ({ balance, available } = await balanceNow());
          granted += maxBig(0n, balance - before);
        }
        if (available < s.perSession) {
          log(t("lowBalance", { free: formatFlop(balance, 4), need: formatFlop(s.perSession + reserve, 4) }));
          break;
        }
        if (await waitForFinality(client.api, t) === false) break;
        const prompt = prompts[(n - 1) % prompts.length];
        // Sessions side by side go to different miners, and to different servers where the endpoint names its server.
        const inUse = new Set([...running].flatMap(({ chosen }) => [chosen.address, serverOf(chosen.endpoint)]));
        const pool = candidates.filter((c) => cooldown.has(c.address) === false && inUse.has(c.address) === false
          && (serverOf(c.endpoint) === null || inUse.has(serverOf(c.endpoint)) === false));
        // The sessions that start side by side take their miners from one look while it is fresh: a look of its own for each
        // takes two or three minutes and keeps the RPC node busy that the others read. Whether the miner still has places,
        // and that it is there, is checked again before the open all the same.
        let ranking = null;
        if (running.size > 0 && look !== null && deps.now() - look.at < LOOK_FRESH_MS) {
          const inPool = new Set(pool.map((c) => c.address));
          const most = minBig(s.maxPerSession, remaining, available);
          const ok = look.ranking.ok.filter((c) => inPool.has(c.address) && c.long.cap <= most);
          if (ok.length > 0) ranking = { ...look.ranking, ok };
        }
        const lookAt = async (miners, known) => {
          const found = await evaluateMiners(client.api, miners, {
            ...s, remaining, available, promptChars: prompt.length + 12, catalog, blockSeconds: spb, openFee: lastFees?.open ?? 0n, silent, known,
            ...(useTable ? { promptTokens: s.inputTokens + 600 } : {}), ...(running.size > 0 ? { chainReads: CHAIN_READS_BESIDE } : {}),
          });
          if (found.flopscanDown) log(t("flopscanDown"));
          return found;
        };
        if (ranking === null && long && look !== null && deps.now() - look.whole < LOOK_WHOLE_MS) {
          const here = new Map(pool.map((c) => [c.address, c]));
          const best = look.best.map((address) => here.get(address)).filter((c) => c !== undefined).slice(0, LOOK_AGAIN);
          if (best.length >= LOOK_AGAIN_LEAST) {
            log(t("loadingMinersAgain", { count: best.length }));
            const found = await lookAt(best, look.known);
            if (found.ok.length >= LOOK_AGAIN_LEFT) {
              ranking = { ...found, ok: deps.spread(found.ok) };
              look = { ...look, at: deps.now(), known: found.known, ranking };
            }
          }
        }
        const whole = ranking === null;
        if (whole) {
          log(t(long ? "loadingMinersLong" : "loadingMiners", { count: pool.length }));
          const found = await lookAt(pool);
          ranking = { ...found, ok: deps.spread(found.ok) };
          look = { at: deps.now(), whole: deps.now(), best: found.ok.map((c) => c.address), known: found.known, ranking };
        }
        // Once per run, before anything is paid: when most of the network's recent sessions failed, ours would likely too.
        if (busyChecked === false && ranking.network) {
          busyChecked = true;
          const { paid, bad } = ranking.network;
          if (paid + bad >= BUSY_MIN_SAMPLE && paid * 100 < (paid + bad) * BUSY_MIN_PAID_PCT && opts["ignore-busy"] !== true) {
            log(t("congested", { pct: Math.round((paid * 100) / (paid + bad)), paid, bad }));
            if (opts.yes === true) {
              log(t("congestedYes"));
              break;
            }
            if (await deps.confirm(t("congestedAsk")) === false) {
              log(t("aborted"));
              break;
            }
          }
        }
        // The checks take a minute or two and busy miners fill up meanwhile: the first one that still has places to spare
        // is taken, else the one with the most left (a full one is looked at again in the next round).
        let chosen;
        let most = 0;
        for (const c of ranking.ok) {
          if (pickable(c.address) === false) continue; // never a miner on the skip list, whatever the look said
          const places = await placesNow(client.api, c.address) ?? ROOMY_PLACES;
          if (places === 0) log(t("capacityGone", { host: hostOf(c.endpoint) }));
          if (places > most) [chosen, most] = [c, places];
          if (most >= ROOMY_PLACES) break;
        }
        if (chosen === undefined && whole === false) { // all of them filled up since: look at all the miners
          look = null;
          continue;
        }
        // A multi-turn session costs more than --per-session: when miners are left out only for money, waiting does not help.
        if (chosen === undefined && long) {
          const least = (code) => ranking.skipped.filter((c) => String(c.reason).startsWith(`${code}:`))
            .map((c) => parseFlop(String(c.reason).split(":")[1])).reduce((a, b) => (a === null || b < a ? b : a), null);
          const lowNeed = least("low_balance");
          if (lowNeed !== null) {
            log(t("lowBalance", { free: formatFlop(balance, 4), need: formatFlop(lowNeed + reserve, 4) }));
            break;
          }
          if (least("over_budget") !== null) {
            if (running.size > 0) {
              await oneEnds();
              continue;
            }
            log(t("budgetDone", { spent: formatFlop(spent, 4), budget: formatFlop(s.budget, 4) }));
            break;
          }
        }
        if (chosen === undefined) {
          idleRounds++;
          if (idleRounds > 2 && running.size > 0) { // looked again once a session under way is over
            idleRounds = 0;
            await oneEnds();
            continue;
          }
          if (idleRounds > 2) {
            printRanking(ranking, t, 10, opts.all === true);
            log(t("noMiner"));
            printCheapestHint(ranking, t, s.maxPerSession);
            break;
          }
          // Waiting does not lift the cap: say at once which cap would reach a miner, then look again as before.
          if (idleRounds === 1) printCheapestHint(ranking, t, s.maxPerSession);
          log(t("noMinerRetry", { sec: 120 }));
          await Promise.race([deps.sleep(120000), ...[...running].map((job) => job.done)]);
          continue;
        }
        idleRounds = 0;
        const lagNow = await finalityLag(client.api).catch(() => null);
        if (lagNow === null || lagNow > MAX_FINALITY_LAG) continue; // re-checked, and waited for, at the top of the loop
        if (noMore || stop.requested) break;
        if (long) {
          const plan = chosen.long;
          // A session runs for up to two hours: a Mac that sleeps in between misses its window and the miner goes unpaid.
          if (awake === false) awake = deps.keepAwake() === true ? (log(t("keepAwakeLong")), true) : null;
          log(t("longStart", {
            n, host: hostOf(chosen.endpoint), model: chosen.model, turns: plan.turns, blocks: plan.window.toString(),
            min: Math.round((Number(plan.window) * spb) / 60), run: Math.round(plan.outlook.minutes), escrow: formatFlop(chosen.escrow, 4), gn: plan.targetGn.toString(),
            voucher: formatFlop(minBig(plan.targetGn * VOUCHER_PRICE_PER_GN, chosen.escrow), 4),
          }));
          const entry = {
            id: `${deps.now()}-${n}`, kind: "long", channelId: null, miner: chosen.address, endpoint: chosen.endpoint, model: chosen.model,
            escrow: chosen.escrow.toString(), turnsPlanned: plan.turns, status: "starting", createdAt: isoNow(),
          };
          runEntries.push(entry);
          const job = startLong(n, chosen, entry);
          // Null once its channel is open: the next session can be looked for while this one runs.
          const early = await Promise.race([job.opened, job.ended]);
          if (early === null) {
            running.add(job);
            job.done = job.ended.then((r) => finishLong(job, r)).then((next) => {
              if (next === "stop") noMore = true;
            }, (error) => {
              broken ??= error;
              noMore = true;
            }).finally(() => running.delete(job));
            n++;
            continue;
          }
          const next = await finishLong(job, early);
          if (next === "stop") break;
          if (next === "again") continue;
          if (stop.requested) break;
          n++;
          if (n <= s.sessions) await deps.sleep(s.pauseSeconds * 1000);
          continue;
        }
        const tableTokens = useTable ? inputTokensFor(chosen, s, catalog) : 0;
        const held = tasks.take();
        const { task } = held;
        const sessionPrompt = tableTokens > 0 ? task.build(lang, tableTokens, (deps.now() + n) >>> 0) : prompt;
        const shown = tableTokens > 0 ? t("promptData", { question: taskSummary(task, lang), tokens: tableTokens }) : prompt;
        log(t("sessionStart", { n, host: hostOf(chosen.endpoint), model: chosen.model, escrow: formatFlop(chosen.escrow, 4), prompt: shown }));
        const entry = {
          id: `${deps.now()}-${n}`, channelId: null, miner: chosen.address, endpoint: chosen.endpoint, model: chosen.model,
          escrow: chosen.escrow.toString(), ...(tableTokens > 0 ? { tasks: [task.id] } : {}), status: "starting", createdAt: isoNow(),
        };
        runEntries.push(entry);
        try {
          let result;
          try {
            result = await runSession(client, journal, entry, chosen, sessionPrompt, s.maxTokens, t, sdkCeiling);
          } finally {
            if (tableTokens > 0 && entry.channelId) tasks.sent(held);
            else tasks.back(held);
          }
          openSent();
          entry.channelId ??= u8aToHex(result.channelId);
          entry.seenOnChain = true;
          entry.settleTx = result.settleTx;
          entry.reply = cleanReply(result.reply).slice(0, 400);
          entry.finishedAt = isoNow();
          spent += chosen.escrow;
          settled++;
          failStreak = 0;
          costlyStreak = 0;
          unsignedStreak = 0;
          if ("minerPaid" in result.settlement) {
            entry.status = "settled";
            entry.minerPaid = result.settlement.minerPaid.toString();
            entry.cooperative = result.settlement.cooperative === true;
            const gn = typeof result.settlement.aggregateGn === "bigint" ? result.settlement.aggregateGn : null;
            const vouchers = gn === null ? null : minBig(gn * VOUCHER_PRICE_PER_GN, chosen.escrow);
            if (gn !== null) {
              entry.aggregateGn = gn.toString();
              computeGn += gn;
              computeVouchers += vouchers;
            }
            delete entry.intent;
            journal.upsert(entry);
            log(t("sessionOk", {
              n, paid: formatFlop(result.settlement.minerPaid, 4), channel: entry.channelId,
              gn: gn === null ? "?" : gn.toString(), voucher: vouchers === null ? "?" : formatFlop(vouchers, 6),
            }));
          } else {
            entry.status = "settling";
            entry.challengeEnd = result.settlement.challengeEnd.toString();
            journal.upsert(entry);
            log(t("sessionPosted", { n, until: entry.challengeEnd }));
          }
          log(t("reply", { reply: entry.reply.slice(0, 160) || "-" }));
        } catch (error) {
          if (error?.code === "FEE_MULTIPLIER_EXCEEDED") {
            // The SDK (0.16.0+) refuses a new channel above its fee ceiling before anything is submitted:
            // nothing was paid and the miner is not at fault, so stop the run instead of trying others.
            log(t("feeCap", { now: multiplierText(error.multiplierRaw), max: multiplierText(error.maxMultiplierRaw) }));
            if (sdkCeiling === undefined) {
              log(lastFees ? t("feeCapHint", { session: formatFlop(lastFees.session, 4), max: MAX_FEE_CEILING }) : t("feeCapHintPlain", { max: MAX_FEE_CEILING }));
            }
            break;
          }
          if (error?.capacityGone === true) {
            // Nothing was submitted or paid: the same session number goes to the next miner.
            log(t("capacityGone", { host: hostOf(chosen.endpoint) }));
            cooldown.add(chosen.address);
            runEntries.splice(runEntries.indexOf(entry), 1);
            continue;
          }
          const unsignedReason = refusedBeforeSending(error);
          if (unsignedReason !== null) {
            // Nothing was signed or sent: the intent journaled before the open is void.
            runEntries.splice(runEntries.indexOf(entry), 1);
            if (entry.channelId) {
              entry.status = "closed";
              entry.note = "not sent: the SDK refused to sign";
              delete entry.intent;
              journal.upsert(entry);
            }
            if (await unsignedPause(unsignedReason)) continue;
            break;
          }
          unsignedStreak = 0;
          failed++;
          failStreak++;
          cooldown.add(chosen.address);
          if (error?.channelId instanceof Uint8Array || entry.channelId) {
            costlyStreak++;
            openFeeOf.set(entry, openCost()); // counted by the summary once the chain has shown the channel
          }
          const message = String(error?.message ?? error);
          log(t("sessionFail", { n, error: message.slice(0, 300) }));
          const diag = error?.stalled ? undefined : deps.sdk.getDirectSessionDiagnostics?.(error);
          if (diag?.recovery) log(t("sdkRecovery", { code: diag.recovery.code, outcome: diag.recovery.outcome }));
          // What lay under the SDK's summary (the session's own failure, then the recovery's), for the record and the user.
          const inner = (Array.isArray(error?.cause?.errors) ? error.cause.errors : error?.cause ? [error.cause] : [])
            .map((e) => String(e?.message ?? e).replace(/\s+/g, " ").trim()).filter((m) => m !== "" && m !== message);
          const detail = inner.join(" | ").slice(0, 400);
          if (detail !== "" || diag?.failure) {
            log(t("errorDetail", { stage: diag?.failure ? `${diag.failure.stage}/${diag.failure.code}` : "-", detail: detail.slice(0, 300) || "-" }));
          }
          // The miner never acknowledged the force-open (the SDK says so, or the channel was still PendingAck when the
          // session gave up at least 15 minutes in; acknowledgements come within ~6): later runs skip it for a while too.
          const waitedLong = deps.now() - Date.parse(entry.createdAt) >= 15 * 60e3;
          const neverAcked = /acknowledg\w* timed out/i.test(message) || diag?.failure?.code === "ACK_TIMEOUT"
            || diag?.recovery?.code === "FORCE_OPEN_EXPIRED" || (entry.lastState === "PendingAck" && waitedLong);
          // A miner that acknowledged only after many minutes, or then said it was not ready, failed the session
          // without being asked anything: later runs skip it for a while too.
          // A settlement whose outcome is unknown usually lands (FLOPScan confirms it below): never held against the miner.
          const payPending = diag?.recovery?.code === "RECONCILIATION_UNKNOWN" || message.includes("cooperative settlement outcome unknown");
          const notReady = !payPending && /model identity mismatch or not ready|enclave key or miner mismatch/i.test(`${message} ${detail}`);
          const slowAck = !payPending && typeof entry.openSeenAt === "string" && Date.parse(entry.openSeenAt) - Date.parse(entry.createdAt) >= SLOW_ACK_MS;
          if (neverAcked) {
            rememberCooldown(chosen.address, chosen.endpoint);
            log(t("minerCooledDown", { host: hostOf(chosen.endpoint) }));
            coolServer(chosen);
          } else if (notReady || slowAck) {
            rememberCooldown(chosen.address, chosen.endpoint);
            log(t("minerCooledDownSlow", { host: hostOf(chosen.endpoint) }));
            coolServer(chosen);
          }
          if (message.includes("open submission outcome unknown")) log(t("openUnknown"));
          const causes = [message, error?.cause?.message, ...(Array.isArray(error?.cause?.errors) ? error.cause.errors.map((e) => e?.message) : [])];
          const named = parseMinimumEscrow(causes.join(" "));
          if (named !== null) {
            rememberMinimum(chosen.address, named);
            log(t("minLearned", { min: formatFlop(named, 4) }));
          }
          const channelId = error?.channelId instanceof Uint8Array ? u8aToHex(error.channelId) : entry.channelId;
          if (channelId) {
            entry.channelId = channelId;
            entry.error = message.slice(0, 400);
            if (detail !== "") entry.errorDetail = detail;
            if (diag) entry.seenOnChain = true;
            const refundedBySdk = diag?.recovery?.outcome === "confirmed"
              && ["TIMED_OUT_REFUNDED", "FORCE_OPEN_EXPIRED"].includes(diag.recovery.code);
            entry.status = refundedBySdk ? "refunded" : "failed";
            if (refundedBySdk) delete entry.intent;
            if (diag?.recovery?.code === "RECONCILIATION_UNKNOWN" || message.includes("cooperative settlement outcome unknown")) {
              entry.paymentPending = true;
              log(t("paymentPending"));
            }
            journal.upsert(entry);
            log(t("channelSaved", { channel: channelId }));
            if (refundedBySdk) log(t("channelClosed"));
            else if (opts["no-wait"] === true) log(t("refundLater"));
            else await waitAndRefund(client, journal, entry, t);
            if (entry.status === "settled") {
              failed--;
              settled++;
              failStreak = 0;
              costlyStreak = 0;
              spent += chosen.escrow;
              if (/^\d+$/.test(String(entry.aggregateGn ?? ""))) {
                const gn = BigInt(entry.aggregateGn);
                computeGn += gn;
                computeVouchers += minBig(gn * VOUCHER_PRICE_PER_GN, chosen.escrow);
              }
            }
          }
          // Two failures in a row that each paid a channel open stop the run (four, when nothing was submitted).
          if (costlyStreak >= 2 || failStreak >= 4) {
            log(t(costlyStreak === 0 ? freeWord() : "tooManyFails", { n: failStreak, more: moreTip(), rpc: otherRpc() }));
            break;
          }
        }
        n++;
        if (n <= s.sessions) await deps.sleep(s.pauseSeconds * 1000);
      }
    };
    try {
      await openSessions();
    } catch (error) {
      broken ??= error;
    }
    if (running.size > 0) {
      if (n <= s.sessions && stop.requested === false) log(t("parallelFinishing", { n: running.size }));
      await Promise.all([...running].map((job) => job.done));
    }
    if (broken !== null) throw broken;
    const endBalance = await rpcRetry(() => freeBalance(client.api, pair.address), t);
    // This run's unfinished channels as the chain shows them now. One whose open never got into a block holds nothing
    // and cost nothing: summed as locked escrow and as paid fees, such opens made a run that paid nothing say "~1.89
    // FLOP of fees" and "~4.11 FLOP arrived" (24 December, with full blocks).
    let locked = 0n;
    let lockedCount = 0;
    let unclear = 0n; // escrow of a channel that is gone from the chain and whose end the explorer does not show yet
    for (const e of runEntries) {
      if (!e.channelId) continue;
      if (["prepared", "failed"].includes(e.status)) {
        const state = await rpcRetry(() => inspectChannel(client.api, e.channelId, { deadlines: false }), t).then((info) => info.state, () => undefined);
        if (state === undefined) {
          // The chain does not answer: counted as before, as a channel that may be open, unless it was asked when
          // the open's era had ended and showed none.
          if (givenUp.has(e) === false) {
            locked += BigInt(e.escrow);
            lockedCount++;
          }
        } else if (state !== null) {
          if (e.seenOnChain !== true) {
            e.seenOnChain = true;
            journal.upsert(e);
          }
          if (state !== "Closed") {
            locked += BigInt(e.escrow);
            lockedCount++;
          }
        } else if (e.seenOnChain === true) {
          // It was open and is gone: its miner settled it after all, or someone sent its refund.
          const outcome = await channelOutcome(e).catch(() => null);
          if (outcome?.paid) {
            e.status = "settled";
            if (outcome.minerPaid) e.minerPaid = String(outcome.minerPaid);
            log(t("paymentLandedLater", { channel: `${e.channelId.slice(0, 10)}…`, paid: outcome.minerPaid ? formatFlop(outcome.minerPaid, 4) : "?" }));
            noteCompute(e, outcome.gn, t);
            journal.upsert(e);
            spent += BigInt(e.escrow);
            settled++;
            failed = Math.max(0, failed - 1);
            if (outcome.gn !== null && outcome.gn !== undefined) {
              computeGn += outcome.gn;
              computeVouchers += minBig(outcome.gn * VOUCHER_PRICE_PER_GN, BigInt(e.escrow));
            }
          } else if (outcome === null) unclear += BigInt(e.escrow);
        }
      }
      if (e.seenOnChain === true && openFeeOf.has(e)) openFees += openFeeOf.get(e);
    }
    // Network fees this run paid: what left the wallet, less the payments to miners and any escrow still locked, plus
    // what came in: grants, and the money of earlier channels (anyone may send an expired channel's refund).
    const returned = await returnedMeanwhile(client, journal, waiting, t);
    let feesPaid = maxBig(0n, startBalance + granted + returned - endBalance - spent - locked - unclear);
    // Far less than the opens alone cost: money came in that this run did not ask for, usually the grant of an earlier
    // claim that was still in the faucet's queue. The fees are then the opens'.
    const unasked = openFees + spent + locked + unclear + endBalance - startBalance - granted - returned;
    if (openFees > 0n && unasked >= GRANT_SEEN_RAW) feesPaid = openFees;
    log(t("summary", {
      ok: settled, fail: failed, spent: formatFlop(spent, 4), fees: formatFlop(feesPaid, 4), before: formatFlop(startBalance, 4), after: formatFlop(endBalance, 4),
    }));
    if (locked > 0n) log(t("summaryLocked", { n: lockedCount, amount: formatFlop(locked, 4) }));
    if (returned > 0n) log(t("summaryReturned", { amount: formatFlop(returned, 4) }));
    if (openFees > 0n && unasked >= GRANT_SEEN_RAW) log(t("summaryUnasked", { amount: formatFlop(unasked, 4) }));
    if (computeGn > 0n) log(t("summaryCompute", { gn: computeGn.toString(), voucher: formatFlop(computeVouchers, 6) }));
    const settling = journal.data.channels.filter((c) => c.status === "settling").length;
    if (settling > 0) log(t("spendNotFinal", { n: settling }));
  }, "spend");
}

// ---------- main ----------

/**
 * The polkadot client logs every dropped connection and failed request ("API-WS: disconnected …", "RPC-CORE: … Failed
 * WS Request", "RPC-CORE: … -32999: RPC rate limit exceeded"); the tool already waits those out and says so. They become
 * one short note at most every 5 minutes.
 * KFA_DEBUG=1 shows them as they are. Returns a function that puts the console back.
 */
function quietRpcNoise(t) {
  if (process.env.KFA_DEBUG !== undefined) return () => {};
  const kept = { error: console.error, warn: console.warn };
  const isNoise = (args) => args.length >= 2 && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(args[0]))
    && /^\s*(API-WS|RPC-CORE):$/.test(String(args[1]));
  let lastNote = -Infinity;
  for (const name of ["error", "warn"]) {
    const original = kept[name];
    console[name] = (...args) => {
      if (isNoise(args) === false) return original(...args);
      if (deps.now() - lastNote >= 5 * 60e3) {
        lastNote = deps.now();
        log(t(RPC_TOO_MANY.test(args.map(String).join(" ")) ? "rpcBusy" : "rpcNoise"));
      }
      return undefined;
    };
  }
  return () => Object.assign(console, kept);
}

/**
 * Node ends the process when a promise fails that nobody waits for. A dropped connection fails every request under way,
 * and one of them left alone must not end a run that has channels open: on 23 December one did, just as the start was
 * asked for. What the run needs is waited for, and handled, where it is asked; any other failure is said in one line.
 * Returns a function that takes the guard away.
 */
function outliveStrayErrors(t) {
  const onStray = (reason) => {
    const error = String(reason?.message ?? reason).replace(/\s+/g, " ").trim();
    if (process.env.KFA_DEBUG !== undefined) console.error(reason);
    else if (TRANSIENT_RPC.test(error) === false) log(t("strayError", { error: error.slice(0, 200) || "-" }));
  };
  process.on("unhandledRejection", onStray);
  return () => process.removeListener("unhandledRejection", onStray);
}

export async function main(argv) {
  // The public RPC can be slow to answer; the SDK's own connect timeout is 10 s.
  if (process.env.FLOP_RPC_TIMEOUT_MS === undefined) process.env.FLOP_RPC_TIMEOUT_MS = "60000";
  const { command, opts, rest } = parseArgs(argv);
  const lang = opts.lang === "en" ? "en" : "tr";
  const t = makeT(lang);
  const restoreConsole = quietRpcNoise(t);
  const dropGuard = outliveStrayErrors(t);
  try {
    return await mainWith(command, opts, rest, t, lang);
  } finally {
    dropGuard();
    restoreConsole();
  }
}

async function mainWith(command, opts, rest, t, lang) {
  const unknown = unknownOptions(opts);
  if (unknown.length > 0) {
    log(t("badOption", { names: unknown.join(", ") }));
    return 2;
  }
  if (rest.length > 0) {
    log(t("badExtra", { words: rest.join(" ") }));
    return 2;
  }
  // An --rpc the user gave is used alone; without one the official endpoint is tried first, then the backups.
  opts.rpcNamed = typeof opts.rpc === "string";
  opts.rpc = opts.rpcNamed ? opts.rpc : RPC_DEFAULT;
  // Asked in the background while the command runs; said at the end, also after an error.
  const checkUpdate = ["miners", "status", "claim", "spend", "recover"].includes(command) && opts.help !== true && opts.version !== true
    && opts["no-github"] !== true && process.env.KFA_NO_UPDATE_CHECK === undefined;
  const update = checkUpdate ? latestVersion() : Promise.resolve(null);
  const code = await runCommand(command, opts, t, lang);
  const latest = await Promise.race([update, new Promise((resolve) => setTimeout(() => resolve(null), UPDATE_WAIT_MS).unref())]);
  if (latest !== null && newerVersion(latest, VERSION)) {
    log();
    log(t("updateAvailable", { latest, current: VERSION }));
  }
  return code;
}

async function runCommand(command, opts, t, lang) {
  try {
    await cryptoWaitReady();
    txTipRaw = tipOption(opts, t);
    txEraBlocks = txEraSetting(process.env.KFA_TX_ERA);
    bareWindowLimit = BARE_WINDOW_BLOCKS;
    neverPick = new Set();
    if (opts.version === true || command === "version") log(VERSION);
    else if (command === undefined || opts.help === true || command === "help") log(t("usage", { version: VERSION }));
    else if (["status", "claim", "spend", "recover"].includes(command) && typeof opts.keystore !== "string") {
      log(t("needKeystore"));
      return 2;
    } else if (command === "skip") {
      const code = cmdSkip(opts, t);
      if (code !== 0) return code;
    } else if (command === "miners") await cmdMiners(opts, t);
    else if (command === "status") await cmdStatus(opts, t);
    else if (command === "claim") await cmdClaim(opts, t);
    else if (command === "recover") await cmdRecover(opts, t);
    else if (command === "spend") await cmdSpend(opts, t, lang);
    else {
      log(t("usage", { version: VERSION }));
      return 2;
    }
    return 0;
  } catch (error) {
    const message = String(error?.message ?? error);
    let text = message;
    // FLOP upgraded the network and this SDK does not know the new runtime: only a newer tool helps.
    if (error?.code === "RUNTIME_INCOMPATIBLE" || /Unsupported runtime spec version/i.test(message)) text = t("runtimeIncompatible", { version: VERSION });
    else if (/RPC unreachable/i.test(message)) {
      const tried = opts.rpcTried ?? [opts.rpc];
      text = t("rpcUnreachable", { rpc: tried.length === 1 ? tried[0] : tried.map(rpcHost).join(", ") });
    }
    else if (TRANSIENT_RPC.test(message)) text = t("rpcLost", { rpc: opts.rpc });
    console.error(`${t("errorPrefix")}${text}`);
    return 1;
  }
}

const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (invoked === fileURLToPath(import.meta.url)) {
  const code = await main(process.argv.slice(2));
  process.exit(code);
}
