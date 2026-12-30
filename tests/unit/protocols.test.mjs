import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, webcrypto } from "node:crypto";
import { createRegistry } from "../../public/src/bluetooth/registry.js";
import { toRgb } from "../../public/src/domain/color.js";

const hex = bytes => Buffer.from(bytes).toString("hex");

test("QWER known RGB packets and brightness are encoded without extra scaling", async () => {
  const protocol = createRegistry().createProtocol("qwer");
  for (const [rgb, expected] of [
    [[255, 0, 0], "010000ff00000000"], [[0, 255, 0], "01000000ff000000"],
    [[0, 0, 255], "0100000000ff0000"], [[255, 255, 255], "010000ffffff0000"],
    [toRgb("#FF8040", 50), "0100008040200000"]
  ]) {
    const result = await protocol.encodeColor(rgb);
    assert.ok(result instanceof Uint8Array);
    assert.equal(hex(result), expected);
  }
  assert.equal(hex(await protocol.encodeOff()), "0100000000000000");
});

test("NMIXX preserves A02 known blue and off packets", async () => {
  const protocol = createRegistry().createProtocol("nmixx");
  assert.equal(hex(await protocol.encodeColor([0, 0, 255])), "847f6d09abe341f384b8de8736b40833");
  assert.equal(hex(await protocol.encodeOff()), "ed3823c3d92e1b9d69000194db6c5244");
});

test("NMIXX RGB placement matches independent standard-library encryption of command frames", async () => {
  const protocol = createRegistry().createProtocol("nmixx");
  for (const [rgb, frame] of [
    [[255, 0, 0], "8201ff00000000000000fd4752415645"],
    [[0, 255, 0], "820100ff000000000000fd4752415645"],
    [[255, 255, 255], "8201ffffff0000000000fd4752415645"],
    [toRgb("#FF8040", 50), "82018040200000000000fd4752415645"]
  ]) {
    const cipher = createCipheriv("aes-128-cbc", Buffer.from("2174516473a1f5351004a13e6b716ab9", "hex"), Buffer.alloc(16));
    cipher.setAutoPadding(false);
    const expected = Buffer.concat([cipher.update(Buffer.from(frame, "hex")), cipher.final()]);
    const actual = await protocol.encodeColor(rgb);
    assert.equal(actual.length, 16);
    assert.equal(hex(actual), hex(expected));
  }
});

test("all built-in protocols reject invalid RGB and return independent buffers", async () => {
  const registry = createRegistry();
  for (const { id } of registry.listProfiles()) {
    const a = registry.createProtocol(id), b = registry.createProtocol(id);
    assert.notEqual(a, b);
    for (const rgb of [null, [], [0, 0], [0, 0, 0, 0], [256, 0, 0], [-1, 0, 0],
      [0.5, 0, 0], [NaN, 0, 0], ["1", 0, 0], new Array(3)]) {
      await assert.rejects(a.encodeColor(rgb), TypeError);
    }
    const expected = hex(await b.encodeColor([1, 2, 3]));
    const input = Uint8Array.of(1, 2, 3);
    const pending = a.encodeColor(input);
    input.fill(255);
    const first = await pending;
    assert.equal(hex(first), expected);
    first.fill(0);
    assert.equal(hex(await a.encodeColor([1, 2, 3])), expected);
    assert.equal(hex(await a.encodeOff()), hex(await a.encodeColor([0, 0, 0])));
  }
});

test("NMIXX caches keys per instance, snapshots concurrent colors, and retries import failures", async () => {
  let imports = 0, fail = true;
  const crypto = { subtle: {
    async importKey(...args) {
      imports++;
      if (fail) throw new Error("Import failed");
      return webcrypto.subtle.importKey(...args);
    },
    encrypt: (...args) => webcrypto.subtle.encrypt(...args)
  } };
  const registry = createRegistry();
  const a = registry.createProtocol("nmixx", { crypto });
  assert.equal(imports, 0);
  await assert.rejects(a.encodeOff(), /Import failed/);
  fail = false;
  const [blue, off] = await Promise.all([a.encodeColor([0, 0, 255]), a.encodeOff()]);
  assert.equal(hex(blue), "847f6d09abe341f384b8de8736b40833");
  assert.equal(hex(off), "ed3823c3d92e1b9d69000194db6c5244");
  assert.equal(imports, 2);
  await registry.createProtocol("nmixx", { crypto }).encodeOff();
  assert.equal(imports, 3);
  await assert.rejects(registry.createProtocol("nmixx", { crypto: null }).encodeOff(), /Web Crypto/);
});

test("KBX5 preserves low RGB values and limits bright mixes before dimming", async () => {
  const protocol = createRegistry().createProtocol("kbx5");
  assert.equal(hex(await protocol.encodeColor([18, 52, 86])), "00123456000000000000");
  assert.equal(hex(await protocol.encodeColor([0, 255, 0])), "0000ff00000000000000");
  assert.deepEqual(protocol.limitRgb([255, 255, 0]), [128, 127, 0]);
  assert.deepEqual(toRgb("#FFFFFF", 0, protocol.limitRgb), [0, 0, 0]);
});
