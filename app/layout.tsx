import type { Metadata } from "next";
import "./globals.css";
import "./ui-refresh.css";

export const metadata: Metadata = {
  title: "博望之火｜个人规划与复盘",
  description: "把目标、阶段与每日投入放在同一个计划里，随时查看进展，导出 Word 复盘。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
