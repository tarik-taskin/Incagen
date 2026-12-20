import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { chartLocales } from './scripts/chart-locales'
import { startupBudget } from './scripts/startup-budget'
import { releaseProvenance } from './scripts/release-provenance'
import { emulatorPorts } from './src/lib/emulator-ports'

function resolveBuildVersion() {
  if (process.env.VITE_APP_VERSION) return process.env.VITE_APP_VERSION
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev'
  } catch {
    return 'dev'
  }
}

const emulatorBase = process.env.VITE_INCAGEN_TEST_PORT_BASE
// https://vite.dev/config/
export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(resolveBuildVersion()),
  },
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
