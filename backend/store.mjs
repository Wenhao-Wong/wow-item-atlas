import { loadItem, remoteCall, searchable } from "../lib/catalog.mjs";
import { publishedPiece, withSavedItemSet } from "../lib/saved-item-sets.mjs";
import { canonical, validateBundle, semanticItem, itemReferences } from "../lib/recipe-import.mjs";
import { hash, random } from "./auth.mjs";
import fallback from "../data/catalog-fallback.json" with { type: "json" };
import seed from "../data/seed.json" with { type: "json" };
import vendorLocations from "../data/vendor-locations.json" with { type: "json" };

const indexes = new WeakMap();
const offlineNotice = "数据库暂不可用，已使用备用资料，部分信息可能不是最新。";

// Keep only a compact name index per D1 binding. Imports bump catalog_lock.version.
async function searchRows(db, query) {
  const { version } = await db.prepare("SELECT version FROM catalog_lock WHERE id=1").first();
  let index = indexes.get(db);
  if (index?.version !== version) {
    const { results } = await db.prepare("SELECT id,search_text FROM catalog_items ORDER BY name").all();
    index = { version, entries: results.map(r => [r.id, r.search_text.toLowerCase()]) };
    indexes.set(db, index);
  }
  const needle = query.toLowerCase();
  const ids = index.entries.filter(([id, text]) => id === query || text.includes(needle))
    .slice(0, 100).map(([id]) => id);
  if (!ids.length) return [];
  const sql = "SELECT payload FROM catalog_items WHERE id IN (" + ids.map(() => "?").join(",") + ") ORDER BY name";
  const { results } = await db.prepare(sql).bind(...ids).all();
  return results.map(r => JSON.parse(r.payload));
}

// Decode only the requested groups of public records, once per request.
async function snapshotItem(snapshot, id, groups = new Map()) {
  const value = snapshot.items?.[id];
  if (typeof value !== "number") return value ? JSON.parse(value) : undefined;
  if (!groups.has(value)) {
    const bytes = Uint8Array.from(atob(snapshot.chunks[value]), c => c.charCodeAt(0));
    const stream = new Response(bytes).body.pipeThrough(new DecompressionStream("gzip"));
    groups.set(value, await new Response(stream).json());
  }
  return groups.get(value)[id];
}

// 公共资料库：公开只读查询 + 导入工具写入。不保存账号资料与人工修正。
export class Store {
  constructor(env, call = remoteCall, snapshot = fallback) { this.db = env.DB; this.call = call; this.snapshot = snapshot; }
  async publicItem(id) {
    let row;
    try {
      row = await this.db.prepare("SELECT payload FROM catalog_items WHERE id=?").bind(id).first();
    } catch {
      const item = await snapshotItem(this.snapshot, id) ?? seed.find(x => x.id === id);
      return item && { ...item, warnings: [...(item.warnings || []), offlineNotice] };
    }
    return row ? JSON.parse(row.payload) : seed.find((x) => x.id === id);
  }
  async getItem(id, refresh = false) {
    const stored = await this.publicItem(id);
    const base = publishedPiece(stored);
    // The set list can reveal a piece whose old catalog row was just a placeholder.
    if (base && base.name === stored.name && !refresh) {
      return withSavedItemSet({ ...base, revision: 0, manual: false });
    }
    try {
      const live = await loadItem(id, this.call, vendorLocations);
      return withSavedItemSet(publishedPiece(live));
    } catch {
      if (base) return withSavedItemSet({ ...base, warnings: [...base.warnings, "在线来源暂不可用，当前展示已保存资料。"] });
      throw Object.assign(Error("来源暂不可用或尚未收录，可稍后重试。"), { status: 404 });
    }
  }
  async search(query, page = 1) {
    const known = new Map(searchable(seed, query).map((i) => [i.id, i]));
    let warning = "";
    try {
      for (const item of await searchRows(this.db, query)) known.set(item.id, item);
    } catch {
      warning = offlineNotice;
      const groups = new Map();
      for (const item of searchable(this.snapshot.names || [], query).slice(0,100))
        known.set(item.id, await snapshotItem(this.snapshot, item.id, groups));
    }
    let results = [], total = known.size;
    if (query) try {
      const data = await this.call("search", { query, kind: "item", limit: 30, page });
      results = (data.results || []).map((x) => ({ id: String(x.id).replace("item:", ""), name: x.title, category: "物品", snippet: x.snippet, qualityId: 1 }));
      total = data.total ?? data.total_count ?? results.length;
    } catch { warning += "在线来源暂不可用，当前显示已导入资料。"; }
    const merged = new Map(results.map((x) => [x.id, x]));
    if (page === 1) known.forEach((x) => merged.set(x.id, publishedPiece(x)));
    return { items: [...merged.values()].sort((a,b) => Number(b.name === query) - Number(a.name === query)), total: Math.max(total, merged.size), page, warning };
  }
  async usage(id, offset = 0) {
    let rows, warning = "";
    try {
      rows = await this.db.prepare("SELECT c.id,c.name FROM catalog_refs r JOIN catalog_items c ON c.id=r.item_id WHERE r.ref_id=? AND r.role='material' LIMIT 100").bind(id).all();
    } catch {
      rows = { results: this.snapshot.usage?.[id] || [] };
      warning = offlineNotice;
    }
    const known = seed.filter((x) => x.sections.some((s) => s.type === "craft" && s.items?.some((r) => r.id === id))).map((x) => ({ id: x.id, name: x.name }));
    const merged = new Map((offset === 0 ? [...known, ...rows.results] : []).map((r) => [r.id, r]));
    try {
      const raw = await this.call("fetch", { id: "item:" + id });
      const metadata = raw.metadata || raw;
      const recipes = (metadata.used_by || []).slice(offset, offset + 8);
      const results = await Promise.allSettled(recipes.map(async (r) => {
        const d = await this.call("fetch", { id: r.fetch_id || "recipe:" + r.recipe_id });
        return (d.metadata || d).products || [];
      }));
      for (const result of results) if (result.status === "fulfilled") for (const p of result.value) merged.set(String(p.item_id), { id: String(p.item_id), name: p.name });
      return { items: [...merged.values()], next: offset + 8 < (metadata.used_by || []).length ? offset + 8 : null, warning: results.some((r) => r.status === "rejected") ? "部分用途暂未读取成功" : warning };
    } catch { return { items: [...merged.values()], next: null, warning: "在线用途暂不可用，当前显示已保存资料中的关联。" }; }
  }
  async catalogPreview(bundle) {
    const items = validateBundle(bundle);
    const version = (await this.db.prepare("SELECT version FROM catalog_lock WHERE id=1").first()).version;
    const current = (await this.db.prepare("SELECT id,content_hash FROM catalog_items WHERE id IN (" + items.map(() => "?").join(",") + ")").bind(...items.map((item) => item.id)).all()).results;
    const hashes = new Map(current.map((row) => [row.id, row.content_hash]));
    if (bundle.baseHashes) for (const item of items) {
      const fallback=seed.find(x=>x.id===item.id);
      const actual=hashes.get(item.id) ?? (fallback ? await hash(semanticItem(fallback)) : null);
      if(actual!==bundle.baseHashes[item.id]) throw Object.assign(Error("物品 "+item.id+" 的合并基线已变化，请重新合并后预览"),{status:409});
    }
    const changes = [];
    for (const item of items) {
      const contentHash = await hash(semanticItem(item));
      const previousHash = hashes.get(item.id) || null;
      changes.push({ id: item.id, name: item.name, action: !previousHash ? "add" : previousHash === contentHash ? "skip" : "update", previousHash, contentHash });
    }
    const digest = await hash(canonical({ version, note: bundle.note, changes }));
    return { items, changes, digest, version };
  }
  async importCatalog(bundle, mode, expectedDigest, actor) {
    const preview = await this.catalogPreview(bundle);
    const summary = { digest: preview.digest, changes: preview.changes.map(({ previousHash, contentHash, ...change }) => change), added: preview.changes.filter((x) => x.action === "add").length, updated: preview.changes.filter((x) => x.action === "update").length, skipped: preview.changes.filter((x) => x.action === "skip").length };
    if (mode === "preview") return summary;
    if (mode !== "apply" || expectedDigest !== preview.digest) throw Object.assign(Error("预览已过期，请重新预览并核对 digest 后导入"), { status: 409 });
    if (!summary.added && !summary.updated) return { ...summary, applied: true, importId: null };
    const token = random(), importId = crypto.randomUUID(), now = new Date().toISOString();
    const statements = [this.db.prepare("UPDATE catalog_lock SET version=version+1,token=? WHERE id=1 AND version=?").bind(token, preview.version)];
    for (let i = 0; i < preview.items.length; i++) {
      if (preview.changes[i].action === "skip") continue;
      const item = { ...preview.items[i], updatedAt: now };
      statements.push(this.db.prepare("INSERT INTO catalog_items SELECT ?,?,?,?,?,?,? WHERE (SELECT token FROM catalog_lock WHERE id=1)=? ON CONFLICT(id) DO UPDATE SET name=excluded.name,search_text=excluded.search_text,payload=excluded.payload,content_hash=excluded.content_hash,import_id=excluded.import_id,updated_at=excluded.updated_at")
        .bind(item.id, item.name, [item.name, ...item.aliases].join(" ").toLowerCase(), JSON.stringify(item), preview.changes[i].contentHash, importId, now, token));
      statements.push(this.db.prepare("DELETE FROM catalog_refs WHERE item_id=? AND (SELECT token FROM catalog_lock WHERE id=1)=?").bind(item.id, token));
      statements.push(this.db.prepare("INSERT OR IGNORE INTO catalog_refs SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.role') FROM json_each(?) WHERE (SELECT token FROM catalog_lock WHERE id=1)=?")
        .bind(item.id, JSON.stringify(itemReferences(item)), token));
    }
    statements.push(this.db.prepare("INSERT INTO catalog_imports SELECT ?,?,?,?,?,? WHERE (SELECT token FROM catalog_lock WHERE id=1)=?")
      .bind(importId, preview.digest, actor.id, bundle.note, summary.added + summary.updated, now, token));
    const result = await this.db.batch(statements);
    if (!result[0].meta.changes) throw Object.assign(Error("另一批导入刚刚完成，请重新预览"), { status: 409 });
    return { ...summary, applied: true, importId };
  }
  async exportCatalog(ids) {
    const rows = ids.length ? (await this.db.prepare("SELECT payload FROM catalog_items WHERE id IN (" + ids.map(() => "?").join(",") + ")").bind(...ids).all()).results : [];
    const items = rows.map((row) => JSON.parse(row.payload));
    return { format: "wow-item-atlas/catalog-v1", preparedAt: new Date().toISOString(), note: "导入前备份", items };
  }
}
