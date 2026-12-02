# 线上部署说明

本文件记录一次真实生产部署的结构与运维方式，可作为同类「把 Next.js 应用塞进一台已经在跑别的东西的服务器」的参考。
示例站点：**https://chenhb.shop**（域名、IP、路径按你的环境替换）。

## 运行结构

```
浏览器
  │  https://<你的域名>  (TLS，复用服务器上已有的 Let's Encrypt 证书)
  ▼
nginx
  │  443 端口的 server（可能由服务器上既有的 SNI 多路复用器分发）
  │    include <既有反代配置>;        ← 原有服务路径，一行未改
  │    include /etc/nginx/cet-focus.locations.conf;  ← 本次新增，只接管 location /
  ▼
Next.js 15 (next start) 127.0.0.1:3200
  │  systemd 单元 cet-focus.service，用户 cetfocus
  ▼
Prisma + SQLite  /opt/cet-focus/prisma/prod.db
```

核心思路：**不碰 443/80 的既有拓扑，只在自己那一层加一个 location**。应用只监听回环地址，公网流量只能经 nginx 进来。

## 与原有服务的隔离

| 项目 | 处理方式 |
| --- | --- |
| 服务器上既有的反代/面板/隧道服务 | 完全未改动，未重启，配置文件原样保留 |
| nginx 的 443 SNI 多路复用 `stream` 配置 | 未改动 |
| 站点原有的 `^~` / 更长前缀反代路径 | 未改动；它们的优先级高于新增的 `location /`，行为与部署前一致（部署前后逐条实测状态码相同） |
| 端口 | 新增仅 `127.0.0.1:3200`（不对公网监听） |
| Node.js | 独立安装到 `/usr/local/lib/nodejs/node-v22.11.0-linux-x64`，不用 apt 的 nodejs 10，不替换系统包 |
| 唯一改动的既有文件 | 既有站点配置里增加一行 `include /etc/nginx/cet-focus.locations.conf;`，改动前备份为 `<原文件>.bak-<时间戳>` |

> 注意：若既有站点配置由某个面板程序生成，在面板里改动节点可能导致该文件被重写、新增的 include 丢失，
> 站点退回 nginx 默认页（App 进程本身不受影响）。恢复方式见文末「回滚 / 修复」。

## 目录与权限

| 路径 | 说明 |
| --- | --- |
| `/opt/cet-focus` | 应用根目录，属主 `cetfocus:cetfocus` |
| `/opt/cet-focus/.env` | 生产环境变量，权限 `600`，含 `AUTH_SECRET`、AI Key，勿外传 |
| `/opt/cet-focus/prisma/prod.db` | SQLite 数据库（已 seed 4963 个词条：CET-4 2612 + CET-6 2351） |
| `/opt/cet-focus/.next` | 生产构建产物 |
| `/opt/cet-focus/deploy.sh` | 重新部署脚本 |
| `/etc/nginx/cet-focus.locations.conf` | 站点根路径反代配置 |
| `/etc/systemd/system/cet-focus.service` | systemd 单元（已 enable，开机自启） |
| `/opt/cet-focus/backup.sh` + `/etc/cron.d/cet-focus-backup` | 每日 03:30 备份数据库到 `/opt/cet-focus-backup/`，保留最近 14 份 |

## 常用运维命令

```bash
systemctl status cet-focus           # 运行状态
systemctl restart cet-focus          # 重启应用
journalctl -u cet-focus -f           # 实时日志（AI 回落、错误都打在这里）
nginx -t && systemctl reload nginx   # 改完 nginx 配置后校验并热加载
curl -sI https://<你的域名>/ | head -3
```

重新部署（代码更新后）：

```bash
bash /opt/cet-focus/deploy.sh   # npm ci → prisma db push → next build → 重启 → 自检首页
```

> **Schema 变更必须走 `prisma db push`。** 升级到带 AI 助记缓存的版本时，`AiCache`
> 是新增表；跳过这一步不会报错，但缓存读写全部失败并回落到实时调用模型——功能看着正常，
> 只是每个词的例句每次都要重新生成（首次约 6 秒，且每次计费）。
> `deploy.sh` 里已含该步骤，手工部署时不要省略。
>
> 验证是否建表成功：
>
> ```bash
> sqlite3 /opt/cet-focus/prisma/prod.db ".tables" | tr ' ' '\n' | grep AiCache
> ```

## 环境变量

`/opt/cet-focus/.env`（`600`，仅 root 与服务用户可读）：

| 变量 | 值/说明 |
| --- | --- |
| `DATABASE_URL` | `file:/opt/cet-focus/prisma/prod.db` |
| `AUTH_SECRET` | `openssl rand -hex 32` 生成，JWT 签名用 |
| `AI_API_KEY` | OpenAI 兼容 Key（留空则进入内置示例模式） |
| `AI_BASE_URL` | 例如 `https://<你的 AI 网关>/v1` |
| `AI_MODEL` | 例如 `glm-5.3-flash` / `gpt-4o-mini` |
| `NODE_TLS_REJECT_UNAUTHORIZED` | 端点用自签证书时才需要设为 `0` |
| `TZ` | `Asia/Shanghai`（统计「今日」按北京时间） |

### AI 接口适配（踩坑记录）

某些 OpenAI 兼容中转会**丢弃 `response_format: { type: "json_object" }`**，模型直接返回 markdown 自由文本，
结构化解析全部失败、功能静默回落到内置示例。因此 `src/lib/ai.ts` 采用三级策略：

1. **function calling**（`tool_choice` 强制调用 `emit_vocab_sentence` / `emit_vocab_story`）——最稳，实测各家中转都支持；
2. 失败则退回纯文本 JSON 解析（剥离 ```json 代码块、截取花括号区间、失败重试一次）；
3. 仍失败则返回内置的高质量示例（`mock: true`），交互永远闭环。

另外请求侧加了 `timeout: 45s` / `maxRetries: 1`，并把失败原因写进 `console.error`（否则线上只能看到「AI 又没生效」）。

## 初始化（新机器重来一遍时）

```bash
# Node 22（不使用 apt 的 nodejs 10）
curl -fsSL -o /tmp/node.tar.gz https://nodejs.org/dist/v22.11.0/node-v22.11.0-linux-x64.tar.gz
mkdir -p /usr/local/lib/nodejs && tar -xzf /tmp/node.tar.gz -C /usr/local/lib/nodejs
for b in node npm npx; do ln -sf /usr/local/lib/nodejs/node-v22.11.0-linux-x64/bin/$b /usr/local/bin/$b; done

# 应用
id cetfocus || useradd --system --create-home --home-dir /opt/cet-focus --shell /bin/bash cetfocus
cd /opt/cet-focus && npm ci && npx prisma db push && npx prisma db seed && npm run build
systemctl enable --now cet-focus
```

## 回滚 / 修复

```bash
# 1) 撤掉站点根路径接管（保留 App 进程，只是不再对外）
cp <原站点配置>.bak-<时间戳> /etc/nginx/conf.d/vap.conf     # 换回你自己的文件名
nginx -t && systemctl reload nginx

# 2) 完全停止应用
systemctl disable --now cet-focus

# 3) 面板重写站点配置后，把 include 加回来（幂等脚本）
grep -q cet-focus.locations.conf /etc/nginx/conf.d/<你的站点>.conf || \
  python3 - <<'PY'
p="/etc/nginx/conf.d/<你的站点>.conf"; s=open(p).read()
n="    include /opt/<既有服务>/nginx/locations.conf;"
open(p,"w").write(s.replace(n, n+"\n    include /etc/nginx/cet-focus.locations.conf;",1))
PY
nginx -t && systemctl reload nginx
```

## 验收记录

- 站点根路径 200，HTTP/2，证书校验通过；`http://` → 301 跳 HTTPS
- 全部页面 200：`/` `/learn/cards` `/learn/spelling` `/learn/quiz` `/notebook` `/decks` `/lab` `/login` `/register`
- 注册 → `/api/sync` 推送 → 另一个空客户端拉取，进度/日志/设置完整回传（LWW 合并正常），Cookie 为 `HttpOnly`
- `/api/words` 返回 130 条词库（当次部署的精编词库；词库扩充后为 4963 条，可用 `/api/words?count=1` 核对）；`/api/ai/sentence`、`/api/ai/story` 返回真实模型结果（`mock: false`）
- 既有反代路径部署前后状态码完全一致
- `systemctl is-enabled cet-focus` → enabled（开机自启）；进程重启后数据与登录态保持
- 浏览器实测：卡片评分 → IndexedDB 落库（SM-2 计算正确）→ 登录后顶栏显示「已同步」，云端确有对应行
