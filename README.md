# CET Focus · 四六级专注背单词

面向 CET-4 / CET-6 考生的**本地优先 + 云端同步**背词 Web 应用。暗黑专注风界面，桌面端键盘快捷键全流程，移动端拇指操作区。未登录即可完整使用，登录后本机数据自动与云端双向合并。

> 线上地址：**https://chenhb.shop**（部署结构、运维命令、回滚方式见 [DEPLOY.md](./DEPLOY.md)）

## 快速开始

```bash
# 1. 安装依赖（postinstall 会自动 prisma generate）
npm install

# 2. 初始化数据库并写入内置词库（130 个四六级核心词条）
npx prisma db push
npx prisma db seed

# 3. 启动开发服务器
npm run dev      # http://localhost:3000
```

可选：

```bash
npm run build        # 生产构建
npm run start        # 运行生产构建
npm run typecheck    # tsc --noEmit
npm test             # SRS / CSV 解析单元测试（vitest）
npx prisma studio    # 查看云端数据
```

> Seed 会创建演示账号 `demo@cet.focus / demo1234`，也可以直接注册新账号。
> 即使不执行 seed，前端也会自动回退到打包内置的词库数据，游客模式依旧开箱可用。

## 环境变量

复制 `.env.example` 为 `.env`，最小配置：

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DATABASE_URL` | Prisma 连接串，默认 SQLite | `file:./dev.db` |
| `AUTH_SECRET` | JWT 签名密钥，生产环境务必更换 | dev 值 |
| `AI_API_KEY` | OpenAI 兼容接口 Key，留空则启用内置示例模式 | 空 |
| `AI_BASE_URL` | 接口地址（OpenAI / DeepSeek / 任意代理） | `https://api.openai.com/v1` |
| `AI_MODEL` | 模型名 | `gpt-4o-mini` |

未配置 `AI_API_KEY` 时，AI 实验室会展示提示条并返回**基于内置词库的高质量示例响应**（真实例句 + 翻译 + 词根提示），所有交互闭环可用。

**切换到 PostgreSQL**：把 `prisma/schema.prisma` 的 `provider` 改为 `postgresql`，设置 `DATABASE_URL`，再执行 `npx prisma db push` 即可（Schema 未使用任何 SQLite 专属特性，Json 字段统一以字符串存储）。

## 功能地图

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 今日概览 | `/` | 进度环、连续打卡、已掌握数、30 天热力图、薄弱词 |
| 卡片记忆 | `/learn/cards` | 单词/音标 → 展开释义、词根、记忆法、双语例句 → 三档评分 + 下次间隔预览 |
| 拼写听写 | `/learn/spelling` | 中文释义 + 自动发音，逐字母实时对错高亮、按键音效、震动、提示、错误震动 |
| 刷题巩固 | `/learn/quiz` | 四选一词义速测 + 真题风格语境填空，即时解析、答错入错题本并降低熟悉度 |
| 生词/错题本 | `/notebook` | 自动收录 + 收藏、按错误次数筛选、三种模式专项复习入口、CSV 导出 |
| 词书与设置 | `/decks` | 切换 CET-4/CET-6、每日新词/复习上限、发音口音、音效、CSV/TXT 导入、账号与同步 |
| AI 助记实验室 | `/lab` | 单词实时造句（例句/翻译/搭配/写作提示）、5~10 个生词串联故事（高亮 + 中文对照 + 朗读） |

### 键盘快捷键

| 键 | 作用 |
| --- | --- |
| `1` / `2` / `3` | 评分：不认识 / 模糊 / 认识 |
| `Space` | 翻转卡片 / 下一题 |
| `Enter` | 显示答案、提交拼写、进入下一题 |
| `Tab` | 重听发音 |
| `A`–`D` / `1`–`4` | 刷题选择选项 |
| `?` | 打开快捷键说明 |
| `Esc` | 关闭弹窗 |

## 架构

```
prisma/
  schema.prisma        User / Word / UserWordProgress / CustomDeck / StudyLog / UserSettings
  seed.ts              写入内置词库 + 演示账号
  seed-data/           cet4.ts(65) / cet6.ts(65) 真实词条（音标、词根、记忆法、双语例句、语境题）
src/
  app/
    api/auth/*         注册 / 登录 / 登出 / 会话（JWT + bcrypt，httpOnly Cookie）
    api/words          词库拉取（数据库不可用时返回空数组，前端自动回退内置数据）
    api/sync           双向同步（Last-Write-Wins，按 updatedAt 合并）
    api/ai/sentence    单词造句（OpenAI 兼容 SDK，未配置则返回内置示例）
    api/ai/story       生词串联故事
  components/          shell(侧边栏/底栏/顶栏) · study(卡片/评分/拼写/刷题) · ui(基础组件)
  hooks/               useStudySession · useStudyQueue · useSpeech · useKeySound · useHotkeys
  lib/
    srs.ts             SM-2 引擎（easeFactor / interval / repetitions / nextReviewAt / status）
    db/dexie.ts        IndexedDB Schema
    db/repo.ts         本地仓储层（进度、生词本、词书、日志、设置）
    db/bootstrap.ts    词库装载：本地缓存 → 服务端 → 打包内置数据
    csv.ts             CSV/TXT 解析（引号、表头、去重、错误行）
    ai.ts              大模型调用 + 内置 Mock 生成器
    sync.ts            客户端同步编排
  store/app.ts         Zustand 全局状态（设置、词库、进度、同步状态）
tests/                 srs.test.ts · csv.test.ts
```

### 存储与同步

- **游客模式**：词库缓存、学习进度、生词本、自定义词书、学习日志全部写入 IndexedDB（Dexie）。
- **登录后**：`/api/sync` 先推送本机全量快照，服务端按 `(userId, book, word)` / `(userId, date)` 唯一键逐条比较 `updatedAt`，只接受更新的写入；随后拉回服务端全量数据，客户端同样按时间戳合并。顶栏实时显示 `已同步 / 同步中 / 离线`。
- 任何学习行为都会在本地立即落盘，并在 2.5 秒防抖后静默同步，离线时自动标注「离线」，恢复网络后手动或自动重试。

### SRS 规则（SM-2）

| 评分 | SM-2 quality | 行为 |
| --- | --- | --- |
| 不认识 | 1 | 重复次数归零，10 分钟后重学，加入本次会话队尾（每词最多 2 次） |
| 模糊 | 3 | 通过但间隔收窄（间隔 × max(1.2, EF×0.6)），EF 下降 |
| 认识 | 5 | 间隔 1 → 6 → interval×EF 递增，EF +0.1（下限 1.3） |

`interval ≥ 21 天` 且通过时标记为 `mastered`（已掌握）。新卡与复习卡按「每 4 张复习穿插 1 张新词」编织今日队列。

## 已验证

- `npm run build` 零报错、`tsc --noEmit` 零报错
- `npm test`：SRS 算法 14 项断言 + CSV 解析 6 项断言全部通过
- 浏览器实测：卡片/拼写/刷题三模式评分与错题回流、自定义词书导入与复习、AI 示例与故事、游客 → 注册/登录 → 云端合并 → 清空本地后自动恢复、移动端 375px 无横向溢出
