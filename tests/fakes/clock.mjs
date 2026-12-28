import { setImmediate as flushMicrotasks } from "node:timers/promises";

function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) throw new RangeError("Invalid delay");
  return ms;
}

export class FakeClock {
  #time = 0;
  #nextId = 0;
  #timers = new Map();

  now = () => this.#time;

  setTimeout = (callback, ms = 0) => {
    const id = ++this.#nextId;
    this.#timers.set(id, { at: this.#time + duration(ms), callback });
    return id;
  };

  clearTimeout = id => this.#timers.delete(id);

  sleep(ms) {
    return new Promise(resolve => this.setTimeout(resolve, ms));
  }

  async advance(ms) {
    const target = this.#time + duration(ms);
    // Let promise continuations schedule their timers before selecting the next deadline.
    await flushMicrotasks();
    for (let count = 0; ; count++) {
      let next;
      for (const [id, timer] of this.#timers) {
        if (timer.at <= target && (!next || timer.at < next.at)) next = { id, ...timer };
      }
      if (!next) break;
      if (count >= 10000) throw new Error("Possible infinite timer loop");
      this.#time = next.at;
      this.#timers.delete(next.id);
      next.callback();
      await flushMicrotasks();
    }
    this.#time = target;
  }
}
