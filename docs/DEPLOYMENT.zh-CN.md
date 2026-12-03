# GitHub Pages 与 Cloudflare 独立部署

前端目标：`https://wenhao-wong.github.io/wow-item-atlas/`。物品地址使用 `#/item/物品ID`，可直接打开、刷新、转发，并支持浏览器前进后退，不依赖 GitHub Pages 的服务端路由。

已部署的独立后台：`https://wow-item-atlas-api.walter-private.workers.dev`。公共地址写在 `frontend/deployment.json`，不含任何秘密。仓库配置变量 `ATLAS_API_BASE` 可覆盖默认值。

后台使用自己的 Cloudflare Workers + D1，浏览器仅请求该独立后台。旧 Sites 服务不作为代理，不把旧平台域名写入 Pages 的构建配置。后续拍卖行价格可新增后台接口与独立数据表。

## 后台

1. 使用已验证邮箱的 Cloudflare 账号，执行 `npx wrangler login`。生产只需账号读取、Worker 脚本写入与 D1 权限，不需要 DNS、邮件或付款权限。
2. 复制 `backend/wrangler.example.jsonc` 为被忽略的 `backend/wrangler.jsonc`。
3. 创建 D1：`npx wrangler d1 create wow-item-atlas`，将返回的数据库 ID 填入本地配置。
4. 运行迁移：`npx wrangler d1 migrations apply DB --remote --config backend/wrangler.jsonc`。
5. 在 Cloudflare Workers 的账号设置中选定不含私人账号标识的 `workers.dev` 子域。后台默认地址格式为 `wow-item-atlas-api.你选的子域.workers.dev`，以实际部署返回地址为准。
6. 注册 GitHub OAuth App，主页填写前端目标地址，回调填写 `https://实际API域名/auth/callback`。应用只请求 `read:user`，不请求仓库读写。将 Client ID 填入本地配置 `GITHUB_CLIENT_ID`。
7. 用 `npx wrangler secret put 名称 --config backend/wrangler.jsonc` 设置三个秘密：`GITHUB_CLIENT_SECRET`、随机至少 32 字符的 `SESSION_SECRET`、独立随机的 `IMPORT_TOKEN`。秘密不能写入仓库、网页、构建变量或文档。
8. `FRONTEND_URL` 使用完整前端根地址（末尾 `/`）。允许的管理员 GitHub **数字用户 ID** 可填入 `IMPORTER_GITHUB_IDS`；普通登录用户仍只能修改自己的资料。
9. `npm run deploy:api`，检查 `/health`。正常返回 `{ "ok": true, "service": "wow-item-atlas-api" }`，并验证正确前端 Origin 的 CORS 响应。

首批 `data/seed.json` 与商人位置补充可留在部署机，被 Worker 构建带入；它们继续排除在公开仓库之外。克隆后的空资料也能按 ID 在线查询。

## GitHub Pages

1. 仓库 Settings → Pages → Build and deployment → Source 选择 **GitHub Actions**。
2. 默认使用 `frontend/deployment.json` 的独立 API 地址，无需填写变量。需要更换后台时，可在 Settings → Secrets and variables → Actions → Variables 添加非秘密变量 `ATLAS_API_BASE` 覆盖，值为实际 API 的 HTTPS 根地址，不带路径。
3. 推送 `main` 触发 `.github/workflows/pages.yml`。它验证测试、类型与构建，然后发布 `dist/pages`。没有有效独立 API 地址时流程会停止，避免发布一个无法查询的入口。
4. 检查工作流的实际 Pages URL 和网页。测试搜索、成品/材料/图纸跳转、复制链接后刷新、登录、个人修正、历史恢复和备份。

Pages 只包含公共 API 地址与客户端代码，不包含 GitHub Client Secret、导入凭据、D1 绑定、首批私有资料文件或个人修正。

## 登录与数据迁移

GitHub OAuth 使用 state、PKCE、一次性交换码；GitHub 访问令牌只用于后台核验身份，不发送给前端。网站会话保存在当前标签页的 sessionStorage，一天后过期；退出会清除当前会话。

新账号以 `github:数字ID` 标识，与原 Sites 身份不同。迁移个人资料应从旧站导出，在新站登录后恢复；不会自动把旧账号字符串当成新用户。恢复仅补充缺失条目并产生新修订，旧导出文件的历史快照仍保留供查阅，不伪装为新账号的原始编辑历史。首次查询确认原线上业务表为空时，无个人修正需要迁移。

公共配方导入使用独立导入凭据，见 [DSH 配方导入说明](RECIPE_IMPORT.zh-CN.md)。导入凭据无 Cloudflare 管理权，也不能读取个人资料。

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

本地后台的 `EXTRA_ALLOWED_ORIGINS` 设为 `http://127.0.0.1:5174`。生产配置不添加开发 Origin。开发 OAuth 使用单独的应用及本地回调，不把生产登录模拟为任意请求头。

验证：`npm test`、`npm run typecheck`、`npm run build:pages`。原有 `npm run dev` / `npm run build` 保留用于旧 Sites 版本维护，不代表 GitHub Pages 部署方式。
