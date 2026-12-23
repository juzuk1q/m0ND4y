import { existsSync } from 'node:fs'

// конфигурация Nuxt 4 SPA (ssr: false - статическая сборка для Capacitor WebView)
export default defineNuxtConfig({
  ssr: false,
  compatibilityDate: '2025-08-01',
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  // глобальные стили: Vuetify, основной шрифт Manrope, акцидентный Unbounded и наш style.css
  css: ['vuetify/styles', '@fontsource-variable/manrope/index.css', '@fontsource/unbounded/700.css', '~/style.css'],
  app: {
    head: {
      title: 'monday',
      htmlAttrs: { lang: 'ru' },
      link: [{ rel: 'icon', href: '/logo.svg' }],
      meta: [
        { name: 'theme-color', content: '#22539c' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
    },
  },
  // публичные флаги, которые попадают в собранный клиент при `npm run generate`
  runtimeConfig: {
    public: {
      apiBase: process.env.MONDAY_API_URL || '',                // адрес бэкенда (например http://127.0.0.1:8000)
      fcmTest: process.env.MONDAY_FCM_TEST === '1',             // показывать карточку «Проверка Firebase» в профиле
      fcm: existsSync('android/app/google-services.json'),      // есть ли конфиг Firebase в Android-проекте
    },
  },
})
