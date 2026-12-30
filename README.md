# 余量

> 面向 Bambu Lab（拓竹）用户的耗材称重、余量计算与云端同步工具。

[![GitHub](https://img.shields.io/badge/GitHub-Open%20Source-1D1D1F?logo=github)](https://github.com/Lycus0321/yuliang)
[![PWA](https://img.shields.io/badge/PWA-在线体验-236B55)](https://yuliang.lykkk.fun)
[![Android](https://img.shields.io/badge/Android-下载%20APK-3DDC84?logo=android&logoColor=white)](https://github.com/Lycus0321/yuliang/releases/latest)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Web%20Only-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

**源码版本：`1.1.21`　Android：`versionCode 33`（已发布版本以 [Latest Release](https://github.com/Lycus0321/yuliang/releases/latest) 为准）**

<p align="center">
  <img src="./docs/screenshots/library.png" width="300" alt="耗材库">
  <img src="./docs/screenshots/weigh.png" width="300" alt="称重">
</p>

<p align="center">
  <img src="./docs/screenshots/pc-library.png" width="100%" alt="PC 端耗材库">
</p>

## 项目简介

拓竹官方对耗材余量的统计依赖 RFID 和估算数据，第三方耗材通常无法自动统计，估算值也可能与实际剩余量产生偏差。

用电子秤称出整盘总重，手动输入“余量”（不直连电子秤）。应用自动扣除空盘皮重和其他附加重量，确认保存后同步至拓竹云端：

```text
整盘总重 - 空盘皮重 - 其他重量 = 耗材剩余净重
```

项目使用一套 Expo 代码同时输出 PWA、Android，并保留 iOS 原生构建能力。Web/PWA 通过 Cloudflare Workers 代理拓竹 API；Android/iOS 的耗材库、称重和打印任务读取直接连接拓竹 API，打印扣减记录与云端偏好同步使用 Worker。

> [!NOTE]
> **当前仅支持 Bambu Lab（拓竹）账号和云端耗材体系。**
>
> 本项目不读取其他品牌打印机的耗材数据，也不接管打印机本地 MQTT。

> [!IMPORTANT]
> **只有自行部署 Web/PWA 时才需要自己的 Cloudflare 账号。**
>
> 只使用 Android APK 的耗材库、称重和打印任务读取时，不需要自己的 Cloudflare 账号或 Worker。打印扣减记录共享与云端偏好同步使用项目 Worker；自部署时需配置 `EXPO_PUBLIC_SYNC_BASE`。

> 本项目不是 Bambu Lab 官方产品，使用的是社区维护的非公开接口。接口变化可能导致部分功能失效。

## 功能

### 精准称重

- 输入整盘总重，自动计算剩余净重。
- 支持空盘皮重和其他重量，例如配重环、转接件。
- 总重、皮重和附加重量仅接受整数克重。
- 实时校验空值、负数、超重和总重小于皮重的情况。
- 每个料盘按账号记住皮重、其他重量和打印预留。无法确定所属账号的旧版料盘配置保留在导出数据中，需在当前账号下重新选择一次。
- 记消耗按「当前余量 − 打印消耗 − 本盘预留」计算。保存前重新读取库存，发现余量变化时保留输入并暂停写入，核对后可再保存。
- 支持标记耗材已用尽或从拓竹云端删除。
- API 超时、读取失败和保存失败均有明确提示。

### 打印记录

- 「打印记录 → 获取打印记录」手动读取拓竹云端任务。成功任务按材料预填切片预估克数；失败或取消的任务须手填实际用量，0 g 选「仅记录」。不自动获取、匹配料盘或扣库存。
- 可开启「隐藏失败或取消」，只显示其他状态的打印任务；开关保存在本机。
- 核对耗材时，已装入 AMS 的料盘置顶，显示打印机和槽位。其他料盘按耗材库的材料类型分组。
- 逐项选择料盘、核对剩余克数并确认后才改库存。修正只处理差额，撤销返还已扣重量。写入中断后先刷新余量核对，不会自动重试。已经重新称重或在其他端处理过的任务，请选「仅记录」或「忽略」。
- Web 与 Android/iOS 的记账状态按地区、登录账号和任务编号保存在 Worker 的 Durable Object 中（材料明细标识、料盘编号、克数和处理状态）。原生端首次读取会把本机旧记录迁移到云端，之后与 Web 共享，避免跨端重复扣减；若同一任务在两端已有不同记录，会要求用户选择保留本机或云端，不会自动覆盖。
- 新扣减只列出有可用余量的料盘。云端材料变化后，按原材料和原料盘核对；清空原记录后再处理新明细。若原料盘已移除，只有确认未写入时才能解除待核对。

<p align="center">
  <img src="./docs/screenshots/prints.png" width="300" alt="打印任务与记账状态">
  <img src="./docs/screenshots/print-ams.png" width="300" alt="核对用量时选择 AMS 料盘">
</p>

### 耗材库

- 从拓竹云端读取耗材库并显示 RFID、AMS 位置和剩余重量。
- 按 PLA、PETG、ABS、ASA、TPU、PC、PA 和其他材料分组。
- 材料分类支持展开和收起。
- 支持按名称、品牌、型号、颜色、备注和设备搜索。
- 支持全部、已装入、低余量和已用尽筛选。
- 支持默认排序、余量升降序和名称排序。
- 支持卡片与列表视图。
- 已用尽耗材默认隐藏。
- PC、平板和手机使用响应式布局。

### 耗材信息编辑

- 名称、品牌、型号、颜色和备注编辑。
- 品牌、型号、颜色联动选择。
- 官方目录与自定义选项统一管理。
- 常用选项优先显示，其他选项通过“加载更多”查看。
- 支持隐藏不常用选项。
- 隐藏品牌会联动隐藏型号和颜色。
- 新增和编辑使用独立弹窗，列表与表单分离。

### 颜色与皮重管理

- 颜色选择器支持拖拽饱和度和明度面板、色相条和实时预览。
- 支持常用色块与 HEX 精确输入。
- 官方颜色只读，自定义颜色可编辑和删除。
- 空盘皮重和其他重量均按“名称 + 克重”管理。
- 皮重可绑定品牌和型号。
- 称重时自动按“历史选择 → 型号默认 → 品牌和型号 → 品牌 → 型号 → 全局默认”匹配皮重。

### RFID 安全模式

默认情况下，RFID 料盘的原始品牌、型号和颜色保持不变，自定义名称和身份信息写入料盘名称与备注。

偏好设置中可以开启全局“强制修改 RFID 字段”：

- 默认关闭。
- 开启后直接覆盖品牌、型号、颜色和颜色数组。
- 可能与 Bambu Studio、Bambu Handy 或实体标签中的 RFID 数据冲突。

### Android 桌面小组件

- 在桌面的小组件列表中选择“余量 · AMS 耗材”的 4×3、4×2 或 4×1 入口，也可长按调整大小。
- 首次添加会立即显示可点击的同步入口；打开余量同步后显示耗材数据。
- 固定显示 1–4 号槽位、料盘颜色、剩余克重与低余量提示，支持系统深浅外观。
- 点按打印机名称切换打印机或 AMS；每个组件独立记忆选择。
- 点按料盘进入“记录本次消耗”，可切换到“整盘称重”，复用应用中的皮重及附加重量预设，保存后同步组件。
- 支持手动刷新和系统定时刷新（30 分钟，实际时间由系统调度）；离线保留上次数据。
- 登录过期时提示重新登录，退出账号后清除组件中的料盘数据。
- 小组件需要重新构建并安装原生 APK；Expo Go 和仅更新 JavaScript 无法新增桌面组件。

### 小米 HyperOS 小部件（可选构建）

生成 Android 工程前设置 `YULIANG_HYPEROS_WIDGET=1`，再运行 `npx expo prebuild --platform android --no-install` 并构建 APK。默认构建保留三个安卓入口；启用该选项后另注册独立进程的「耗材余量」4×2。

登录同步后，在「设置 → 数据管理 → 桌面小部件」请求添加。能否直接添加由桌面决定。卡片在切换 AMS 或收到曝光刷新时只读取本地快照。添加小米组件并同步后，应用会安排联网时每 30 分钟一次的后台同步，实际时间取决于系统调度。退出登录或移除最后一个小米组件会取消任务。

本地安装不会使卡片进入正式的小部件中心。首次发布请按[小米提交审核指南](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=1588)联系平台，应用及小部件需分别审核。后续修改小米组件时按[技术规范](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=1584)递增 `miuiWidgetVersion`，上线后须在后续发行版保持注册。

专项检查：

```bash
node scripts/verify-widget.mjs
# 构建 release APK 后检查实际打包的 Android 同步与绘制实现
node scripts/verify-android-widget-bundle.mjs
# 先启动 npm run web，再指定开发服务器地址
APP_URL=http://localhost:8081 node scripts/verify-widget-ui.mjs
```

Windows PowerShell 将最后一条拆成：

```powershell
$env:APP_URL = "http://localhost:8081"
node scripts/verify-widget-ui.mjs
```

### PWA 与移动端

- PWA 支持安装、独立窗口和自动更新。
- PC 使用顶部导航，手机使用底部导航。
- 适配安全区域和 Android 软键盘。
- 弹层正文可滚动，底部操作区固定。
- Android 返回键优先关闭下拉框和弹层。
- 本地偏好使用 AsyncStorage；原生端拓竹凭据与 Worker 同步令牌使用 SecureStore。

### 应用内更新公告

- 进入耗材库或在耗材库返回前台时检查最新正式版，成功后 6 小时内复用缓存。编辑、搜索或同步时暂不弹窗。关闭后，同一设备或浏览器不再自动提示该版本。
- 点击桌面端顶部导航栏或移动端耗材库右上角的铃铛，按版本从新到旧查看更新记录，长公告支持展开全文。「偏好设置 → 更新公告」也可打开同一列表。
- 先显示本地记录，再从 GitHub 最近 100 条 Release 中同步正式版的「本次更新」段落及前置警告。获取过的记录按版本保留，断网也可查看。Android 有新版安装包时可手动下载，网页端无需安装 APK。
- 早期版本共用发布标签，`src/releaseArchive.json` 根据历史提交和发布说明补录版本摘要。发布新版本时请使用 `v主版本.次版本.修订号` 标签。修改同一版本的说明不会重复提醒。

### 数据导入导出

- 通过 JSON 输入框手动导出和导入本地偏好。料盘记忆仅导出当前账号的料盘编号及设置，不导出账号邮箱。
- Web/PWA 与 Android/iOS 登录后可在「设置 → 数据管理 → 云端同步」手动上传或拉取偏好。上传会用当前设备配置覆盖云端，拉取会用云端配置覆盖当前设备；两者都需要确认，不会自动同步。`forceRfidEdit` 只保存在本机，不上传也不覆盖。
- 在「设置 → 数据管理」确认恢复旧版无账号的料盘偏好，仅绑定当前耗材库中匹配且尚无记忆的料盘。
- 支持合并导入和完整替换。
- 合并时按 ID 和内容去重。
- JSON 不包含 Bambu Token、Cookie 或账号凭证。
- 本地偏好不自动跨设备同步。

## 技术栈

| 层级 | 技术 |
|---|---|
| 客户端 | Expo、React Native、React Native Web、TypeScript |
| Web/PWA | Service Worker、Web App Manifest、Cloudflare Workers |
| Android/iOS | Expo、Expo SecureStore |
| 云端服务 | Cloudflare Workers、Durable Object、Workers Static Assets（可选）、Rate Limiting binding |
| 本地数据 | AsyncStorage、SecureStore |
| 自动化 | GitHub Actions、Playwright |

### API 链路

```text
PWA
  -> Cloudflare Worker /api/*
    -> api.bambulab.cn / api.bambulab.com

Android / iOS
  -> api.bambulab.cn / api.bambulab.com
```

Web 端会话由 Worker 管理；Android/iOS 令牌保存在系统安全存储中。

## 在线体验

- PWA：<https://yuliang.lykkk.fun>
- Android APK：<https://github.com/Lycus0321/yuliang/releases/latest>
- 源码：<https://github.com/Lycus0321/yuliang>

Android 7.0 及以上可用，无需部署 Cloudflare。请从最新 Release 的 Assets 下载 `yuliang-android.apk` 和 `yuliang-android.apk.sha256`。

同包名、同签名且版本号不回退时可覆盖安装。**从旧调试签名迁移到正式签名时无法直接覆盖**，先导出偏好、另行记录已处理的打印任务再卸载旧版。卸载会清除尚未同步的本机记录；已同步到 Worker 的打印扣减记录和云端偏好会在重新登录后恢复，偏好 JSON 本身不包含打印记录。

安装前在下载目录核对 SHA-256，结果应与校验文件首列一致（不区分大小写）。旧版校验文件中的 `artifacts/` 是构建目录，手动比较时只看首列。

```powershell
Get-FileHash .\yuliang-android.apk -Algorithm SHA256
Get-Content .\yuliang-android.apk.sha256
```

Linux 使用 `sha256sum yuliang-android.apk`，macOS 使用 `shasum -a 256 yuliang-android.apk`。

应用提供演示模式，可以在不登录拓竹账号的情况下查看主要界面和交互。

## 本地开发

### 环境要求

- Node.js 22+
- npm
- Chrome 或其他现代浏览器
- 可选：Cloudflare 账号，用于测试远程 Worker 绑定

### 安装

```bash
git clone https://github.com/Lycus0321/yuliang.git
cd yuliang
npm ci
```

### 启动

首次运行先生成 Web 静态资源：

```bash
npm run build:web
```

本地 Worker 需要 `SESSION_SECRET`。可从 `worker/.dev.vars.example` 复制为 `worker/.dev.vars`，再写入：

```text
SESSION_SECRET="replace-with-a-long-random-string"
```

`.dev.vars` 已被 `.gitignore` 忽略，不要提交真实密钥。

分别在两个终端启动 Worker 和 Expo：

```bash
npm run worker:dev
npm run web
```

访问地址：

```text
Expo Web：http://localhost:8081
Worker：http://localhost:8787
```

Expo Web 运行在 `8081` 端口时，前端会把 `/api/*` 请求直接发往 `http://<当前主机>:8787`，不是 Expo 代理转发；Worker 已允许 localhost 开发环境跨域。其他端口默认请求同源 `/api/*`。

## 自部署到 Cloudflare

Web/PWA 的登录、会话、API 代理和打印记账依赖 Cloudflare Worker；页面本身可以由自建服务器或 Workers Static Assets 托管。Android/iOS 的拓竹数据读取直接连接拓竹 API，打印扣减记录与云端偏好同步使用 Worker。

### 方式一：当前线上配置（自建静态服务器 + Worker API）

`yuliang.lykkk.fun` 的网页由自建服务器提供，DNS 记录需开启 Cloudflare 代理。`worker/wrangler.jsonc` 只将 `yuliang.lykkk.fun/api/*` 路由到 `yuliang-filament`。保留现有 DNS 记录和 `SESSION_SECRET`，不要把整个域名绑定为 Worker 自定义域名。

先运行 `npm run build:web` 确保 `dist/web` 存在，再运行 `npm run worker:deploy` 更新 Worker；首页仍由自建服务器提供，前端改动需要把新的 `dist/web` 单独同步到服务器。部署后检查 `/api/health` 是否返回 `{"ok":true}`，仅检查首页无法判断登录接口是否正常。

### 方式二：独立部署（Cloudflare 同时托管网页和 API）

以下步骤演示由 Cloudflare Workers + Static Assets 同时托管网页和 API。它与当前线上配置不同：示例使用整站 `custom_domain`，当前仓库配置使用 `zone_name` 路由且只接管 `/api/*`。

#### 1. 创建所需资源

| 资源 | 是否必需 | 说明 |
|---|---|---|
| Cloudflare Worker | 是 | 提供 `/api/*` 代理并托管 PWA |
| Workers Static Assets | 是 | 通过 `ASSETS` binding 自动托管 `dist/web` |
| Durable Object（SQLite） | 是 | 由迁移自动创建，串行处理 Web 料盘写入并保存打印记账状态 |
| `SESSION_SECRET` | 是 | 加密 Web 会话 Cookie 的 Worker Secret |
| Rate Limiting binding | 推荐 | 限制登录、验证码和 TFA 尝试频率 |
| Custom Domain | 可选 | 使用自己的域名访问 PWA |
| D1 / KV / R2 / Queues | 否 | 当前项目不使用这些资源 |

#### 2. 登录 Cloudflare

```bash
npx wrangler login
```

#### 3. 修改 Worker 配置

如果按本方式独立部署，编辑 `worker/wrangler.jsonc`，至少修改 Worker 名称和域名：

```jsonc
{
  "$schema": "../node_modules/wrangler/config-schema.json",
  "name": "your-yuliang",
  "main": "src/index.ts",
  "compatibility_date": "2026-10-20",
  "routes": [
    {
      "pattern": "filament.example.com",
      "custom_domain": true
    }
  ],
  "durable_objects": {
    "bindings": [{ "name": "SPOOL_WRITES", "class_name": "SpoolWrites" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["SpoolWrites"] }],
  "ratelimits": [
    {
      "name": "LOGIN_RATE_LIMITER",
      "namespace_id": "1001",
      "simple": {
        "limit": 10,
        "period": 60
      }
    }
  ],
  "assets": {
    "directory": "../dist/web",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  }
}
```

配置说明：

- `name`：Worker 名称，可按需修改。
- `routes.pattern`：替换为自己的域名。
- `custom_domain`：域名必须已托管在当前 Cloudflare 账号中，Wrangler 会自动创建对应 DNS 记录。
- 如果使用 `*.workers.dev` 地址，删除整个 `routes` 配置并设置 `"workers_dev": true`。
- `SPOOL_WRITES` 用 Durable Object 串行处理同一料盘的 Web 重量写入。部署时保留绑定和迁移配置，同时更新前端和 Worker。原生端仍直连拓竹，跨设备直连或其他客户端写入无法保证原子性。
- `ASSETS` 由静态资源绑定自动创建，不需要手动创建 KV。
- `LOGIN_RATE_LIMITER` 对应 Worker 中的限流 binding。如果当前账号或套餐不支持 Rate Limiting binding，可删除整个 `ratelimits` 配置；Worker 会在 binding 不存在时跳过限流，但安全性会下降。
- `run_worker_first` 确保 `/api/*` 始终进入 Worker，其余请求由静态资源处理。

PWA 必须与 Worker API 保持同源。当前 Worker 只允许 localhost 开发环境跨域，不建议把前端单独部署到另一个域名后调用该 Worker。

#### 4. 配置会话密钥

生成一个足够长的随机密钥。

PowerShell：

```powershell
$bytes = New-Object byte[] 48
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes)
```

macOS/Linux/Git Bash：

```bash
openssl rand -base64 48
```

写入 Cloudflare Worker Secret：

```bash
npx wrangler secret put SESSION_SECRET --config worker/wrangler.jsonc
```

不要把 `SESSION_SECRET` 写进 `wrangler.jsonc`、README 或任何提交到仓库的文件。更换该密钥会使现有 Web 登录会话全部失效。

#### 5. 构建并部署

```bash
npm run build:web
npm run worker:deploy
```

部署完成后可以检查健康接口：

```bash
curl https://filament.example.com/api/health
```

正常响应：

```json
{"ok":true}
```

Windows PowerShell 可使用 `Invoke-RestMethod https://filament.example.com/api/health` 或 `curl.exe`。

#### 6. 常见问题

**页面能打开，但登录或读取耗材报错**

确认 `SESSION_SECRET` 已通过 `wrangler secret put` 配置，并检查 Worker 日志：

```bash
npx wrangler tail --config worker/wrangler.jsonc
```

**自定义域名部署失败**

确认域名所在 Cloudflare Zone 与 Worker 属于同一个账号，或者暂时删除 `routes` 配置，使用 `*.workers.dev` 地址。

**修改了前端但线上没有变化**

独立部署方式下，先重新执行 `npm run build:web`，再执行 `npm run worker:deploy`；当前站点方式下，还需要把新的 `dist/web` 同步到自建服务器。只运行 `worker:deploy` 不会重新生成 Web 静态文件。

**是否需要配置 `EXPO_PUBLIC_SYNC_BASE`**

官方构建不需要，原生端默认连接 `https://yuliang.lykkk.fun`。自部署 Web/Worker 后，如 Android/iOS 要使用共享打印记录或云端偏好，请在构建原生端时把 `EXPO_PUBLIC_SYNC_BASE` 设置为自己的 Worker 地址。Web/PWA 始终使用当前域名下的同源 `/api/*`。

## Android APK

仅在 `master` 分支手动触发。发布前同步更新 `package.json`、`package-lock.json` 和 `app.json` 的版本，递增 `android.versionCode`。

在 GitHub Actions 仓库设置中配置已有的正式签名材料，不要提交到仓库：

- Secrets：`ANDROID_KEYSTORE_BASE64`（密钥库的 Base64）、`ANDROID_STORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。
- Variables：`ANDROID_CERT_SHA256`（正式签名证书的 SHA-256，64 位十六进制，不带冒号，不是 APK 文件哈希）。

缺少配置、证书指纹不匹配或检测到调试签名时，工作流不会上传安装包或发布 Release。

```bash
gh workflow run android-apk.yml --ref master
```

工作流使用构建提交创建 `v<version>` 标签（例如 `v1.1.21`），已有标签不覆盖。Latest Release 包含 APK 和按文件名生成的 SHA-256 校验文件。更新说明来自 `docs/releases/v<version>.md`，可通过 `release_notes` 补充；两者均缺省时使用最近一次提交标题。

本地验证 Android Bundle：

```bash
npm run export:android
```

如需发布到自己的仓库，请同步修改：

- `app.json` 中的 Android `package` 和 iOS `bundleIdentifier`。
- `.github/workflows/android-apk.yml` 中的 Release 配置。

## 验证

### 基础检查

```bash
npx tsc --noEmit
npm run worker:typecheck
node scripts/verify-weight-concurrency.mjs
node scripts/verify-preferences.mjs
node scripts/verify-print-tasks.mjs
node scripts/verify-native-sync.mjs
node scripts/verify-widget.mjs
npx expo-doctor
npm run build:web
node scripts/verify-update-notice.mjs
node scripts/verify-cloud-preferences.mjs
npm run export:android
```

构建 release APK 后，再检查 Android 小组件是否实际打进包：

```bash
node scripts/verify-android-widget-bundle.mjs
```

### Playwright 回归

覆盖登录、演示模式、耗材库、编辑、称重、目录、RFID、JSON 导入导出和响应式布局。

先分别在两个终端启动 `npm run worker:dev` 和 `npm run web`，再指定页面地址。Windows PowerShell：

```powershell
$env:APP_URL = "http://localhost:8081"
node scripts/verify-app.mjs
node scripts/verify-regressions.mjs
node scripts/verify-settings.mjs
node scripts/verify-unified-management.mjs
node scripts/verify-tare-mapping.mjs
node scripts/verify-linkage.mjs
node scripts/verify-review-regressions.mjs
node scripts/verify-save-integrity.mjs
```

macOS/Linux/Git Bash 将第一行替换为 `export APP_URL=http://localhost:8081`。

`scripts/` 还包含登录、打印记录、PWA、小组件和原型专项脚本。部分脚本默认端口或依赖不同（如 `8787`、`8150`、`8082`、`4173`），运行前查看脚本顶部的地址和启动说明。

## 项目结构

```text
yuliang/
├── .github/workflows/     GitHub Actions Android 构建
├── assets/                应用图标、启动图和小组件预览图
├── docs/screenshots/      README 使用的正式截图
├── plugins/               Expo 配置插件
│   └── widget-native/     Android 原生小组件资源与 HyperOS 兼容实现
├── prototype/             界面原型
├── public/                PWA Manifest、Service Worker 和图标
├── scripts/               构建、静态检查和 Playwright 验证脚本
├── src/
│   ├── app/               Expo Router 入口与页面路由
│   ├── components/        编辑、称重、颜色和目录管理组件
│   ├── screens/           登录、耗材库、打印记录和偏好设置
│   ├── widgets/           Android 小组件渲染、存储和后台任务
│   ├── api.ts             Worker / 原生 API 客户端
│   ├── consumption.ts     消耗计算
│   ├── printHistory.ts    打印记录状态与核对逻辑
│   ├── printTasks.ts      拓竹打印任务解析
│   ├── preferences.ts     本地偏好模型与持久化
│   ├── preferencesCatalog.ts 目录、皮重和颜色匹配规则
│   ├── spoolGroups.ts     AMS 置顶与材料类型分组
│   └── storage.ts         会话与重量记忆存储
├── worker/
│   ├── src/index.ts       Cloudflare Worker、API 代理和 Durable Object
│   └── wrangler.jsonc     Worker、静态资源、路由和限流配置
├── App.tsx                应用入口与全局状态
├── app.json               Expo 和原生端配置
├── eas.json               EAS 构建配置
└── package.json
```

`android/`、`dist/`、`artifacts/`、`.expo/`、`.wrangler/` 和 `node_modules/` 为生成目录或本地产物，均不纳入版本管理。

## 安全与隐私

- Web 端拓竹访问令牌由 Worker 使用 AES-GCM 加密后写入 HttpOnly Cookie，不暴露给页面 JavaScript。
- Web 端 `localStorage` 不保存拓竹访问令牌；其中的会话记录仅包含地区、邮箱和演示标记等元数据。
- Android/iOS 令牌保存在系统安全存储中。
- 项目不建立自建业务数据库；Web 与 Android/iOS 的打印扣减状态、云端偏好使用 Cloudflare Durable Object（SQLite）保存。
- 项目不读取或接管打印机本地 MQTT。
- JSON 导出的本地偏好不包含账号凭据。
- 公告检查直接访问 GitHub 公开接口，不发送拓竹凭据、耗材或打印记录。公告缓存与已读版本保存在本地，无需系统通知权限。
- Web 与 Android/iOS 的打印扣减记录、云端偏好保存在按地区与账号隔离的 Durable Object。原生端首次使用同步时会把拓竹令牌通过 HTTPS 发给 Worker 验证，换取 30 天有效的 Worker 同步令牌并存入 SecureStore；Worker 不保存或记录拓竹令牌。
- 请只使用自己的 Bambu 账号，并自行评估非官方接口的使用风险。

## 已知限制

- 拓竹接口为社区逆向结果，不是官方稳定 API。
- 不支持离线修改耗材。
- 本地偏好不会自动跨设备同步。
- RFID 强制修改可能被 Studio、Handy 或实体标签数据覆盖。
- iOS 尚未完成 TestFlight 和 App Store 发布。
- Android 当前通过 GitHub Release 分发，尚未上架 Google Play。
- Cloudflare Rate Limiting binding 是否可用取决于账号和套餐。

## 参与贡献

欢迎提交 Issue 和 Pull Request：

- Issue：<https://github.com/Lycus0321/yuliang/issues>
- Pull Request：<https://github.com/Lycus0321/yuliang/pulls>

提交前至少执行 `npx tsc --noEmit`、`npm run worker:typecheck` 和 `npm run build:web`。

## License

本项目基于 [MIT License](https://github.com/Lycus0321/yuliang/blob/master/LICENSE) 开源。

Bambu Lab、Bambu Studio 和 Bambu Handy 是其权利人的商标或产品名称。本项目与 Bambu Lab 无隶属或官方合作关系。
