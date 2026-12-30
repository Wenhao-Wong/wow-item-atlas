import { readFile, writeFile, rename } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { remoteCall } from "../lib/catalog.mjs";
import { normalizeItemSet } from "../lib/item-sets.mjs";

// Pass only known equipment IDs. One fetch usually covers all pieces of a set.
const ids = [...new Set(process.argv.slice(2).flatMap(value => value.split(",")))];
if (!ids.length || !ids.every(id => /^[1-9]\d*$/.test(id))) {
  throw Error("请提供需要更新套装资料的装备 ID，用逗号或空格分隔");
}
const file = new URL("../data/item-sets.json", import.meta.url);
const tmp = new URL("../data/item-sets.json.tmp", import.meta.url);
const saved = JSON.parse(await readFile(file, "utf8"));
const covered = new Set();
for (const id of ids) {
  if (covered.has(id)) continue;
  await pause(400);
  const result = await remoteCall("fetch", { id: "item:" + id });
  const set = normalizeItemSet((result.metadata || result).equipment?.set);
  if (!set || !set.bonuses.length) throw Error("未获得有效套装效果，已停止更新：" + id);
  const previous = saved[set.id];
  const variants = new Set(previous?.variants || []);
  if (!set.pieces.some(p => p.id === id)) variants.add(id);
  for (const piece of set.pieces) {
    variants.delete(piece.id);
    covered.add(piece.id);
  }
  covered.add(id);
  saved[set.id] = { set, variants: [...variants], checkedAt: new Date().toISOString() };
  console.log(id, set.name, set.pieces.length + "/" + set.total, set.bonuses.length);
}
await writeFile(tmp, JSON.stringify(saved) + "\n", { mode: 0o600 });
await rename(tmp, file);
