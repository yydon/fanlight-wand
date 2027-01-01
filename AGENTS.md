# 專案協作指引

本文件適用於整個儲存庫。與使用者溝通預設使用正體中文。

## 專案概況

Fanlight Wand 是以 Web Bluetooth 控制手燈的靜態 PWA。使用原生 HTML、CSS 與 JavaScript ES Modules，沒有 npm 建置流程或後端。唯一部署目錄為 `public/`。

- `README.md`：操作、開發、測試與部署指令。
- `doc/req.md`、`doc/architecture.md`、`doc/tasks.md`：需求、架構與任務背景；部分內容為規劃，修改前須核對實作。
- `public/src/main.js`：啟動、依賴組裝及畫面協調。
- `public/src/app/`：工作階段、設定草稿、導覽、裝置管理及更新流程。
- `public/src/ui/`、`public/styles/`：畫面與樣式。
- `public/src/bluetooth/`：傳輸、型號辨識、連線與重連；`profiles/` 定義型號，`protocols/` 處理封包。
- `public/src/lighting/`：選色、預覽、閃爍與每支手燈的寫入排程。
- `public/src/domain/`、`public/src/storage/`：領域規則及本機資料保存。
- `public/connection-test/`：獨立連線測試頁，有自己的 Service Worker。
- `tests/unit/`、`tests/integration/`、`tests/fakes/`、`tests/browser/`、`tests/manual/`：自動測試、模擬工具與實機驗證。

## 修改原則

- 沿用原生 ES Modules 與現有分層，避免為局部修改引入框架或建置依賴。
- UI 呼叫應用層操作；藍牙傳輸與連線邏輯不直接操作 DOM。
- 優先共用 registry、detector 與 profile 定義，避免不同頁面的型號判斷不一致。
- 辨識型號時不以試送控制封包探測。無法唯一辨識時，不初始化裝置或送色。
- Service UUID、Characteristic UUID 與瀏覽器的 `device.id` 是不同資料，不可混稱；瀏覽器未授權讀取的項目應明確顯示無法取得。
- 保留非同步操作的取消與過期結果檢查，避免離頁或中斷後的結果覆寫新狀態。
- 維持各支手燈獨立的連線、重試與寫入排程。
- 使用者輸入、裝置名稱與診斷資訊以 `textContent` 等安全方式呈現。
- 新增或修改介面文字時，同步更新 `public/src/i18n/zh-Hant.js` 與 `en.js`，沿用 `t()` 與既有語言切換機制。
- 修改行為時更新對應說明與有意義的測試；避免順帶重構無關檔案。

## 離線快取與版本

主程式 `public/sw.js` 開頭的版本 hash 與資源完整性清單由腳本產生，不手動修改。修改主程式資源或 Service Worker 邏輯後，執行：

```sh
node scripts/cache-assets.mjs
node scripts/cache-assets.mjs --check
```

- 將重新產生的 `public/sw.js` 與相關原始碼一起提交。
- 遇到產生區段的合併衝突，先解決原始碼與 worker 邏輯，再重新產生清單。
- `public/src/release.js` 管理公開版本號、日期及雙語公告。一般修改不自行提升發版版本號。
- 頁尾 hash 應取目前使用版本的 `current`，不能顯示尚未套用的新版本 hash。
- 維持「稍後更新」與明確套用更新的流程，避免背景檢查中斷控制或草稿。
- `public/connection-test/sw.js` 使用獨立的手動資源清單與快取版本。測試頁或其相依模組變動時，檢查清單完整性並更新其快取版本；主程式的產生腳本不會代為處理。

## 驗證

Node.js 測試需要 22.7 以上版本。依變更範圍先跑相關測試；跨模組修改可執行完整 Node.js 測試：

```sh
node --test tests/unit/*.test.mjs tests/integration/*.test.mjs
node --check public/src/main.js
node scripts/cache-assets.mjs --check
git diff --check
```

HTTP 資源與目錄邊界驗證使用 Python 標準函式庫：

```sh
python3 -B -m unittest discover -s tests/integration -v
```

- 瀏覽器測試使用獨立安裝的 Playwright；安裝與執行方式見 README，不假定專案內有 `node_modules`。
- `tests/browser/f02.cjs` 涵蓋真實 Service Worker、離線與版本切換；更新相關功能時應檢查其斷言。
- 使用 `tests/fakes/` 模擬裝置、時鐘與儲存失敗；不要把模擬通過當成實體手燈驗證。
- 未執行的瀏覽器或實機驗證，完成時如實註明。不要宣稱未執行的檢查已通過。
- 純文件修改不必重新產生快取或執行整套程式測試。

## 本機執行與部署

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

透過 localhost 或 HTTPS 開啟，不能直接以檔案網址載入 ES Modules。依環境使用可用的 Python 命令；Windows 不保證有 `python` 別名。

`scripts/deploy.sh` 會讀取未納入版本控制的 `scripts/deployment.env`，重新產生快取後清空 `TARGET` 並複製 `public/`。只有任務包含部署時才執行，執行前確認目標路徑。不要將部署設定、憑證或參考資料加入公開目錄。

## Git 與完成回報

- 修改前檢查 `git status`，保留使用者既有變更。
- 使用者要求 commit 時，只提交本次任務相關檔案；沿用簡短的 `feat:`、`fix:`、`ui:`、`docs:` 或 `chore:` 訊息風格。
- Commit 與 push 是不同操作；未要求推送時不自行 push。
- 完成回報說明變更、實際驗證結果，以及尚未驗證的部分；提交後附上 commit 短 hash。
