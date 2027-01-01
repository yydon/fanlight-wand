// 發布前更新版本號、日期及兩種語言的公告，再執行 node scripts/cache-assets.mjs。
export default {
  version: "1.1.1",
  date: "2027-01-01",
  notes: {
    "zh-Hant": `
      <h3>快選區操作調整</h3>
      <ul>
        <li>「修改快速按鈕」改為「快速按鈕」標題旁的<strong>扳手圖示</strong>。點一下即可編輯配色或調整順序。</li>
        <li>移除「回到快速按鈕」按鈕。查看手燈狀態後，向上捲動即可繼續選色。</li>
      </ul>`,
    en: `
      <h3>Changes to group controls</h3>
      <ul>
        <li>“Edit presets” is now a <strong>wrench icon</strong> next to “Color presets”. Tap it to edit colors or reorder presets.</li>
        <li>We removed the “Back to presets” button. After checking your light sticks’ connection status, scroll up to choose a color.</li>
      </ul>`
  }
};
