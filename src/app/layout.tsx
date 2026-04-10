import type { Metadata } from "next";
import { Outfit, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Ralph Dashboard",
  description: "Ralph Claude Code Dashboard - 管理和监控Ralph自主编程循环",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body
        className={`${outfit.variable} ${jetbrainsMono.variable} font-[family-name:var(--font-sans)] min-h-screen antialiased`}
        style={{ backgroundColor: "var(--color-bg-primary)", color: "var(--color-text-primary)" }}
      >
        {children}
      </body>
    </html>
  );
}
