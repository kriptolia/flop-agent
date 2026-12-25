// The tip on real transactions: @polkadot/api's own extrinsics (17.0.2, as the tool ships it), offline, on the
// library's mock provider. The flow tests use stand-ins for the chain; this one shows that what tippedApi() does to a
// real SubmittableExtrinsic is what the chain will read: the tip in the signed bytes, everything else as the SDK left it.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tippedApi } from "../kfa.mjs";

// The mock provider ships as CommonJS only in a form Node can load; the api is taken from the same build.
const require = createRequire(import.meta.url);
const { ApiPromise } = require("@polkadot/api");
const { MockProvider } = require("@polkadot/rpc-provider/mock");
const { TypeRegistry } = require("@polkadot/types");
const { Keyring } = require("@polkadot/keyring");
const { cryptoWaitReady } = require("@polkadot/util-crypto");

const TIP = 100000000000000000n; // 0.1 FLOP

test("a real extrinsic built through tippedApi is signed with the tip, as the SDK signs it, and sent with it", async () => {
  await cryptoWaitReady();
  const quiet = { warn: console.warn, log: console.log, error: console.error };
  console.warn = console.log = console.error = () => {}; // the library's notes about its two builds and the mock chain
  let api;
  try {
    const registry = new TypeRegistry();
    const provider = new MockProvider(registry);
    const sent = [];
    const subscribe = provider.subscribe.bind(provider);
    provider.subscribe = (type, method, params, cb) => {
      if (method === "author_submitAndWatchExtrinsic") sent.push(params[0]);
      return subscribe(type, method, params, cb);
    };
    api = await ApiPromise.create({ provider, registry, throwOnConnect: true, noInitWarn: true });
    const pair = new Keyring({ type: "sr25519" }).addFromUri("//Alice");
    // The mock chain has no computeChannel pallet: the same wrapping, asked for its balances calls.
    const tipped = tippedApi(api, TIP, ["balances"]);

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

    // The calls the SDK sends at once (watchTransaction): signAndSend with options carries the tip to the node.
    const refund = tipped.tx.balances.transferKeepAlive(pair.address, 1n);
    refund.signAndSend(pair, { nonce: 9 }, () => {}).catch(() => {});
    for (let i = 0; i < 50 && sent.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(sent.length, 1, "it went to the node");
    const onWire = api.registry.createType("Extrinsic", sent[0]);
    assert.equal(onWire.tip.toString(), TIP.toString());
    assert.equal(onWire.nonce.toString(), "9");

    // The rest of the api is the api: other pallets' calls, decoding, reads.
    const other = tipped.tx.system.remark("0x00");
    await other.signAsync(pair, { nonce: 1, era: 0, blockHash: api.genesisHash });
    assert.equal(other.tip.toString(), "0");
    assert.equal(tipped.tx(tx.toHex()).tip.toString(), TIP.toString(), "api.tx still decodes");
    assert.equal(tipped.tx.balances.transferKeepAlive.meta.name.toString(), api.tx.balances.transferKeepAlive.meta.name.toString());
    assert.equal(tipped.registry, api.registry);
    assert.equal(tipped.genesisHash.toHex(), api.genesisHash.toHex());
    assert.equal(typeof (await tipped.rpc.chain.getHeader()).number.toString(), "string");
    assert.equal(tippedApi(api, 0n), api);
  } finally {
    Object.assign(console, quiet);
    await api?.disconnect().catch(() => {});
  }
});

// The mock provider keeps timers of its own: nothing is left to wait for.
test.after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref());
