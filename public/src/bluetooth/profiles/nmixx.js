export default {
  id: "nmixx",
  name: "NMIXX",
  discovery: { namePrefixes: ["NMIXX"], matchService: true },
  service: "00000000-0000-1000-8000-00805f9b34fb",
  characteristic: "00000000-0000-1000-8000-00805f9b34fb",
  protocolId: "nmixx",
  // Initial scheduling value, not a measured hardware limit.
  write: { mode: "auto", minIntervalMs: 80, deduplicate: false, repeatIntervalMs: null },
  capabilities: { color: true, battery: false, hardwareEffects: false }
};
