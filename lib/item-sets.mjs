// Store only tooltip fields. The same set can have several item IDs for one slot.
const list = value => Array.isArray(value) ? value : [];
const validId = id => (typeof id === "string" || typeof id === "number") &&
  /^[1-9]\d*$/.test(id) && Number(id) <= 2147483647;

export function normalizeItemSet(raw) {
  if (!validId(raw?.id) || typeof raw.name !== "string" || !raw.name.trim()) return;
  const parts = new Map();
  for (const p of list(raw.pieces)) {
    if (!validId(p?.item_id) || p.hidden || typeof p.name !== "string" || !p.name.trim()) continue;
    const id = String(p.item_id);
    parts.set(id, { id, name: p.name.trim() });
  }
  const pieces = [...parts.values()];
  const total = Number.isInteger(raw.pieces_total) && raw.pieces_total > 0 ? raw.pieces_total : pieces.length;
  if (!total) return;
  const bonuses = new Map();
  for (const b of list(raw.bonuses)) {
    const count = b?.pieces;
    const text = typeof b?.text === "string" ? b.text.trim() : "";
    if (!Number.isInteger(count) || count <= 0 || count > total || !text) continue;
    bonuses.set(count + ":" + text, { count, text });
  }
  return {
    id: String(raw.id), name: raw.name.trim(), total, pieces,
    bonuses: [...bonuses.values()].sort((a, b) => a.count - b.count),
  };
}

export function withItemSet(item, set, checkedAt) {
  if (!item || !set || item.itemSet) return item;
  const url = "https://wuxianwow.com/set/" + set.id;
  const note = "套装部件和件数效果" + (checkedAt ? " · " + checkedAt.slice(0, 10) : "");
  const sources = item.sources.some(s => s.url === url) ? item.sources
    : [...item.sources, { name: "无限图鉴 · " + set.name, url, note }];
  return { ...item, itemSet: set, sources };
}
