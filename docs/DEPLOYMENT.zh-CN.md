# GitHub Pages 与 Cloudflare 独立部署

前端目标：`https://wenhao-wong.github.io/wow-item-atlas/`。物品地址使用 `#/item/物品ID`，可直接打开、刷新、转发，并支持浏览器前进后退，不依赖 GitHub Pages 的服务端路由。

已部署的独立后台：`https://wow-item-atlas-api.walter-private.workers.dev`。公共地址写在 `frontend/deployment.json`，不含任何秘密。仓库配置变量 `ATLAS_API_BASE` 可覆盖默认值。

后台使用自己的 Cloudflare Workers + D1，浏览器仅请求该独立后台。旧 Sites 服务不作为代理，不把旧平台域名写入 Pages 的构建配置。后续拍卖行价格可新增后台接口与独立数据表。

## Claude 自动访问限制

前端和 Worker 共用 `lib/claude-agents.mjs`，仅匹配 [Anthropic 公布的抓取标识](https://support.claude.com/en/articles/8896518) 和 [托管浏览器标识](https://support.claude.com/en/articles/18234133)。命中时，前端停止挂载应用，Worker 在查询数据库或调用外部服务之前返回 HTTP 403。Worker 的根路径 `/robots.txt` 保留公开读取，只对这些标识声明禁止抓取。

GitHub Pages 项目位于子路径，仍会提供静态 HTML 和脚本。项目无法单独设置主机根目录的 `/robots.txt`。规则依据请求自报的 User-Agent，无法识别隐藏标识的访问。普通访客和其他爬虫继续适用原有规则。

### 查看拦截次数

在已登录 Wrangler 的项目目录运行 `npm run stats:claude`，查看北京时间今日、近 7 天（含今日）和累计次数，以及各标识的分项。命令只读远端 D1，不提供公开统计接口。首次部署前只需为计数器执行一次建表命令。

```sh
npx wrangler d1 execute DB --remote --config backend/wrangler.jsonc --file backend/migrations/0003_claude_blocks.sql
```

Worker 每次因 Claude 标识拒绝请求时，在后台对当天的对应计数加一。前端拦截时仅发一次不带凭据和来源页的 HEAD 请求，仍由 Worker 核对标识。统计表仅保存日期、标识和次数，不保存 IP、完整 User-Agent、来源页或查询内容。正常访问和读取 `/robots.txt` 不增加计数。未执行脚本、遵守禁止抓取声明而未请求接口、请求未送达或 D1 写入失败时无法计数。统计失败不影响拦截。

## 后台

1. 使用已验证邮箱的 Cloudflare 账号，执行 `npx wrangler login`。生产只需账号读取、Worker 脚本写入与 D1 权限，不需要 DNS、邮件或付款权限。
2. 复制 `backend/wrangler.example.jsonc` 为被忽略的 `backend/wrangler.jsonc`。
3. 创建 D1：`npx wrangler d1 create wow-item-atlas`，将返回的数据库 ID 填入本地配置。
4. 运行迁移：`npx wrangler d1 migrations apply DB --remote --config backend/wrangler.jsonc`。
5. 在 Cloudflare Workers 的账号设置中选定不含私人账号标识的 `workers.dev` 子域。后台默认地址格式为 `wow-item-atlas-api.你选的子域.workers.dev`，以实际部署返回地址为准。
6. 用 `npx wrangler secret put 名称 --config backend/wrangler.jsonc` 设置独立随机的 `IMPORT_TOKEN`（至少 32 字符）。秘密不能写入仓库、网页、构建变量或文档。
7. 可选：配置发信服务后，页面提交的「修改建议 / 资料补充」由后台直接发到维护邮箱。设置 `RESEND_API_KEY` 与已验证发件地址 `SUGGEST_FROM`（Resend 兼容接口）；`SUGGEST_TO` 可覆盖收件邮箱，默认 `598449724@qq.com`。未配置时后台返回邮件草稿，由浏览器邮件客户端发出。
8. `FRONTEND_URL` 使用完整前端根地址（末尾 `/`）。网站不登录、不在线编辑资料，后台不再需要 GitHub OAuth 或会话密钥。
9. `npm run deploy:api`，检查 `/health`。正常返回 `{ "ok": true, "service": "wow-item-atlas-api" }`，并验证正确前端 Origin 的 CORS 响应。

首批 `data/seed.json` 与商人位置补充可留在部署机，被 Worker 构建带入；它们继续排除在公开仓库之外。克隆后的空资料也能按 ID 在线查询。

## GitHub Pages

1. 仓库 Settings → Pages → Build and deployment → Source 选择 **GitHub Actions**。
2. 默认使用 `frontend/deployment.json` 的独立 API 地址，无需填写变量。需要更换后台时，可在 Settings → Secrets and variables → Actions → Variables 添加非秘密变量 `ATLAS_API_BASE` 覆盖，值为实际 API 的 HTTPS 根地址，不带路径。
3. 推送 `main` 触发 `.github/workflows/pages.yml`。它验证测试、类型与构建，然后发布 `dist/pages`。没有有效独立 API 地址时流程会停止，避免发布一个无法查询的入口。
4. 检查工作流的实际 Pages URL 和网页。测试搜索、成品/材料/图纸跳转、复制链接后刷新，以及「提交修改建议」弹窗。

Pages 只包含公共 API 地址与客户端代码，不包含导入凭据、发信密钥、D1 绑定或首批私有资料文件。

## 修改建议与资料补充

网站不登录、不在线编辑资料。页面提交的内容经 `POST /api/suggest` 校验（类型、5–2000 字内容、可选物品 ID/名称/联系方式/页面地址）后转发到维护邮箱：

- 配置 `RESEND_API_KEY` 与 `SUGGEST_FROM` 时由后台直接发信，返回 `{ "sent": true }`。
- 未配置时返回 `{ "sent": false, "fallback": { to, subject, body } }`，前端用 `mailto:` 打开邮件客户端，由用户确认发送。

公共资料库导入使用独立导入凭据，见 [DSH 配方导入说明](RECIPE_IMPORT.zh-CN.md)。导入凭据无 Cloudflare 管理权。

## 本地开发

```sh
npm ci
npm run setup:local
```

本地配置同样使用 `backend/wrangler.jsonc`。用本地 D1 运行迁移：

```sh
npx wrangler d1 migrations apply DB --local --config backend/wrangler.jsonc
npm run dev:api
```

另一个终端启动前端：

```sh
ATLAS_API_BASE=http://127.0.0.1:8787 npm run dev:pages
```

本地后台的 `EXTRA_ALLOWED_ORIGINS` 设为 `http://127.0.0.1:5174`。生产配置不添加开发 Origin。

验证：`npm test`、`npm run typecheck`、`npm run build:pages`。原有 `npm run dev` / `npm run build` 保留用于旧 Sites 版本维护，不代表 GitHub Pages 部署方式。

## 2026-12-08 维护状态

- 当前未配置 `RESEND_API_KEY` 与 `SUGGEST_FROM`，有效建议返回邮件草稿，由用户在邮件客户端确认发送；网站不会自动投递。不能将返回草稿或打开邮件客户端报告为邮件已送达。
- 启用自动发信前，需准备 Resend 密钥和已验证域名对应的发件地址。仅在本机交互输入：

```sh
npx wrangler secret put RESEND_API_KEY --config backend/wrangler.jsonc
npx wrangler secret put SUGGEST_FROM --config backend/wrangler.jsonc
```

设置后用明确标注的维护测试建议向 `598449724@qq.com` 发送一次，并让收件人确认收到；服务商接受请求也不等于最终送达。不要把密钥写入代码、配置示例或聊天。本轮没有配置这些凭据、没有真实投递邮件。

接口冒烟验证（不登录、不写物品；默认只提交无效建议验证校验）：

```sh
node scripts/test-api.mjs --api https://wow-item-atlas-api.walter-private.workers.dev
```

追加 `--submit-suggestion` 会提交一条标注为维护测试的有效建议；若已配置发信服务，可能真实发信，执行前应有明确发送授权。

### 旧数据库表清理：等待确认

2026-12-08 只读核查：`entries` 1 行、`revisions` 1 行、`oauth_states` 0 行、`oauth_handoffs` 0 行。当前运行代码无这些表的读取或写入路径；历史迁移仍留作历史记录。

删除会移除旧个人资料和修改记录，尚未执行。确认后先单独备份这四张表及其结构到被忽略的 `backups/`，核对可恢复，再仅删除这四张表。不得删除或改写任何 `catalog_*` 表（包括 `catalog_imports`），也不动 `d1_migrations` 或 Cloudflare 内部表。清理前后核对公共表行数与内容摘要、健康和查询接口。不要在未经确认时新增会自动执行删除的迁移。
