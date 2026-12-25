import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { DEFAULT_SITE_URL } from "@/data/site";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? DEFAULT_SITE_URL;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Metta Launcher — Launcher moderno para Minecraft",
    template: "%s · Metta Launcher",
  },
  description:
    "Launcher de Minecraft gratis, ligero y en español para Windows, macOS y Linux. Vanilla, Fabric, Forge, NeoForge y Bedrock, skins offline y entrar directo a servidores.",
  applicationName: "Metta Launcher",
  keywords: [
    "Minecraft launcher",
    "Metta Launcher",
    "Fabric",
    "Forge",
    "NeoForge",
    "Bedrock",
    "Minecraft Java",
    "launcher Windows",
    "launcher macOS",
    "launcher Linux",
  ],
  authors: [{ name: "Metta" }],
  openGraph: {
    type: "website",
    locale: "es_ES",
    siteName: "Metta Launcher",
    title: "Metta Launcher — Tu mundo. Tu forma de jugar.",
    description:
      "Launcher moderno para Minecraft con soporte para Vanilla, Fabric, Forge, NeoForge y Bedrock en Windows.",
    images: [
      {
        url: "/og-image.png",
        width: 1280,
        height: 800,
        alt: "Metta Launcher",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Metta Launcher — Tu mundo. Tu forma de jugar.",
    description:
      "Launcher moderno para Minecraft con soporte para Vanilla, Fabric, Forge, NeoForge y Bedrock en Windows.",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [{ url: "/favicon.png", type: "image/png" }],
    shortcut: ["/favicon.png"],
    apple: [{ url: "/favicon.png" }],
  },
  alternates: {
    canonical: SITE_URL,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#131415",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className={`scroll-smooth ${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
