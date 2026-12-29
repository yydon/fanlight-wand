import { BluetoothError } from "./adapter.js";

const systemClock = {
  // Wall time includes device sleep on browsers that pause performance.now().
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id)
};

// Each job owns one timeout or countdown. Only the current attempt can publish.
export function createReconnect({ connect, adopt, emit, clock = systemClock }) {
  const jobs = new Map();
  let suspended = false;

  function schedule(job, wake, delay) {
    job.wake = wake;
    if (!suspended) job.timer = clock.setTimeout(wake, delay);
  }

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

    function fail(error, failedAt = clock.now()) {
      if (!current()) return;
      job.owner = null;
      job.wake = null;
      clock.clearTimeout(job.timer);
      owner.abort();
      if (!error.retryable || job.retry === 3) {
        job.state = { status: "failed", error, exhausted: !!error.retryable, recovery: !!job.verify };
        emit();
        return;
      }
      job.retry++;
      const due = failedAt + 3000;
      function tick() {
        if (jobs.get(id) !== job) return;
        const left = due - clock.now();
        if (left <= 0 && !suspended) return attempt(job);
        const seconds = Math.max(0, Math.ceil(left / 1000));
        job.state = { status: "waiting", retry: job.retry, seconds, due };
        schedule(job, tick, Math.ceil(left - (seconds - 1) * 1000));
        emit();
      }
      tick();
    }

    const deadline = clock.now() + 10000;
    function checkTimeout() {
      if (!current()) return;
      const left = deadline - clock.now();
      if (left > 0) schedule(job, checkTimeout, left);
      else fail(new BluetoothError("connection", undefined, true), deadline);
    }
    checkTimeout();
    connect(id, owner.signal, device).then(async result => {
      if (!current()) return;
      if (clock.now() >= deadline) return checkTimeout();
      if (result.connection.getState().status !== "connected" || result.device.gatt?.connected === false) {
        fail(new BluetoothError("connection", undefined, true));
        return;
      }
      clock.clearTimeout(job.timer);
      job.wake = null;
      if (job.verify) {
        // The writer owns the write timeout. A failed write consumes the same
        // retry budget as a failed connection, never a second reconnect loop.
        const written = await job.verify(result.connection);
        if (!current()) return;
        if (!written || result.connection.getState().status !== "connected" || result.device.gatt?.connected === false) {
          fail(new BluetoothError("write", undefined, true));
          return;
        }
      }
      jobs.delete(id);
      adopt(result.device, result.connection);
      emit();
    }).catch(error => {
      if (job.wake === checkTimeout && clock.now() >= deadline) checkTimeout();
      else fail(error);
    });
    emit();
  }

  return {
    suspend() {
      suspended = true;
      for (const job of jobs.values()) clock.clearTimeout(job.timer);
    },
    resume() {
      suspended = false;
      for (const job of jobs.values()) {
        clock.clearTimeout(job.timer);
        job.wake?.();
      }
    },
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
