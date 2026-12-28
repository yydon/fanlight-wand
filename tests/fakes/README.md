# A03 測試工具

每個測試建立自己的實例，透過參數注入，無須修改全域計時器、navigator 或 localStorage。以下範例適用於 tests/unit/ 的 Node.js 測試。

```js
import { FakeClock } from "../fakes/clock.mjs";
import { FakeDevice, FakeBluetooth } from "../fakes/bluetooth.mjs";
import { FakeStorage } from "../fakes/storage.mjs";

const clock = new FakeClock();
const api = new FakeBluetooth();
const device = new FakeDevice(clock, {
  id: "A", name: "QWER", service: "s", characteristic: "c",
  connectMs: 500, writeMs: 20
});
api.choices.push(device);
const selected = await api.requestDevice({});
const pending = selected.gatt.connect();
await clock.advance(500);
const server = await pending;
const service = await server.getPrimaryService("s");
const channel = await service.getCharacteristic("c");
const writing = channel.writeValueWithResponse(Uint8Array.of(1));
await clock.advance(20);
await writing;
// device.writes[0] 記錄 at=500、finishedAt=520、mode、bytes 和 status。

const storage = new FakeStorage();
storage.failNext("setItem", new DOMException("full", "QuotaExceededError"));
```

- 時間單位為毫秒。先啟動延遲操作，再依序 await clock.advance(ms)，最後等待操作結果。預期失敗時在推進時間前就用 assert.rejects 接住錯誤。以 clock.setTimeout(() => device.disconnect(), 100) 排定斷線。
- choices 依序指定選取結果，null 表示取消。getDevices() 只回傳已選取且尚未 revoke(id) 的裝置。requests 記錄搜尋參數，模擬器不實作瀏覽器篩選介面。
- 每支手燈模擬一組服務與特徵值。properties 可指定 write、writeWithoutResponse。attempts 逐次記錄連線開始時間。connectErrors 和 writeErrors 依序消耗，放入 Error 表示失敗，null 表示成功。斷線會使舊連線失效，延遲中的操作在原定完成時間回報失敗。
- failNext(method, error) 僅影響指定方法下一次呼叫。可用 setItem 寫入無效 JSON 測試損壞的設定。

更多案例見 [模擬工具測試](../unit/fakes.test.mjs) 與 [A02 整合測試](../integration/a02.test.mjs)。
