import { fileURLToPath } from "node:url";
import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { createContext } from "./context.js";
import { initializeData } from "./initialize.js";
import { connectPostgres, DataStore } from "./store.js";

const backendDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(backendDirectory, "../..");
dotenv.config({ path: path.join(projectRoot, ".env") });

async function start() {
  const databaseConfig = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || "127.0.0.1",
        port: Number(process.env.PGPORT || 5432),
        database: process.env.PGDATABASE || "medcare",
        user: process.env.PGUSER || "postgres",
        password: process.env.PGPASSWORD
      };
  const adapter = await connectPostgres(databaseConfig);
  const store = await new DataStore(adapter).load();
  const context = createContext(store, adapter);
  await initializeData(context, projectRoot);

  const app = createApp(context, { projectRoot });
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 5000);
  const server = app.listen(port, host, () => {
    console.log(`MedCare JavaScript backend listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(async () => {
      await adapter.close();
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

start().catch(error => {
  console.error("Could not start the MedCare backend:", error);
  process.exitCode = 1;
});
