import type { Metadata, Viewport } from "next";
import { Noto_Sans_Sinhala } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { LangProvider } from "@/i18n/client";
import { getI18n } from "@/i18n/server";
import "./globals.css";

const noto = Noto_Sans_Sinhala({ subsets: ["sinhala", "latin"], variable: "--font-noto", display: "swap" });

export const metadata: Metadata = {
  title: "New Wasana Products",
  robots: { index: false, follow: false, noarchive: true },
};

export const viewport: Viewport = { themeColor: "#12308A" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { lang } = await getI18n();
  return (
    <html lang={lang} className={`${noto.variable} antialiased`}>
      <body className="min-h-dvh">
        <LangProvider lang={lang}>
          {children}
          <Toaster position="top-center" />
        </LangProvider>
      </body>
    </html>
  );
}
