// NexKR 赠金签到 · Surge。只处理本人控制台与签到接口，不读取登录表单。
(function () {
  "use strict";
  const KEY = "nexkr.checkin.v1";
  const HOST = "https://nexkr.sh";
  const HOME = HOST + "/app/dashboard";
  const API = HOST + "/api/v1/";
  const SCOPE = /^https:\/\/nexkr\.sh(?::443)?\/api\/v1\/(dashboard|abal\/checkin)\/?(?:\?.*)?$/;
  const REOPEN = "请当天登录并刷新 NexKR 控制台，可签到时会自动补签。";

  function notify(title, text) {
    $notification.post("NexKR · 赠金签到", title, text, {action: "open-url", url: HOME});
  }
  function read() {
    return JSON.parse($persistentStore.read(KEY) || "{}");
  }
  function save(state) {
    if (!$persistentStore.write(JSON.stringify(state), KEY)) throw new Error("storage");
  }
  // 设备日期仅用于限制补签日期，签到周期由控制台的可签状态决定。
  function day() {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
  }
  function busy(state) {
    const age = Date.now() - state.started;
    return age >= 0 && age < 22000;
  }

  // HTTP/2 可将 Cookie 拆为多个同名字段。不要持久化整个请求头。
  function fields(headers, name) {
    const values = [];
    function take(k, v) {
      if (String(k).toLowerCase() !== name) return;
      for (const s of [].concat(v)) if (typeof s === "string") values.push(s);
    }
    if (Array.isArray(headers)) {
      for (const h of headers) take(h.field || h.name, h.value);
    } else {
      for (const k of Object.keys(headers || {})) take(k, headers[k]);
    }
    return values;
  }
  function cookies(auth, lines) {
    for (const line of lines) {
      for (const part of line.split(/[;,]\s*/)) {
        const m = /^(konet_session|konet_did)=([a-zA-Z0-9._~%+=-]{8,512})$/.exec(part.trim());
        if (m) auth[m[1]] = m[2];
      }
    }
    return auth;
  }
  function credentials(headers) {
    const auth = cookies({}, fields(headers, "cookie"));
    const client = fields(headers, "x-konet-client")[0] || "";
    const ua = fields(headers, "user-agent")[0] || "";
    if (/^[A-Za-z0-9+/_=-]{1,2048}$/.test(client)) auth.client = client;
    if (/^Mozilla\/[ -~]{1,480}$/.test(ua)) auth.ua = ua;
    return auth;
  }

  // 通知仅使用本地文案和已校验的数值，避免暴露服务端返回的用户资料或余额。
  function classify(post, response, body) {
    const code = Number(response && (response.status || response.statusCode));
    if (!code || code >= 500) return {error: "网络或服务异常，请稍后重试。"};
    if (code === 429) return {error: "请求过于频繁，请稍后重试。"};
    const location = fields(response.headers, "location")[0] || "";
    if (code === 401 || code === 419 || (code >= 300 && code < 400 &&
        /^(?:https:\/\/nexkr\.sh)?\/(?:app\/)?(?:auth|login)(?:[/?#]|$)/i.test(location))) {
      return {expired: true};
    }
    let data;
    try { data = JSON.parse(String(body || "").replace(/^\uFEFF/, "")); } catch (_) {}
    const obj = data && typeof data === "object" ? data : {};
    const message = [obj.code, obj.message, obj.detail, obj.error, obj.error && obj.error.code,
      obj.error && obj.error.message].filter(v => typeof v === "string").join(" ").replace(/[_-]/g, " ");
    if (/unauthenticated|unauthorized|not logged in|login required|(?:invalid|expired) session|session (?:expired|invalid)|未登录|请.{0,4}登录|(?:会话|登录).{0,6}(?:失效|过期)/i.test(message)) {
      return {expired: true};
    }
    if (code === 403) return {error: "访问被拒绝，请打开控制台确认登录状态。"};
    if (post && /already (?:checked in|check[ ]?in|claimed)|已(?:经)?签(?:到|过)|请勿重复签到/i.test(message)) {
      return {already: true};
    }
    if (code !== 200 || obj.error || obj.success === false) {
      return {error: "服务端未确认操作（HTTP " + code + "），请打开控制台核对。"};
    }
    if (!post && obj.user && obj.user.id && typeof obj.checkin_ready === "boolean") {
      return {ready: obj.checkin_ready};
    }
    if (post && Number.isSafeInteger(obj.amount_cents) && obj.amount_cents >= 0) {
      const amount = (obj.amount_cents / 100).toFixed(2);
      const streak = Number.isSafeInteger(obj.streak) && obj.streak > 0 ? "，连续签到 " + obj.streak + " 天" : "";
      return {reward: "获得 $" + amount + " 赠金" + streak + "。"};
    }
    return {error: "返回格式异常，请在控制台核对结果。"};
  }

  function request(auth, post) {
    const headers = {
      Accept: "*/*", Referer: HOME,
      Cookie: "konet_session=" + auth.konet_session + (auth.konet_did ? "; konet_did=" + auth.konet_did : "")
    };
    if (auth.client) headers["X-Konet-Client"] = auth.client;
    if (auth.ua) headers["User-Agent"] = auth.ua;
    const options = {
      url: API + (post ? "abal/checkin" : "dashboard?span=day"),
      headers: headers, timeout: 7, "auto-cookie": false, "auto-redirect": false,
      "full-header-mode": true
    };
    if (post) {
      headers.Origin = HOST;
      headers["Content-Type"] = "application/json";
      options.body = "{}";
    }
    return new Promise(function (resolve) {
      function callback(error, response, body) {
        if (error || !response) return resolve({error: "网络请求失败，请稍后再试。"});
        const result = classify(post, response, body);
        if (!result.error && !result.expired) cookies(auth, fields(response.headers, "set-cookie"));
        resolve(result);
      }
      if (post) $httpClient.post(options, callback);
      else $httpClient.get(options, callback);
    });
  }

  function finish(state, result, prefix, retry) {
    delete state.started;
    delete state.pending;
    if (result.expired) {
      save({pending: day()});
      return notify("CK 已失效", REOPEN);
    }
    if (result.reward || result.already) state.lastSuccess = Date.now();
    save(state);
    if (result.error) return notify(prefix + "签到失败", result.error);
    if (result.reward) return notify(prefix + (retry ? "补签成功" : "签到成功"), result.reward);
    if (result.already) return notify(prefix + "今日已签到", "无需重复提交。");
    notify(prefix + "当前不可签到", "控制台未开放签到，可能已经签过。本次未提交。");
  }

  async function run(state, retry, prefix) {
    if (busy(state)) return;
    if (!state.auth || !state.auth.konet_session) {
      save({pending: day()});
      return notify("未获取 CK", REOPEN);
    }
    // 短时间重复触发直接跳过。之后重新看服务端，避免本机与站点跨日时间不同而漏签。
    const age = Date.now() - state.lastSuccess;
    if (age >= 0 && age < 60000) return notify(prefix + "今日已签到", "刚刚已签到，已跳过重复请求。");
    state.started = Date.now();
    save(state);
    // 重新登录后的补签可直接使用刚收到的控制台状态。
    let result = retry ? {ready: true} : await request(state.auth, false);
    if (read().started !== state.started) return;
    if (result.ready === true) {
      // 发出 POST 前消耗补签标记，防止会话轮换时第二个控制台响应再次提交。
      delete state.pending;
      save(state);
      result = await request(state.auth, true);
      if (read().started !== state.started) return;
    }
    finish(state, result, prefix, retry);
  }

  async function capture() {
    if (typeof $response === "undefined" || !$response) return;
    const m = SCOPE.exec($request.url || "");
    if (!m) return;
    const post = m[1] === "abal/checkin";
    if ($request.method !== (post ? "POST" : "GET")) return;
    const state = read();
    const auth = credentials($request.headers);
    const old = state.auth && state.auth.konet_session;
    if (old && auth.konet_session === old && busy(state)) return;
    const result = classify(post, $response, $response.body);
    if (result.expired) {
      if (old && auth.konet_session === old) {
        const pending = post || state.pending === day();
        save(pending ? {pending: day()} : {});
        return notify("CK 已失效", pending ? REOPEN : "请重新登录并打开控制台更新 CK。");
      }
      return notify(post ? "签到失败" : "CK 获取失败", "请先登录 NexKR，再刷新控制台。");
    }
    if (result.error) return notify(post ? "签到失败" : "CK 获取失败", result.error);
    cookies(auth, fields($response.headers, "set-cookie"));
    if (!auth.konet_session) {
      if (post) notify(result.reward ? "签到成功" : "今日已签到", result.reward || "无需重复提交。");
      return notify("CK 获取失败", "没有读到会话 Cookie，请登录后刷新控制台。");
    }
    const changed = old !== auth.konet_session;
    if (changed) {
      delete state.lastSuccess;
      delete state.started;
    }
    state.auth = auth;
    const label = !old ? "CK 已获取" : "CK 已更新";
    const prefix = changed ? label + " · " : "";
    if (post) return finish(state, result, prefix, false);
    if (state.pending === day() && result.ready) return run(state, true, prefix);
    if (state.pending !== day()) delete state.pending;
    save(state);
    if (changed) notify(label, result.ready ? "当前可签到，将按计划执行。" : "当前不可签到，将按计划再次检查。");
  }

  async function main() {
    if (typeof $request !== "undefined" && $request) return capture();
    if (typeof $argument === "undefined") return;
    if ($argument === "sign") return run(read(), false, "");
    if ($argument === "clear") {
      save({});
      notify("本机记录已清除", "下次刷新控制台会重新获取 CK。");
    }
  }
  main().catch(function () {
    notify("脚本执行失败", "请检查 Surge 本机存储及脚本配置。");
  }).then(function () { $done({}); }, function () { $done({}); });
})();
