import { list } from "@/lib/store";
import { remoteCall } from "@/lib/catalog.mjs";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const page = Math.max(
    1,
    Math.min(100, Number(url.searchParams.get("page")) || 1),
  );
  try {
    const local = await list(q);
    if (!q)
      return Response.json({ items: local, total: local.length, page: 1 });
    let warning = "";
    let results: any[] = [];
    let total = 0;
    try {
      const r = await remoteCall("search", {
        query: q,
        kind: "item",
        limit: 30,
        page,
      });
      results = (r.results || []).map((x: any) => ({
        id: String(x.id).replace("item:", ""),
        name: x.title,
        category: "物品",
        snippet: x.snippet,
        qualityId: 1,
      }));
      total = r.total ?? r.total_count ?? results.length;
    } catch {
      warning = "在线来源暂不可用，当前仅搜索首批资料和你的修正条目。";
    }
    const merged = new Map(results.map((x) => [x.id, x]));
    if (page === 1) local.forEach((x: any) => merged.set(x.id, x));
    return Response.json({
      items: [...merged.values()].sort(
        (a, b) => Number(b.name === q) - Number(a.name === q),
      ),
      total: Math.max(total, merged.size),
      page,
      warning,
    });
  } catch {
    return Response.json(
      { error: "搜索暂时不可用，请稍后重试。" },
      { status: 503 },
    );
  }
}
