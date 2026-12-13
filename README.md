# Surge 自用模块

## 易班 · 网薪签到

每天定时签到，收到 CK 失效提醒后，在易班里重新打开「网薪签到」页即可更新登录状态并补签当天。默认每天 **08:00** 执行。

[查看模块](Module/Task/YibanSign/YibanSign.sgmodule) · [查看脚本](Module/Task/YibanSign/YibanSign.js) · [复制订阅地址](https://raw.githubusercontent.com/mihomoQ/Surge/main/Module/Task/YibanSign/YibanSign.sgmodule)

### 安装

在 Surge 的「模块」里选择从 URL 安装，粘贴下面的链接。模块会从本仓库下载脚本，无需另存 JS 文件。若已启用本地版，请先停用本地版。

```text
https://raw.githubusercontent.com/mihomoQ/Surge/main/Module/Task/YibanSign/YibanSign.sgmodule
```

也可以用装有 Surge 的 iPhone 扫码，按提示安装。

<img src="Module/Task/YibanSign/Install.png" width="228" alt="用 Surge 安装易班网薪签到模块">

1. 启用模块、脚本和 MITM，允许 Surge 发送通知。首次配置请按[官方说明](https://manual.nssurge.com/http/mitm.html)安装并信任自己生成的证书。
2. 打开易班里的「网薪签到」页，等到出现 **CK 已获取**。只打开首页可能不会加载签到页。相同 CK 不重复提醒。
3. 要立即签到，可在 Surge 的脚本列表里长按运行「易班网薪-定时签到」。这会实际提交签到。当天已有成功记录时会跳过。

### 定时和提醒

在模块参数中修改 `hour` 和 `minute`。例如填 `7` 和 `30` 即每天 07:30 执行。触发时间跟随设备时区，签到日按北京时间划分。请保持 Surge 运行。

| 通知 | 如何处理 |
| --- | --- |
| 签到成功、今日已签到 | 今天无需再操作。 |
| CK 已失效、需要获取 CK | 当天重新进入网薪签到页，按需完成登录。页面加载后会自动尝试补签。 |
| 未能确认签到 | 查看通知正文。如果提示可以重试，请重新进入签到页，并核对结果。 |
| 网络或服务异常 | 会保留 CK。稍后可以手动运行定时任务。 |

### 隐私和适用范围

- 适用于使用 `www.yibanyun.cn/app/sign` 的网薪签到页，仅支持单账号。切换账号或卸载前，可手动运行「易班网薪-清除本机记录」。
- 仅在发起请求时判断 CK 是否失效。模块不会在后台持续轮询或代替用户登录。
- MITM 仅追加 `www.yibanyun.cn`。脚本只匹配签到页和签到接口，将会话标识、浏览器标识及执行状态保存在 Surge 本机存储中。签到请求只发给原接口，禁止自动跳转。
- 脚本更新检查间隔为 24 小时。请只安装自己信任的在线模块，反馈问题时请勿附带 Cookie、登录令牌、完整抓包或证书。
