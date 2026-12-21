import { loadItem, remoteCall, searchable } from "../lib/catalog.mjs";
import { canonical, validateBundle, semanticItem, itemReferences } from "../lib/recipe-import.mjs";
import { hash, random } from "./auth.mjs";
import seed from "../data/seed.json" with { type: "json" };
import vendorLocations from "../data/vendor-locations.json" with { type: "json" };

// 公共资料库：公开只读查询 + 导入工具写入。不保存账号资料与人工修正。
export class Store {
  constructor(env, call = remoteCall) { this.db = env.DB; this.call = call; }
  async publicItem(id) {
    const row = await this.db.prepare("SELECT payload FROM catalog_items WHERE id=?").bind(id).first();
    return row ? JSON.parse(row.payload) : seed.find((x) => x.id === id);
  }
  async getItem(id, refresh = false) {
    const base = await this.publicItem(id);
    if (base && !refresh) return { ...base, revision: 0, manual: false };
    try { return await loadItem(id, this.call, vendorLocations); }
    catch {
      if (base) return { ...base, warnings: [...base.warnings, "在线来源暂不可用，当前展示已保存资料。"] };
      throw Object.assign(Error("来源暂不可用或尚未收录，可稍后重试。"), { status: 404 });
    }
  }
  async search(query, page = 1) {
    // D1 limits LIKE patterns to 50 bytes. Search literal substrings even for long CJK names.
    const local = await this.db.prepare("SELECT payload FROM catalog_items WHERE instr(lower(search_text), ?) > 0 OR id=? ORDER BY name LIMIT 100").bind(query.toLowerCase(), query).all();
    const known = new Map(searchable(seed, query).map((i) => [i.id, i]));
    local.results.forEach((r) => { const i = JSON.parse(r.payload); known.set(i.id, i); });
    let results = [], total = known.size, warning = "";
    if (query) try {
      const data = await this.call("search", { query, kind: "item", limit: 30, page });
      results = (data.results || []).map((x) => ({ id: String(x.id).replace("item:", ""), name: x.title, category: "物品", snippet: x.snippet, qualityId: 1 }));
      total = data.total ?? data.total_count ?? results.length;
    } catch { warning = "在线来源暂不可用，当前显示已导入资料。"; }
    const merged = new Map(results.map((x) => [x.id, x]));
    if (page === 1) known.forEach((x) => merged.set(x.id, x));
    return { items: [...merged.values()].sort((a,b) => Number(b.name === query) - Number(a.name === query)), total: Math.max(total, merged.size), page, warning };
  }
  async usage(id, offset = 0) {
    const rows = await this.db.prepare("SELECT c.id,c.name FROM catalog_refs r JOIN catalog_items c ON c.id=r.item_id WHERE r.ref_id=? AND r.role='material' LIMIT 100").bind(id).all();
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
      return { items: [...merged.values()], next: offset + 8 < (metadata.used_by || []).length ? offset + 8 : null, warning: results.some((r) => r.status === "rejected") ? "部分用途暂未读取成功" : "" };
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
