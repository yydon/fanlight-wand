import { BluetoothError } from "./adapter.js";

const systemClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id)
};

// Each job owns one timeout or countdown. Only the current attempt can publish.
export function createReconnect({ connect, adopt, emit, clock = systemClock }) {
  const jobs = new Map();

  function cancel(id) {
    const job = jobs.get(id);
    if (!job) return;
    jobs.delete(id);
    clock.clearTimeout(job.timer);
    job.owner?.abort();
  }

  function attempt(job, device) {
    const { id } = job;
    const owner = new AbortController();
    job.owner = owner;
    job.state = { status: "connecting" };
    const current = () => jobs.get(id) === job && job.owner === owner;

    function fail(error) {
      if (!current()) return;
      job.owner = null;
      clock.clearTimeout(job.timer);
      owner.abort();
      if (!error.retryable || job.retry === 3) {
        job.state = { status: "failed", error, exhausted: !!error.retryable, recovery: !!job.verify };
        emit();
        return;
      }
      job.retry++;
      const due = clock.now() + 3000;
      function tick() {
        if (jobs.get(id) !== job) return;
        const left = due - clock.now();
        if (left <= 0) return attempt(job);
        const seconds = Math.ceil(left / 1000);
        job.state = { status: "waiting", retry: job.retry, seconds, due };
        job.timer = clock.setTimeout(tick, Math.ceil(left - (seconds - 1) * 1000));
        emit();
      }
      tick();
    }

    job.timer = clock.setTimeout(() => fail(new BluetoothError("connection", undefined, true)), 10000);
    connect(id, owner.signal, device).then(async result => {
      if (!current()) return;
      if (result.connection.getState().status !== "connected") {
        fail(new BluetoothError("connection", undefined, true));
        return;
      }
      clock.clearTimeout(job.timer);
      if (job.verify) {
        // The writer owns the write timeout. A failed write consumes the same
        // retry budget as a failed connection, never a second reconnect loop.
        const written = await job.verify(result.connection);
        if (!current()) return;
        if (!written || result.connection.getState().status !== "connected") {
          fail(new BluetoothError("write", undefined, true));
          return;
        }
      }
      jobs.delete(id);
      adopt(result.device, result.connection);
      emit();
    }).catch(fail);
    emit();
  }

  return {
    state: id => jobs.get(id)?.state,
    start(id, device, verify = null) {
      if (jobs.get(id)?.state.status === "connecting") return;
      cancel(id);
      const job = { id, retry: 0, verify };
      jobs.set(id, job);
      attempt(job, device);
    },
    cancel,
    clear() {
      for (const id of jobs.keys()) cancel(id);
    }
  };
}
