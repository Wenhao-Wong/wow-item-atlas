import { validateItem, linkKnownItems } from "./catalog.mjs";

export const IMPORT_FORMAT = "wow-item-atlas/catalog-v1";
export function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
export function itemReferences(item) {
  const all = [...item.references.map((r) => ({ ...r, role: "reference" })), ...item.sections.flatMap((s) => [
    ...(s.items || []).map((r) => ({ ...r, role: s.type === "craft" ? "material" : s.type === "open" ? "container" : "requirement" })),
    ...(s.products || []).map((r) => ({ ...r, role: "product" })),
    ...(s.plans || []).map((r) => ({ ...r, role: "plan" })),
  ])];
  return [...new Map(all.map((r) => [r.id + ":" + r.role, r])).values()];
}
export function validateBundle(bundle) {
  if (bundle?.format !== IMPORT_FORMAT || !Array.isArray(bundle.items) || !bundle.items.length || bundle.items.length > 50) throw Error("导入包须为 catalog-v1 格式，每批 1–50 件物品");
  if (typeof bundle.note !== "string" || !bundle.note.trim() || bundle.note.length > 2000) throw Error("必须填写本批导入说明（最多 2000 字）");
  if (!Number.isFinite(Date.parse(bundle.preparedAt))) throw Error("必须提供有效 preparedAt 时间");
  if (bundle.baseHashes !== undefined && (!bundle.baseHashes || typeof bundle.baseHashes !== "object" || Array.isArray(bundle.baseHashes))) throw Error("合并基线摘要格式不正确");
  const ids = new Set();
  return bundle.items.map((input) => {
    const item = structuredClone(input);
    validateItem(item);
    if (ids.has(item.id)) throw Error("同一批次重复物品 ID：" + item.id);
    ids.add(item.id);
    if (bundle.baseHashes !== undefined && (!Object.hasOwn(bundle.baseHashes,item.id) || !(bundle.baseHashes[item.id] === null || /^[A-Za-z0-9_-]{43}$/.test(bundle.baseHashes[item.id])))) throw Error("物品缺少有效合并基线摘要："+item.id);
    if (!item.sources.some((s) => s.url?.startsWith("https://"))) throw Error("物品 " + item.id + " 缺少 HTTPS 来源链接");
    if (!Number.isFinite(Date.parse(item.checkedAt)) || !item.version.trim() || !item.region.includes("国服")) throw Error("物品 " + item.id + " 缺少核验时间、版本或国服适用范围");
    for (const ref of itemReferences(item)) {
      if (!/^\d+$/.test(ref.id) || Number(ref.id) < 1 || Number(ref.id) > 2147483647) throw Error("物品引用 ID 无效");
      if (ref.count !== undefined && (!Number.isFinite(ref.count) || ref.count <= 0)) throw Error("材料与产物数量必须大于零");
    }
    const texts = [item.description, ...item.attributes.map((a) => a.value), ...item.sections.flatMap((s) => [s.title, s.text, s.note || ""]), ...item.sources.map((s) => s.note || "")];
    for (const text of texts) for (const match of text.matchAll(/\[\[(\d+)\|([^\]]+)\]\]/g)) {
      if (!item.references.some((r) => r.id === match[1])) item.references.push({ id: match[1], name: match[2] });
    }
    item.manual = false; item.revision = 0;
    // Reading the source again doesn't change its semantic content hash.
    if (new TextEncoder().encode(JSON.stringify(item)).length > 200000) throw Error("单件物品超过 200 KB，请拆分来源描述");
    return linkKnownItems(item, bundle.items);
  });
}
export function semanticItem(item) {
  const { checkedAt, updatedAt, revision, manual, ...content } = item;
  return canonical(content);
}
