import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createApp } from "../src/app.js";
import { createContext } from "../src/context.js";
import { DataStore, MemoryAdapter } from "../src/store.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function createTestServer() {
  const adapter = new MemoryAdapter();
  const store = await new DataStore(adapter).load();
  const context = createContext(store, adapter);
  const app = createApp(context, {
    projectRoot,
    secretKey: "test-session-secret"
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;
  const cookies = new Map();

  function updateCookies(response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (attributes.some(attribute => attribute.trim().toLowerCase() === "max-age=0")) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }
  }

  async function request(route, { method = "GET", body, withCsrf = true } = {}) {
    const headers = {};
    const cookieHeader = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (method !== "GET" && withCsrf) {
      const csrfResponse = await fetch(`${url}/api/csrf-token`, {
        headers: cookieHeader() ? { Cookie: cookieHeader() } : {}
      });
      updateCookies(csrfResponse);
      const csrfData = await csrfResponse.json();
      headers["X-CSRFToken"] = csrfData.token;
    }
    if (cookieHeader()) headers.Cookie = cookieHeader();
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(`${url}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    updateCookies(response);
    return response;
  }

  return {
    adapter,
    store,
    context,
    request,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    })
  };
}

test("patient signup, login, reset link, and reset work through the API", async t => {
  const backend = await createTestServer();
  t.after(() => backend.close());
  const email = "javascript-backend-test@example.test";

  const registration = await backend.request("/api/register", {
    method: "POST",
    body: {
      name: "Backend Test Patient",
      email,
      phone: "000",
      dob: "2000-01-01",
      password: "InitialPass123"
    }
  });
  assert.equal(registration.status, 201);
  assert.deepEqual(await registration.json(), {
    message: "Account created. You can now log in."
  });

  const login = await backend.request("/api/login", {
    method: "POST",
    body: { username: email, password: "InitialPass123" }
  });
  assert.equal(login.status, 200);
  const loginData = await login.json();
  assert.equal(loginData.user.role, "patient");
  assert.equal("password_hash" in loginData.user, false);

  const me = await backend.request("/api/me");
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, email);

  const originalLog = console.log;
  let resetOutput = "";
  console.log = (...parts) => { resetOutput = parts.join(" "); };
  let forgot;
  try {
    forgot = await backend.request("/api/forgot-password", {
      method: "POST",
      body: { email, role: "patient" }
    });
  } finally {
    console.log = originalLog;
  }
  assert.equal(forgot.status, 200);
  assert.match((await forgot.json()).message, /backend terminal/);
  const token = resetOutput.match(/#reset-token=([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(token);
  const user = backend.store.data.users[0];
  assert.equal(user.password_reset_token_hash.length, 64);
  assert.equal(user.password_reset_token_hash.includes(token), false);

  const reset = await backend.request("/api/reset-password", {
    method: "POST",
    body: { token, password: "ChangedPass123" }
  });
  assert.equal(reset.status, 200);

  const reused = await backend.request("/api/reset-password", {
    method: "POST",
    body: { token, password: "AnotherPass123" }
  });
  assert.equal(reused.status, 400);

  const relogin = await backend.request("/api/login", {
    method: "POST",
    body: { username: email, password: "ChangedPass123" }
  });
  assert.equal(relogin.status, 200);
});

test("unsafe requests require the session CSRF token", async t => {
  const backend = await createTestServer();
  t.after(() => backend.close());

  const response = await backend.request("/api/support", {
    method: "POST",
    withCsrf: false,
    body: {
      name: "Test User",
      email: "test@example.test",
      subject: "Test",
      message: "Test message"
    }
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /session expired|cookies are blocked/i);
});

test("doctor reset targets the selected role when an email is shared", async t => {
  const backend = await createTestServer();
  t.after(() => backend.close());
  const email = "shared-role-test@example.test";

  const registration = await backend.request("/api/register", {
    method: "POST",
    body: {
      name: "Shared Test Patient",
      email,
      dob: "2000-01-01",
      password: "PatientPass123"
    }
  });
  assert.equal(registration.status, 201);

  backend.store.add("users", {
    id: 2,
    name: "Shared Test Doctor",
    email,
    username: email,
    role: "doctor",
    active: true,
    password_hash: backend.context.generatePasswordHash("DoctorPass123")
  });
  backend.store.data.counters.users = 2;
  await backend.store.save();

  const originalLog = console.log;
  let resetOutput = "";
  console.log = (...parts) => { resetOutput = parts.join(" "); };
  let forgot;
  try {
    forgot = await backend.request("/api/forgot-password", {
      method: "POST",
      body: { email, role: "doctor" }
    });
  } finally {
    console.log = originalLog;
  }
  assert.equal(forgot.status, 200);
  const token = resetOutput.match(/Password reset link \(doctor\): .+#reset-token=([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(token);
  const reset = await backend.request("/api/reset-password", {
    method: "POST",
    body: { token, password: "DoctorNewPass123" }
  });
  assert.equal(reset.status, 200);

  const doctorLogin = await backend.request("/api/login", {
    method: "POST",
    body: { username: email, password: "DoctorNewPass123", role: "doctor" }
  });
  assert.equal(doctorLogin.status, 200);
  const patientLogin = await backend.request("/api/login", {
    method: "POST",
    body: { username: email, password: "PatientPass123", role: "patient" }
  });
  assert.equal(patientLogin.status, 200);
});

test("health and production React files are served by the backend", async t => {
  const backend = await createTestServer();
  t.after(() => backend.close());

  const health = await backend.request("/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const index = await backend.request("/");
  assert.equal(index.status, 200);
  assert.match(await index.text(), /MedCare/);
});
