import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { DataStore, connectPostgres } from "../src/store.js";

const connectionString = process.env.TEST_DATABASE_URL;

test("PostgreSQL persists records, state, and uploaded files", {
  skip: !connectionString
}, async t => {
  const adapter = await connectPostgres({ connectionString });
  const { rows: previousStateRows } = await adapter.pool.query(
    "SELECT counters, meta FROM app_state WHERE id = 1"
  );
  const previousState = previousStateRows[0] || null;
  const stateKey = `postgres_test_${randomUUID().replace(/-/g, "_")}`;
  let record;
  let filename;
  t.after(async () => {
    try {
      if (filename) {
        await adapter.pool.query("DELETE FROM uploads WHERE filename = $1", [filename]);
      }
      if (record) {
        await adapter.pool.query('DELETE FROM "users" WHERE id = $1', [record.id]);
      }
      if (previousState) {
        await adapter.pool.query(
          "UPDATE app_state SET counters = $1::jsonb, meta = $2::jsonb WHERE id = 1",
          [JSON.stringify(previousState.counters), JSON.stringify(previousState.meta)]
        );
      } else {
        await adapter.pool.query("DELETE FROM app_state WHERE id = 1");
      }
    } finally {
      await adapter.close();
    }
  });

  const store = await new DataStore(adapter).load();
  record = store.add("users", {
    name: `PostgreSQL test ${randomUUID()}`,
    role: "patient"
  });
  store.data.meta[stateKey] = true;
  await store.save();

  const reloaded = await new DataStore(adapter).load();
  assert.equal(reloaded.get("users", record.id).name, record.name);
  assert.equal(reloaded.data.meta[stateKey], true);

  filename = `postgres-integration-test-${randomUUID()}`;
  const content = Buffer.from("postgres upload test");
  await adapter.putUpload(content, filename);
  assert.equal(await adapter.hasUpload(filename), true);

  let downloadName = "";
  let downloaded;
  const response = {
    attachment(name) {
      downloadName = name;
      return this;
    },
    send(buffer) {
      downloaded = buffer;
      return this;
    }
  };
  assert.equal(await adapter.sendUpload(response, filename, "test-file.bin"), true);
  assert.equal(downloadName, "test-file.bin");
  assert.deepEqual(downloaded, content);
});
