# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Desktop app built with Tauri 2 + React + Tailwind, rendered in a webview on Windows, macOS and Linux. The public download site in `web/` is Next.js on Vercel.)

## Users

A mix: mostly casual Spanish-speaking players who play with friends (many with offline accounts), install modpacks and shaders, and record their games, without knowing the technical side. Alongside them, advanced players who manage many instances, loaders and versions, and need to reach every option and diagnostic.

## Product Purpose

Launch and manage Minecraft (Java: Vanilla, Fabric, Forge, NeoForge; Bedrock on Windows) from a single app, with no friction between "I want to play" and being in game. Success: pressing Play gets you into the world (or a friend's server) without reading guides.

## Positioning

- **All in one:** Java, Bedrock, mods, modpacks, skins, recorder and servers in one app.
- **Fast and ad-free:** lightweight (Tauri), free, open source, downloads verified by SHA1.
- **Built in Spanish:** UI, errors and help native in Spanish, not translated.
- **Easy play with friends:** offline/LAN, joining a server directly, skins without Premium.

## Operating Context

Played on a gaming PC; the launcher stays open next to the game (logs, recorder). Typical flows: create an instance → add mods/modpack → Play; switch account (Microsoft or offline); apply a skin; join a friend's server; check logs when something fails.

## Capabilities and Constraints

- Microsoft accounts (device code) and offline accounts (offline UUID). Online-mode servers (Hypixel, etc.) require Microsoft; the launcher does not bypass that authentication.
- Offline skins via a local resource pack, applied automatically when you launch.
- Join a server directly when launching (quick play 1.20+ / `--server` on older versions).
- Instances with their own folders; history, diagnostics, backups, modpack import (CurseForge/Modrinth), integrated recorder on Windows.
- In-app auto-updates; web download page with per-OS installers.

## Brand Commitments

- Name **Metta Launcher** and logo `src/assets/metta-logo.png` / `web/public/metta-logo.png` are kept.
- Everything else visual (colors, typography, components) may be replaced in the redesign.

## Evidence on Hand

- Real version changelog in `web/components/ChangelogSection.tsx`.
- Sponsor: "The Mafia" (`web/public/sponsors/the-mafia.png`); the user did not mark it as mandatory in the redesign.
- Art in `public/art/` (amethyst, cordillera, grass, redstone).
- There are no testimonials, user numbers or benchmarks: do not invent them.

## Product Principles

1. Play first: the main action (Play / Join) is always one click away.
2. Plain language: explain errors and limits (e.g. offline vs Premium) in plain Spanish.
3. Power on request: advanced options exist but don't get in the casual player's way.
4. Honesty: never promise what the launcher doesn't do (bypassing Premium, fake numbers).
