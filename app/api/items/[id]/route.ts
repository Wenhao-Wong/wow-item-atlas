import { getItem, save, writeGuard } from "@/lib/store";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^\d+$/.test(id))
    return Response.json({ error: "物品 ID 无效" }, { status: 400 });
  try {
    return Response.json(
      await getItem(id, new URL(request.url).searchParams.has("refresh")),
    );
  } catch {
    return Response.json(
      { error: "来源暂不可用或尚未收录此物品，可手动补充。" },
      { status: 404 },
    );
  }
}
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    writeGuard(request);
    if (Number(request.headers.get("content-length")) > 250000)
      return Response.json({ error: "条目过大" }, { status: 413 });
    const { id } = await params;
    const b: any = await request.json();
    if (JSON.stringify(b).length > 250000 || b.item?.id !== id)
      throw Error("物品数据不正确");
    return Response.json(await save(b.item, b.note, Number(b.expected) || 0));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
