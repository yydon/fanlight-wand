import test from "node:test";
import assert from "node:assert/strict";
import { createWriter } from "../../public/src/lighting/writer.js";
import { FakeClock } from "../fakes/clock.mjs";

function setup({ clock = new FakeClock(), encodeMs = 0, writeMs = 0, ...write } = {}) {
  const writes = [], results = [];
  let listener, active = 0;
  const session = {
    deviceId: "stick",
    profile: { write: { minIntervalMs: 0, ...write } },
    protocol: {
      async encodeColor(rgb) {
        if (encodeMs) await clock.sleep(encodeMs);
        return Uint8Array.from(rgb);
      }
    },
    channel: {
      async write(packet) {
        writes.push({ at: clock.now(), rgb: [...packet], active: ++active });
        if (writeMs) await clock.sleep(writeMs);
        active--;
      }
    }
  };
  const writer = createWriter({
    getSession: () => session,
    subscribe(fn) { listener = fn; return () => { listener = null; }; }
  }, { clock });
  writer.subscribe(result => results.push(result.status));
  return { writer, session, clock, writes, results, disconnect: () => listener({ status: "disconnected" }) };
}

test("T07: ten changes during delayed encoding send only the final RGB snapshot", async () => {
  const { clock, writer, writes, results } = setup({ encodeMs: 20 });
  const rgb = [0, 0, 0], requests = [];
  for (let i = 1; i <= 10; i++) {
    rgb[0] = i;
    requests.push(writer.color(rgb));
    await clock.advance(1);
  }
  rgb[0] = 99;
  await clock.advance(30);
  assert.deepEqual(writes, [{ at: 40, rgb: [10, 0, 0], active: 1 }]);
  assert.deepEqual((await Promise.all(requests)).map(r => r.status),
    [...Array(9).fill("superseded"), "written"]);
  assert.deepEqual(results, ["written"]);
});

test("T31: independent deadlines and slow writes both preserve the trailing command", async () => {
  const clock = new FakeClock();
  const fast = setup({ clock, minIntervalMs: 20, writeMs: 5 });
  const slow = setup({ clock, minIntervalMs: 60, writeMs: 75 });
  for (let i = 1; i <= 10; i++) {
    for (const { writer } of [fast, slow]) writer.color([i, 0, 0]);
    await clock.advance(10);
  }
  await clock.advance(150);
  assert.deepEqual(fast.writes.map(w => w.at), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(slow.writes.map(w => w.at), [0, 75, 150]);
  for (const { writes } of [fast, slow]) {
    assert.ok(writes.every(w => w.active === 1));
    assert.equal(writes.at(-1).rgb[0], 10);
  }
});

test("timeout reports once and keeps the channel locked until settlement", async () => {
  const { clock, writer, writes, results } = setup({ writeMs: 50, writeTimeoutMs: 20 });
  const first = writer.color([1, 2, 3]);
  await clock.advance(20);
  assert.equal((await first).status, "timeout");
  writer.off();
  await clock.advance(100);
  assert.deepEqual(results, ["timeout", "timeout"]);
  assert.deepEqual(writes[1], { at: 50, rgb: [0, 0, 0], active: 1 });
});

test("deduplicate successful values, bypass for forced sync and periodic off", async () => {
  const { session, clock, writer, writes, disconnect } = setup({
    minIntervalMs: 10, deduplicate: true, repeatIntervalMs: 30
  });
  session.protocol.encodeOff = async () => Uint8Array.of(42);
  await writer.off();
  assert.equal((await writer.off()).status, "duplicate");
  writer.off({ force: true });
  await clock.advance(45);
  disconnect();
  await clock.advance(100);
  assert.deepEqual(writes.map(w => w.at), [0, 10, 40]);
  assert.ok(writes.every(w => w.rgb[0] === 42));
});

test("encoding and transport failures do not mark a value delivered", async () => {
  const { session, writer, results } = setup({ deduplicate: true });
  const { encodeColor } = session.protocol, { write } = session.channel;
  session.protocol.encodeColor = async () => { throw new Error("bad packet"); };
  assert.equal((await writer.off()).status, "encodeFailed");
  session.protocol.encodeColor = encodeColor;
  session.channel.write = async () => { throw new Error("offline"); };
  assert.equal((await writer.off()).status, "failed");
  session.channel.write = write;
  assert.equal((await writer.off()).status, "written");
  assert.deepEqual(results, ["failed", "written"]);
});

test("cancel invalidates encoding and disconnect drops queued and late writes", async () => {
  const { writer, clock, writes, results, disconnect } = setup({ encodeMs: 5, writeMs: 20 });
  const old = writer.off();
  writer.cancelPending();
  const current = writer.color([1, 2, 3]);
  await clock.advance(10);
  const queued = writer.off();
  disconnect();
  await clock.advance(100);
  for (const request of [old, current, queued]) assert.equal((await request).status, "cancelled");
  assert.equal(writes.length, 1);
  assert.deepEqual(results, []);
});
