const networkError = () => new DOMException("Disconnected", "NetworkError");

// One service and one control characteristic per device, as in the A02 probe.
export class FakeDevice extends EventTarget {
  #generation = 0;
  #clock;
  writes = [];
  attempts = [];
  connectErrors = [];
  writeErrors = [];

  constructor(clock, { id, name, service, characteristic, connectMs = 0, writeMs = 0,
                       properties = { write: true, writeWithoutResponse: false } }) {
    super();
    this.#clock = clock;
    Object.assign(this, { id, name, service, characteristic, connectMs, writeMs, properties });
    this.gatt = {
      connected: false,
      connect: () => this.#connect(),
      disconnect: () => this.disconnect(),
      getPrimaryService: async uuid => {
        const generation = this.#generation;
        this.#check(generation);
        if (uuid !== this.service) throw new DOMException("Unknown service", "NotFoundError");
        return { getCharacteristic: async id => {
          this.#check(generation);
          if (id !== this.characteristic) throw new DOMException("Unknown characteristic", "NotFoundError");
          return {
            properties: this.properties,
            writeValueWithResponse: data => this.#write(generation, "write", data),
            writeValueWithoutResponse: data => this.#write(generation, "writeWithoutResponse", data)
          };
        } };
      }
    };
  }

  async #connect() {
    if (this.gatt.connected) return this.gatt;
    const generation = ++this.#generation;
    this.attempts.push(this.#clock.now());
    const error = this.connectErrors.shift();
    if (this.connectMs) await this.#clock.sleep(this.connectMs);
    if (generation !== this.#generation) throw networkError();
    if (error) throw error;
    this.gatt.connected = true;
    return this.gatt;
  }

  disconnect() {
    this.#generation++;
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    this.dispatchEvent(new Event("gattserverdisconnected"));
  }

  #check(generation) {
    if (!this.gatt.connected || generation !== this.#generation) throw networkError();
  }

  async #write(generation, mode, data) {
    this.#check(generation);
    if (!this.properties[mode]) throw new DOMException("Unsupported mode", "NotSupportedError");
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    const entry = { at: this.#clock.now(), mode, bytes: bytes.slice(), status: "pending" };
    this.writes.push(entry);
    const error = this.writeErrors.shift();
    try {
      if (this.writeMs) await this.#clock.sleep(this.writeMs);
      this.#check(generation);
      if (error) throw error;
      entry.status = "ok";
    } catch (cause) {
      entry.status = "failed";
      throw cause;
    } finally {
      entry.finishedAt = this.#clock.now();
    }
  }
}

export class FakeBluetooth {
  #authorized = new Map();
  choices = [];
  requests = [];

  async requestDevice(options) {
    this.requests.push(options);
    const device = this.choices.shift();
    if (!device) throw new DOMException("Selection cancelled", "NotFoundError");
    this.#authorized.set(device.id, device);
    return device;
  }

  async getDevices() { return [...this.#authorized.values()]; }
  revoke(id) { this.#authorized.delete(id); }
}
