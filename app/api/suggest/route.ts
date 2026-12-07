const SUGGEST_TO = "598449724@qq.com";
// 修改建议与资料补充（Next 侧同构实现）：不在线改资料，返回邮件草稿由浏览器发出。
export async function POST(request: Request) {
  try {
    const data: any = await request.json();
    if (data.website) return Response.json({ error: "提交失败" }, { status: 400 });
    const kind = data.kind === "资料补充" ? "资料补充" : "修改建议";
    const content = String(data.content || "").trim();
    if (content.length < 5 || content.length > 2000)
      return Response.json({ error: "请填写 5–2000 字的内容" }, { status: 400 });
    const itemId = String(data.itemId || "").trim();
    if (itemId && !/^\d{1,10}$/.test(itemId))
      return Response.json({ error: "物品 ID 应为数字" }, { status: 400 });
    const itemName = String(data.itemName || "").trim().slice(0, 100);
    const contact = String(data.contact || "").trim().slice(0, 120);
    const pageUrl = String(data.pageUrl || "").trim().slice(0, 300);
    const subject = "【物品志】" + kind + "：" + (itemName || itemId || "未指定物品");
    const body = [
      "类型：" + kind,
      itemId ? "物品 ID：" + itemId : null,
      itemName ? "物品名称：" + itemName : null,
      pageUrl ? "页面：" + pageUrl : null,
      contact ? "联系方式：" + contact : null,
      "",
      content,
      "",
      "提交时间：" + new Date().toISOString(),
    ]
      .filter((line) => line !== null)
      .join("\n");
    return Response.json({ sent: false, fallback: { to: SUGGEST_TO, subject, body } });
  } catch {
    return Response.json({ error: "提交失败，请稍后重试" }, { status: 400 });
  }
}
