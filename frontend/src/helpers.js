import { useEffect, useState } from "react";
import { apiRequest } from "./api.js";

export function useApiData(path, refresh = 0, enabled = true) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!enabled) return () => { active = false; };
    setError("");
    apiRequest(path)
      .then(result => { if (active) setData(result); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [path, refresh, enabled]);

  return { data, error };
}

export function formatDate(value) {
  if (!value) return "—";
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? String(value)
    : parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
}

export function formatCurrency(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency: "PKR",
    maximumFractionDigits: 0
  }).format(amount);
}

export function titleCase(value) {
  return String(value).replace(/_/g, " ").replace(/\b\w/g, char => char.toUpperCase());
}

export function todayISO(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toLocaleDateString("en-CA");
}

export function initials(value) {
  return String(value || "U").trim().split(/\s+/).slice(0, 2)
    .map(part => part.charAt(0)).join("").toUpperCase();
}
