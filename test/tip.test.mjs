// The tip and the lifetime on real transactions: @polkadot/api's own extrinsics (17.0.2, as the tool ships it),
// offline, on the library's mock provider. The flow tests use stand-ins for the chain; these show that what tippedApi()
// does to a real SubmittableExtrinsic is what the chain will read: the tip and the era in the signed bytes, everything
// else as the SDK left it.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tippedApi, signedEraOf, txEraSetting, TX_ERA_BLOCKS } from "../kfa.mjs";

// The mock provider ships as CommonJS only in a form Node can load; the api is taken from the same build.
const require = createRequire(import.meta.url);
const { ApiPromise } = require("@polkadot/api");
const { MockProvider } = require("@polkadot/rpc-provider/mock");
const { TypeRegistry } = require("@polkadot/types");
const { Keyring } = require("@polkadot/keyring");
const { cryptoWaitReady } = require("@polkadot/util-crypto");

const TIP = 100000000000000000n; // 0.1 FLOP

const quiet = { warn: console.warn, log: console.log, error: console.error };
const sent = [];
let api;
let pair;

test.before(async () => {
  await cryptoWaitReady();
  console.warn = console.log = console.error = () => {}; // the library's notes about its two builds and the mock chain
  const registry = new TypeRegistry();
  const provider = new MockProvider(registry);
  const subscribe = provider.subscribe.bind(provider);
  provider.subscribe = (type, method, params, cb) => {
    if (method === "author_submitAndWatchExtrinsic") sent.push(params[0]);
    return subscribe(type, method, params, cb);
  };
  api = await ApiPromise.create({ provider, registry, throwOnConnect: true, noInitWarn: true });
  pair = new Keyring({ type: "sr25519" }).addFromUri("//Alice");
});

/** What went to the node after `send()`, decoded. */
async function onWire(send) {
  const before = sent.length;
  send();
  for (let i = 0; i < 100 && sent.length === before; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sent.length, before + 1, "it went to the node");
  return api.registry.createType("Extrinsic", sent[sent.length - 1]);
}

test("a real extrinsic built through tippedApi is signed with the tip, as the SDK signs it, and sent with it", async () => {
  // The mock chain has no computeChannel pallet: the same wrapping, asked for its balances calls. The lifetime is left
  // alone here (era 0): the tip's bytes are the only difference.
  const tipped = tippedApi(api, TIP, ["balances"], 0);

  // FLOP's SDK (signMortal): tx.signAsync(signer, { nonce, blockHash, era }) with a mortal era of 64 blocks.
  const era = api.registry.createType("ExtrinsicEra", { current: 100, period: 64 });
  const options = () => ({ nonce: "5", blockHash: api.genesisHash, era });
  const plain = api.tx.balances.transferKeepAlive(pair.address, 12345n);
  await plain.signAsync(pair, options());
  const tx = tipped.tx.balances.transferKeepAlive(pair.address, 12345n);
  await tx.signAsync(pair, options());
  assert.equal(plain.tip.toString(), "0");
  assert.equal(tx.tip.toString(), TIP.toString());
  assert.equal(tx.encodedLength - plain.encodedLength, 8, "the tip's bytes, nothing else");
  assert.equal(tx.method.hash.toHex(), plain.method.hash.toHex(), "the same call");
  // What the SDK then checks on the signed bytes (prepareMortal) still holds.
  const exact = api.registry.createType("Extrinsic", tx.toU8a());
  assert.equal(exact.isSigned, true);
  assert.equal(exact.encodedLength, tx.toU8a().length);
  assert.equal(exact.signer.toString(), pair.address);
  assert.equal(exact.nonce.toString(), "5");
  assert.equal(exact.era.isMortalEra, true);
  assert.equal(exact.era.asMortalEra.period.toString(), "64");
  assert.equal(exact.tip.toString(), TIP.toString());
  assert.equal(exact.hash.toHex(), tx.hash.toHex());
  assert.equal(signedEraOf(tx.hash.toHex()), null, "the SDK's own lifetime: nothing to note");

  // The calls the SDK sends at once (watchTransaction): signAndSend with options carries the tip to the node.
  const refund = tipped.tx.balances.transferKeepAlive(pair.address, 1n);
  const wire = await onWire(() => refund.signAndSend(pair, { nonce: 9 }, () => {}).catch(() => {}));
  assert.equal(wire.tip.toString(), TIP.toString());
  assert.equal(wire.nonce.toString(), "9");

  // The rest of the api is the api: other pallets' calls, decoding, reads.
  const other = tipped.tx.system.remark("0x00");
  await other.signAsync(pair, { nonce: 1, era: 0, blockHash: api.genesisHash });
  assert.equal(other.tip.toString(), "0");
  assert.equal(tipped.tx(tx.toHex()).tip.toString(), TIP.toString(), "api.tx still decodes");
  assert.equal(tipped.tx.balances.transferKeepAlive.meta.name.toString(), api.tx.balances.transferKeepAlive.meta.name.toString());
  assert.ok(tipped.registry === api.registry);
  assert.equal(tipped.genesisHash.toHex(), api.genesisHash.toHex());
  assert.equal(typeof (await tipped.rpc.chain.getHeader()).number.toString(), "string");
  // With no tip and no lifetime of its own, the api itself. (Compared by identity: a failed deep comparison of two apis
  // prints both.)
  assert.ok(tippedApi(api, 0n, undefined, 0) === api);
  assert.ok(tippedApi(api, 0n) !== api, "the run's lifetime alone is a reason to wrap");
});

test("a real extrinsic built through tippedApi lives 32 blocks: the SDK's 64-block era on an open is cut at the same birth block, and the calls sent at once get 32 from the library", async () => {
  assert.equal(TX_ERA_BLOCKS, 32);
  const head = await api.rpc.chain.getHeader();
  const n = head.number.toNumber();
  const sdkEra = () => api.registry.createType("ExtrinsicEra", { current: n, period: 64 });
  // The SDK signs against the finalized head: its number is the era's birth, its hash the block hash that is signed.
  const options = () => ({ nonce: "5", blockHash: head.hash, era: sdkEra() });
  const tipped = tippedApi(api, TIP, ["balances"]);

  const asSdk = api.tx.balances.transferKeepAlive(pair.address, 12345n);
  await asSdk.signAsync(pair, { ...options(), tip: TIP });
  const tx = tipped.tx.balances.transferKeepAlive(pair.address, 12345n);
  assert.ok((await tx.signAsync(pair, options())) === tx, "signAsync still gives the transaction back");
  const exact = api.registry.createType("Extrinsic", tx.toU8a());
  const mortal = exact.era.asMortalEra;
  assert.equal(mortal.period.toString(), "32", "32 blocks, not the SDK's 64");
  assert.equal(mortal.phase.toNumber(), n % 32);
  assert.equal(mortal.birth(n + 5), n, "born at the block the SDK signed against");
  assert.equal(mortal.death(n + 5), n + 32);
  assert.equal(exact.nonce.toString(), "5");
  assert.equal(exact.tip.toString(), TIP.toString());
  assert.equal(exact.signer.toString(), pair.address);
  assert.equal(tx.encodedLength, asSdk.encodedLength, "an era of either length takes two bytes");
  assert.equal(tx.method.hash.toHex(), asSdk.method.hash.toHex(), "the same call");
  assert.notEqual(tx.hash.toHex(), asSdk.hash.toHex(), "another transaction than the 64-block one");
  assert.equal(signedEraOf(tx.hash.toHex()), 32, "noted by the hash the SDK journals");
  assert.equal(signedEraOf(asSdk.hash.toHex()), null);

  // Without a tip the lifetime still goes on.
  const tipless = tippedApi(api, 0n, ["balances"]).tx.balances.transferKeepAlive(pair.address, 7n);
  await tipless.signAsync(pair, options());
  assert.equal(tipless.era.asMortalEra.period.toString(), "32");
  assert.equal(tipless.tip.toString(), "0");

  // 16 and 64 as the run's lifetime: a quarter of the SDK's era, and the SDK's own (nothing to cut, nothing noted).
  const quarter = tippedApi(api, TIP, ["balances"], 16).tx.balances.transferKeepAlive(pair.address, 8n);
  await quarter.signAsync(pair, options());
  assert.equal(quarter.era.asMortalEra.period.toString(), "16");
  assert.equal(quarter.era.asMortalEra.birth(n + 3), n);
  assert.equal(signedEraOf(quarter.hash.toHex()), 16);
  const whole = tippedApi(api, TIP, ["balances"], 64).tx.balances.transferKeepAlive(pair.address, 9n);
  await whole.signAsync(pair, options());
  assert.equal(whole.era.asMortalEra.period.toString(), "64");
  assert.equal(signedEraOf(whole.hash.toHex()), null);

  // An era that is not born at the block the options name is left as it is: the tool cuts only what it understands.
  const elsewhere = tipped.tx.balances.transferKeepAlive(pair.address, 10n);
  await elsewhere.signAsync(pair, { nonce: "6", blockHash: head.hash, era: api.registry.createType("ExtrinsicEra", { current: n + 7, period: 64 }) });
  assert.equal(elsewhere.era.asMortalEra.period.toString(), "64");
  assert.equal(signedEraOf(elsewhere.hash.toHex()), null);
  // So is an immortal one, and a transaction signed with no era at all.
  const immortal = tipped.tx.balances.transferKeepAlive(pair.address, 11n);
  await immortal.signAsync(pair, { nonce: "7", era: 0, blockHash: api.genesisHash });
  assert.equal(immortal.era.isImmortalEra, true);
  assert.equal(immortal.tip.toString(), TIP.toString());

  // The calls the SDK sends at once (watchTransaction: tx.signAndSend(signer, callback)): 32 blocks from the library.
  const plainWire = await onWire(() => api.tx.balances.transferKeepAlive(pair.address, 1n).signAndSend(pair, { nonce: 20 }, () => {}).catch(() => {}));
  // (The mock chain gives no account nonce, so the nonce is passed; the form without options is in the flow tests.)
  const refund = tipped.tx.balances.transferKeepAlive(pair.address, 1n);
  const wire = await onWire(() => refund.signAndSend(pair, { nonce: 21 }, () => {}).catch(() => {}));
  assert.equal(wire.era.isMortalEra, true);
  assert.equal(wire.era.asMortalEra.period.toString(), "32");
  assert.equal(wire.era.asMortalEra.birth(n + 2), n, "born at the head the library signs against");
  assert.equal(wire.tip.toString(), TIP.toString());
  assert.equal(wire.nonce.toString(), "21");
  assert.notEqual(plainWire.era.asMortalEra.period.toString(), "32", "the library's own lifetime is another one");
  // A lifetime the caller chose stands.
  const chosen = await onWire(() => tipped.tx.balances.transferKeepAlive(pair.address, 3n).signAndSend(pair, { nonce: 22, era: 0 }, () => {}).catch(() => {}));
  assert.equal(chosen.era.isImmortalEra, true);
  assert.equal(chosen.tip.toString(), TIP.toString());
  // And with the lifetime turned off, the library's own again.
  const off = await onWire(() => tippedApi(api, TIP, ["balances"], 0).tx.balances.transferKeepAlive(pair.address, 4n).signAndSend(pair, { nonce: 23 }, () => {}).catch(() => {}));
  assert.equal(off.era.asMortalEra.period.toString(), plainWire.era.asMortalEra.period.toString());
});

test("KFA_TX_ERA: 0, 16, 32 and 64 are taken; anything else is the tool's own 32", () => {
  assert.equal(txEraSetting("0"), 0);
  assert.equal(txEraSetting("16"), 16);
  assert.equal(txEraSetting(" 32 "), 32);
  assert.equal(txEraSetting(" 16\n"), 16, "spaces around it are not part of it");
  assert.equal(txEraSetting("64"), 64);
  for (const odd of [undefined, null, "", "8", "33", "128", "-16", "1e1", "abc", 16, "16 blocks"]) assert.equal(txEraSetting(odd), 32, String(odd));
});

// The mock provider keeps timers of its own: nothing is left to wait for.
test.after(async () => {
  Object.assign(console, quiet);
  await api?.disconnect().catch(() => {});
  setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref();
});
