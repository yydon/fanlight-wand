function showCheck(id, passed, label) {
  const result = document.getElementById(id);
  result.dataset.ok = String(passed);
  result.textContent = label;
}

const secure = window.isSecureContext;
const hasBluetooth = typeof navigator.bluetooth?.requestDevice === "function";

showCheck("secure", secure, secure ? "已啟用" : "未啟用");
showCheck("bluetooth", hasBluetooth, hasBluetooth ? "可用" : "未偵測到");

const statusElement = document.getElementById("status");
if (!secure) {
  statusElement.textContent = "請以 HTTPS 或本機 localhost 開啟此頁。";
} else if (!hasBluetooth) {
  statusElement.textContent = "請檢查瀏覽器設定，或使用 Android Chrome 或 iPhone Bluefy 開啟。";
} else {
  statusElement.textContent = "已偵測到藍牙介面，尚未測試手燈連線。";
}
