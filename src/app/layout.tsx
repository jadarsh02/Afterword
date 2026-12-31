import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Afterword — Your reading life",
  description: "A personal home for your books, reflections, and the moments that stay with you.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
