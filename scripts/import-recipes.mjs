import { parseArgs } from "node:util";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { validateBundle } from "../lib/recipe-import.mjs";
const { values } = parseArgs({ options: {
  file: { type: "string" }, api: { type: "string" }, apply: { type: "boolean", default: false },
  digest: { type: "string" }, backup: { type: "string" }, help: { type: "boolean" },
} });
if (values.help || !values.file || !values.api) {
  console.log("用法：node scripts/import-recipes.mjs --file work/recipes.json --api https://你的后台地址\n默认仅预览。正式导入追加 --apply --digest 预览返回的digest --backup backups/导入前.json\n凭据从 ATLAS_IMPORT_TOKEN 环境变量读取，禁止放在命令参数或导入包中。");
  process.exit(values.help ? 0 : 1);
}
const api = new URL(values.api);
if (api.username || api.password || api.search || api.hash || api.pathname !== "/" || !(api.protocol === "https:" || api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) throw Error("api 须为不含凭据的 HTTPS 后台根地址，本地开发可用 localhost HTTP");
const source = await readFile(values.file, "utf8");
if (Buffer.byteLength(source) > 1900000) throw Error("导入文件接近 2 MB 请求上限，请拆分批次");
const bundle = JSON.parse(source);validateBundle(bundle);
const token = process.env.ATLAS_IMPORT_TOKEN;
if (!token) throw Error("请先设置 ATLAS_IMPORT_TOKEN（只保存在本机环境，不提交 GitHub）");
async function post(endpoint, data) {
  const response = await fetch(new URL(endpoint, api), { method: "POST", redirect: "error", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: AbortSignal.timeout(60000) });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "导入接口失败：" + response.status);
  return result;
}
if (values.apply) {
  if (!values.digest || !values.backup) throw Error("正式导入需要 --digest 和 --backup，请先运行预览");
  const preview = await post("/api/catalog/import", { mode: "preview", bundle });
  if (preview.digest !== values.digest) throw Error("导入预览已变化；请重新核对预览结果，未导入任何内容");
  const before = await post("/api/catalog/export", { ids: bundle.items.map((i) => i.id) });
  await mkdir(path.dirname(path.resolve(values.backup)), { recursive: true });
  await writeFile(values.backup, JSON.stringify({ ...before, beforeDigest: preview.digest, incomingIds: bundle.items.map((i) => i.id) }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify(await post("/api/catalog/import", { mode: "apply", bundle, expectedDigest: values.digest }), null, 2));
} else console.log(JSON.stringify(await post("/api/catalog/import", { mode: "preview", bundle }), null, 2));
