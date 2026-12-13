// 易班 · 网薪签到，配合 YibanSign.sgmodule 使用。仅支持本人当前账号。
// 日志和通知不输出请求头、响应原文或会话标识。
(function () {
  "use strict";
  const KEY = "yibanyun.sign.v1";
  const ORIGIN = "https://www.yibanyun.cn";
  const PAGE = ORIGIN + "/app/sign";
  const URL_PATTERN = /^https:\/\/www\.yibanyun\.cn(?::443)?\/app\/sign(\/signin)?\/?(?:\?.*)?$/i;
  const SESSION = /^[A-Za-z0-9,-]{8,128}$/;
  const REOPEN = "请在易班里重新进入「网薪签到」页，加载成功后会自动补签今天。";
  const mode = typeof $argument === "string" ? $argument : "";
  const isHTTP = typeof $request !== "undefined" && $request != null;

  // 签到日按北京时间划分，定时触发时间由 Surge 按设备时区处理。
  function day() {
    return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  }

  function notify(title, message) {
    $notification.post("易班 · 网薪签到", title, message);
  }

  function read() {
    const raw = $persistentStore.read(KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === "object" ? data : {};
  }

  function save(data) {
    if (!$persistentStore.write(JSON.stringify(data), KEY)) throw new Error("storage");
  }

  // HTTP/2 可能将 Cookie 拆成多个同名字段，同时兼容普通对象和完整头列表。
  function fields(headers, name) {
    const values = [];
    function add(k, v) {
      if (String(k).toLowerCase() === name) {
        for (const value of [].concat(v)) if (typeof value === "string") values.push(value);
      }
    }
    if (Array.isArray(headers)) {
      for (const item of headers) add(item.field || item.name, item.value);
    } else {
      for (const k of Object.keys(headers || {})) add(k, headers[k]);
    }
    return values;
  }

  function sessionID(request, response) {
    let id = "";
    for (const cookie of fields(request.headers, "cookie")) {
      const found = cookie.match(/(?:^|[;,])\s*PHPSESSID=([^;\s]*)/i);
      if (found) id = found[1];
    }
    // 仅在已确认登录的响应里接受站点主动轮换的会话。
    for (const line of fields(response && response.headers, "set-cookie")) {
      const found = line.match(/(?:^|,\s*)PHPSESSID=([^;\s]*)/i);
      if (found) id = found[1];
    }
    return SESSION.test(id) ? id : "";
  }

  // 仅复用标准易班 WebView UA，避免收集自定义请求头。
  function userAgent(headers) {
    const ua = fields(headers, "user-agent")[0] || "";
    return /^Mozilla\/5\.0 \(iPhone; CPU iPhone OS [\d_]+ like Mac OS X\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Mobile\/[A-Za-z0-9]+ yiban_iOS\/[\d.]+\(\d+\)$/.test(ua)
      ? ua : "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  }

  function classify(res, text) {
    const status = Number(res && (res.status || res.statusCode));
    if (!status || status >= 500 || status === 429) return { kind: "network" };
    if (status === 401 || status === 419) return { kind: "expired" };
    if (status >= 300 && status < 400) {
      const location = fields(res.headers, "location")[0] || "";
      return { kind: /^(?:(?:https?:)?\/\/f\.yiban\.cn(?:[/?]|$)|(?:(?:https?:)?\/\/www\.yibanyun\.cn)?\/(?:mobile\/yiban|login|oauth)(?:[/?]|$))/i.test(location)
        ? "expired" : "unknown" };
    }
    const body = String(text || "").replace(/^\uFEFF/, "").trim();
    let json;
    try { json = JSON.parse(body); } catch (_) { /* 登录页或非 JSON 响应 */ }
    const msg = json && typeof json === "object"
      ? String(json.info || json.msg || json.message || "") : body.slice(0, 4096);
    if (/(?:未登[录陆]|请.{0,6}登[录陆]|重新授权|未授权|(?:登[录陆]|授权|会话|身份|凭证|cookie|session|token).{0,10}(?:失效|过期|超时|无效|expired)|not logged in|<title[^>]*>[^<]*登[录陆]|f\.yiban\.cn\/iapp)/i.test(msg)) {
      return { kind: "expired" };
    }
    if (status !== 200 || !json || typeof json !== "object") return { kind: "unknown" };
    if (/(?:已(?:经)?(?:完成)?签(?:到|过)|已(?:经)?完成(?:今日|今天)签到|请(?:勿|不要)重复签到|今日无需重复签到)/.test(msg)) {
      return { kind: "already" };
    }
    if ((json.status === 1 || json.status === "1") && !/失败|未签到|未成功|不成功|错误/.test(msg)) {
      const amount = msg.match(/获得\s*(\d{1,4})\s*网薪/);
      return { kind: "ok", amount: amount && amount[1] };
    }
    return { kind: "unknown" };
  }

  function post(state) {
    return new Promise(function (resolve) {
      $httpClient.post({
        url: PAGE + "/signin",
        headers: {
          "Accept": "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          "Origin": ORIGIN,
          "Referer": PAGE,
          "User-Agent": state.ua,
          "Cookie": "client=iOS; think_language=zh-CN; PHPSESSID=" + state.sid
        },
        body: "",
        timeout: 6,
        "auto-cookie": false,
        "auto-redirect": false
      }, function (error, response, data) {
        resolve(error ? { kind: "network" } : classify(response, data));
      });
    });
  }

  function active(state) {
    const age = Date.now() - state.started;
    return age >= 0 && age < 15000;
  }

  async function sign(state, catchUp) {
    const today = day();
    if (state.done === today) {
      if (!catchUp) notify("今日已签到", "本机已有今天的成功记录，已跳过重复提交。");
      return;
    }
    if (!SESSION.test(state.sid || "")) {
      state.pending = today;
      save(state);
      notify("需要获取 CK", REOPEN);
      return;
    }
    if (active(state)) return;
    state.started = Date.now();
    state.pending = today;
    save(state);
    const result = await post(state);
    // 不允许旧请求覆盖并发更新的 CK、手动签到结果或用户清除操作。
    const latest = read();
    if (latest.sid !== state.sid || latest.started !== state.started) return;
    delete latest.started;
    if (result.kind === "ok" || result.kind === "already") {
      latest.done = today;
      delete latest.pending;
      save(latest);
      const detail = result.amount ? "获得 " + result.amount + " 网薪。" : "今天的网薪签到已完成。";
      notify(result.kind === "already" ? "今日已签到" : (catchUp ? "补签成功" : "签到成功"), detail);
    } else if (result.kind === "expired") {
      save({ pending: today });
      notify("CK 已失效", REOPEN);
    } else if (result.kind === "network" || catchUp) {
      // 超时、限流或补签结果不明时，避免用户刷新页面再次提交。
      delete latest.pending;
      save(latest);
      notify(result.kind === "network" ? "网络或服务异常" : "未能确认签到，CK 可能已失效",
        "已保留 CK。请在易班查看签到结果，或稍后手动运行定时任务。");
    } else {
      save(latest);
      notify("未能确认签到，CK 可能已失效", "已保留 CK。重新进入易班的「网薪签到」页后会再试一次。");
    }
  }

  async function capture() {
    if (typeof $response === "undefined" || !$response) return;
    const match = URL_PATTERN.exec($request.url || "");
    if (!match) return;
    const isPost = !!match[1];
    if ($request.method !== (isPost ? "POST" : "GET")) return;
    const body = String($response.body || "");
    // 初次 302 下发的 PHPSESSID 尚未完成授权。页面里的 isSign 也不能证明今天已签。
    if (!isPost && (Number($response.status) !== 200 ||
        !/id\s*=\s*["']signIn["']/i.test(body) || !/\/app\/sign\/signin/i.test(body))) return;
    const state = read();
    if (isPost) {
      const sent = sessionID($request);
      // 脚本自己的 POST 由回调处理，避免拦截器抢先消耗结果。
      if (sent && sent === state.sid && active(state)) return;
      const result = classify($response, body);
      if (result.kind !== "ok" && result.kind !== "already") {
        if (result.kind === "expired" && sent && sent === state.sid) {
          save({ pending: day() });
          notify("CK 已失效", REOPEN);
        }
        return;
      }
    }
    const sid = sessionID($request, $response);
    if (!sid) {
      notify("未读到 CK", "请在易班内重新打开网薪签到页，或手动签到一次。");
      return;
    }
    const changed = state.sid !== sid;
    if (changed) delete state.started;
    const previous = state.sid;
    state.sid = sid;
    state.ua = userAgent($request.headers);
    if (isPost) {
      state.done = day();
      delete state.pending;
      delete state.started;
    }
    save(state);
    if (!isPost && state.pending === day() && state.done !== day() && !active(state)) {
      await sign(state, true);
    } else if (changed) {
      notify(previous ? "CK 已更新" : "CK 已获取",
        state.done === day() ? "今天已签到，明天将按计划执行。" : "已保存到本机，将按计划自动签到。");
    }
  }

  async function main() {
    if (isHTTP) return capture();
    if (mode === "clear") {
      save({});
      notify("本机记录已清除", "下次进入网薪签到页将重新获取 CK。");
    } else if (mode === "sign") {
      await sign(read(), false);
    }
  }

  main().catch(function () {
    notify("脚本执行异常", "请检查 Surge 的脚本和本机存储。若记录损坏，请清除本机记录后重新进入签到页。");
  }).then(function () { $done({}); }, function () { $done({}); });
})();
