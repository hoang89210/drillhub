import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DrillHub Quan trắc",
  description: "Quan trắc địa kỹ thuật: chu kỳ đo, ngưỡng 3 cấp, cảnh báo và báo cáo (đang xây dựng).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
