import { getItem } from "@/lib/store";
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
      { error: "来源暂不可用或尚未收录此物品，可提交资料补充。" },
      { status: 404 },
    );
  }
}
