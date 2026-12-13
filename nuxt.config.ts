export default defineNuxtConfig({
  compatibilityDate: '2026-05-01',
  devtools: { enabled: false },
  telemetry: false,
  vue: { runtimeCompiler: true },
  modules: ['@nuxt/ui'],
  ui: { fonts: false, colorMode: false },
  css: ['@fontsource-variable/geist/index.css', '~/assets/css/main.css'],
  app: {
    head: {
      title: 'Switchlog · Nintendo Switch playtime',
      htmlAttrs: { lang: 'en' },
      meta: [{ name: 'robots', content: 'noindex,nofollow' }],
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
