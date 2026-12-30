const API = "/api";

export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const method = (options.method || "GET").toUpperCase();
  const isForm = options.body instanceof FormData;

  headers.set("Accept", "application/json");
  if (options.body && !isForm && typeof options.body !== "string") {
    headers.set("Content-Type", "application/json");
  }

  if (options.body && !isForm && typeof options.body !== "string") {
    options = { ...options, body: JSON.stringify(options.body) };
  }

  let response;
  try {
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      const tokenResponse = await fetch(`${API}/csrf-token`, {
        credentials: "same-origin"
      });
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error("Could not obtain a CSRF token. Refresh and try again.");
      }
      headers.set("X-CSRFToken", tokenData.token);
    }

    response = await fetch(`${API}${path}`, {
      ...options,
      method,
      headers,
      credentials: "same-origin"
    });
  } catch (reason) {
    if (reason.message.startsWith("Could not obtain a CSRF token.")) throw reason;
    throw new Error("Cannot reach the server. Make sure the backend is running.");
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : {};

  if (!response.ok) {
    const failure = new Error(data.error || data.message || `Request failed (${response.status}).`);
    failure.data = data;
    throw failure;
  }
  return data;
}

export function jsonBody(value) {
  return JSON.stringify(value);
}
