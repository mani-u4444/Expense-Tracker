import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./themes.css";
import { THEME_BOOT_SCRIPT } from "@/lib/themes";

export const metadata: Metadata = {
  title: "dailywise — Your money, made simple",
  description: "Track accounts, budgets, goals, investments, credit cards and recurring payments across mobile and web in your private workspace.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/dailywise-192.png", apple: "/icons/dailywise-192.png" },
  appleWebApp: { capable: true, title: "dailywise", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#171d35" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} /></head>
      <body className="bg-slate-100 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
