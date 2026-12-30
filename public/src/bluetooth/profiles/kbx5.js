const uuid = "00000000-0000-1000-8000-00805f9b34fb";

export default {
  id: "kbx5",
  name: "KING BLADE X10 V",
  discovery: { namePrefixes: ["KBX5"], matchService: true },
  service: uuid,
  characteristic: uuid,
  protocolId: "kbx5",
  write: { mode: "auto", minIntervalMs: 80, deduplicate: false, repeatIntervalMs: null },
  capabilities: { color: true, battery: false, hardwareEffects: false }
};
