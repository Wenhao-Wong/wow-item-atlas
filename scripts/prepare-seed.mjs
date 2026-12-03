import { loadItem } from "../lib/catalog.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
let vendorLocations = {};
try {
  vendorLocations = JSON.parse(
    await readFile(
      new URL("../data/vendor-locations.json", import.meta.url),
      "utf8",
    ),
  );
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const run = promisify(execFile);
const pending = new Map();
async function call(name, args) {
  const key = JSON.stringify([name, args]);
  if (!pending.has(key))
    pending.set(
      key,
      (async () => {
        const { stdout } = await run(
          "curl",
          [
            "--fail",
            "-s",
            "--max-time",
            "25",
            "https://wuxianwow.com/mcp",
            "-H",
            "Content-Type: application/json",
            "-H",
            "Accept: application/json, text/event-stream",
            "--data-binary",
            JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name, arguments: args },
            }),
          ],
          { maxBuffer: 8e6 },
        );
        const d = JSON.parse(stdout);
        return JSON.parse(d.result.content.find((x) => x.type === "text").text);
      })(),
    );
  return pending.get(key);
}
const ids = [
  250528, 251380, 2841, 2840, 3576, 2770, 2771, 3478, 2836, 2842, 2775, 249427,
  5498, 5956, 6953, 6994, 6993, 6895, 7083, 6996, 273032, 273035, 279839,
  279849, 4430, 6042, 6041, 4238, 2996, 2589, 4240, 2997, 2592, 858, 2447, 765,
  3371, 2835, 3470, 3575,
];
const output = [];
let index = 0;
async function worker() {
  while (index < ids.length) {
    const id = ids[index++];
    try {
      const i = await loadItem(String(id), call, vendorLocations);
      output.push(i);
      console.log(output.length, i.id, i.name);
    } catch (e) {
      console.log("SKIP", id, e.message);
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
output.sort((a, b) => ids.indexOf(Number(a.id)) - ids.indexOf(Number(b.id)));
await writeFile("data/seed.json", JSON.stringify(output, null, 2) + "\n");
console.log("Saved", output.length);
