import type { Metadata, Viewport } from "next";
import { Anybody, Instrument_Sans } from "next/font/google";
import { SiteFooter, SiteHeader } from "@/ui/site";
import "./globals.css";

const anybody = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-anybody", display: "swap" });
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Liar Liar Attire: catch AI try-on fibs before your customers do", template: "%s | Liar Liar Attire" },
  description: "Liar Liar Attire shows online clothing shops where AI try-on changes a garment, so they know which previews to show, label or hold back.",
};
export const viewport: Viewport = { themeColor: "#f5f2ea" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${anybody.variable} ${instrument.variable}`}>
      <body>
        <a href="#main" className="btn sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50">Skip to the page</a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className="outline-none">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
