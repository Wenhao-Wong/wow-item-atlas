import { parseArgs } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadItem, remoteCall, collectRefs } from "../lib/catalog.mjs";
import { IMPORT_FORMAT, validateBundle } from "../lib/recipe-import.mjs";

const { values } = parseArgs({ options: {
  ids: { type: "string" }, profession: { type: "string" }, category: { type: "string" },
  offset: { type: "string", default: "0" }, limit: { type: "string", default: "5" },
  out: { type: "string" }, note: { type: "string" }, help: { type: "boolean" },
} });
if (values.help || !values.out || (!values.ids && !values.profession) || !values.note) {
  console.log('用法：node scripts/prepare-recipes.mjs --profession 锻造 --limit 5 --offset 0 --out work/recipes.json --note "本批范围与核验说明"\n或：--ids 配方ID,配方ID。只准备指定小批次，最多 20 个配方、每包最多 50 件物品。');
  process.exit(values.help ? 0 : 1);
}
const limit = Number(values.limit), offset = Number(values.offset);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20 || !Number.isSafeInteger(offset) || offset < 0) throw Error("limit 应为 1–20，offset 应为非负整数");
if (values.ids && values.profession) throw Error("ids 与 profession 请选择一种范围");
const pause = () => new Promise((resolve) => setTimeout(resolve, 250));
// One upstream call at a time, with a small delay; don't mirror source datasets.
let queue = Promise.resolve();
const call = (name, args) => {
  const job = queue.then(async () => { await pause(); return remoteCall(name, args); });
  queue = job.catch(() => {}); return job;
};
let recipeIds;
if (values.ids) recipeIds = values.ids.split(",").map((x) => x.trim().replace(/^recipe:/, ""));
else {
  const data = await call("recipes", { profession: values.profession, ...(values.category ? { category: values.category } : {}), limit, offset });
  const rows = data.recipes || data.results || data.items;
  if (!Array.isArray(rows)) throw Error("配方接口结构已变化，请核对来源的 tools/list 和 recipes 返回值");
  recipeIds = rows.map((r) => String(r.recipe_id ?? r.id ?? r.fetch_id).replace(/^recipe:/, ""));
}
recipeIds = [...new Set(recipeIds)];
if (!recipeIds.length || recipeIds.length > 20 || recipeIds.some((id) => !/^\d+$/.test(id))) throw Error("请选择 1–20 个有效配方 ID");
const requested = new Map();
for (const id of recipeIds) {
  const recipe = await call("fetch", { id: "recipe:" + id });
  if (!recipe.title || recipe.outcome === "not_found") throw Error("未找到配方 " + id);
  const metadata = recipe.metadata || recipe;
  for (const ref of collectRefs(metadata)) requested.set(ref.id, ref);
}
if (!requested.size || requested.size > 50) throw Error("本批涉及 " + requested.size + " 件物品；请缩小配方范围至每包 1–50 件");
const items = [];
for (const [id] of requested) {
  console.log("准备物品 ID " + id + "（" + (items.length + 1) + "/" + requested.size + "）");
  const item = await loadItem(id, call);
  if (item.warnings.length) throw Error("物品 " + id + " 的部分来源读取失败，未写出导入包，请稍后重试");
  items.push(item);
}
const bundle = { format: IMPORT_FORMAT, preparedAt: new Date().toISOString(), note: values.note, recipeIds, items };
validateBundle(bundle);
await mkdir(path.dirname(path.resolve(values.out)), { recursive: true });
// Exclusive create avoids overwriting a previously reviewed package.
await writeFile(values.out, JSON.stringify(bundle, null, 2) + "\n", { flag: "wx", mode: 0o600 });
console.log("已准备 " + recipeIds.length + " 个配方涉及的 " + items.length + " 件物品。尚未上传；请核对数据来源、材料数量、国服版本和所有物品引用，再运行导入预览。");
