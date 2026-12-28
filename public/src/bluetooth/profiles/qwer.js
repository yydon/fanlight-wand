export default {
  id: "qwer",
  name: "QWER",
  discovery: { namePrefixes: ["BLS-QWER"], matchService: true },
  service: "8ec91001-f315-4f60-9fb8-838830daea50",
  characteristic: "8ec91002-f315-4f60-9fb8-838830daea50",
  protocolId: "rgb8",
  write: { mode: "auto", minIntervalMs: 80, deduplicate: false, repeatIntervalMs: null },
  capabilities: { color: true, battery: false, hardwareEffects: false }
};
