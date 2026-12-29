// 發布前更新版本號、日期及兩種語言的公告，再執行 node scripts/cache-assets.mjs。
export default {
  version: "1.0.0",
  date: "2026-12-29",
  notes: {
    "zh-Hant": `
      <h3>新增使用說明</h3>
      <ul>
        <li>在首頁點選<strong>使用說明</strong>，學習連接手燈、建立快選區與設定快速按鈕。</li>
        <li>完成離線快取後，沒有網路也能查看操作步驟與常見問題。</li>
      </ul>`,
    en: `
      <h3>New user guide</h3>
      <ul>
        <li>Open the <strong>User guide</strong> on Home to learn how to connect a light stick, create groups and set up presets.</li>
        <li>Once the offline cache is ready, you can read the steps and common questions without internet access.</li>
      </ul>`
  }
};
