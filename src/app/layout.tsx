import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Syne } from "next/font/google";
import type { ReactNode } from "react";
import { EngineCanvas } from "@/components/engine/EngineCanvas";
import { EngineProvider } from "@/components/engine/EngineProvider";
import { UnderTheHoodInspector } from "@/components/engine/UnderTheHoodInspector";
import { PROFILE } from "@/data/profile";
import "./globals.css";

const syne = Syne({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-syne",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://brandonbehbahani.github.io"),
  title: {
    default: `${PROFILE.name} — ${PROFILE.role}`,
    template: `%s · ${PROFILE.name}`,
  },
  description: PROFILE.subheadline,
  keywords: [
    "Brandon Behbahani",
    "Software Developer",
    "IT Specialist",
    "Systems Technician",
    "AWS Cloud Infrastructure",
    "Full-Stack Developer",
    "SQL",
    "JavaScript",
    "Python",
    "Solidity",
    "Miami",
  ],
  authors: [{ name: PROFILE.name }],
  openGraph: {
    type: "website",
    url: "https://brandonbehbahani.github.io",
    title: `${PROFILE.name} — ${PROFILE.role}`,
    description: PROFILE.subheadline,
    siteName: PROFILE.name,
  },
  twitter: {
    card: "summary_large_image",
    title: `${PROFILE.name} — ${PROFILE.role}`,
    description: PROFILE.subheadline,
  },
};

export const viewport: Viewport = {
  themeColor: "#DFE4ED",
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="light"
      className={`${syne.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-dvh bg-void font-sans text-ink antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:border focus:border-cyan-signal focus:bg-void focus:px-4 focus:py-2 focus:font-mono focus:text-xs focus:text-cyan-signal"
        >
          Skip to main content
        </a>
        <EngineProvider>
          <EngineCanvas />
          <div className="relative z-10">{children}</div>
          <UnderTheHoodInspector />
        </EngineProvider>
      </body>
    </html>
  );
}
