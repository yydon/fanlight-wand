# 通用手燈控制器程式結構

依據 [需求文件](req.md) 規劃。以下為建議的開發結構，檔案依實作進度建立。採單頁 PWA、原生 ES Modules、HTML 與 CSS，靜態部署，執行時不需要框架、打包器或後端。

## 目錄與職責

```text
fanlight-wand/
├── public/                     唯一部署目錄
│   ├── index.html              頁面骨架、對話框、模組入口
│   ├── manifest.webmanifest    安裝資訊
│   ├── sw.js                   離線快取、版本切換
│   ├── icons/
│   ├── styles/
│   │   ├── base.css            色彩、深色模式、字型、共用元件
│   │   └── screens.css         手機網格、固定熄燈鍵、響應式版面
│   └── src/
│       ├── main.js             組裝依賴、啟動、前景事件及更新提示
│       ├── i18n/              語言選擇、共用字典及文字參數
│       ├── app/
│       │   ├── navigation.js   畫面切換、返回鍵、未儲存確認
│       │   ├── settings.js     草稿、驗證、儲存、成員差異
│       │   ├── devices.js      新增、忘記、辨識型號、手動替換
│       │   └── session.js      進出快選區、連線協調、同步最新指令
│       ├── ui/
│       │   ├── home.js         首頁、快選區排序、手燈管理
│       │   ├── control.js      快選按鈕、已連線數、全部熄燈
│       │   ├── zone-editor.js  新增快選區、名稱與成員編輯
│       │   ├── preset-editor.js 色盤、HEX、亮度與按鈕排序
│       │   └── device-list.js  共用手燈清單、狀態、倒數與操作
│       ├── domain/
│       │   ├── rules.js        名稱、唯一性、成員與刪除限制
│       │   └── color.js        HEX 正規化、亮度換算與 RGB
│       ├── storage/
│       │   └── repository.js   localStorage 讀寫、格式版本與遷移
│       ├── lighting/
│       │   ├── controller.js   選色、熄燈、閃爍、預覽與還原
│       │   └── writer.js       每支手燈獨立排程、合併待送指令
│       └── bluetooth/
│           ├── adapter.js      Transport，封裝 Web Bluetooth 與 GATT
│           ├── connection.js   每支裝置的連線生命週期及復原
│           ├── detector.js     比對裝置資訊、回傳候選與不相符原因
│           ├── registry.js     註冊型號、協定，彙整搜尋條件
│           ├── profiles/
│           │   ├── qwer.js     QWER 搜尋條件、UUID 與寫入策略
│           │   └── nmixx.js    NMIXX 搜尋條件、UUID 與寫入策略
│           └── protocols/
│               ├── rgb8.js     可共用的 8 位元組 RGB 格式
│               └── nmixx.js    NMIXX 封包處理
├── tests/
│   ├── unit/                   純函式、資料驗證及狀態轉換
│   ├── integration/            跨模組操作情境
│   ├── fakes/                  模擬藍牙、時鐘與儲存失敗
│   └── manual/                 實機驗收紀錄
├── doc/                        需求及設計文件
└── ref/                        技術參考與 HAR，排除於部署和快取
```

## 操作與資料流

```mermaid
flowchart TD
    UI[畫面] -->|編輯與儲存| Settings[設定管理]
    Settings -->|驗證通過後寫入| Repo[本機設定]
    Settings -->|儲存成功後通知成員變更| Session[快選區工作階段]
    UI -->|進入、離開、選色、熄燈| Session
    UI -->|新增或替換| Devices[手燈管理]
    Devices --> Settings
    Devices --> Detector[型號辨識]
    Detector --> Registry[Profile 與 Protocol 註冊表]
    Devices --> Conn
    Conn --> Detector
    Session --> Lights[燈光控制]
    Session --> Conn[每支手燈的連線管理]
    Lights --> Writer[每支手燈的寫入排程]
    Conn -->|提供已驗證的型號和通道| Writer
    Writer -->|編碼| Protocol[Protocol]
    Writer -->|寫入封包| Adapter[Transport]
    Conn -->|連線與探索| Adapter
    Writer -.->|寫入結果| Conn
    Conn -.->|狀態變化| Session
    Session -.->|畫面資料| UI
```

畫面只呼叫應用層操作並呈現狀態。由 main.js 注入藍牙介面、儲存介面與時鐘。狀態透過訂閱回報，連線模組不直接操作 DOM。

## 多型號支援

首版只註冊 QWER、NMIXX。實體手燈以 deviceId 區分，型號與版本以 profileId 區分，封包實作以 protocolId 區分。多個型號可以共用協定，同一品牌的不同版本也可使用不同協定。

| 層次 | 負責內容 | 擴充方式 |
| --- | --- | --- |
| Profile 型號設定 | 穩定 ID、顯示名稱、名稱前綴、服務與特徵值 UUID、協定 ID、寫入參數與能力 | 新版本以獨立 ID 註冊。經驗證通訊行為一致時沿用既有協定 |
| Protocol 通訊協定 | 把燈光指令轉為封包，處理型號特有的初始化及資源清理 | 僅在既有實作無法表達新行為時增加模組 |
| Transport 藍牙傳輸 | 裝置選取、授權查詢、連線、探索、讀寫、斷線事件及錯誤分類 | 由 adapter.js 封裝瀏覽器差異，供測試替換成模擬裝置 |

### 型號設定範例

以下為 QWER 的設計範例。80 毫秒沿用參考網站的更新週期作為初始值，實際最小間隔仍待實測。

```json
{
  "id": "qwer",
  "name": "QWER",
  "discovery": { "namePrefixes": ["BLS-QWER"], "matchService": true },
  "service": "8ec91001-f315-4f60-9fb8-838830daea50",
  "characteristic": "8ec91002-f315-4f60-9fb8-838830daea50",
  "protocolId": "rgb8",
  "write": { "mode": "auto", "minIntervalMs": 80, "deduplicate": false, "repeatIntervalMs": null },
  "capabilities": { "color": true, "battery": false, "hardwareEffects": false }
}
```

- registry 啟動時拒絕重複 ID、未註冊的協定及無效的寫入參數。合併各型號的搜尋條件與需授權的服務，讓共用 UUID 的型號都能參與辨識。
- detector 先檢查已記憶的 profileId 是否仍有效，再比對服務、可寫特徵值與裝置名稱。名稱用於候選排序，不能以註冊順序決定型號。無服務、無可寫特徵值及多候選分別處理。需要使用者確認時暫停自動重試與正常寫入，僅允許使用者主動測試所選候選。
- 修正型號前取消舊寫入與延遲操作，測試期間使用獨立的暫時設定。取消則還原原設定，儲存成功才切換正式協定。型號修正沿用 deviceId，與替換實體手燈的單區操作分開。

### 協定介面與寫入排程

1. 每次連線建立獨立協定實例。可選的 initialize() 成功後才允許一般指令。斷線、替換或修正型號時呼叫可選的 dispose()，清除舊通道和計時器。
2. 必要的 encodeColor(rgb) 非同步回傳 Uint8Array。熄燈優先使用可選的 encodeOff()，否則編碼黑色。亮度由 domain/color.js 統一換算一次。可選的 readBattery() 預留給後續版本。協定只透過注入的通道存取裝置。
3. writer 依每支手燈的 minIntervalMs 延後寫入。等待及編碼期間可更新待送指令，到期時送出最新有效值。mode 可選 auto、withResponse 或 withoutResponse，須符合特徵值能力。可用 writeTimeoutMs 覆寫預設逾時，逾時結果只計一次，舊寫入未結束前不可在同一通道並行送出。
4. 去重僅比對同一連線最後成功寫入的值。定期重送預設停用，明確啟用時需遵守最小間隔。首次同步、重連復原及必要重送不得被去重略過。斷線後清空去重紀錄。錯誤與重試統一交由 connection 處理。

## 三種資料的生命週期

### 已儲存設定

使用單一 localStorage 鍵 `fanlight-wand.settings`。範例中的識別碼僅供示意。

```json
{
  "schemaVersion": 1,
  "devices": [
    { "deviceId": "ble-A", "profileId": "qwer", "bluetoothName": "BLS-QWER", "name": "左手" }
  ],
  "zones": [
    {
      "id": "zone-1",
      "name": "演唱會",
      "deviceIds": ["ble-A"],
      "presets": [
        { "id": "preset-1", "name": "粉紅", "hex": "#FF80C0", "brightness": 50 }
      ]
    }
  ]
}
```

- profileId 引用內建型號。bluetoothName 可為空，僅供辨識提示。UUID、協定與寫入參數由程式提供，不複製到設定。若版本更新後找不到型號，保留原記錄並提示重新確認，不自動改用其他協定。
- deviceId 使用瀏覽器提供的 device.id。名稱只存在全域手燈清單。快選區透過 ID 引用手燈，按鈕歸各區所有。陣列順序即顯示順序，排序與改名不改 ID。
- 儲存前驗證整份候選設定，包含名稱、引用是否存在、成員不重複且至少一支。替換新手燈時一次寫入裝置及該區關聯。寫入成功後才發布新設定並調整連線。讀取異常或遇到未知版本時保留原資料。

### 編輯草稿

新增區的內層編輯只更新上層草稿。既有區的管理畫面分別建立草稿，提交時將該畫面的變更合併至最新設定。寫入失敗保留草稿。返回、取消或接受更新時共用放棄變更確認。取消預覽只還原仍由此次預覽控制的手燈。

### 執行中狀態

- session 保存本次進入的識別碼、區內成員、已提示的手燈、選取按鈕 ID 及獨立的顏色與亮度快照。區分尚未操作、已選色及明確熄燈。零連線時仍更新快照，刪除按鈕只清除選取標記。
- 以 deviceId 為鍵共用每支手燈的連線實例與寫入排程。記錄連線狀態、特徵值、重試期限、最後成功寫入值與暫時效果。這些資料不寫入 localStorage。
- 首頁進入快選區時保留區內連線，釋放區外連線。編輯不結束工作階段。離開時先取消計時、待送指令和重試，再斷線，不額外送熄燈。過期的非同步結果不可更新新畫面或中斷新連線。

## 藍牙與燈光的關鍵規則

| 情境 | 負責模組與處理 |
| --- | --- |
| 授權 | adapter 先比對可取回的已授權裝置。無法取回時提供手動連線，僅由使用者操作開啟選擇器。選錯裝置時由 devices 確認替換範圍。 |
| 一般連線 | connection 每支只允許一次進行中的嘗試。每次 10 秒，暫時失敗後等 3 秒，最多重試 3 次。取得可寫特徵值才算就緒。永久性錯誤依需求提示並停止重試。 |
| 寫入復原 | writer 回報每筆實際寫入結果。connection 在連續失敗 3 次後切換復原模式，立即重建並回寫最新指令，最多再試 3 次。復原期間不另啟一般重連，須寫入成功才重設復原次數。 |
| 快速操作 | 每支最多一筆寫入中、一筆待送。非同步編碼完成後再次檢查指令序號，略過已過期指令。不同手燈互不等待。 |
| 提示與預覽 | controller 為每支手燈管理可取消的暫時效果。首次連線提示 2 次、辨識 3 次。新的選色或熄燈使舊計時器和還原動作失效。明確熄燈時略過首次提示。 |
| 回到前景 | 依實際連線與原重試期限續行，清理過期效果，不補播、不重置額度。頁面重新載入則從首頁開始。 |

## 介面語言

共用 src/i18n/index.js 的 t() 及 setupLanguage()。語言偏好使用獨立的 fanlight-wand.language 鍵，僅在主動切換時寫入。新增語系時複製 zh-Hant.js，保留訊息鍵與參數，於 locales 註冊並同步更新 A02 離線資源清單、快取版本及字典測試。動態名稱透過 textContent 或文字屬性呈現。

## 部署與更新

以 HTTPS 提供 public/，開發可用 localhost。採相對資源路徑。sw.js 依版本快取完整頁面、模組、樣式與圖示，快取完整後才提供離線版本。新版本等待確認，處理完草稿後再切換及重新載入。清理舊快取時保留本機設定。藍牙操作留在前景頁面。

## 實作順序與驗收

先在兩種目標瀏覽器做最小實機驗證，記錄手動選取、已授權裝置取回、跨次開啟的 ID、兩種型號寫入及離線重開結果。無法自動取回時驗證手動流程，其餘不符合需求的能力列為待解決項目。

| 順序 | 可驗證成果 | 對應需求驗收 |
| --- | --- | --- |
| 1 | 設定、規則及草稿。用模擬儲存測試失敗回復 | T02–T04、T10、T17、T24、T26 |
| 2 | 首頁手燈管理與兩種型號連線。模擬授權及錯誤，實機確認封包效果 | T01、T15、T18、T23、T28–T30 |
| 3 | 快選區控制、重連及寫入排程。用可控制的時鐘測試取消、逾時與重試 | T05–T08、T13、T16、T19、T21–T22、T31 |
| 4 | 完成按鈕管理、即時預覽、手機布局及深色模式 | T09、T20、T27 |
| 5 | 離線快取、更新及前景恢復 | T11–T12、T14、T25 |

先用模擬型號執行 T28 至 T31，再在 Android Chrome 與 iPhone Bluefy 分別跑完 [T01 至 T27](req.md#驗收情境) 及具備對應硬體的擴充情境，記錄瀏覽器版本、手燈型號、操作結果與差異。模擬測試用於重現時序，實體顏色、斷線及平台支援仍需實測。
