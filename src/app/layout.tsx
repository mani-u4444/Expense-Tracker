import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "dailywise — Your money, made simple",
  description: "Track money jars, investments, budgets and recurring payments across mobile and web, synced with your private Supabase workspace.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/dailywise-192.png", apple: "/icons/dailywise-192.png" },
  appleWebApp: { capable: true, title: "dailywise", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#171d35" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-100 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
