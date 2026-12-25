import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Room } from "@/ui/room";
import { SiteFooter, SiteHeader } from "@/ui/site";
import "./globals.css";

const limelight = localFont({ src: "./fonts/limelight-latin-400-normal.woff2", weight: "400", variable: "--font-limelight", display: "swap" });
/** Letters like Ł and ń, for names people type in. Only downloaded when a page has one. */
const limelightMore = localFont({ src: "./fonts/limelight-latin-ext-400-normal.woff2", weight: "400", variable: "--font-limelight-more", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const albertMore = localFont({ src: "./fonts/albert-sans-latin-ext-wght-normal.woff2", weight: "100 900", variable: "--font-albert-more", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const albert = localFont({ src: "./fonts/albert-sans-latin-wght-normal.woff2", weight: "100 900", variable: "--font-albert", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://liar-liar-attire.pages.dev"),
  title: { default: "Liar Liar Attire: catch AI try-on fibs before your customers do", template: "%s | Liar Liar Attire" },
  description: "Liar Liar Attire shows online clothing shops where AI try-on changes a garment, so they know which previews to show, label or hold back.",
  openGraph: { siteName: "Liar Liar Attire", type: "website" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#050a1c", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${limelight.variable} ${limelightMore.variable} ${albertMore.variable} ${albert.variable}`}>
      <body>
        <a href="#main" className="btn sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50">Skip to the page</a>
        <Room />
        <SiteHeader />
        <main id="main" tabIndex={-1} className="outline-none">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
