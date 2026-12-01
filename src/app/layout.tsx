import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "CET Focus · 四六级专注背单词",
  description:
    "本地优先的四六级背词工具：SM-2 间隔重复、卡片/拼写/刷题三模式、AI 助记与多端同步。",
  applicationName: "CET Focus",
};

export const viewport: Viewport = {
  themeColor: "#09090B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className="dark" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-ink">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
