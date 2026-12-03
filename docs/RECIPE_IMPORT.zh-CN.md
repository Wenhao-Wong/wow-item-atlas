# 给 DSH 的配方导入说明

本说明对应 GitHub Pages 前端与独立 Cloudflare Worker 后台。配方导入到公共基础资料，个人修正另存；更新基础资料不会覆盖任何账号的修正。请先确认后台 `/health` 返回 `ok: true`。

正式网站：`https://wenhao-wong.github.io/wow-item-atlas/`

正式 API：`https://wow-item-atlas-api.walter-private.workers.dev`

配方导入不需要在网站登录。使用的是独立 `IMPORT_TOKEN`，由脚本通过 `ATLAS_IMPORT_TOKEN` 环境变量发送；它与 `GITHUB_CLIENT_SECRET`、Cloudflare 管理令牌是不同凭据。2026-12-03 交接时，专用导入凭据尚未设置；开始正式导入前先完成下方一次性准备，不要把鉴权失败误判为配方数据错误。

## 一次性准备

管理员生成并妥善保管一段至少 32 字符的随机导入口令。在本机仓库根目录执行下列命令，按提示输入该口令，直接保存到 Cloudflare：

```sh
npx wrangler secret put IMPORT_TOKEN --config backend/wrangler.jsonc
```

让运行导入脚本的进程通过环境变量 `ATLAS_IMPORT_TOKEN` 获得同一段口令。不要在聊天中提供口令，也不要把它放进配方文件、Git 提交或命令参数。已打开的 DSH 应用不会自动继承另一个终端后来设置的环境变量；由 DSH 根据其实际运行方式接入凭据，或在已设置该变量的同一终端执行导入脚本。DSH 只需此导入凭据，不需要 Cloudflare 账号密码或管理令牌。配置成功后，后续批次不重复授权。

## 数据来源与边界

优先来源为 [无限图鉴关于页面](https://wuxianwow.com/about)、[MCP 接口](https://wuxianwow.com/mcp) 与每条记录的原页。2026-12-03 核对到该站自述使用中国国服客户端数据，但来源说明不等于游戏内实测。

使用前重新核对 [来源条款](https://wuxianwow.com/legal)：目前要求署名并附链接，不允许整站镜像或商用。仅按用户指定专业、分类或配方 ID 分批补充本网站所需事实字段，不下载整站数据，不抓取攻略或补丁正文，不采集拍卖行价格。本仓库的 MIT 许可证不覆盖第三方游戏资料。

获取方式为 JSON-RPC `POST https://wuxianwow.com/mcp`，请求头 `Content-Type: application/json`、`Accept: application/json, text/event-stream`。先用 `tools/list` 重新确认工具结构，再用 `tools/call`：

| 工具 | 参数 | 用途 |
| --- | --- | --- |
| `list_professions` | `{}` | 查专业名称及 ID |
| `recipes` | `profession`、可选 `category`、`limit`、`offset` | 按指定范围分页列配方 |
| `fetch` | `{ "id": "recipe:配方ID" }` | 读取配方门槛、材料、产物与学习来源 |
| `fetch` | `{ "id": "item:物品ID" }` | 读取成品、材料、图纸的属性和获取来源 |

配方 ID 与物品 ID 是两类标识，不能混用。专业技能或法术本身不一定是物品；不要为任务、怪物、配方技能生成物品链接。来源缺失的坐标、掉率和学习条件写“待核验”，不得猜测。

## 操作步骤

在仓库根目录使用 Node.js 22.13 或更新版本。导入文件放 `work/` 或 `data/imports/`，备份放 `backups/`；这些目录不会提交 GitHub。

1. 安装与初始化：

   ```sh
   npm ci
   npm run setup:local
   ```

2. 准备指定小批次，默认不上传：

   ```sh
   node scripts/prepare-recipes.mjs --profession 锻造 --limit 5 --offset 0 --out work/blacksmithing-001.json --note "锻造第一批；来源参考，未做游戏内实测"
   ```

   可以追加 `--category 分类名`。也可以使用 `--ids 配方ID,配方ID` 替代 `--profession`；IDs 必须来自已核对的来源，不能填成品或图纸的物品 ID。每次最多 20 个配方、每包最多 50 件相关物品；如果超出，请缩小批次。来源读取失败时脚本中止，不写出半成品包。输出文件已存在也会中止，避免覆盖已审阅文件。

3. 审阅 JSON，逐件检查：

   - 成品、材料、图纸的物品 ID、名称与数量正确，材料可继续点击查询。
   - `craft` 表示制作获得；`learn` 表示图纸教授配方；图纸获取方式在图纸物品页描述。
   - `sources` 包含来源名称、HTTPS 原页链接及不确定性，`checkedAt` 是实际读取/核验时间。
   - `version`、`region` 对应中国国服《无限》，客户端资料与临时社区补充分别标注。
   - 描述中出现的物品用 `[[物品ID|物品名]]` 或 `references` 显式关联，材料、产物与图纸列表使用 `{id,name,count}`。同名物品不要猜 ID。

4. 从管理员取得本网站专用导入凭据，在本机安全设置 `ATLAS_IMPORT_TOKEN` 环境变量。该凭据只能用于公共资料导入/备份，不是 Cloudflare API Token，不得写入 JSON、命令参数、提交记录或聊天。不要向 DSH 提供 Cloudflare 账号密码。

5. 先预览：

   ```sh
   node scripts/import-recipes.mjs --file work/blacksmithing-001.json --api https://wow-item-atlas-api.walter-private.workers.dev
   ```

   输出每件条目的 `add` / `update` / `skip`、数量和 `digest`。预览不修改资料。重读来源但内容相同会跳过，避免重复保存。只改变核验时间也会跳过，保持原记录核验时间；如需登记重新核验，应另写明确的核验记录。

6. 核对预览后正式导入，填写刚返回的 digest：

   ```sh
   node scripts/import-recipes.mjs --file work/blacksmithing-001.json --api https://wow-item-atlas-api.walter-private.workers.dev --apply --digest 预览返回的digest --backup backups/blacksmithing-001-before.json
   ```

   工具先重新核对预览，再保存当前公共条目的本地备份，然后请求原子导入。任何其他导入改变了资料版本，都会要求重新预览。本批更新与引用索引一起提交，不会只导入半张配方。备份路径应每次不同。

7. 在网页搜索至少一件成品和一件图纸，点击材料、成品、图纸继续跳转；检查“用于制作”、来源和核验时间，记录导入结果中的 `importId`。下一批使用来源返回的分页范围，避免重叠或跳页。不要自动遍历到所有专业结束。

## 导入包格式

顶层字段如下，`items` 使用仓库 [lib/types.ts](../lib/types.ts) 的 `Item` 类型。代码中的合成测试样本位于 [scripts/test-split.mjs](../scripts/test-split.mjs)，仅用于结构参考，不能当成游戏资料导入生产。

```json
{
  "format": "wow-item-atlas/catalog-v1",
  "preparedAt": "实际准备时间（ISO 8601）",
  "note": "本批范围、改动理由和核验情况",
  "items": []
}
```

有效导入必须有 1–50 件物品、每件有效来源与核验时间，每件不超过 200 KB，请求体不超过 2 MB。图纸、材料与成品仍然是物品；网站不新增独立怪物页或任务页。没有在本批保存的物品引用，可以由后台按 ID 在线查询；不要为避免读取失败伪造完整条目。

## 出错与恢复

- `401/403`：检查导入凭据与 API 根地址，不要尝试取消鉴权。
- `409`：资料或预览发生变化，重新预览后再导入。
- 来源字段发生变化：停止，重新查看 `tools/list` 和对应记录，修复映射后再试。
- 错误内容需要修正：修改导入包、说明原因，重新预览并导入；个人修正始终保留。
- `backups/*-before.json` 保存本批覆盖前已有条目，可经核验后作为纠错依据重新导入。它不自动删除本批新增条目，不是完整数据库回滚。大批量维护前另做 D1 数据库备份。

## 可直接交给 DSH 的任务

下面是任务模板。用户只需修改“本轮范围”一行。默认示例是锻造前 20 个配方，每批 5 个；此示例不代表已执行导入。用户明确提交这个任务后，范围内无异常的批次可以直接完成预览、备份和正式导入，不必逐批再问；需要扩大范围或遇到来源冲突时才暂停相关批次。

```text
任务：为现有无限物品志补充配方及关联物品，不重做网站。
项目根目录：/Users/walterlife/wow
代码目录：/Users/walterlife/wow/item-atlas
本轮范围：锻造，offset 0 起的前 20 个配方；每批 5 个。完成本轮就停止。

先遵守项目根目录 AGENTS.md 和项目规则，阅读本说明。
使用现有 prepare-recipes.mjs 和 import-recipes.mjs，不另写爬虫或导入系统。
默认不改源码、依赖、部署配置、网站访问权限，不重新构建或部署网站。
首次检查依赖与 ATLAS_IMPORT_TOKEN，已有依赖不重复 npm ci。
凭据缺失时只说明缺哪一项并停止写入，不索要聊天中的密码或令牌。

来源：无限图鉴 https://wuxianwow.com/about、/legal、/mcp。
本轮开头核对一次条款、国服适用性和 tools/list；不全文输出到聊天。
只按指定专业/分类/配方 ID 读取，不下载整站数据，不采集攻略、补丁和行情。

每批流程：
1. 用准备脚本获取配方及其材料、成品、图纸，输出到 work/ 或 data/imports/。
   文件名带本轮日期、专业、offset；文件已存在时先查进度，不直接覆盖或重新抓取。
2. 程序校验导入格式、物品 ID、数量、来源链接、版本、核验时间。
   确保配方 ID 不冒充物品 ID，材料、成品、图纸均使用正确物品 ID。
   描述中的物品用显式 [[物品ID|名称]] 或 references；任务和怪物只描述。
   未知坐标、掉率、学习来源写待核验，不补造数据。
3. 调用导入预览，读取 add/update/skip 和 digest。
   相同内容直接 skip；已有公共条目的更新只采用明确来源证据。
   证据冲突或关键 ID/数量不明确时，暂停该条/批并记录原因，不以猜测继续。
   仅因时间字段变化不要强行更新；没有新增或更新则跳过正式写入。
4. 无异常时，使用同一导入包和刚取得的 digest，指定唯一 backups/ 路径，正式导入。
   使用现有脚本保存覆盖前备份；不得绕过预览、鉴权、并发检查或备份。
   409 时重新预览一次；仍冲突则停该批。鉴权失败不反复重试。
5. 检查导入结果；首个成功批次与后续异常批次抽查网页成品、图纸和材料跳转。
   普通后续批次检查目标物品查询结果与引用结构，无需每批重复整站浏览。
   数据导入成功后后台立即提供新资料，不必推送数据到 GitHub或重新发布前端。
6. 将 offset、实际 recipeIds、文件路径、digest、importId、数量和失败原因
   保存到 work/recipe-import-progress.json；绝不记录凭据。
   先记录成功结果，再推进 offset。按来源分页实际返回数量前进，避免跳页。
   来源提前结束时停止；重启先读进度，从未完成批次继续，不从头全部重跑。

控制对话成本：用脚本处理数据，不把整份 JSON、网页、源码或成功日志塞入聊天。
仅在异常需要决策时提问；普通批次不用反复确认，不运行与数据导入无关的完整测试。
最终只汇报：专业/范围、处理配方数、实际新增/更新/跳过物品数、失败项、
来源与时间、进度/备份路径、1–3 个可点击的站内抽查链接。
注意配方数与物品数不同，材料和图纸也计入物品数；复用材料不要重复计数。
```
