import { loadItem, remoteCall, searchable, validateItem, linkKnownItems } from "../lib/catalog.mjs";
import { canonical, validateBundle, semanticItem, itemReferences } from "../lib/recipe-import.mjs";
import { hash, random, requireUser } from "./auth.mjs";
import seed from "../data/seed.json" with { type: "json" };
import vendorLocations from "../data/vendor-locations.json" with { type: "json" };

export class Store {
  constructor(env, user, call = remoteCall) { this.db = env.DB; this.user = user; this.call = call; }
  async owned(query = "", limit = 100) {
    if (!this.user) return [];
    const result = await this.db.prepare("SELECT payload,revision FROM entries WHERE owner=? AND (name LIKE ? OR item_id=? OR EXISTS(SELECT 1 FROM json_each(entries.payload,'$.aliases') WHERE value LIKE ?)) LIMIT ?")
      .bind(this.user.id, "%" + query + "%", query, "%" + query + "%", limit).all();
    return result.results.map((r) => ({ ...JSON.parse(r.payload), revision: r.revision, manual: true }));
  }
  async publicItem(id) {
    const row = await this.db.prepare("SELECT payload FROM catalog_items WHERE id=?").bind(id).first();
    return row ? JSON.parse(row.payload) : seed.find((x) => x.id === id);
  }
  async getItem(id, refresh = false) {
    if (this.user) {
      const own = await this.db.prepare("SELECT payload,revision FROM entries WHERE key=?").bind(this.user.id + ":" + id).first();
      if (own) return { ...JSON.parse(own.payload), revision: own.revision, manual: true };
    }
    const base = await this.publicItem(id);
    if (base && !refresh) return { ...base, revision: 0, manual: false };
    try { return await loadItem(id, this.call, vendorLocations); }
    catch {
      if (base) return { ...base, warnings: [...base.warnings, "在线来源暂不可用，当前展示已保存资料。"] };
      throw Object.assign(Error("来源暂不可用或尚未收录，可稍后重试或手动补充。"), { status: 404 });
    }
  }
  async search(query, page = 1) {
    const local = await this.db.prepare("SELECT payload FROM catalog_items WHERE search_text LIKE ? OR id=? ORDER BY name LIMIT 100").bind("%" + query.toLowerCase() + "%", query).all();
    const known = new Map(searchable(seed, query).map((i) => [i.id, i]));
    local.results.forEach((r) => { const i = JSON.parse(r.payload); known.set(i.id, i); });
    const personal = await this.owned(query);
    personal.forEach((i) => known.set(i.id, i));
    let results = [], total = known.size, warning = "";
    if (query) try {
      const data = await this.call("search", { query, kind: "item", limit: 30, page });
      results = (data.results || []).map((x) => ({ id: String(x.id).replace("item:", ""), name: x.title, category: "物品", snippet: x.snippet, qualityId: 1 }));
      total = data.total ?? data.total_count ?? results.length;
    } catch { warning = "在线来源暂不可用，当前显示已导入资料与个人修正。"; }
    const merged = new Map(results.map((x) => [x.id, x]));
    if (page === 1) known.forEach((x) => merged.set(x.id, x));
    return { items: [...merged.values()].sort((a,b) => Number(b.name === query) - Number(a.name === query)), total: Math.max(total, merged.size), page, warning };
  }
  async save(input, note, expected) {
    const user = requireUser(this.user);
    validateItem(input);
    if (!Number.isSafeInteger(expected) || expected < 0 || !note?.trim() || note.length > 2000) throw Error("请填写修改说明并提供正确修订号");
    const item = linkKnownItems(input, [...seed, ...await this.owned()]);
    const key = user.id + ":" + item.id;
    const now = new Date().toISOString(), revision = expected + 1;
    const saved = { ...item, manual: true, revision, updatedAt: now };
    const current = await this.db.prepare("SELECT revision FROM entries WHERE key=?").bind(key).first();
    if ((current?.revision || 0) !== expected) throw Object.assign(Error("资料已被修改，请刷新后重试"), { status: 409 });
    const commands = [];
    const base = expected === 0 ? await this.publicItem(item.id) : null;
    if (base) commands.push(this.db.prepare("INSERT INTO revisions SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM entries WHERE key=?)")
      .bind(crypto.randomUUID(), user.id, item.id, 0, JSON.stringify(base), "首次人工修正前的来源资料", user.login, now, key));
    const offset = commands.length;
    commands.push(this.db.prepare("INSERT INTO entries VALUES(?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name,payload=excluded.payload,revision=excluded.revision,updated_at=excluded.updated_at WHERE entries.revision=?")
      .bind(key, user.id, item.id, item.name, JSON.stringify(saved), revision, now, expected));
    commands.push(this.db.prepare("INSERT INTO revisions SELECT ?,?,?,?,?,?,?,? WHERE changes()=1")
      .bind(crypto.randomUUID(), user.id, item.id, revision, JSON.stringify(saved), note.trim(), user.login, now));
    const result = await this.db.batch(commands);
    if (!result[offset].meta.changes) throw Object.assign(Error("资料已被修改，请刷新后重试"), { status: 409 });
    return saved;
  }
  async history(id) {
    requireUser(this.user);
    return (await this.db.prepare("SELECT * FROM revisions WHERE owner=? AND item_id=? ORDER BY revision DESC").bind(this.user.id, id).all()).results;
  }
  async export() {
    requireUser(this.user);
    // Export explicitly, without the search/UI row limit.
    const rows = (await this.db.prepare("SELECT payload,revision FROM entries WHERE owner=?").bind(this.user.id).all()).results;
    const items = rows.map((r) => ({ ...JSON.parse(r.payload), revision: r.revision, manual: true }));
    const historyRows = (await this.db.prepare("SELECT * FROM revisions WHERE owner=? ORDER BY item_id,revision DESC").bind(this.user.id).all()).results;
    const histories = items.map((item) => ({ id: item.id, revisions: historyRows.filter((row) => row.item_id === item.id) }));
    return { format: "wow-item-atlas/v1", exportedAt: new Date().toISOString(), items, histories };
  }
  async restore(backup) {
    requireUser(this.user);
    if (backup.format !== "wow-item-atlas/v1" || !Array.isArray(backup.items) || backup.items.length > 100) throw Error("备份格式无效，每批最多恢复 100 件");
    backup.items.forEach(validateItem);
    if (new Set(backup.items.map((i) => i.id)).size !== backup.items.length) throw Error("备份中有重复 ID");
    const existing = new Set((await this.db.prepare("SELECT item_id FROM entries WHERE owner=?").bind(this.user.id).all()).results.map((row) => row.item_id));
    const changes = backup.items.filter((item) => !existing.has(item.id));
    const publicRows = changes.length ? (await this.db.prepare("SELECT id,payload FROM catalog_items WHERE id IN (" + changes.map(() => "?").join(",") + ")").bind(...changes.map((item) => item.id)).all()).results : [];
    const bases = new Map([...seed.map((item) => [item.id, item]), ...publicRows.map((row) => [row.id, JSON.parse(row.payload)])]);
    const commands = [], offsets = [], now = new Date().toISOString();
    for (const item of changes) {
      const key = this.user.id + ":" + item.id, payload = JSON.stringify({ ...item, manual: true, revision: 1, updatedAt: now });
      const base = bases.get(item.id);
      if (base) commands.push(this.db.prepare("INSERT INTO revisions SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM entries WHERE key=?)").bind(crypto.randomUUID(),this.user.id,item.id,0,JSON.stringify(base),"恢复前的来源资料",this.user.login,now,key));
      offsets.push(commands.length);
      commands.push(this.db.prepare("INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,?,?)").bind(key,this.user.id,item.id,item.name,payload,1,now));
      commands.push(this.db.prepare("INSERT INTO revisions SELECT ?,?,?,?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(),this.user.id,item.id,1,payload,"从备份恢复，保留现有同 ID 条目",this.user.login,now));
    }
    const results = commands.length ? await this.db.batch(commands) : [];
    const imported = offsets.reduce((sum, offset) => sum + Number(results[offset].meta.changes), 0);
    return { imported, skipped: backup.items.length - imported };
  }
  async usage(id, offset = 0) {
    const rows = await this.db.prepare("SELECT c.id,c.name FROM catalog_refs r JOIN catalog_items c ON c.id=r.item_id WHERE r.ref_id=? AND r.role='material' LIMIT 100").bind(id).all();
    const known = [...seed, ...await this.owned()].filter((x) => x.sections.some((s) => s.type === "craft" && s.items?.some((r) => r.id === id))).map((x) => ({ id: x.id, name: x.name }));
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
