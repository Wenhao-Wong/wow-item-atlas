import { mkdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const runtime = path.join(root, ".sites-runtime");
await mkdir(runtime, { recursive: true });
const config = path.join(runtime, "d1-migrations.json");
await writeFile(
  config,
  JSON.stringify(
    {
      name: "item-atlas-local",
      compatibility_date: "2026-05-15",
      d1_databases: [
        {
          binding: "DB",
          database_name: "site-creator-d1",
          database_id: "00000000-0000-4000-8000-000000000000",
          migrations_dir: path.join(root, "drizzle"),
        },
      ],
    },
    null,
    2,
  ),
);
const result = spawnSync(
  process.execPath,
  [
    "--import",
    path.join(root, "scripts/sites-env.mjs"),
    path.join(root, "node_modules/wrangler/bin/wrangler.js"),
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--config",
    config,
    "--persist-to",
    path.join(root, ".wrangler/state"),
  ],
  { stdio: "inherit", cwd: root },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
