import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "小說譯文閱讀器",
  description: "本地 AI 翻譯網路小說靜態閱讀器",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body className="antialiased min-h-screen bg-stone-950 text-stone-100">
        {children}
      </body>
    </html>
  );
}
