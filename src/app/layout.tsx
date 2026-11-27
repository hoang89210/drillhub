import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DrillHub — Báo cáo khoan thăm dò",
  description: "Theo dõi tiến độ, chất lượng và cảnh báo cho đội khoan thăm dò.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
