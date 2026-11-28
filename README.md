# dove · 飞鸽传书，阅后即焚

![Node](https://img.shields.io/badge/node-%E2%89%A520-14b8a6)
![Express](https://img.shields.io/badge/express-5.x-06b6d4)
![ESM](https://img.shields.io/badge/modules-ESM-3b82f6)
![License](https://img.shields.io/badge/license-ISC-f59e0b)

一个极简的**一次性信件**服务：写下内容，选择有效期，生成链接或二维码，
对方打开一次后服务端立即删除；超过有效期未读也会自动销毁。

信件采用**端到端加密**：解密密钥在浏览器随机生成，只存在于链接的 `#` 片段中，
服务器只保存密文，即使拿到全部存储文件也无法还原内容。

> 一封信，只读一次，到期即焚；密钥只在链接里，服务器也不知道。

<p align="center">
  <img src="./dove.png" alt="dove 写信访客界面预览" width="860" />
</p>

---

## 特性

- **阅后即焚**：读取接口在返回密文后立即删除文件，刷新或再次访问只会提示「信件已销毁」。
- **端到端加密**：浏览器本地使用 AES-256-GCM 加解密，密钥只放在 URL 的 `#` 片段中，不会发送给服务器。
- **到期自动销毁**：创建时选择 1 小时 / 1 天 / 3 天 / 7 天有效期，服务端每分钟清理过期信件。
- **原子认领**：读取前先原子重命名文件，多个请求同时到达也只有一个人能读到。
- **原子写入**：先写临时文件再重命名，避免读到半截内容。
- **随机 ID**：使用 `crypto.randomBytes(16)` 生成 128 位十六进制 ID 作为文件标记，不可枚举。
- **PWA**：可添加到桌面 / 主屏幕，带离线应用外壳（Service Worker）。
- **ES Modules**：前后端统一使用 ES Module，前端按职责拆分模块。
- **现代界面**：青色为主，蓝 / 绿 / 黄点缀；信纸纹理输入框、玻璃拟态卡片、渐变光晕。
- **三态主题**：白天模式 / 黑暗模式 / 跟随系统，可随时切换并记忆。
- **性能友好**：gzip 压缩、ETag 协商缓存、静态资源缓存策略、异步文件 IO。
- **零数据库**：纯文件存储，部署简单，数据目录可直接挂载。
- **容器友好**：精简 Alpine 镜像、内置 `HEALTHCHECK`。

---

## 快速开始

要求 **Node.js ≥ 20**。

```bash
# 安装依赖
npm install

# 启动服务
npm start
```

启动后访问 <http://localhost:8686>。终端会同时打印局域网可访问地址。

> **端到端加密需要安全上下文**：浏览器只在 HTTPS 或 localhost 下提供 Web Crypto。
> 通过 `http://局域网IP:8686` 访问时，页面会提示不支持加密；请在前面加一层 HTTPS
> 反向代理（参考文末 Nginx 示例）后再使用。

开发时使用文件监听模式：

```bash
npm run dev
```

---

## Docker 部署

### 直接运行

```bash
docker build -t dove .

docker run -d \
  --name dove \
  -p 8686:8686 \
  -v /home/dove:/home/dove \
  --restart unless-stopped \
  dove
```

也可以直接拉取 GitHub Actions 构建并推送到 GHCR 的多架构镜像（amd64 / arm64）：

```bash
docker run -d \
  --name dove \
  -p 8686:8686 \
  -v /home/dove:/home/dove \
  --restart unless-stopped \
  ghcr.io/zxecsm/dove:latest
```

### 使用 GitHub Actions 构建镜像

仓库内置了手动构建工作流 `.github/workflows/docker-push.yml`：

1. 打开仓库的 **Actions → Push Docker Image (Manual) → Run workflow**；
2. 工作流会构建 `linux/amd64` 与 `linux/arm64` 双架构镜像；
3. 推送至 GitHub Container Registry（GHCR）：
   - `ghcr.io/<owner>/dove:latest`
   - `ghcr.io/<owner>/dove:<日期>-<commit>`（例如 `20261128-a1b2c3d`）

构建使用 GitHub Actions 缓存（`type=gha`），重复构建会明显更快。
首次构建后如果 GHCR 包是私有的，请在包的设置中改为 Public，
或先执行 `docker login ghcr.io` 再拉取。

### docker compose

```yaml
services:
  dove:
    build: .
    container_name: dove
    ports:
      - '8686:8686'
    volumes:
      - ./data:/home/dove
    environment:
      - PORT=8686
      - DATA_DIR=/home/dove
    restart: unless-stopped
```

数据目录中会保存加密后的待读取信件与错误日志，请按需挂载与备份。

---

## 环境变量

| 变量       | 默认值     | 说明                                                               |
| ---------- | ---------- | ------------------------------------------------------------------ |
| `PORT`     | `8686`     | 监听端口                                                           |
| `HOST`     | `0.0.0.0`  | 监听地址                                                           |
| `DATA_DIR` | 自动探测   | 数据目录。优先使用该变量；否则若 `/home/dove` 存在则用它，最后回退到项目内 `./data` |

> 服务端不保存任何加密密钥，因此没有可配置的 `DOVE_SECRET`。

---

## 使用流程

1. 在首页写下内容，选择有效期（1 小时 / 1 天 / 3 天 / 7 天）。
2. 点击「创建信封」，浏览器在本地加密后生成一次性链接和二维码。
3. 把链接或二维码发给对方。**链接中包含解密密钥**，请通过可信渠道发送。
4. 对方点击「打开信封」后，浏览器取回密文并在本地解密，同时服务端删除密文。
5. 再次打开链接只会提示「信件已销毁」；超过有效期未读则提示「信件已过期」。

---

## 端到端加密设计

```text
浏览器                                     服务端
  │  1. 生成随机密钥 K（256 位）              │
  │  2. AES-256-GCM 加密内容 → 密文 C         │
  │  3. POST /w { data: C } ────────────────▶ │
  │                                           │  4. 生成随机文件 ID，保存 { ID → C, expiresAt }
  │  5. 拼接链接 /#ID.K ◀──────────────────── │      （服务端不知道 K，也无法解密）
  │
  │  6. 对方打开链接，浏览器从 # 中取出 K
  │  7. GET /r?id=ID ───────────────────────▶ │
  │                                           │  8. 返回 C 并销毁文件
  │  9. 本地用 K 解密 C → 明文                 │
```

- 密钥使用 `crypto.getRandomValues` 在浏览器生成，只写入 URL 的 `#` 片段。
- **URL 的 `#` 片段不会随 HTTP 请求发送**，因此服务器、反向代理、访问日志都看不到密钥。
- 服务端只保存 `{ v, data: 密文, expiresAt }`，即使数据目录被完整拿走，也只能得到密文。
- 文件 ID 由服务端随机生成（128 位），只用于定位密文，本身不是秘密。
- 加密算法为 AES-256-GCM，自带完整性校验；密钥或密文被改动会直接解密失败。

> 请务必记住：**链接就是密钥**。任何拿到完整链接的人都能读取一次；链接丢失或密钥部分被截断，
> 信件将无法恢复。端到端加密依赖 Web Crypto，需要 **HTTPS 或 localhost** 环境；
> 通过普通 HTTP + IP 访问时会提示当前环境不支持加密。

---

## API

所有接口返回 JSON：

```json
{ "code": 0, "data": "..." }
```

`code = 0` 表示成功，`code = 1` 表示业务失败（HTTP 状态码仍可能是 200）。

> `data` 字段对服务端而言始终是**不透明的密文**，服务端不解析、不解密。

### 创建信件

```http
POST /w
Content-Type: application/json

{ "data": "<客户端加密后的密文>", "ttl": 86400 }
```

`data` 为浏览器 AES-256-GCM 加密后的 base64url 密文；
`ttl` 为有效期（秒），可选，范围 60 ~ 2592000（30 天），默认 86400（1 天）。

成功响应：

```json
{
  "code": 0,
  "data": "5fe38607b6d97c904a567541e30d378b",
  "expiresAt": 1795948800000,
  "ttl": 86400
}
```

限制：

- `data` 不能为空
- 请求体最大 5 MB
- 前端文本框限制 20000 字符（加密后约 27 KB）

### 读取并销毁信件

```http
GET /r?id=5fe38607b6d97c904a567541e30d378b
```

成功响应：

```json
{ "code": 0, "data": "<密文>", "expiresAt": 1795948800000 }
```

客户端拿到密文后，用链接 `#` 中的密钥在本地解密。

信件不存在或已被读取：

```json
{ "code": 1, "data": "信件已销毁" }
```

信件已超过有效期：

```json
{ "code": 1, "data": "信件已过期" }
```

### 健康检查

```http
GET /healthz
```

```json
{ "status": "ok", "uptime": 42 }
```

### 命令行示例

```bash
# 创建一个不透明密文（服务端不关心内容格式，原样保存与返回）
curl -X POST http://localhost:8686/w \
  -H "Content-Type: application/json" \
  -d '{"data":"BASE64URL_CIPHERTEXT","ttl":3600}'

# 读取（只能成功一次）
curl "http://localhost:8686/r?id=上一步返回的id"
```

---

## 目录结构

```text
dove/
├── app.js                 # Express 服务端（ESM、密文存储与过期清理）
├── package.json
├── Dockerfile
├── static/
│   ├── index.html         # 页面结构
│   ├── manifest.webmanifest # PWA 清单
│   ├── sw.js              # Service Worker（离线外壳）
│   ├── css/
│   │   ├── index.css      # 主题变量与全部样式
│   │   ├── iconfont.css   # 图标字体
│   │   └── consolas.ttf
│   ├── img/
│   │   ├── logo.png
│   │   ├── icon-192.png
│   │   ├── icon-512.png
│   │   ├── icon-maskable-512.png
│   │   └── apple-touch-icon.png
│   └── js/
│       ├── index.js       # 入口：视图、链接解析与交互
│       ├── api.js         # 接口封装（超时 / 错误处理）
│       ├── crypto.js      # 端到端加密（AES-256-GCM）
│       ├── ui.js          # Toast、进度条、剪贴板、三态主题
│       ├── theme-init.js  # 首屏前恢复主题，避免闪白
│       └── qr.js          # jr-qrcode（已改写为 ESM，按需加载）
└── data/                  # 本地运行时数据（自动创建，已忽略）
    ├── data/              # 待读取信件（服务端只有密文）
    └── err.log            # 错误日志
```

---

## 设计说明

主色调为**青**，搭配蓝、绿、黄作为功能色与点缀色：

| 角色     | 色值                | 用途                             |
| -------- | ------------------- | -------------------------------- |
| 主色·青  | `#14b8a6` / `#0f766e` | 品牌渐变、主按钮、链接、焦点态   |
| 辅色·蓝  | `#3b82f6`           | 渐变收尾、二维码光晕             |
| 辅色·绿  | `#22c55e`           | 成功提示、「已封装」状态         |
| 辅色·黄  | `#f59e0b`           | 警告提示、信封火漆印             |

- 所有颜色集中在 `static/css/index.css` 顶部的 CSS 变量中，改主题只需改变量。
- 支持 **白天模式 / 黑暗模式 / 跟随系统** 三种模式，页面右上角切换，选择会保存在 `localStorage`。
- 写信输入框使用信纸纹理（`repeating-linear-gradient` 的横线），配合等宽字体还原手写信纸的观感。
- 支持 `prefers-reduced-motion`，对动效敏感的用户会自动降级动画。
- 移动端单列布局，按钮与二维码自适应；GitHub 入口与项目介绍统一放在页脚。

---

## 性能与实现细节

- **压缩**：`compression` 中间件对大于 1 KB 的响应启用 gzip。
- **缓存**：HTML / CSS / JS / manifest 使用 `no-cache` + ETag 协商缓存，升级后不会拿到旧界面；
  图片与字体缓存 1 天并标记 `immutable`；信件接口使用 `Cache-Control: no-store`。
- **PWA**：Service Worker 预缓存应用外壳，导航与 CSS / JS 网络优先，图片缓存优先；
  `/r` 与 `/healthz` 永远不缓存，避免信件内容进入磁盘缓存。
- **文件 IO**：全部使用 `fs/promises`，不阻塞事件循环。
- **并发安全**：读取时先 `rename` 认领文件，天然避免重复读取。
- **端到端加密**：浏览器使用 AES-256-GCM（12 字节随机 IV + 128 位认证标签）加密，
  密钥仅存在于 URL 的 `#` 片段；服务端只校验密文长度，不具备解密能力。
- **过期清理**：服务端每分钟扫描一次数据目录，删除超过 `expiresAt` 的信件。
- **异常恢复**：启动时清理残留的 `.tmp` / `.claim` 文件。
- **安全响应头**：CSP、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`。

---

## 安全与边界

- 信件在浏览器端完成 **AES-256-GCM 加密**后才上传，服务端只保存密文；
  即使数据目录、备份或磁盘被完整拿走，没有链接中的密钥也无法还原内容。
- 解密密钥只存在于 URL 的 `#` 片段，浏览器不会把它发送给服务器；
  但这也意味着 **链接就是密钥**：任何拿到完整链接的人都能读取一次，请通过可信渠道发送。
- 服务端只保存文件 ID、密文和过期时间；不保存密钥，也没有可解密的“后门”。
- 读取成功后密文立即删除，超过有效期也会自动清理。
- 如果密钥部分被修改或截断，AES-GCM 完整性校验会失败，页面会提示「解密失败」；
  此时密文已被取出并销毁，信件无法恢复。
- PWA 的 Service Worker 不会缓存 `/r` 接口，信件接口同时返回 `Cache-Control: no-store`，
  内容不会留在浏览器或代理缓存中。
- 公网部署建议：
  - 使用 Nginx / Caddy 反向代理并启用 HTTPS。Web Crypto 与 Service Worker 都需要
    HTTPS 或 localhost，通过普通 HTTP + 局域网 IP 访问时无法加解密；
  - 限制请求体大小与访问频率；
  - 定期检查数据目录与 `err.log`。

Nginx 反向代理示例：

```nginx
server {
    listen 443 ssl http2;
    server_name dove.example.com;

    location / {
        proxy_pass http://127.0.0.1:8686;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 常见问题

**打开链接提示「信件已销毁」？**

信件只能读取一次。可能已经被打开过，或链接不完整。

**打开链接提示「信件已过期」？**

信件超过创建时选择的有效期，服务端已经自动清理。

**信件到期后会自动删除吗？**

会。服务端每分钟扫描一次数据目录，删除所有超过有效期的信件，无需人工干预。

**数据保存在哪里？**

默认是 `/home/dove`（Docker 场景）或项目下的 `./data`，可通过 `DATA_DIR` 指定。
其中 `data/data/` 存放待读取的信件密文，`err.log` 记录服务端异常。
服务端不保存任何解密密钥。

**服务器数据被别人拿到了，信会被看到吗？**

不会。服务端只有 AES-256-GCM 密文，密钥在链接的 `#` 片段中，从未发送给服务器。
拿不到完整链接就无法解密。

**链接丢了还能找回信件吗？**

不能。密钥只存在于链接里，服务端也没有备份，这是端到端加密的代价。
请在发送前确认链接完整，并提醒对方不要截断或修改链接。

**为什么用 HTTP + 局域网 IP 打开时提示不支持加密？**

浏览器只在 **HTTPS 或 localhost** 下提供 Web Crypto 能力。
通过普通 HTTP 访问时无法进行端到端加密，请配置 HTTPS 反向代理后再使用。

**如何安装为桌面应用 / 手机 App？**

用 Chrome / Edge 打开页面后选择「安装应用」，或在手机浏览器菜单中选择
「添加到主屏幕」。PWA 需要 HTTPS（`localhost` 除外）。

**如何修改端口？**

```bash
PORT=9000 npm start
```

**依赖管理使用哪个包管理器？**

统一使用 **npm**，仓库只保留 `package-lock.json`，请勿混用 pnpm / yarn 以免锁文件冲突。

---

## License

ISC
