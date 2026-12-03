# 小批次掉落与容器补充

默认只准备资料，不上传。按用户指定专题维护显式物品 ID 清单，每批最多 40 件、每阶段最多 80 件，不遍历全 NPC 或全物品。

1. 按本批 ID 从 `/api/catalog/export` 取得最新公共条目，缺少的原种子条目使用同版本种子资料作为基线。个人修正独立保存，不作为公共条目的合并基线。
2. 已有条目只补掉落/容器来源，不重新读取其配方和采集。新增条目另核查名称与必要属性；接口缺项的只可保留明确标记的参考入口，不能补造国服属性。
3. 准备补充文件：`{newItems: [], patches: [{id, sections, references, sources}]}`。允许的段落类型为 `drop`、`world`、`open`、`contains`；每段须有稳定 `sourceKey`。NPC、物件、容器物品分开识别，不能凭同名推断同一 ID。
4. 容器内容页用 `open` + `items` 指向来源容器；容器用途页用 `contains` + `products` 指向可能开出的物品。数量未知时不填 count，前端不会默认显示 ×1。容器会开出某物不代表已证明容器自身的获取来源。

离线生成包：

```sh
node scripts/prepare-drops.mjs \
  --baseline work/drop-import/baseline.json \
  --patches work/drop-import/patches.json \
  --out work/drop-import/bundles \
  --note '本批范围、来源性质及修改说明'
```

核查 `report.json`、新增/更新数量，以及配方、采集、分类、原来源与引用均保留。无新增证据或已有等价来源的条目不必重写，另记缺口与跳过原因。

准备器在包内写入 `baseHashes`，后台预览及正式应用都会核对当前公共基线；准备后条目若已被其他维护者修改，将拒绝覆盖，须重新导出并合并。原有不带基线摘要的导入包仍兼容。

随后使用 `scripts/import-recipes.mjs` 的通用导入流程：默认预览，核查后带 `--apply --digest ... --backup ...`。凭据仅从本机 `ATLAS_IMPORT_TOKEN` 环境变量读取，不放入参数、资料包、文档或聊天。预览与备份不代替合并基线检查。

临时来源必须分层注明：玩家记录、QuestieDB 经典参考、混合数据库参考。缺少概率写未知；混合资料无法逐条确定概率口径时不采用其百分比。任务条件未知不当作无条件掉落，缺记录不当作“不会掉落”。

`work/`、`backups/`、`.env*`、数据库、真实来源缓存与部署账号配置均不提交 GitHub。只有准备工具、测试和说明随代码公开。
