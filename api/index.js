import { createApp } from "../backend/src/app.js";
import { createContext } from "../backend/src/context.js";
import { initializeData } from "../backend/src/initialize.js";
import { connectPostgres, DataStore } from "../backend/src/store.js";

const projectRoot = process.cwd();

let application;
let initialization;

async function getApplication() {
  if (application) return application;
  if (!initialization) {
    initialization = (async () => {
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
      application = createApp(context, { projectRoot, skipBodyParser: true });
      return application;
    })();
  }
  return initialization;
}

export default async function handler(request, response) {
  if (request.url?.startsWith("/api/health")) {
    request.url = request.url.replace(/^\/api\/health/, "/health");
  }
  const app = await getApplication();
  return app(request, response);
}
