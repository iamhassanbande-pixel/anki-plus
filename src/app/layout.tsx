import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { SWRegister } from "@/components/SWRegister";
import { StorageGuard } from "@/components/StorageGuard";
import { SyncManager } from "@/components/SyncManager";
import { UpdateBanner } from "@/components/UpdateBanner";

export const metadata: Metadata = {
  title: "Anki+",
  description: "Répétition espacée pour les maths et les sciences",
  appleWebApp: { capable: true, title: "Anki+", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">
        <main className="mx-auto w-full max-w-xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28">{children}</main>
        <Nav />
        <SWRegister />
        <StorageGuard />
        <SyncManager />
        <UpdateBanner />
      </body>
    </html>
  );
}
