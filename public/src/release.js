// 發布前更新版本號、日期及兩種語言的公告，再執行 node scripts/cache-assets.mjs。
export default {
  version: "1.0.0",
  date: "2026-12-29",
  notes: {
    "zh-Hant": `
      <h3>掃描配色碼，建立快選區</h3>
      <p>在首頁點選<strong>掃描 KING BLADE QR Code</strong>，用相機掃描 X10 V 配色碼，或從相簿選取截圖。預覽配色後，點「新增快選區」，選擇手燈並儲存。</p>
      <p>完成離線快取後，沒有網路也能匯入。圖片只在裝置上處理。</p>
      <h3>更多手燈與配色選擇</h3>
      <ul>
        <li>新增 <strong>KING BLADE X10 V</strong> 支援，可依藍牙名稱前綴自動辨識 KBX5 與 NMIXX。</li>
        <li>點選<strong>從範本建立</strong>，直接套用 QWER 或 NMIXX 的成員配色。</li>
        <li>在快選區底部點<strong>下一色</strong>，依序切換顏色與亮度，最後一色之後回到第一色。</li>
      </ul>`,
    en: `
      <h3>Create a group from a palette QR code</h3>
      <p>On Home, tap <strong>Scan KING BLADE QR code</strong>. Scan an X10 V palette with your camera or choose a screenshot. Review the colors, tap “New group”, select your light sticks and save.</p>
      <p>Once the offline cache is ready, you can import palettes without internet access. Images stay on your device.</p>
      <h3>More light sticks and color options</h3>
      <ul>
        <li><strong>KING BLADE X10 V</strong> is now supported. The app can distinguish KBX5 from NMIXX by Bluetooth name prefix.</li>
        <li>Tap <strong>Create from template</strong> to start with QWER or NMIXX member colors.</li>
        <li>Tap <strong>Next color</strong> at the bottom of a group to cycle through preset colors and brightness levels. After the last preset, the first one comes up again.</li>
      </ul>`
  }
};
