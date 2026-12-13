export default defineNuxtConfig({
  compatibilityDate: '2026-05-01',
  devtools: { enabled: false },
  telemetry: false,
  vue: { runtimeCompiler: true },
  modules: ['@nuxt/ui', '@vite-pwa/nuxt'],
  pwa: {
    client: { installPrompt: true },
    manifest: {
      name: 'Switchlog',
      short_name: 'Switchlog',
      description: 'Your Nintendo Switch game library, playtime and calendar.',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#ffffff',
      background_color: '#fafafb',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
      ]
    },
    workbox: {
      // The home page is personalized SSR. Only public build assets are safe to precache.
      navigateFallback: null,
      // Keep the static offline.html filename. Nuxt normally rewrites HTML to route paths.
      manifestTransforms: [],
      dontCacheBustURLsMatching: /_nuxt\/(?!builds\/latest\.json)/,
      globPatterns: ['_nuxt/**/*.{js,css,woff2}', 'offline.html', 'mark.svg', 'dusk.png', 'controls.svg'],
      runtimeCaching: [
        {
          urlPattern: ({ request, url, sameOrigin }) =>
            sameOrigin && request.mode === 'navigate' && url.pathname === '/',
          handler: 'NetworkOnly',
          options: { precacheFallback: { fallbackURL: '/offline.html' } }
        }
      ]
    }
  },
  ui: { fonts: false },
  colorMode: { preference: 'system', fallback: 'light', storageKey: 'switchlog-theme' },
  css: ['@fontsource-variable/geist/index.css', '~/assets/css/main.css'],
  app: {
    head: {
      title: 'Switchlog · Nintendo Switch playtime',
      htmlAttrs: { lang: 'en' },
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      meta: [
        { name: 'robots', content: 'noindex,nofollow' },
        { name: 'apple-mobile-web-app-title', content: 'Switchlog' }
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' }
      ]
    }
  },
  icon: { clientBundle: { scan: true }, provider: 'none' },
  nitro: { vercel: { functions: { maxDuration: 300 } } },
  routeRules: {
    '/': {
      headers: {
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY'
      }
    },
    '/api/**': { headers: { 'cache-control': 'private, no-store' } }
  }
})
