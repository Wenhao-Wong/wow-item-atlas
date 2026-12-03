import { constants } from "node:fs";
import { access, copyFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
export async function ensureLocalConfig(base = root) {
  await mkdir(path.join(base, ".openai"), { recursive: true });
  await mkdir(path.join(base, "data"), { recursive: true });
  const config = path.join(base, ".openai/hosting.json");
  try {
    await access(config);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    try {
      await copyFile(
        path.join(base, ".openai/hosting.example.json"),
        config,
        constants.COPYFILE_EXCL,
      );
    } catch (copyError) {
      if (copyError.code !== "EEXIST") throw copyError;
    }
  }
  try {
    await writeFile(path.join(base, "data/seed.json"), "[]\n", { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await ensureLocalConfig();
  console.log(
    "Local configuration ready; existing data and deployment settings preserved.",
  );
}
