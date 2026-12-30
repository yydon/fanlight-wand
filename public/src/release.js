// 發布前更新版本號、日期及兩種語言的公告，再執行 node scripts/cache-assets.mjs。
export default {
  version: "1.1.0",
  date: "2026-12-31",
  notes: {
    "zh-Hant": `
      <h3>連線與更新體驗改善</h3>
      <ul>
        <li>返回首頁時保留手燈連線，可在首頁點<strong>全部中斷連線</strong>結束連線。</li>
        <li>修正首次安裝沿用殘留舊版紀錄，導致重複提示更新的問題。</li>
        <li>偵測到 <strong>AdGuard 注入腳本</strong>時，暫停本程式的自動更新檢查；手動點「檢查更新」會顯示排除本站過濾並重新載入的提示。</li>
        <li>縮減首頁底部留白，並在常見問題補上 AdGuard 更新排查說明。</li>
      </ul>`,
    en: `
      <h3>Connection and update improvements</h3>
      <ul>
        <li>Returning Home keeps your light sticks connected. Tap <strong>Disconnect all</strong> on Home to end the connections.</li>
        <li>Fixed repeated update prompts caused by obsolete version records during a fresh installation.</li>
        <li>When an <strong>AdGuard-injected script</strong> is detected, the app pauses automatic update checks. “Check for updates” explains how to exclude this site from filtering and reload.</li>
        <li>Reduced the empty space at the bottom of Home and added AdGuard update troubleshooting to the common questions.</li>
      </ul>`
  }
};
