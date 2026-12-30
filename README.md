# MedCare Hospital Management System

## Course group project

MedCare is a **course group project** created to demonstrate the design,
development, integration, testing, and deployment of a full-stack
hospital-management system. The application is a web-based academic prototype:
it is intended to show how patients, doctors, and administrators interact with
one shared system, rather than to replace a certified hospital information
system.

MedCare is a full-stack hospital-management web application for patients,
doctors, and administrators. Patients can find doctors and manage appointments
and records; doctors can manage schedules and patient care; administrators can
review doctor applications and manage hospital data.

The project brings the frontend, API, and database together to model common
hospital workflows:

- patients can register, sign in, find doctors, book appointments, view
  prescriptions/documents, submit reviews, and contact support;
- doctors can apply for approval, manage availability and appointments, view
  patient history, issue prescriptions, and manage documents;
- administrators can review and approve/reject doctor applications, manage
  users and departments, view reports and performance data, and monitor
  operational activity;
- the backend protects unsafe operations with role checks and CSRF/session
  controls, while PostgreSQL stores application records and uploaded files.

## Project group and contribution

The course project was completed by the following group members:

| Group member | Student ID | Contribution |
| --- | ---: | --- |
| Dilawar Hussain | 9248107 | Frontend development |
| Aneeq Mehmood | 9248111 | Frontend development |
| Suleman Arif | 9248088 | Database design, implementation, and related database work |
| Rehan Ghazi | 9248091 | Backend development |
| Syed Muhammad Ahmad Raza | 9248119 | Backend development |

Dilawar Hussain and Aneeq Mehmood worked together on the frontend, including
the React views, forms, navigation, and browser-side integration. Suleman Arif
worked on the PostgreSQL database and its related work. Rehan Ghazi and Syed
Muhammad Ahmad Raza worked together on the backend, API routes, application
logic, authentication, authorization, and server-side integration.

The frontend, backend, and database were integrated as one application so that
changes made in the interface can be sent through the API and persisted by
PostgreSQL.

The application uses the requested stack:

- **React.js** for the browser interface
- **Node.js and Express.js** for the API and application server
- **PostgreSQL** for persistent application data

The React frontend is already part of the project. The backend was converted
from Python/Flask to JavaScript ES modules, and its persistence layer was
changed from MongoDB to PostgreSQL. Existing API routes were kept so the
frontend can continue to use them.

## What the application does

### Patient features

- Create an account, sign in/out, and request a password-reset link.
- Browse doctors and view available appointment slots.
- Book and manage appointments.
- View prescriptions, uploaded documents, notifications, and personal profile.
- Submit reviews and contact support.

### Doctor features

- Submit an application for administrator review.
- Sign in after the application is approved.
- Manage availability and appointment schedules.
- View patients and relevant patient history.
- Manage appointments, prescriptions, and patient documents.
- View reviews and notifications and contact support.

### Administrator features

- Review doctor applications, arrange interviews, approve or reject applicants,
  and access application CVs.
- Manage doctor and patient records and reset doctor passwords.
- Manage departments.
- View dashboards, reports, doctor performance, patient history, and activity.
- Respond to the operational needs of the patient and doctor workflows.

The app also includes a support form, appointment scheduling, seed/demo data,
and password-reset links printed to the backend terminal. SMTP can be configured
for email delivery.

## Technology and architecture

```text
Browser
  React + Vite frontend (frontend/)
        | /api requests
        v
  Express API on Node.js (backend/)
        |
        v
  PostgreSQL database
```

- `frontend/` contains the React application and Vite configuration. During
  development, Vite proxies `/api` requests to `http://127.0.0.1:5000`.
- `backend/src/server.js` loads the project-root `.env`, connects to PostgreSQL,
  initializes the data store, and starts Express.
- `backend/src/routes/` contains the authentication/application, clinical, and
  administrator API route groups.
- `backend/src/context.js` provides shared authentication, authorization,
  validation, password, email, scheduling, and upload helpers.
- `backend/src/store.js` implements PostgreSQL persistence and the in-memory
  adapter used by API tests.
- `backend/src/initialize.js` creates initial application data and migrates
  legacy files from `private_uploads/` into PostgreSQL when they are not already
  stored there.
- `static/dist/` is generated by the frontend production build. Express serves
  it at `/` in production.

### PostgreSQL data layout

On startup, the backend creates tables in the currently selected database if
they do not already exist. Record categories have separate tables:

`users`, `doctor_applications`, `appointments`, `schedules`, `departments`,
`notifications`, `documents`, `prescriptions`, `reviews`, `support`, and
`activity`.

The current adapter preserves the existing record format in a `JSONB` `data`
column, alongside a numeric `id` column. Uploads are stored in the `uploads`
table as `BYTEA`; app counters and seed metadata are kept in `app_state`. The
backend must be started once before these tables will appear in pgAdmin. It
creates tables, but it does not create the PostgreSQL database itself.

For example, patient records can be viewed in pgAdmin with:

```sql
SELECT
  id,
  data->>'name' AS name,
  data->>'email' AS email,
  data->>'phone' AS phone,
  data->>'dob' AS dob,
  data->>'role' AS role
FROM public.users
WHERE data->>'role' = 'patient'
ORDER BY id;
```

The project creates demonstration users and other seed data on first startup of
a fresh database. These are sample records, not accounts created by visitors.
User registration adds records to the same `users` table.

## Requirements

- Node.js 20 LTS or later recommended, with npm.
- PostgreSQL installed and running (PostgreSQL 18 is used in the example
  commands below).
- A PostgreSQL database and user that the backend can access.

## Setup guide (Windows)

### 1. Install dependencies

Open PowerShell in the project root and install both sets of packages:

```powershell
npm --prefix backend ci
npm --prefix frontend ci
```

### 2. Create the PostgreSQL database

You can create it through pgAdmin (**Databases → Create → Database**, name it
`medcare`) or use `psql`. The following command assumes PostgreSQL 18 is
installed in its default location; adjust the path if you have another version:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h 127.0.0.1 -p 5432 -U postgres -d postgres
```

At the `postgres=#` prompt, create the database and exit:

```sql
CREATE DATABASE medcare;
\q
```

If `medcare` already exists, do not create it again.

### 3. Configure the backend

The server reads `.env` from the project root. If `.env` already exists, add
the PostgreSQL settings to it instead of overwriting other settings. Use
[`.env.example`](.env.example) as a template:

```env
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=medcare
PGUSER=postgres
PGPASSWORD=replace_with_your_local_postgres_password
```

`DATABASE_URL` can be used instead of the `PG*` settings. If it is set, it
takes precedence. Keep actual credentials in `.env`; do not commit them.

Optional application settings include:

| Variable | Purpose |
| --- | --- |
| `SECRET_KEY` | Strong random key used to sign session cookies. Set it before deployment. |
| `HOST`, `PORT` | Backend bind address and port; defaults are `127.0.0.1` and `5000`. |
| `COOKIE_SECURE` | Set to `1` when serving the app over HTTPS. |
| `PUBLIC_BASE_URL` | Browser-visible base URL used in password-reset links. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Optional email delivery configuration. |
| `SUPPORT_EMAIL`, `ADMIN_EMAIL` | Administrator destinations for support requests and appointment notifications. |
| `ADMIN_USERNAME`, `ADMIN_INITIAL_PASSWORD` | Configure the initial administrator account. |
| `SEED_DOCTOR_PASSWORD`, `SEED_EXTRA_PASSWORD` | Set credentials for generated demo doctors. |
| `RESET_ADMIN_PASSWORD` | Set to `1` to apply `ADMIN_INITIAL_PASSWORD` to an existing administrator on startup. |

Set administrator and seed passwords before the first startup of a fresh
database. Do not rely on development fallback credentials for a deployed
system.

For email notifications to work, configure working SMTP credentials and set
`MAIL_FROM` to an address accepted by the SMTP provider. The application sends:

- a confirmation email to the patient and an appointment notification to the
  doctor when an appointment is booked;
- an appointment notification to `ADMIN_EMAIL` (or `SUPPORT_EMAIL` if
  `ADMIN_EMAIL` is not set);
- the support/comment message to `SUPPORT_EMAIL` (or `ADMIN_EMAIL` if
  `SUPPORT_EMAIL` is not set);
- a confirmation email to the person who submitted a support/comment request.

Appointment booking requires a registered patient, an active doctor, a future
date, and an available time slot. The submitted appointment is saved in
PostgreSQL and appears in the patient's and doctor's appointment views.

### 4. Start the backend

In the first terminal, from the project root:

```powershell
npm --prefix backend run dev
```

The backend connects to PostgreSQL, creates its tables, loads/initializes data,
and listens at `http://127.0.0.1:5000`. Verify it with:

```powershell
curl.exe http://127.0.0.1:5000/health
```

Expected response:

```json
{"status":"ok"}
```

### 5. Start the frontend

In a second terminal, from the project root:

```powershell
npm --prefix frontend run dev
```

Open **http://127.0.0.1:5173/**. Vite forwards the frontend's `/api` requests to
the backend on port `5000`.

### 6. Build and run in production mode

Build the React application, then start the backend:

```powershell
npm --prefix frontend run build
npm --prefix backend start
```

Express serves the generated frontend from the project root URL. Configure
HTTPS, a strong `SECRET_KEY`, production database credentials, and the correct
`PUBLIC_BASE_URL` before exposing the service publicly.

## API and working functions

The API is under `/api`. The main route groups are:

| Route module | Main functions |
| --- | --- |
| `backend/src/routes/auth.js` | Patient registration and login, logout/current user, password reset, doctor applications, interview scheduling, application approval/rejection, and CV access. |
| `backend/src/routes/clinical.js` | Profiles, doctor directory, schedules and slots, appointments, notifications, prescriptions, documents/downloads, reviews, and support. |
| `backend/src/routes/admin.js` | Dashboard, patient history and management, doctor management, departments, reports, performance, and activity. |

Additional utility endpoints:

- `GET /health` checks that the backend responds.
- `GET /api/csrf-token` issues a CSRF token for the current session.

Role checks protect patient, doctor, and administrator operations. The
frontend obtains a CSRF token before sending requests that modify data.

## Security notes

- Never commit `.env`, real passwords, database connection strings, reset links,
  or patient information. `.env` is ignored by Git; `.env.example` contains
  placeholders only.
- If credentials were committed in an earlier revision, removing `.env` from
  the current branch does not erase prior Git history. Rotate those credentials.
- Set a unique, long, random `SECRET_KEY`. Do not use the development fallback
  in `backend/src/app.js` for deployment.
- Change administrator and demo-user passwords. Restrict PostgreSQL to trusted
  local/network clients and use a database account with only the permissions
  the app needs.
- Use HTTPS in deployment and set `COOKIE_SECURE=1`. Session cookies are
  HTTP-only and same-site; unsafe API requests require a CSRF token.
- Passwords are stored as hashes, not plaintext. Password-reset tokens are
  stored hashed. Reset URLs are printed to the backend terminal, so protect
  terminal logs and configure SMTP for real email delivery.
- Uploaded files are limited to 10 MB by the API. Validate file access and
  backup handling before using real patient documents.
- This is a course/demo application, not a certified clinical system. It does
  not currently provide MFA, API rate limiting, regulatory compliance, or
  production-grade high availability. Do not use it to store real patient
  information without a security and privacy review.

## Scope and limitations

- This project demonstrates a full-stack hospital-management workflow; it is
  not a substitute for a production hospital information system.
- The database schema is initialized by the application, but the PostgreSQL
  database itself must be created beforehand.
- The data store loads application records into memory and persists changes.
  Run one backend instance for this course/demo setup; horizontal scaling and
  concurrent multi-instance writes are outside the current scope.
- Fresh databases receive generated demonstration data.
- Existing MongoDB data is not imported. A separate, reviewed migration is
  required if those records must be retained.
- Payment processing, insurance claims, external identity providers, and
  production email delivery are not configured by default.
- The chatbot/AI triage functionality is intentionally not part of this app.

## Tests and verification

Run backend API tests:

```powershell
npm --prefix backend test
```

The PostgreSQL persistence integration test is opt-in. Set `TEST_DATABASE_URL`
to a **disposable test database** before running the test suite. It creates the
application tables there; do not point it at a production database.

Run the frontend production build:

```powershell
npm --prefix frontend run build
```

The verification performed for this repository includes:

- backend API tests: 4 passed, 0 failed, 1 PostgreSQL integration test skipped
  because `TEST_DATABASE_URL` was not configured;
- frontend production build: completed successfully;
- live local backend startup: completed with PostgreSQL;
- live `GET /health`: returned `{"status":"ok"}`;
- live production-root request: returned the built frontend successfully.

The skipped integration test is intentionally opt-in. To run it, provide a
separate disposable PostgreSQL test database through `TEST_DATABASE_URL`; do
not point it at production or important local data.

These checks validate the automated backend behavior, production frontend
build, and local backend/database startup. A full browser walkthrough of every
role and workflow should still be performed before using the project for a
presentation or deployment.

Check production backend dependencies:

```powershell
npm --prefix backend audit --omit=dev
```

## Troubleshooting

| Symptom | Likely cause and action |
| --- | --- |
| `ECONNREFUSED` on port `5432` | Start the PostgreSQL Windows service and confirm `PGHOST`/`PGPORT`. |
| `password authentication failed` | Check `PGUSER` and `PGPASSWORD` in the project-root `.env`. Do not paste credentials into chat or logs. |
| `database "medcare" does not exist` | Create the database in pgAdmin or with `CREATE DATABASE medcare;`. |
| `relation "users" does not exist` | Start the backend and check its startup output. The tables are created automatically in the database selected by `DATABASE_URL` or `PGDATABASE`; make sure pgAdmin is connected to that same database and refresh `Schemas → public → Tables`. |
| The `users` table exists but the query returns no rows | Confirm the account was registered in this PostgreSQL database and filter with `data->>'role' = 'patient'`. A fresh database may show generated sample accounts. |
| Frontend says it cannot reach the server | Start the backend in a separate terminal, check `http://127.0.0.1:5000/health`, and confirm the Vite proxy target in `frontend/vite.config.js`. |
| CSRF/session error | Refresh the page (Ctrl+F5), allow cookies for the local site, and sign in again. |
| Password-reset link is not arriving by email | Without SMTP settings, check the backend terminal for the reset link. Configure SMTP variables for email delivery. |
| Root page says React is not built | Run `npm --prefix frontend run build` or use the Vite development server. |
| Port `5000` or `5173` is already in use | Stop the other process using that port or configure another backend port and update the Vite proxy to match. |

## License and data

This repository is a student/course project. Use synthetic data for demos and
testing. Review the repository's license and institutional requirements before
redistributing or deploying it.
