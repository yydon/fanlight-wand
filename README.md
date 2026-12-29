# Fanlight Wand 通用手燈控制器

使用原生 HTML、CSS 與 JavaScript ES Modules。A01 首頁顯示安全環境與 Web Bluetooth 介面偵測結果，不會掃描裝置或要求授權。首頁另提供獨立的 A02 實機測試頁。

## 介面語言

首頁與連線測試頁右上方可切換正體中文及 English。首次開啟預設正體中文，選擇後會立即套用並記住偏好。切換時保留草稿及自訂名稱，無須重新連線。

## 手燈管理

1. 開啟手燈配對模式，從首頁點「新增手燈」並選取裝置。若型號唯一，確認名稱後按「儲存」。留空會自動編號。相同裝置再次加入時會沿用已儲存的記錄。
2. 若有多個候選或需要「修正型號」，選擇型號與測試顏色，按「送出測試色」。目視確認正確後勾選確認，再按「儲存」。改變型號、測試色或中途斷線後需要重新測試。
3. 修改名稱或修正型號會套用到所有快選區。點「忘記手燈」、勾選確認並儲存後，所有快選區會自動移除這支手燈，保留區名與預設色。進入沒有手燈的快選區時，依提示新增或選擇手燈。只想結束連線時請使用「中斷連線」。
4. A02 頁面另存每種型號的測試 ID。忘記正式記錄不會清除該測試 ID 或撤銷瀏覽器授權。

## 快選區管理

1. 先從首頁新增手燈。若已有 A02 測試紀錄，也可以確認紀錄後按「儲存」加入記憶清單。
2. 選擇「新增快選區」，填寫名稱、勾選至少一支手燈後儲存。點選快選區即可分別修改名稱和成員。
3. 點選「管理」可拖曳把手、用箭頭排序或刪除快選區，按「儲存」後套用。取消或返回會提示是否放棄未儲存的變更。

### 手動重連及替換

進入快選區後，點選原手燈旁的「手動連線」。選回同一支時直接連線。若選到另一支手燈，請核對畫面上的快選區名稱、原手燈及新手燈。已在區內的手燈不可重複加入。

- 已記憶的手燈沿用全域資料。新手燈依新增流程設定名稱，必要時先完成型號測色。
- 勾選只替換目前快選區並按「儲存」。原手燈仍保留在首頁，其他快選區不變。取消不會變更成員，儲存失敗可直接重試。
- 首頁的手動連線只接受原手燈。同步選色及自動重連仍待後續任務實作。

## 本機啟動

在專案根目錄使用 Python 3.10 以上版本執行，無需安裝套件。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

開啟 [localhost:8000](http://localhost:8000/)，確認兩項檢查皆已顯示結果。以 Ctrl+C 停止伺服器。請透過 HTTP 載入 ES Modules，避免直接雙擊 HTML。

## 手機 HTTPS 測試

- **GitHub Codespaces** 使用上述指令後，在「連接埠」面板轉送 8000，維持私人可見性。將轉送的 HTTPS 網址複製到手機，以有權限的帳號在目標瀏覽器登入。
- **區域網路** 使用 Python 3.14 以上版本，準備手機信任、涵蓋電腦區網 IP 的 TLS 憑證。以下例子將 IP 換成電腦實際位址，憑證及私鑰放在專案外。僅在受信任網路啟動測試服務。

```sh
python3 -m http.server 8443 --bind 192.168.1.20 --directory public \
  --tls-cert "$HOME/certs/lan.pem" --tls-key "$HOME/certs/lan-key.pem"
```

手機連上同一網路，開啟 `https://192.168.1.20:8443/`。若出現憑證警告，先修正主機名稱或信任設定。分別以 Android Chrome 和 iPhone Bluefy 確認「安全環境」已啟用，記錄 Web Bluetooth 是否可用。介面偵測無法證明藍牙已開啟或手燈能成功連線。

## A02 手燈連線測試

開啟 [本機測試頁](http://localhost:8000/a02/) 或以手機 HTTPS 網址進入首頁的「手燈連線測試」。選定對應型號後手動連線，測試藍光與熄燈。離線時請直接重開同一個 `/a02/` 網址。詳見 [測試步驟與紀錄表](tests/manual/A02.md)。

### Windows Chrome 授權取回設定

本次 Windows Chrome 159.0.8154.113（正式版本，64 位元）與 QWER 實測，在開啟下列設定並重新建立測試 ID 後，已成功取回授權裝置。若操作紀錄顯示「無查詢介面，請手動選取」，可依以下步驟進行實驗功能測試：

1. 在網址列開啟 `chrome://flags/#enable-experimental-web-platform-features`，將 **Experimental Web Platform features** 設為 **Enabled**。
2. 開啟 `chrome://flags/#enable-web-bluetooth-new-permissions-backend`，若此項存在，將它設為 **Enabled**。
3. 按 **Relaunch** 重啟 Chrome，以相同瀏覽器設定檔及完整網址開啟 A02，確認操作紀錄顯示「支援查詢授權裝置」。
4. 選擇 QWER 並「手動選取」同一支手燈。若出現「ID 不同，保留原紀錄」，先記錄比對結果，再中斷連線、點「清除此型號的測試 ID」，重新手動選取，確認出現「測試 ID 已保存」。舊基準 ID 不會被自動覆蓋，保留舊 ID 可能導致授權清單無法匹配。
5. 中斷連線後點「取回已授權手燈」；成功後，再關閉並重開同一網址測試取回。

實驗旗標的可用性可能隨 Chrome 版本改變；若找不到設定或仍無查詢介面，請使用「手動選取」重連。開啟旗標後的測試應另記一輪，與預設設定的結果分開。相關介面及旗標說明見 [Web Bluetooth 實作狀態](https://github.com/whatwg/bluetooth/blob/main/implementation-status.md)。

### Android Chrome 授權取回設定

若 Android Chrome 的 A02 操作紀錄顯示「無查詢介面，請手動選取」，可進行以下實驗功能設定：

1. 在手機 Chrome 網址列開啟 `chrome://flags/#enable-experimental-web-platform-features`，將 **Experimental Web Platform features** 設為 **Enabled**。
2. 開啟 `chrome://flags/#enable-web-bluetooth-new-permissions-backend`，若此項存在，將它設為 **Enabled**。
3. 按 **Relaunch** 重啟 Chrome，重新開啟手機可存取的 A02 HTTPS 網址，確認操作紀錄顯示「支援查詢授權裝置」。每輪使用相同瀏覽器設定檔、主機及連接埠。
4. 手動選取同一支手燈。若顯示「ID 不同，保留原紀錄」，先記錄結果，再中斷連線、清除此型號的測試 ID，重新手動選取並確認「測試 ID 已保存」。
5. 中斷連線後點「取回已授權手燈」，再關閉並重開相同網址確認取回與 ID 比對結果。離線重開與控制另依 [A02 測試步驟](tests/manual/A02.md) 驗證。

若該 Chrome 版本找不到上述旗標，或重啟後仍無查詢介面，請使用「手動選取」重連，並將授權取回記為受阻。開啟旗標後另記一輪測試，保留原設定下的結果。

使用者已確認 Android Chrome／QWER 的手動選取、藍光與熄燈、授權取回、重開 ID 相同、手動重連及離線重開與控制全部通過。該輪機型、Android／Chrome 版本、測試日期及實際旗標狀態仍待補，詳見 [實測紀錄](tests/manual/A02.md)。

## 測試

```sh
python3 -B -m unittest discover -s tests/integration -v
node --input-type=module --check < public/src/main.js
node --test tests/unit/*.test.mjs tests/integration/*.test.mjs
```

第一條指令使用 Python 標準函式庫，自動啟停本機臨時伺服器，驗證首頁、資源類型及網站目錄邊界。測試日誌中的 404 是預期結果。第二條指令使用 Node.js 檢查入口語法。第三條使用 Node.js 22.7 以上版本執行單元與整合測試。詳見 [A03 模擬工具與使用範例](tests/fakes/README.md)。

### B04、C04 與 C05 瀏覽器驗證（選用）

使用獨立的 Playwright 安裝與 Chromium 檢查手機版操作。測試透過路由載入 public/ 檔案，使用隔離的測試資料，不連接真實手燈。

```sh
npm install --prefix /tmp/wand-b04 playwright
/tmp/wand-b04/node_modules/.bin/playwright install chromium
NODE_PATH=/tmp/wand-b04/node_modules node tests/browser/b04.cjs
NODE_PATH=/tmp/wand-b04/node_modules node tests/browser/c04.cjs
```

若已有 Chromium，可設定環境變數 `CHROMIUM_PATH` 指定執行檔。

## 目錄

只部署 `public/`，不要在網站根目錄建立符號連結。測試放在 `tests/`，需求和設計放在 `doc/`，參考資料放在 `ref/`。

[需求](doc/req.md) · [架構](doc/architecture.md) · [任務清單](doc/tasks.md)
