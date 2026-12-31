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
│           ├── connection.js   每支裝置的連線生命週期
│           ├── reconnect.js    一般重連與寫入復原的計時及重試
│           ├── detector.js     比對裝置資訊、回傳候選與不相符原因
│           ├── registry.js     註冊型號、協定，彙整搜尋條件
│           ├── profiles/
│           │   ├── qwer.js     QWER 搜尋條件、UUID 與寫入策略
│           │   ├── nmixx.js    NMIXX 搜尋條件、UUID 與寫入策略
│           │   └── kbx5.js     KING BLADE X10 V 搜尋條件、UUID 與寫入策略
│           └── protocols/
│               ├── rgb8.js     可共用的 8 位元組 RGB 格式
│               ├── nmixx.js    NMIXX 封包處理
│               └── kbx5.js     KING BLADE X10 V 初始化與即時顏色封包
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

目前註冊 QWER、NMIXX、KING BLADE X10 V。實體手燈以 deviceId 區分，型號與版本以 profileId 區分，封包實作以 protocolId 區分。多個型號可以共用協定，同一品牌的不同版本也可使用不同協定。

| 層次 | 負責內容 | 擴充方式 |
| --- | --- | --- |
| Profile 型號設定 | 穩定 ID、顯示名稱、名稱前綴、服務與特徵值 UUID、協定 ID、寫入參數與能力 | 新版本以獨立 ID 註冊。經驗證通訊行為一致時沿用既有協定 |
| Protocol 通訊協定 | 把燈光指令轉為封包，處理型號特有的初始化及資源清理 | 僅在既有實作無法表達新行為時增加模組 |
| Transport 藍牙傳輸 | 裝置選取、授權查詢、連線、探索、讀寫、斷線事件及錯誤分類 | 由 adapter.js 封裝瀏覽器差異，供測試替換成模擬裝置 |

### C01 傳輸介面

`createBluetoothAdapter({ bluetooth, secureContext })` 位於 `public/src/bluetooth/adapter.js`，預設使用瀏覽器環境，也可注入 A03 模擬介面。模組不操作 DOM、不保存設定、不自動重試或開啟選擇器；後續由 C03、C04 串接連線與畫面，A02 保留獨立的實機測試流程。

| 介面 | 結果與責任 |
| --- | --- |
| `supported` / `canQueryDevices` | 安全環境與選取介面是否可用／能否查詢授權裝置 |
| `requestDevice(options)` | 直接傳入 registry 彙整的搜尋參數；須在使用者操作中呼叫，取消或未選取回傳 `null` |
| `getDevices()` / `restore(deviceId)` | 查詢授權清單／依完整 ID 取回；查詢不可用、ID 未命中分別拋出 `lookupUnavailable`、`notAuthorized`，不改用名稱匹配或自動選取 |
| `getAvailability()` | 回傳瀏覽器查詢結果，缺少介面時為 `null`；不能據此確定藍牙電源狀態 |
| `connect(device)` | 建立 GATT 連線並回傳 server；尚未表示控制通道已就緒 |
| `getPrimaryService(server, uuid)` / `getCharacteristic(service, uuid)` | 探索已授權的服務及特徵值，供 detector 比對多個候選 |
| `discover(server, { service, characteristic, write })` | 探索指定通道並驗證 `write.mode`，不試送封包；連線的釋放由呼叫端負責 |
| `read(characteristic)` / `write(characteristic, data, mode)` | 讀取 DataView／寫入 BufferSource；只執行一筆操作，排程由 writer 負責 |
| `onDisconnected(device, listener)` / `disconnect(device)` | 訂閱斷線（回傳取消訂閱函式，listener 接收 device、event）／中斷連線，不發送熄燈 |

寫入模式為 `auto`、`withResponse` 或 `withoutResponse`。`auto` 優先使用有回應寫入，再使用無回應寫入；兩者介面皆不可用時，才允許使用具寫入能力的舊 `writeValue()`。明確指定模式時不降級；寫入失敗也不改用另一模式重送。

`BluetoothError` 提供 `code`、中英文 `message`、原始 `cause` 及 `retryable`。缺少服務回報 `unsupportedDevice`（不支援的手燈），缺少特徵值或指定寫入能力回報 `uncontrollable`（無法控制）。權限拒絕、授權取回受阻與上述錯誤不定時重試。暫時性的 NetworkError、UnknownError、OperationError 標記為可重試，但重試次數及時限由 connection 管理。

瀏覽器沒有跨平台一致的「藍牙未開啟」錯誤碼。目前只將明確的 Bluetooth adapter unavailable／powered off 訊息分類為 `bluetoothOff`，提示「請開啟藍牙」；一般 NetworkError 保留為連線或讀寫錯誤。選取時無明確原因的 NotFoundError 視為未選取，不顯示錯誤。[getAvailability 的限制](https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/getAvailability)仍須在 A02 實機驗證中記錄。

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
- detector 先檢查已記憶的 profileId 是否仍有效，再比對服務、可寫特徵值與裝置名稱。名稱前綴可區分多個候選，不能以註冊順序決定型號。無服務、無可寫特徵值及多候選分別處理。需要使用者確認時暫停自動重試與正常寫入，僅允許使用者主動測試所選候選。
- 修正型號前取消舊寫入與延遲操作，測試期間使用獨立的暫時設定。取消則還原原設定，儲存成功才切換正式協定。型號修正沿用 deviceId，與替換實體手燈的單區操作分開。

### C02 註冊表與內建協定

`createRegistry({ profiles, protocols })` 預設註冊 QWER、NMIXX、KING BLADE X10 V。傳入陣列會取代對應預設清單，供擴充型號與模擬測試使用。Protocol 註冊項目為 `{ id, create(context) }`，每次呼叫 factory 必須回傳獨立實例。

| 介面 | 契約 |
| --- | --- |
| `getProfile(id)` | 回傳不可變的型號設定；未知 ID 回傳 `undefined`，不自動替換型號 |
| `listProfiles()` | 回傳包含所有型號的新陣列，共用名稱、UUID 或協定仍保留各自的型號 ID |
| `requestOptions()` | 合併並去重名稱前綴與服務搜尋條件，採 OR filters；所有型號服務均列入 optionalServices，包含僅依名稱搜尋者 |
| `createProtocol(profileId, context)` | 建立該型號的獨立協定實例，檢查 encodeColor 與可選方法；不自動初始化或發送封包。context 原樣傳入 factory，供注入通道或測試依賴 |

註冊時拒絕重複型號／協定 ID、未知協定、不完整 UUID、空搜尋條件及無效寫入設定，以 `RegistryError.code` 區分原因。型號 ID 使用小寫英數及分隔用的 `-`、`_`。寫入時間為整數毫秒，上限 2,147,483,647；minIntervalMs 可為零，repeatIntervalMs 為 null 或大於零且不小於最小間隔，writeTimeoutMs 若提供則須大於零。空註冊表可建立，但無法產生搜尋參數。

內建 rgb8 與 nmixx 的 encodeColor 接受 domain/color.js 產生的 `[r, g, b]` 或三位元組 Uint8Array，非同步回傳新的 Uint8Array；encodeOff 編碼黑色，不再次套用亮度。NMIXX 沿用 A02 的 Web Crypto AES-CBC 封包處理，每個實例延後匯入並保存自己的金鑰，僅輸出裝置所需的前 16 位元組。這兩種協定不持有通道，無須 initialize 或 dispose。

KING BLADE X10 V 的型號與協定 ID 都是 `kbx5`。裝置名稱前綴為 KBX5，與 NMIXX 共用服務及特徵值 UUID，首次新增可由唯一符合的名稱前綴辨識。每次啟用該協定時透過 initialize 送出 0x41 加九個零。連線測試頁選擇此型號時僅依名稱前綴搜尋，與主程式共用封包函式。控制器在套用亮度前呼叫協定選用的 limitRgb，按比例限制 RGB 總和為 255 以內。即時封包只有第 2～4 位元組指定 RGB，不送出記憶寫入指令。

三種型號初始設定皆為 auto、80 毫秒、停用去重與定期重送。80 毫秒是初始排程值，尚非三種硬體的已驗證最小間隔。封包測試涵蓋 A02 已有藍光與熄燈向量、RGB 欄位、亮度換算及傳輸整合；其他顏色的實體效果仍須實機驗證。連線測試頁保留 QWER 及 NMIXX 的獨立協定實作作為比對基準。

### C03 辨識與基本連線

`createDetector({ adapter, registry })` 回傳非同步 `detect({ device, server, rememberedProfileId })`。先驗證記憶型號的服務、特徵值與寫入模式；仍有效時直接沿用。首次辨識時優先採用唯一符合 GATT 的型號。若有多個候選，只有一個型號符合名稱前綴時才自動選用。名稱缺失、無符合或有多個符合的前綴時，保留所有 GATT 候選並要求確認。手動修正或記憶型號失效時一律要求確認。

辨識結果包含 `status`、`reason`、`selected`、`candidates` 與 `rejected`。原因為 remembered、unique、namePrefix、ambiguous、manualReview 或 staleProfile；rejected 記錄各型號不相符的原因。共用服務與特徵值只探索一次；權限或暫時性探索錯誤會向上回報，避免將未完成的候選清單誤判為唯一候選。探索不建立協定或試送封包。完全沒有候選時，區分不支援的手燈與無法控制。

`createConnection({ device, adapter, registry, rememberedProfileId, protocolContext })` 管理一支已選取或已取回的裝置。應用層須以 device.id 共用此實例，不對同一裝置建立多個擁有者。

| 介面 | 契約 |
| --- | --- |
| `connect()` | 建立 GATT、辨識與初始化；同一實例進行中的呼叫共用同一 Promise，已連線／待確認時回傳目前狀態 |
| `getState()` / `subscribe(listener)` | 讀取不可變快照／訂閱後續變化並取得取消訂閱函式；狀態為 disconnected、connecting、confirmation、connected 或 failed |
| `confirmProfile(profileId)` | 由應用層在使用者明確確認後呼叫；只能啟用目前有效候選。初始化完成前不提供一般控制通道，不寫入儲存設定 |
| `getSession()` | 僅 connected 狀態可取得 `{ deviceId, profile, protocol, channel }`；channel.read／write 綁定已驗證的特徵值與型號寫入模式 |
| `disconnect()` | 立即使通道失效、移除事件監聽並中斷 GATT，回傳等待協定 dispose 完成的 Promise，不發送熄燈指令 |

未確認型號前不建立或初始化協定。已確認型號的 initialize 成功後才發布 connected；初始化失敗時清理協定與連線。每次重連建立新協定實例，dispose 每個實例最多一次；初始化尚未結束時先使通道失效，待其結束再清理。取消與斷線使舊操作回報 `ConnectionError.code = cancelled`，應用層應安靜處理；遲到的連線成功立即中斷，舊通道完成結果不能更新新工作階段。

取消尚未完成的 connect 後，在該 Promise 結束前再次 connect 仍共用原操作，須待其結束再明確重連，避免同一裝置重疊連線。協定清理失敗會向呼叫端回報，但不阻止後續手動連線。此階段不加入重試計時器或連線逾時，後續由 D04 管理。C04 負責候選測色、確認畫面與儲存；rememberedProfileId 為建構時的設定快照，儲存型號變更後應釋放舊實例並以新設定建立擁有者。

### C04 手燈管理

- app/devices.js 以 deviceId 管理連線。新增與修正時先使用暫時連線，只有設定寫入成功才接管該連線。取消修正時，若原裝置先前已連線，依已儲存的型號重新連接，不沿用強制選型的測試設定。
- ui/device-list.js 顯示全域名稱、型號與連線狀態。候選測色須由使用者主動送出，變更型號、顏色或斷線都會使先前的目視確認失效。
- 忘記手燈時由 settings.forgetDevice 一次寫入手燈清單與所有快選區的成員變更。儲存失敗保留原記錄和連線，成功才清理連線。

### C05 手動重連與替換

在快選區呼叫 `reconnect(deviceId, true, zoneId)`。選回原裝置時沿用重連流程。選到不同 ID 時，settings.prepareReplacement 先檢查成員，再由 devices 準備暫時連線或重用既有連線。型號確認與替換確認分開處理。

儲存時重新檢查快選區、原手燈及新手燈，依原成員位置替換。若需新增手燈，與成員變更一起寫入同一份設定。寫入成功才通知成員差異、接管新連線並中斷原連線。取消只釋放暫時連線。已記憶手燈若型號失效，回首頁修正後再替換，避免替換時修改其他區共用的設定。

### 協定介面與寫入排程

1. 每次連線建立獨立協定實例。可選的 initialize() 成功後才允許一般指令。斷線、替換或修正型號時呼叫可選的 dispose()，清除舊通道和計時器。
2. 必要的 encodeColor(rgb) 非同步回傳 Uint8Array。熄燈優先使用可選的 encodeOff()，否則編碼黑色。亮度由 domain/color.js 統一換算一次。可選的 readBattery() 預留給後續版本。協定只透過注入的通道存取裝置。
3. writer 依每支手燈的 minIntervalMs 延後寫入。等待及編碼期間可更新待送指令，到期時送出最新有效值。mode 可選 auto、withResponse 或 withoutResponse，須符合特徵值能力。可用 writeTimeoutMs 覆寫預設逾時，逾時結果只計一次，舊寫入未結束前不可在同一通道並行送出。
4. 去重僅比對同一連線最後成功寫入的值。定期重送預設停用，明確啟用時需遵守最小間隔。首次同步、重連復原及必要重送不得被去重略過。斷線後清空去重紀錄。錯誤與重試統一交由 connection 處理。

### D01 寫入排程介面

每支已連線手燈由一個 `createWriter(connection, { clock, repeat })` 實例負責。預設使用單調時鐘，測試可注入 FakeClock。最小間隔從上次呼叫 channel.write 起算，寫入逾時預設為 10 秒。候選測色使用 `repeat: false` 並強制送出，避免自動重送測試色。

- `color(rgb, { force })` 與 `off({ force })` 回傳 Promise。結果的 status 為 written、failed、timeout、encodeFailed、superseded、duplicate 或 cancelled。force 略過去重，仍遵守寫入間隔。
- `subscribe(listener)` 只回報實際寫入的 written、failed、timeout，回傳取消訂閱函式。編碼失敗由呼叫端處理。寫入失敗或逾時後清除去重依據，避免略過下一筆同步。
- `cancelPending()` 取消待送、編碼中的指令及定期重送，已送出的寫入仍會回報。`dispose()` 結束排程並忽略遲到結果。斷線時自動結束，重連後建立新實例。

### D02 燈光控制

- devices.light(id) 回傳該連線的控制器，未連線時回傳 null。候選測色與正式控制共用同一連線的 writer。首頁儲存成功後以 idle 同步，結束測色並播放連線提示。測色和閃爍均停用定期重送。
- 每次進區建立 createGroupLights()，以 reconcile(Map) 同步已連線成員，每條連線的控制器記住是否仍需提示，沿用首頁連線時不重播。編輯及切換語言保留此實例，leave() 取消效果並清除狀態，不送熄燈。
- target 分為 idle、color（HEX 與亮度）、off。color(hex, brightness) 或 off() 更新目標，取消各支手燈的舊效果與待送指令。首次連線或手動重連時 idle 和 color 閃兩次，off 直接熄燈。自動重連直接同步目標，idle 視為熄燈。
- 辨識閃三次。每次使用 50% 白光，每次寫入成功後等待 300 毫秒才切換。最後一次滅燈後，有顏色目標才回寫。取消時使舊計時器與非同步結果失效。

### D03 快選區工作階段

- app/session.js 的 createSession({ devices, settings, zone }) 管理一次進區。devices.retain 保留區內連線，其餘成員透過 devices.monitor 逐支監看並連接。自動流程不開啟選擇器，未確認型號不送指令。取消後同 ID 的新嘗試等待前次連線完成清理。
- ui/control.js 依儲存順序建立按鈕。select(id) 與 off() 更新本次選取及燈光目標。update(zone) 同步設定，移除選取按鈕時保留原顏色與亮度。編輯畫面與語言切換沿用同一工作階段。
- settings.onMembersChanged 在儲存成功後提供成員差異及已儲存設定。工作階段在同一輪替換操作接管新連線後核對成員，只連接新增成員並釋放移出的手燈。leave() 取消訂閱、效果、待送指令及自動重試，保留已連線手燈。

### D04 一般斷線重連

- app/devices.js 監看區內成員，包含進區時沿用的連線。進區時尚未連線或意外斷線時立即啟動 bluetooth/reconnect.js。每支手燈各自持有連線計時器和重試次數。查詢授權、GATT 連線、辨識及初始化共用 10 秒期限。
- 暫時性錯誤或逾時後，以絕對時間記錄 3 秒等待期限。waiting 狀態提供 retry、seconds 和 due。首次之後最多再試 3 次。成功取得可寫通道才清除重試狀態，由既有工作階段同步最新指令。額度用盡時可用「重新連線」重新開始。授權或裝置能力錯誤不排程重試。
- 每次嘗試使用獨立 AbortController。移出成員或主動中斷時，先取消監看及計時再清理連線。離區返回首頁時，session.leave() 透過 stopMonitoring() 取消監看及重試，保留已完成的連線；首頁「全部中斷連線」、關閉頁面與更新時呼叫 disconnectAll() 清理全部連線。遲到的授權結果不可建立連線。原生 GATT 若未立即中止，同一裝置的新連線會等舊嘗試結束，避免並行或舊連線清理時誤斷新連線。

### D05 寫入失敗復原

- app/devices.js 按裝置 ID 訂閱目前通道的寫入結果。failed 和 timeout 各計一次，written 歸零。取消、被取代、編碼失敗、候選測色和未接管的復原通道不計入一般連續失敗次數。
- 第三次連續失敗時主動釋放原通道，讓 bluetooth/reconnect.js 立即重建。復原工作帶有 verify 回呼，取得通道後由 lights.restore 強制回寫本次快選區的最新目標。若回寫期間目標變更，繼續套用新目標。成功後才接管連線，避免重播提示或重複傳送同一筆指令。
- 重建與回寫共用一次立即嘗試和最多三次間隔 3 秒的重試。回寫逾時由 writer 判定。復原通道斷線不啟動一般重連。重試用盡顯示「無法控制」，手動重試仍需回寫成功。離區或移出成員時取消計時與暫時連線。

### E01 快速按鈕管理

- ui/preset-editor.js 編輯整份 presets 草稿，展開的項目以按鈕 ID 辨識。新增時產生 ID，修改及排序保留 ID。與快選區清單共用拖曳把手和上下移動操作。每筆草稿都需通過名稱、HEX 及亮度驗證才能儲存。
- 既有區使用 settings.editZone 的 presets 欄位，新增區使用上層草稿的 editField。儲存成功返回控制畫面時由 session.update 核對選取 ID。若已刪除，只清除標記，保留獨立的燈光目標供重連同步。

### E02 即時預覽

- app/preview.js 在開啟快速按鈕草稿時記錄各支已連線手燈的目標，之後才連線的手燈在首次預覽前記錄。預覽僅查詢既有通道，不啟動連線。畫面及手燈共用 toRgb 的亮度換算。
- 色盤、亮度及有效 HEX 輸入透過 controller.preview 送出暫時指令。輸入不完整時取消待送預覽。每支手燈依指令序號判斷預覽是否仍有效，後續選色、熄燈、辨識或斷線都能讓舊還原失效。
- 確認放棄草稿或儲存新增區的內層草稿時逐支還原。既有區成功儲存顏色或亮度變更後，仍有效的預覽成為本次工作階段的燈光目標，保留對應按鈕的選取標記。寫入設定失敗時繼續保留草稿及預覽。

### F01 前景恢復

- main.js 監聽頁面可見性、凍結、恢復、焦點和頁面快取事件。pagehide 的 persisted 為真時保留工作階段，真正離頁時清理連線。從快取恢復且偏好語言未變時保留原表單。
- devices.suspend 暫停重連計時器，取消暫時效果與待送預覽。devices.resume 核對 GATT 連線旗標，補處理未收到斷線事件的裝置。只有仍受監看的成員允許自動重連。尚存連線只在暫時效果中斷時還原目標。
- reconnect.js 以 Date.now 記錄跨睡眠的連線與重試期限。回前景時重新計算倒數，已到期的等待只觸發一次嘗試。進行中的連線沿用原期限，復原與一般重連均保留原額度。終止狀態沒有待續計時器。

### F02 離線啟動

- manifest.webmanifest 使用相對的啟動網址、識別碼和作用範圍。首頁提供 SVG 頁籤圖示、180 像素主畫面圖示、192 與 512 像素安裝圖示及可裁切版本。
- scripts/cache-assets.mjs 收集首頁、manifest、icons、styles、src，產生各檔案的 SHA-256 完整性資訊，並依清單與 Worker 程式碼決定版本。單元測試檢查清單是否過期。A02 仍由原本的獨立 Worker 管理。
- 主程式 sw.js 依部署範圍與版本分隔快取。安裝時以 Cache.addAll 一次加入所有必要資源。只攔截清單內的 GET，首頁目錄與 index.html 對應同一資源，導覽查詢參數不影響離線啟動。裝置資料和設定仍由 localStorage 管理。
- app/offline.js 在 Worker 啟用後更新首頁狀態。首次安裝失敗時保留線上操作。新版本不強制跳過等待或重整控制畫面，更新確認與舊快取清理由 F03 處理。

### F03 更新流程

- app/updates.js 監聽新版本，在恢復連線或回到分頁時檢查更新。選「稍後」會收起提示，首頁可手動重新檢查。
- 最後一個分頁關閉後，瀏覽器可能自動啟用新 Worker。sw.js 在獨立的 Cache Storage 中依 scope 記錄使用者已確認的版本及公告狀態。新 Worker 仍從已確認的快取回應請求，並保留待更新版本。
- 使用者選「立即更新」後，透過 navigation.leaveAll() 確認是否放棄草稿。取消會保留編輯畫面。確認後結束控制並暫停操作，透過 MessageChannel 要求已下載指定版本的 Worker 套用快取。若有缺檔，先依原始 SHA-256 校驗值補齊。現有 Worker 每次讀取已確認的版本，重新載入時即可使用新版，不必等新 Worker 啟用。
- Worker 核對版本和資源完整性後切換快取，清除同一 scope 的舊版。只有提出更新的分頁會重新載入。啟動時由 showReleaseNotice() 向目前控制頁面的 Worker 查詢公告狀態。若有未讀公告，關閉公告並回報版本後才顯示首頁。若查詢失敗，仍可進入首頁，保留 localStorage 中的設定。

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
- 儲存前驗證整份候選設定，包含名稱、引用是否存在、成員不重複。新增快選區或編輯成員時至少選一支，忘記手燈後允許空區。替換新手燈時一次寫入裝置及該區關聯。寫入成功後才發布新設定並調整連線。讀取異常或遇到未知版本時保留原資料。

### 快選區範本

G01 已實作：`templates/catalog.js` 匯出深度凍結的 `catalog` 與 `createCatalog(templates)`，後者驗證完整目錄並回傳獨立唯讀快照。`scripts/cache-assets.mjs` 載入目錄時即執行驗證，無效資料會阻止產生或檢查離線清單。G02 已完成草稿資料介面；G03 已完成首頁入口、範本清單、唯讀預覽與草稿畫面串接，G04 已完成雙語說明、離線建立與版本更新隔離測試，實機待驗見 tests/manual/G04.md。

- 新增 `public/src/templates/catalog.js` 保存內建範本。每筆包含穩定的範本 `id`、中英文 `name` 與 `description`，以及依順序排列的 `presets`；每個按鈕包含中英文 `name`、`hex`、`brightness`。範本不包含裝置 ID、藍牙型號限制或執行中狀態。
- 範本至少有一個按鈕。目錄檢查須涵蓋範本 ID 唯一性、雙語文字、名稱長度、有效 HEX 及 0–100 整數亮度。範本按鈕名稱可留空，沿用 HEX 顯示規則。檢查無效資料時阻止發版，不產生部分可用的範本。
- 新增 `ui/template-picker.js` 負責清單及唯讀預覽，透過主程式導覽進入新增快選區編輯器。此畫面不呼叫藍牙或實體預覽介面；只有「使用此範本」才產生草稿。
- `app/settings.js` 增加從範本建立草稿的入口，先依目前語言取名稱，再深複製按鈕並產生全新的區與按鈕 ID、可用區名及空成員清單。重用既有新增快選區的驗證與一次寫入流程，不新增另一套儲存格式。
- 已產生的草稿視為有未儲存內容，即使尚未改欄位也須在放棄前確認；避免預填資料被既有 dirty 比對當成空白草稿。保留來源範本的導覽狀態，從快選區草稿取消或返回（含瀏覽器返回鍵）時，確認放棄後回到原範本預覽；取消確認則維持原草稿與已填內容。內層按鈕儲存僅更新父草稿，內層返回沿用既有規則。成功儲存後清除範本流程的導覽層級並返回首頁，返回鍵不可重新開啟已儲存草稿。
- 範本只在複製當下使用；儲存結果仍是現有 `zones` 結構，不存範本引用，`schemaVersion: 1` 不變。以最新設定驗證名稱及成員，儲存失敗不關閉或重新初始化草稿。驗證失敗時保留欄位內容，重新載入可選手燈清單並顯示錯誤；已被忘記的選取另標示失效並允許移除，由使用者修正，不自動改名或靜默移除／替換成員。複製後切換介面語言不重新產生名稱或 ID。
- 將範本模組納入既有離線資源清單；新增／修改範本須重新產生 `sw.js`。範本更新走既有應用程式更新流程，不做背景資料同步。

G02 介面：`createSettings(repository, { templates = catalog })` 可注入已驗證目錄。`newZoneFromTemplate(templateId, language = getLanguage())` 建立預填且 dirty 的草稿，沒有已記憶手燈時拒絕建立。區名經 `availableZoneName()` 依現有名稱及字素長度產生；區與按鈕 ID 各用新的 UUID。草稿共用一般新增區的提交路徑，`error` 保留最近一次儲存錯誤，成功後清除；`availableDevices` 與 `invalidDeviceIds` 每次讀取都依最新設定計算，不修改 `value`。G03 由 zone-editor 使用這些欄位刷新選項及標示失效選取，main 在儲存失敗後重繪並顯示錯誤。成功時 navigation.save({ toRoot: true }) 保留首頁並移除範本導覽層級，main 回退相同層數的瀏覽器歷史，既有前進防護阻止重開已結束草稿。內層快速按鈕儲存仍只返回父草稿。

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
| 寫入復原 | writer 回報每筆實際寫入結果。devices 在連續失敗 3 次後切換復原模式，立即重建並回寫最新指令，最多再試 3 次。復原期間不另啟一般重連，須寫入成功才重設復原次數。 |
| 快速操作 | 每支最多一筆寫入中、一筆待送。非同步編碼完成後再次檢查指令序號，略過已過期指令。不同手燈互不等待。 |
| 提示與預覽 | controller 為每支手燈管理可取消的暫時效果。首次連線提示 2 次、辨識 3 次。新的選色或熄燈使舊計時器和還原動作失效。明確熄燈時略過首次提示。 |
| 回到前景 | 依實際連線與原重試期限續行，清理過期效果，不補播、不重置額度。頁面重新載入則從首頁開始。 |

## 介面語言

共用 src/i18n/index.js 的 t() 及 setupLanguage()。語言偏好使用獨立的 fanlight-wand.language 鍵，僅在主動切換時寫入。新增語系時複製 zh-Hant.js，保留訊息鍵與參數，於 locales 註冊並同步更新 A02 離線資源清單、快取版本及字典測試。動態名稱透過 textContent 或文字屬性呈現。

## 部署與更新

首次註冊的 Worker 在 install 開始時以 `registration.active` 判斷是否已有執行中的版本。若沒有，必須等資源完整下載並通過完整性檢查後，才將已確認版本設為自身版本並清除公告標記；避免沿用取消註冊後殘留的 Cache Storage 版本紀錄而誤報更新。已有 active Worker 時不重設紀錄，保留延後更新。安裝失敗不得改寫原版本紀錄。`tests/browser/first-install.cjs` 涵蓋乾淨首次安裝、殘留紀錄、安裝失敗及後續延後／確認更新。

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
