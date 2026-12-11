import vinext from "vinext";
import { defineConfig, loadEnv } from "vite";

const host = "127.0.0.1";
const aiEnvNames = ["BOWANG_ENABLE_AI", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL"];
const localBindings = {
  name: "plan-workbench-local",
  main: "./worker/index.ts",
  compatibility_date: "2026-05-08",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: [
    {
      binding: "DB",
      database_name: "plan-workbench-local",
      database_id: "00000000-0000-4000-8000-000000000000",
    },
  ],
  r2_buckets: [
    {
      binding: "MEDIA",
      bucket_name: "plan-workbench-local-media",
    },
  ],
};

export default defineConfig(async ({ command, isPreview }) => {
  process.env.WRANGLER_SEND_METRICS = "false";
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  const { cloudflare } = await import("@cloudflare/vite-plugin");
  const localEnv = command === "serve" && !isPreview
    ? loadEnv("development", process.cwd(), aiEnvNames)
    : {};
  const aiBindings = Object.fromEntries(
    aiEnvNames.filter((name) => name in localEnv).map((name) => [name, localEnv[name]]),
  );

  return {
    server: {
      host,
      strictPort: true,
      cors: false,
    },
    preview: { host, strictPort: true, cors: false },
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: { ...localBindings, vars: aiBindings },
        remoteBindings: false,
        inspectorPort: false,
        persistState: { path: ".wrangler/state" },
      }),
    ],
  };
});
