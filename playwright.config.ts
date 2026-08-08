import { defineConfig, devices } from '@playwright/test';

/**
 * Banco de pruebas de navegador (bloqueante B-2 de la revisión de
 * preparación de la historia 5a60d837): sin esto, la mitad «dentro del
 * worklet» del criterio §7.1 no es verificable — sólo Vitest en Node existe
 * para el resto de la suite.
 *
 * Separado de `vitest.config.ts` a propósito: los specs de Playwright usan
 * su propio `test`/`expect`, incompatibles con los de Vitest, así que viven
 * en apps/web/test-browser, fuera del patrón que indexa Vitest (paquetes con
 * carpeta "test", no "test-browser"), y corren con su propio comando
 * (`npm run test:browser`).
 */
export default defineConfig({
  testDir: './apps/web/test-browser',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  webServer: {
    command: 'npm run dev --workspace apps/web -- --port 5183 --strictPort',
    url: 'http://localhost:5183',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000
  },
  use: {
    baseURL: 'http://localhost:5183'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
