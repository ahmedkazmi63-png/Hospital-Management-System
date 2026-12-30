import React from "react";
import { formatCurrency, formatDate, titleCase } from "./helpers.js";

export function Message({ children, error = false }) {
  return children ? <p className={`message ${error ? "error" : "success"}`}>{children}</p> : null;
}

export function Empty({ children }) {
  return <div className="empty-state"><h3>No records found</h3><p>{children}</p></div>;
}

export function Panel({ title, children, actions }) {
  return <section className="panel">
    {title && <div className="panel-heading"><h2>{title}</h2>{actions}</div>}
    {children}
  </section>;
}

export function StatCards({ values = {} }) {
  return <div className="stats-grid">
    {Object.entries(values).map(([key, value]) => (
      <article className="stat-card" key={key}>
        <p>{titleCase(key)}</p>
        <h2>{/fee|sale|income/i.test(key) ? formatCurrency(value) : value}</h2>
      </article>
    ))}
  </div>;
}

export function Status({ value }) {
  const known = ["pending", "confirmed", "accepted", "approved", "interview",
    "rejected", "cancelled", "completed", "active", "inactive"];
  const status = String(value || "pending").toLowerCase();
  const safe = known.includes(status) ? status : "pending";
  return <span className={`status status-${safe}`}>{safe}</span>;
}

export function Modal({ title, children, onClose, wide = false }) {
  return <div className="modal" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div className={`modal-card${wide ? " wide" : ""}`}>
      <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
      {title && <h2>{title}</h2>}
      {children}
    </div>
  </div>;
}

export function DataTable({ headings, children, empty = "No records found." }) {
  return <div className="table-wrap"><table>
    <thead><tr>{headings.map(item => <th key={item}>{item}</th>)}</tr></thead>
    <tbody>{React.Children.count(children)
      ? children
      : <tr><td colSpan={headings.length}>{empty}</td></tr>}
    </tbody>
  </table></div>;
}

export function DateLabel({ value }) {
  return formatDate(value);
}
