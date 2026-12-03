import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "无限物品志 · 每一件物品，都有来处",
  description:
    "魔兽世界无限中文物品查询。沿物品、配方和材料连续探索，记录你的核验与修正。",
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
