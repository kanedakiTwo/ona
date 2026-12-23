"use client"

import localFont from "next/font/local"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { AuthProvider } from "@/lib/auth"
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration"
import { RootShell } from "@/components/shared/RootShell"
import { isBareRoute } from "@/lib/routeAccess"
import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { recordVisit } from "@/lib/pwa/installPrompt"
import { reportInstalledOpen } from "@/lib/pwa/installedOpen"
import { installPushOpenedReporter, reportPathView } from "@/lib/usageEvents"
import { installChunkReload, installErrorReporter } from "@/lib/errorReporter"
import { CF_BEACON_SRC, cfBeaconAttr } from "@/lib/cfBeacon"
import { SITE_DESCRIPTION } from "@/lib/site"
import { rootHead } from "@/lib/pageHead"
import "./globals.css"

// The fonts live in the repo (./fonts, the same latin files next/font/google
// used to download from Google, all SIL OFL): the build no longer fetches
// fonts.googleapis.com, a network call that could fail a Railway build
// («ona-web: FAILED», E-161, 2026-12-11). Variable files: one per style.
const inter = localFont({
  src: [{ path: "./fonts/inter-latin.woff2", weight: "300 700", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
})

const fraunces = localFont({
  src: [{ path: "./fonts/fraunces-latin.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-fraunces",
  display: "swap",
  adjustFontFallback: "Times New Roman",
})

const cormorant = localFont({
  src: [
    { path: "./fonts/cormorant-garamond-latin.woff2", weight: "300 500", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-italic.woff2", weight: "300 500", style: "italic" },
  ],
  variable: "--font-cormorant",
  display: "swap",
  adjustFontFallback: "Times New Roman",
})

const jetbrains = localFont({
  src: [{ path: "./fonts/jetbrains-mono-latin.woff2", weight: "400", style: "normal" }],
  variable: "--font-jetbrains",
  display: "swap",
  adjustFontFallback: false,
})

// Cookieless visit statistics (Cloudflare Web Analytics), only when the token is set at build time.
const CF_BEACON = cfBeaconAttr(process.env.NEXT_PUBLIC_CF_BEACON_TOKEN)

const APPLE_SPLASH_IMAGES = [
  { src: "splash-2048x2732.png", w: 1024, h: 1366, dpr: 2 },
  { src: "splash-1668x2388.png", w: 834, h: 1194, dpr: 2 },
  { src: "splash-1536x2048.png", w: 768, h: 1024, dpr: 2 },
  { src: "splash-1290x2796.png", w: 430, h: 932, dpr: 3 },
  { src: "splash-1179x2556.png", w: 393, h: 852, dpr: 3 },
  { src: "splash-1170x2532.png", w: 390, h: 844, dpr: 3 },
  { src: "splash-1125x2436.png", w: 375, h: 812, dpr: 3 },
  { src: "splash-1242x2688.png", w: 414, h: 896, dpr: 3 },
] as const

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  // Who may open which page and with which chrome: lib/routeAccess.ts (applied by RootShell).
  const isPublicRoute = isBareRoute(pathname)
  const head = rootHead(pathname)

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60 * 1000, retry: 1 },
        },
      })
  )

  useEffect(() => {
    // In-house error tracker (specs/errors.md): window errors + unhandled rejections.
    installErrorReporter()
    // PRO-143: a tab older than the last deploy reloads once on a ChunkLoadError.
    installChunkReload()
    recordVisit()
    // PRO-83: count installed-app opens (aggregate only, once a day).
    reportInstalledOpen()
    // PRO-120: a tapped notification (aggregate only).
    return installPushOpenedReporter()
  }, [])

  // PRO-120: screens seen (the API keeps one per person, screen and day) and recipes opened.
  const prevPath = useRef<string | null>(null)
  useEffect(() => {
    reportPathView(pathname, prevPath.current)
    prevPath.current = pathname
  }, [pathname])

  return (
    <html
      lang="es"
      className={`${inter.variable} ${fraunces.variable} ${cormorant.variable} ${jetbrains.variable}`}
    >
      <head>
        {/* Default title, description, canonical and noindex of the pages without Next `metadata` (lib/pageHead.ts). */}
        {head && (
          <>
            <title>{head.title}</title>
            <meta name="description" content={SITE_DESCRIPTION} />
            {head.canonical && <link rel="canonical" href={head.canonical} />}
            {head.noindex && <meta name="robots" content="noindex" />}
            {head.jsonLd && (
              <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(head.jsonLd).replace(/</g, "\\u003c") }} />
            )}
          </>
        )}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />

        {/* PWA manifest + theme */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content={isPublicRoute ? "#1A1612" : "#FAF6EE"} />

        {/* iOS PWA capabilities */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Mimoia" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />

        {CF_BEACON && <script defer src={CF_BEACON_SRC} data-cf-beacon={CF_BEACON} />}

        {/* iOS splash screens */}
        {APPLE_SPLASH_IMAGES.map((img) => (
          <link
            key={img.src}
            rel="apple-touch-startup-image"
            href={`/icons/${img.src}`}
            media={`(device-width: ${img.w}px) and (device-height: ${img.h}px) and (-webkit-device-pixel-ratio: ${img.dpr}) and (orientation: portrait)`}
          />
        ))}
      </head>
      <body>
        <ServiceWorkerRegistration />
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RootShell pathname={pathname}>
              {children}
            </RootShell>
          </AuthProvider>
        </QueryClientProvider>
      </body>
    </html>
  )
}
