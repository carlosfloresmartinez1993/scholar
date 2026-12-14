// Pruebas de punta a punta (e2e): un navegador real recorre la app como lo haría el
// personal. Corren contra su propia base (scholar_e2e, se vacía en cada corrida),
// su propio backend (:8810) y su propio frontend (:5180): nunca tocan los datos locales.
//
//   pnpm e2e            corre todo (necesita el Postgres de docker compose arriba)
//   pnpm e2e --ui       con la ventana de Playwright para ver cada paso
import { defineConfig, devices } from "@playwright/test";

const BACKEND = "http://localhost:8810";
const FRONTEND = "http://localhost:5180";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1, // one database: the flows run one after another
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report" }]],
  outputDir: "e2e/results",
  use: {
    baseURL: FRONTEND,
    locale: "es-MX",
    timezoneId: "America/Tijuana",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // empty scholar_e2e, migrate it and start the backend with the test settings
      command:
        "uv run --directory ../backend python -m scripts.e2e_reset_db && " +
        "uv run --directory ../backend fastapi run --port 8810",
      url: `${BACKEND}/api/v1/healthz`,
      env: { ENV_FILE: "../frontend/e2e/.env.e2e", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "pnpm exec vite --port 5180 --strictPort",
      url: FRONTEND,
      env: { BACKEND_URL: BACKEND },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
