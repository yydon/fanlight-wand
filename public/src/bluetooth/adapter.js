import { t } from "../i18n/index.js";

const messages = {
  unsupported: "bleUnsupported", bluetoothOff: "bleOff", permission: "blePermission",
  lookupUnavailable: "bleLookupUnavailable", notAuthorized: "bleNotAuthorized",
  unsupportedDevice: "bleUnsupportedDevice", uncontrollable: "bleUncontrollable",
  unreadable: "bleUnreadable", connection: "bleConnection", read: "bleRead",
  write: "bleWrite", operation: "bleOperation"
};

export class BluetoothError extends Error {
  constructor(code, cause, retryable = false) {
    super(t(messages[code]), { cause });
    this.name = "BluetoothError";
    this.code = code;
    this.retryable = retryable;
  }
}

function classify(cause, operation) {
  if (cause instanceof BluetoothError) return cause;
  if (["SecurityError", "NotAllowedError"].includes(cause?.name)) {
    return new BluetoothError("permission", cause);
  }
  // Chromium uses a message, not a unique DOMException name, for adapter power.
  // Never treat every NetworkError/NotFoundError as power off.
  if (/Bluetooth adapter (?:not available|is (?:not available|powered off))\b/i.test(cause?.message ?? "")) {
    return new BluetoothError("bluetoothOff", cause);
  }
  if (cause?.name === "NotFoundError" && operation === "service") {
    return new BluetoothError("unsupportedDevice", cause);
  }
  if (cause?.name === "NotFoundError" && operation === "characteristic") {
    return new BluetoothError("uncontrollable", cause);
  }
  const code = ["connection", "read", "write"].includes(operation) ? operation : "operation";
  return new BluetoothError(code, cause,
    ["NetworkError", "UnknownError", "OperationError"].includes(cause?.name));
}

// Validate capabilities without probe writes. Explicit modes never fall back to
// another mode or the ambiguous legacy API.
export function writeMethod(characteristic, mode = "auto") {
  if (!["auto", "withResponse", "withoutResponse"].includes(mode)) {
    throw new TypeError("Unknown Bluetooth write mode: " + mode);
  }
  const properties = characteristic.properties ?? {};
  if (mode !== "withoutResponse" && properties.write &&
      typeof characteristic.writeValueWithResponse === "function") return "writeValueWithResponse";
  if (mode !== "withResponse" && properties.writeWithoutResponse &&
      typeof characteristic.writeValueWithoutResponse === "function") return "writeValueWithoutResponse";
  if (mode === "auto" && (properties.write || properties.writeWithoutResponse) &&
      typeof characteristic.writeValue === "function") return "writeValue";
  throw new BluetoothError("uncontrollable");
}

// Transport only: no registry, storage, automatic chooser, retries or scheduling.
export function createBluetoothAdapter({ bluetooth = globalThis.navigator?.bluetooth,
  secureContext = globalThis.isSecureContext === true } = {}) {
  const supported = secureContext && typeof bluetooth?.requestDevice === "function";
  const canQueryDevices = supported && typeof bluetooth.getDevices === "function";

  function requireSupport() {
    if (!supported) throw new BluetoothError("unsupported");
  }

  async function call(operation, action) {
    requireSupport();
    try { return await action(); }
    catch (cause) { throw classify(cause, operation); }
  }

  const adapter = {
    supported,
    canQueryDevices,
    // null means unknown; true does not prove that the radio is on.
    getAvailability() {
      return call("operation", () => typeof bluetooth.getAvailability === "function"
        ? bluetooth.getAvailability() : null);
    },
    async requestDevice(options) {
      requireSupport();
      try {
        // Invoke immediately in the click handler's user-activation context.
        return await bluetooth.requestDevice(options);
      } catch (cause) {
        const error = classify(cause, "selection");
        if (cause?.name === "NotFoundError" && error.code !== "bluetoothOff") return null;
        throw error;
      }
    },
    getDevices() {
      return call("lookup", () => {
        if (!canQueryDevices) throw new BluetoothError("lookupUnavailable");
        return bluetooth.getDevices();
      });
    },
    async restore(deviceId) {
      const devices = await adapter.getDevices();
      const device = devices.find(candidate => candidate.id === deviceId);
      if (!device) throw new BluetoothError("notAuthorized");
      return device;
    },
    connect(device) {
      return call("connection", () => {
        if (!device.gatt) throw new BluetoothError("unsupportedDevice");
        return device.gatt.connect();
      });
    },
    getPrimaryService(server, uuid) {
      return call("service", () => server.getPrimaryService(uuid));
    },
    getCharacteristic(service, uuid) {
      return call("characteristic", () => service.getCharacteristic(uuid));
    },
    // Caller owns the connection and cleanup, so a detector can inspect multiple
    // authorized service/characteristic pairs before deciding on a profile.
    async discover(server, { service, characteristic, write = {} }) {
      const primary = await adapter.getPrimaryService(server, service);
      const channel = await adapter.getCharacteristic(primary, characteristic);
      writeMethod(channel, write.mode);
      return channel;
    },
    read(characteristic) {
      return call("read", () => {
        if (!characteristic.properties?.read || typeof characteristic.readValue !== "function") {
          throw new BluetoothError("unreadable");
        }
        return characteristic.readValue();
      });
    },
    write(characteristic, data, mode = "auto") {
      return call("write", () => characteristic[writeMethod(characteristic, mode)](data));
    },
    onDisconnected(device, listener) {
      const handler = event => listener(device, event);
      device.addEventListener("gattserverdisconnected", handler);
      return () => device.removeEventListener("gattserverdisconnected", handler);
    },
    disconnect(device) {
      device.gatt?.disconnect();
    }
  };
  return adapter;
}
