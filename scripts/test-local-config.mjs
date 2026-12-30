import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ensureLocalConfig } from "./ensure-local-config.mjs";
test("clean checkout creates usable empty data and preserves existing local configuration", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "item-atlas-setup-"));
  try {
    await mkdir(path.join(root, ".openai"));
    await writeFile(
      path.join(root, ".openai/hosting.example.json"),
      '{"d1":"DB","r2":null}',
    );
    await ensureLocalConfig(root);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, "data/item-sets.json"), "utf8")), {});
    assert.deepEqual(
      JSON.parse(
        await readFile(path.join(root, "data/vendor-locations.json"), "utf8"),
      ),
      {},
    );
    await writeFile(
      path.join(root, "data/vendor-locations.json"),
      '{"9":{"coords":"test"}}',
    );
    assert.deepEqual(
      JSON.parse(await readFile(path.join(root, "data/seed.json"), "utf8")),
      [],
    );
    assert.equal(
      JSON.parse(
        await readFile(path.join(root, ".openai/hosting.json"), "utf8"),
      ).d1,
      "DB",
    );
    await writeFile(
      path.join(root, "data/seed.json"),
      '[{"id":"1","name":"测试资料"}]',
    );
    await writeFile(
      path.join(root, ".openai/hosting.json"),
      '{"d1":"DB","project_id":"local-test"}',
    );
    await ensureLocalConfig(root);
    assert.equal(
      JSON.parse(
        await readFile(path.join(root, "data/vendor-locations.json"), "utf8"),
      )["9"].coords,
      "test",
    );
    assert.equal(
      JSON.parse(await readFile(path.join(root, "data/seed.json"), "utf8"))[0]
        .name,
      "测试资料",
    );
    assert.equal(
      JSON.parse(
        await readFile(path.join(root, ".openai/hosting.json"), "utf8"),
      ).project_id,
      "local-test",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
