# 给 DSH 的配方导入说明

本说明对应 GitHub Pages 前端与独立 Cloudflare Worker 后台。配方导入到公共基础资料，个人修正另存；更新基础资料不会覆盖任何账号的修正。请先确认后台 `/health` 返回 `ok: true`。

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

5. 先预览。将下方 `https://你的后台地址` 替换为部署说明记录的独立 API 根地址：

   ```sh
   node scripts/import-recipes.mjs --file work/blacksmithing-001.json --api https://你的后台地址
   ```

   输出每件条目的 `add` / `update` / `skip`、数量和 `digest`。预览不修改资料。重读来源但内容相同会跳过，避免重复保存。只改变核验时间也会跳过，保持原记录核验时间；如需登记重新核验，应另写明确的核验记录。

6. 核对预览后正式导入，填写刚返回的 digest：

   ```sh
   node scripts/import-recipes.mjs --file work/blacksmithing-001.json --api https://你的后台地址 --apply --digest 预览返回的digest --backup backups/blacksmithing-001-before.json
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

> 阅读 `docs/RECIPE_IMPORT.zh-CN.md` 与项目规则。只处理我指定的专业/配方批次；使用仓库准备脚本读取无限图鉴公开只读接口，核对国服适用性、来源、材料数量和所有物品引用。导入文件只放被忽略的本地数据目录。先运行导入预览并汇报新增、更新、跳过项及不确定性；获准正式导入后使用该 digest，保存导入前备份，并检查成品、图纸、材料连续跳转。不得整站镜像、覆盖个人修正、公开凭据，或导入无关攻略、补丁、行情。
