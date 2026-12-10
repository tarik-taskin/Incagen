import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { chartLocales } from './scripts/chart-locales'
import { startupBudget } from './scripts/startup-budget'
import { releaseProvenance } from './scripts/release-provenance'
import { emulatorPorts } from './src/lib/emulator-ports'

const emulatorBase = process.env.VITE_INCAGEN_TEST_PORT_BASE
// https://vite.dev/config/
export default defineConfig({
  // Ayrı port bloklarında çalışan tarayıcı testleri aynı optimize edilmiş bağımlılıkları yeniden yazmaz.
  cacheDir: emulatorBase ? `node_modules/.vite-incagen-${emulatorPorts(emulatorBase).web}` : undefined,
  plugins: [react(), chartLocales(), startupBudget(), releaseProvenance()],
  // shadcn bileşenleri `@/` ile src köküne bağlanır; göreli importlar da geçerli kalır.
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        // Ağır servis ve grafik bağımlılıklarını önbelleklenebilir ayrı parçalarda tutar.
        manualChunks(id) {
          if (id.includes('/echarts/') || id.includes('/zrender/')) return 'charts';
          if (id.includes('/@firebase/firestore/')) return 'firestore';
          if (id.includes('/@firebase/auth/')) return 'auth';
          if (/\/@firebase\/(app|component|logger|util)\//.test(id)) return 'firebase-core';
          if (id.includes('/zod/')) return 'validation';
        },
      },
    },
  },
})
