import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "无限物品志 · 深度物品查询",
  description:
    "魔兽世界无限中文物品查询。查询属性，追溯来源；发现缺漏可提交修改建议或资料补充。",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
