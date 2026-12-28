# Fanlight Wand 通用手燈控制器

使用原生 HTML、CSS 與 JavaScript ES Modules。A01 首頁顯示安全環境與 Web Bluetooth 介面偵測結果，不會掃描裝置或要求授權。首頁另提供獨立的 A02 實機測試頁。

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

## 測試

```sh
python3 -B -m unittest discover -s tests/integration -v
node --input-type=module --check < public/src/main.js
node --test tests/unit/*.test.mjs tests/integration/*.test.mjs
```

第一條指令使用 Python 標準函式庫，自動啟停本機臨時伺服器，驗證首頁、資源類型及網站目錄邊界。測試日誌中的 404 是預期結果。第二條指令使用 Node.js 檢查入口語法。第三條使用 Node.js 22.7 以上版本執行單元與整合測試。詳見 [A03 模擬工具與使用範例](tests/fakes/README.md)。

## 目錄

只部署 `public/`，不要在網站根目錄建立符號連結。測試放在 `tests/`，需求和設計放在 `doc/`，參考資料放在 `ref/`。

[需求](doc/req.md) · [架構](doc/architecture.md) · [任務清單](doc/tasks.md)
