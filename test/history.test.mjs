// Old blocks without their state: @polkadot/api's own calls (17.0.2, as the tool ships it), offline, on the library's
// mock provider. outcomeWithoutHistory() finds a transaction in a block by the hash of its undecoded bytes; this shows
// that the library gives a block's body that way and that those hashes are the transactions' own.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// The mock provider ships as CommonJS only in a form Node can load; the api is taken from the same build.
const require = createRequire(import.meta.url);
const { ApiPromise } = require("@polkadot/api");
const { MockProvider } = require("@polkadot/rpc-provider/mock");
const { TypeRegistry } = require("@polkadot/types");
const { Keyring } = require("@polkadot/keyring");
const { cryptoWaitReady, blake2AsHex } = require("@polkadot/util-crypto");

test("a block's raw body gives each transaction's bytes, and their blake2 hash is the transaction hash", async () => {
  await cryptoWaitReady();
  const quiet = { warn: console.warn, log: console.log, error: console.error };
  console.warn = console.log = console.error = () => {}; // the library's notes about its two builds and the mock chain
  let api;
  try {
    const registry = new TypeRegistry();
    const provider = new MockProvider(registry);
    const asked = [];
    let body = null; // the block the node holds, as chain_getBlock gives it
    const send = provider.send.bind(provider);
    provider.send = (method, params, ...rest) => {
      asked.push(method);
      return method === "chain_getBlock" ? Promise.resolve(body) : send(method, params, ...rest);
    };
    api = await ApiPromise.create({ provider, registry, throwOnConnect: true, noInitWarn: true });

    // Two transactions signed the way FLOP's SDK signs a spend (explicit nonce, mortal era of 64 blocks), one with a tip.
    const pair = new Keyring({ type: "sr25519" }).addFromUri("//Alice");
    const era = api.registry.createType("ExtrinsicEra", { current: 100, period: 64 });
    const plain = api.tx.balances.transferKeepAlive(pair.address, 12345n);
    await plain.signAsync(pair, { nonce: "5", blockHash: api.genesisHash, era });
    const tipped = api.tx.balances.transferKeepAlive(pair.address, 777n);
    await tipped.signAsync(pair, { nonce: "6", blockHash: api.genesisHash, era, tip: 300000000000000000n });
    // What the SDK's journal keeps of a spend before it is sent: the hash of exactly these bytes.
    assert.equal(blake2AsHex(plain.toHex()), plain.hash.toHex());
    assert.equal(blake2AsHex(tipped.toHex()), tipped.hash.toHex());

    const zero = `0x${"00".repeat(32)}`;
    body = { block: { header: { parentHash: `0x${"ab".repeat(32)}`, number: "0x65", stateRoot: zero, extrinsicsRoot: zero, digest: { logs: [] } }, extrinsics: [plain.toHex(), tipped.toHex()] }, justifications: null };
    const hash = `0x${"cd".repeat(32)}`;

    // The undecoded read asks the node for the block and nothing else.
    asked.length = 0;
    const raw = await api.rpc.chain.getBlock.raw(hash);
    assert.deepEqual(asked, ["chain_getBlock"]);
    assert.equal(BigInt(raw.block.header.number), 101n);
    assert.deepEqual(raw.block.extrinsics.map((bytes) => blake2AsHex(bytes)), [plain.hash.toHex(), tipped.hash.toHex()]);

    // The decoded read of the same block names the same transactions, but first asks for the runtime version at the
    // block's parent: the question a node without history answers with "State already discarded".
    asked.length = 0;
    const decoded = await api.rpc.chain.getBlock(hash);
    assert.deepEqual(decoded.block.extrinsics.map((tx) => tx.hash.toHex()), [plain.hash.toHex(), tipped.hash.toHex()]);
    assert.ok(asked.includes("state_getRuntimeVersion"), asked.join(" "));
  } finally {
    Object.assign(console, quiet);
    await api?.disconnect().catch(() => {});
  }
});

// The mock provider keeps timers of its own: nothing is left to wait for.
test.after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref());
