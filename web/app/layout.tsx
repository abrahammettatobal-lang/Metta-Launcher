import type { Metadata, Viewport } from "next";
import "@fontsource/jersey-15";
import "@fontsource-variable/rubik";
import "@fontsource-variable/geist-mono";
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
    "Launcher de Minecraft gratis para Windows, macOS y Linux, en once idiomas. Vanilla, Fabric, Forge, NeoForge y Bedrock, mods de Modrinth, tu propio servidor y un Laboratorio para cambiar el juego sin programar.",
  applicationName: "Metta Launcher",
  keywords: [
    "Minecraft launcher",
    "Metta Launcher",
    "Fabric",
    "Forge",
    "NeoForge",
    "Bedrock",
    "Modrinth",
    "servidor de Minecraft",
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
    title: "Metta Launcher — Todo Minecraft, en una sola app",
    description:
      "Gratis para Windows, macOS y Linux. Mods, modpacks, servidores, skins y un Laboratorio para cambiar el juego sin programar.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Metta Launcher",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Metta Launcher — Todo Minecraft, en una sola app",
    description:
      "Gratis para Windows, macOS y Linux. Mods, modpacks, servidores, skins y un Laboratorio para cambiar el juego sin programar.",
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
  themeColor: "#151c42",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className="scroll-smooth">
      <body>{children}</body>
    </html>
  );
}
