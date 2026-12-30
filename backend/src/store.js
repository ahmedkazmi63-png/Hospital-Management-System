import pg from "pg";

const { Pool } = pg;

export const EMPTY_DATA = {
  counters: {},
  meta: {},
  users: [],
  doctor_applications: [],
  appointments: [],
  schedules: [],
  departments: [],
  notifications: [],
  documents: [],
  prescriptions: [],
  reviews: [],
  support: [],
  activity: []
};

const LIST_KEYS = [
  "users", "doctor_applications", "appointments", "schedules", "departments",
  "notifications", "documents", "prescriptions", "reviews", "support", "activity"
];

const USER_DEFAULTS = {
  name: "", email: "", username: "", role: "patient", phone: "", address: "",
  active: true, specialization: "", qualifications: "", department: "",
  fee: 0, availability: "", bio: "", experience_years: 0, license_no: "", dob: ""
};

const clone = value => JSON.parse(JSON.stringify(value));

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${stableStringify(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

export class StorageError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "StorageError";
  }
}

export class DataStore {
  constructor(adapter) {
    this.adapter = adapter;
    this.data = clone(EMPTY_DATA);
  }

  async load() {
    const data = await this.adapter.load(EMPTY_DATA);
    this.data = data;
    this.normalize();
    return this;
  }

  normalize() {
    for (const [key, value] of Object.entries(EMPTY_DATA)) {
      if (this.data[key] === undefined) this.data[key] = Array.isArray(value) ? [] : {};
    }
    for (const user of this.data.users) {
      for (const [key, value] of Object.entries(USER_DEFAULTS)) {
        if (user[key] === undefined) user[key] = value;
      }
    }
    for (const [name, items] of Object.entries(this.data)) {
      if (name === "counters" || name === "meta" || !Array.isArray(items)) continue;
      const highest = items.reduce((max, item) =>
        Number.isInteger(item?.id) ? Math.max(max, item.id) : max, 0);
      this.data.counters[name] = Math.max(this.data.counters[name] || 0, highest);
    }
  }

  async reload() {
    try {
      await this.load();
    } catch (error) {
      console.error("Could not reload data from PostgreSQL:", error);
    }
  }

  async save(rollback = true) {
    try {
      await this.adapter.save(this.data);
    } catch (error) {
      console.error("PostgreSQL save failed:", error);
      if (rollback) await this.reload();
      throw new StorageError(
        `Could not save data to PostgreSQL (${error.message}). Check your database connection settings.`,
        { cause: error }
      );
    }
  }

  add(collection, record) {
    const counters = this.data.counters;
    counters[collection] = (counters[collection] || 0) + 1;
    record.id = counters[collection];
    this.data[collection].push(record);
    return record;
  }

  get(collection, recordId) {
    const id = Number(recordId);
    return this.data[collection].find(item => item.id === id) || null;
  }
}

export class PostgresAdapter {
  constructor(pool) {
    this.pool = pool;
    this.snapshots = new Map();
    this.stateSnapshot = "";
  }

  async initialize() {
    for (const name of LIST_KEYS) {
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS "${name}" (
          id BIGINT PRIMARY KEY,
          data JSONB NOT NULL
        )`
      );
    }
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS app_state (
        id SMALLINT PRIMARY KEY CHECK (id = 1),
        counters JSONB NOT NULL DEFAULT '{}'::jsonb,
        meta JSONB NOT NULL DEFAULT '{}'::jsonb
      )
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS uploads (
        filename TEXT PRIMARY KEY,
        content BYTEA NOT NULL
      )
    `);
  }

  async load(emptyData) {
    const data = clone(emptyData);
    for (const name of LIST_KEYS) {
      const { rows } = await this.pool.query(
        `SELECT id, data FROM "${name}" ORDER BY id`
      );
      data[name] = rows.map(row => ({ ...row.data, id: Number(row.id) }));
      this.snapshots.set(name, new Map(data[name].map(item => [
        item.id, stableStringify(item)
      ])));
    }

    const { rows: stateRows } = await this.pool.query(
      "SELECT counters, meta FROM app_state WHERE id = 1"
    );
    const state = stateRows[0];
    if (state) {
      data.counters = state.counters || {};
      data.meta = state.meta || {};
    }
    this.stateSnapshot = stableStringify({
      counters: data.counters,
      meta: data.meta
    });
    return data;
  }

  async save(data) {
    const connection = await this.pool.connect();
    const snapshots = new Map();
    const currentState = stableStringify({
      counters: data.counters,
      meta: data.meta
    });

    try {
      await connection.query("BEGIN");
      for (const name of LIST_KEYS) {
        const previous = this.snapshots.get(name) || new Map();
        const current = new Map();
        const changed = [];

        for (const record of data[name]) {
          const serialized = stableStringify(record);
          current.set(record.id, serialized);
          if (previous.get(record.id) !== serialized) changed.push(record);
        }

        for (let offset = 0; offset < changed.length; offset += 500) {
          const batch = changed.slice(offset, offset + 500);
          const values = [];
          const placeholders = batch.map((record, index) => {
            const firstParameter = index * 2 + 1;
            values.push(record.id, JSON.stringify(record));
            return `($${firstParameter}, $${firstParameter + 1}::jsonb)`;
          });
          await connection.query(
            `INSERT INTO "${name}" (id, data) VALUES ${placeholders.join(", ")}
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
            values
          );
        }

        const deleted = [...previous.keys()].filter(id => !current.has(id));
        if (deleted.length) {
          await connection.query(
            `DELETE FROM "${name}" WHERE id = ANY($1::bigint[])`,
            [deleted]
          );
        }
        snapshots.set(name, current);
      }

      if (currentState !== this.stateSnapshot) {
        await connection.query(
          `INSERT INTO app_state (id, counters, meta)
           VALUES (1, $1::jsonb, $2::jsonb)
           ON CONFLICT (id) DO UPDATE
           SET counters = EXCLUDED.counters, meta = EXCLUDED.meta`,
          [JSON.stringify(data.counters), JSON.stringify(data.meta)]
        );
      }
      await connection.query("COMMIT");
      for (const [name, snapshot] of snapshots) this.snapshots.set(name, snapshot);
      this.stateSnapshot = currentState;
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  }

  async putUpload(buffer, filename) {
    await this.pool.query(
      `INSERT INTO uploads (filename, content) VALUES ($1, $2)
       ON CONFLICT (filename) DO UPDATE SET content = EXCLUDED.content`,
      [filename, buffer]
    );
  }

  async hasUpload(filename) {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM uploads WHERE filename = $1",
      [filename]
    );
    return rowCount > 0;
  }

  async sendUpload(response, filename, downloadName) {
    const { rows } = await this.pool.query(
      "SELECT content FROM uploads WHERE filename = $1",
      [filename]
    );
    if (!rows.length) return false;
    response.attachment(downloadName);
    response.send(rows[0].content);
    return true;
  }

  close() {
    return this.pool.end();
  }
}

export async function connectPostgres(config) {
  const pool = new Pool(config);
  const adapter = new PostgresAdapter(pool);
  try {
    await pool.query("SELECT 1");
    await adapter.initialize();
    return adapter;
  } catch (error) {
    await pool.end();
    throw new Error(
      `Could not connect to PostgreSQL or initialize its schema: ${error.message}`,
      { cause: error }
    );
  }
}

export class MemoryAdapter {
  constructor(initialData = EMPTY_DATA) {
    this.data = clone(initialData);
    this.files = new Map();
  }

  async load() {
    return clone(this.data);
  }

  async save(data) {
    this.data = clone(data);
  }

  async putUpload(buffer, filename) {
    this.files.set(filename, Buffer.from(buffer));
  }

  async hasUpload(filename) {
    return this.files.has(filename);
  }

  async sendUpload(response, filename, downloadName) {
    const buffer = this.files.get(filename);
    if (!buffer) return false;
    response.attachment(downloadName).send(buffer);
    return true;
  }

  async close() {}
}
