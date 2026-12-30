# MedCare backend

The backend is an ES module application located outside the React frontend. It
keeps the existing API paths and stores application records in PostgreSQL.
Each record category has its own table; uploaded files are stored in PostgreSQL
as binary data.

## Setup

From the project root, install the backend packages:

```powershell
npm --prefix backend ci
```

Create a PostgreSQL database named `medcare`, then set your PostgreSQL
credentials in the project-root `.env`, using `.env.example` as a template.
Add these settings to an existing `.env` rather than overwriting its other
configuration. The backend creates its tables automatically when it starts.
You can also set `DATABASE_URL` instead of the individual `PGHOST`, `PGPORT`,
`PGDATABASE`, `PGUSER`, and `PGPASSWORD` variables. Other optional settings
include `SECRET_KEY`, `HOST`, `PORT`, SMTP settings, and `PUBLIC_BASE_URL`.

Existing records in MongoDB are not imported automatically. Export/import them
separately if they need to be retained.

The PostgreSQL persistence integration test is opt-in. Set `TEST_DATABASE_URL`
to a disposable PostgreSQL database before running `npm test`; the test creates
the application tables there.

## Development

Run the API server and the React development server in separate terminals:

```powershell
npm --prefix backend run dev
npm --prefix frontend run dev
```

Vite forwards `/api` requests to `http://127.0.0.1:5000`.

## Production

Build the React frontend, then run the backend:

```powershell
npm --prefix frontend run build
npm --prefix backend start
```

Password reset links are printed in the backend terminal. Set
`PUBLIC_BASE_URL` when the browser-facing app uses a proxy or custom port.
