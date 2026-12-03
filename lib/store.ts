import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import seedData from "@/data/seed.json";
import vendorLocations from "@/data/vendor-locations.json";
import {
  loadItem,
  searchable,
  validateItem,
  linkKnownItems,
} from "./catalog.mjs";
import type { Item } from "./types";
export const seed = seedData as Item[];
export async function user() {
  return getChatGPTUser();
}
function db() {
  if (!env.DB) throw Error("数据库尚未连接");
  return env.DB;
}
export async function owned() {
  const u = await user();
  if (!u) return [];
  const r = await db()
    .prepare("SELECT payload,revision FROM entries WHERE owner = ?")
    .bind(u.userId)
    .all<{ payload: string; revision: number }>();
  return r.results.map((x) => ({
    ...JSON.parse(x.payload),
    revision: x.revision,
    manual: true,
  })) as Item[];
}
export async function getItem(id: string, refresh = false): Promise<Item> {
  const local = (await owned()).find((x) => x.id === id);
  if (local) return local;
  const cached = seed.find((x) => x.id === id);
  if (cached && !refresh) return cached;
  try {
    return await loadItem(id, undefined, vendorLocations);
  } catch (e) {
    if (cached)
      return {
        ...cached,
        warnings: [
          ...cached.warnings,
          "外部来源暂不可用，当前展示首批核验资料。",
        ],
      };
    throw e;
  }
}
export async function list(query: string) {
  const local = await owned();
  const map = new Map(seed.map((x) => [x.id, x]));
  local.forEach((x) => map.set(x.id, x));
  return searchable([...map.values()], query);
}
export async function save(item: Item, note: string, expected: number) {
  const u = await user();
  if (!u) throw Error("请先登录后编辑");
  validateItem(item);
  item = linkKnownItems(item, [...seed, ...(await owned())]);
  if (!note?.trim()) throw Error("请填写修改说明");
  const key = u.userId + ":" + item.id;
  const revision = expected + 1;
  const now = new Date().toISOString();
  const saved = { ...item, manual: true, revision, updatedAt: now };
  const payload = JSON.stringify(saved);
  const current = await db()
    .prepare("SELECT revision FROM entries WHERE key = ?")
    .bind(key)
    .first<{ revision: number }>();
  if ((current?.revision || 0) !== expected)
    throw Error("资料已被其他窗口修改，请重新打开后再编辑");
  // The compare-and-swap write and history insert execute atomically; history is
  // conditional on the preceding write, so concurrent edits cannot corrupt it.
  const base = expected === 0 ? seed.find((x) => x.id === item.id) : null;
  const commands = [];
  if (base)
    commands.push(
      db()
        .prepare(
          "INSERT INTO revisions (id,owner,item_id,revision,payload,note,actor,created_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM entries WHERE key = ?)",
        )
        .bind(
          crypto.randomUUID(),
          u.userId,
          item.id,
          0,
          JSON.stringify(base),
          "首次人工修改前的来源资料",
          u.email || u.userId,
          now,
          key,
        ),
    );
  const offset = commands.length;
  commands.push(
    db()
      .prepare(
        "INSERT INTO entries (key,owner,item_id,name,payload,revision,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name,payload=excluded.payload,revision=excluded.revision,updated_at=excluded.updated_at WHERE entries.revision = ?",
      )
      .bind(
        key,
        u.userId,
        item.id,
        item.name,
        payload,
        revision,
        now,
        expected,
      ),
    db()
      .prepare(
        "INSERT INTO revisions (id,owner,item_id,revision,payload,note,actor,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes() = 1",
      )
      .bind(
        crypto.randomUUID(),
        u.userId,
        item.id,
        revision,
        payload,
        note,
        u.email || u.userId,
        now,
      ),
  );
  const r = await db().batch(commands);
  if (!r[offset].meta.changes) throw Error("资料已发生变化，请刷新后重试");
  return saved;
}
export async function history(id: string) {
  const u = await user();
  if (!u) return [];
  const r = await db()
    .prepare(
      "SELECT * FROM revisions WHERE owner = ? AND item_id = ? ORDER BY revision DESC",
    )
    .bind(u.userId, id)
    .all();
  return r.results;
}
export function writeGuard(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    throw Error("请求来源无效");
}
