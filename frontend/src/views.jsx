import React, { useEffect, useMemo, useState } from "react";
import { apiRequest } from "./api.js";
import { formatCurrency, formatDate, formatDateTime, initials, todayISO, titleCase, useApiData } from "./helpers.js";
import { DataTable, Empty, Message, Modal, Panel, StatCards, Status } from "./components.jsx";

function useMessage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const report = (text, failed = false) => {
    setMessage(text);
    setError(failed);
  };
  return { message, error, report, view: <Message error={error}>{message}</Message> };
}

function useSubmit(refresh, afterSubmit, resetAfter = true) {
  const state = useMessage();
  const [busy, setBusy] = useState(false);
  const submit = async (event, request) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    state.report("");
    try {
      const result = await request();
      state.report(result?.message || "Saved successfully.");
      if (resetAfter) form.reset();
      refresh();
      afterSubmit?.(result);
      return result;
    } catch (reason) {
      state.report(reason.message, true);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { ...state, busy, submit };
}

export function Dashboard({ user, refresh }) {
  const { data, error } = useApiData("/dashboard", refresh);
  if (error) return <Panel><Message error>{error}</Message></Panel>;
  if (!data) return <Panel>Loading dashboard…</Panel>;
  const chart = data.chart;
  return <>
    <StatCards values={data.stats || {}} />
    {user.role !== "doctor" && <div className="dashboard-grid">
      <Panel title="Recent Appointments">
        {(data.appointments || []).length ? data.appointments.map(item =>
          <article className="notification-item" key={item.id}>
            <strong>{item.doctor_name || item.patient_name || "Appointment"}</strong>
            <p>{formatDate(item.date)} {item.time}</p><Status value={item.status} />
            {item.next_visit && <p><strong>Next visit advised:</strong> {formatDate(item.next_visit)}</p>}
          </article>) : <p>No appointments yet.</p>}
      </Panel>
      <Panel title="Account Overview">
        {Object.entries(data.overview || {}).map(([key, value]) =>
          <p key={key}><strong>{titleCase(key)}:</strong> {value}</p>)}
      </Panel>
    </div>}
    {chart && <Panel title="Patients Treated (Last 14 Days)">
      <div className="bar-chart" role="img" aria-label="Completed appointments over the last 14 days">
        {chart.labels.map((label, index) => <div className="bar-column" key={`${label}-${index}`}>
          <span>{chart.values[index] || 0}</span>
          <div className="bar" style={{ height: `${Math.max(3, (chart.values[index] || 0) * 12)}px` }} />
          <small>{label}</small>
        </div>)}
      </div>
    </Panel>}
  </>;
}

function BookingModal({ doctor, onClose, refresh, go }) {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!date) { setSlots([]); return; }
    let active = true;
    apiRequest(`/slots?doctor_id=${doctor.id}&date=${encodeURIComponent(date)}`)
      .then(data => { if (active) setSlots(data.slots || []); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [doctor.id, date]);
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest("/appointments", { method: "POST", body: {
        doctor_id: doctor.id, date, time: form.get("time"), reason: form.get("reason")
      } });
      refresh();
      onClose();
      go("appointments");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };
  return <Modal title="Book Appointment" onClose={onClose}>
    <p>Appointment with {doctor.name}</p>
    <form className="form-grid" onSubmit={submit}>
      <label>Date<input type="date" name="date" min={todayISO()} required value={date}
        onChange={event => setDate(event.target.value)} /></label>
      <label>Available Time<select name="time" required defaultValue="">
        <option value="">Select a time</option>
        {slots.map(slot => <option key={slot.time || slot} value={slot.time || slot}>{slot.time || slot}</option>)}
      </select></label>
      <label className="full-span">Reason for Visit<textarea name="reason" required maxLength="1000" /></label>
      <button className="primary-btn full-span" disabled={busy}>Book Appointment</button>
      <Message error>{error}</Message>
    </form>
  </Modal>;
}

export function Doctors({ user, refresh, go }) {
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [sort, setSort] = useState("name");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [booking, setBooking] = useState(null);
  const { data, error } = useApiData(`/doctors?${query}`, refresh);
  const doctors = useMemo(() => {
    const items = [...(data?.doctors || [])];
    if (sort === "fee_asc") items.sort((a, b) => Number(a.fee) - Number(b.fee));
    if (sort === "fee_desc") items.sort((a, b) => Number(b.fee) - Number(a.fee));
    return items;
  }, [data, sort]);
  const search = event => {
    event.preventDefault();
    const params = new URLSearchParams();
    if (name.trim()) params.set("name", name.trim());
    if (specialty.trim()) params.set("specialization", specialty.trim());
    setQuery(params.toString());
  };
  return <>
    <Panel title="Find a Doctor">
      <form className="search-form" onSubmit={search}>
        <input placeholder="Doctor name" value={name} onChange={e => setName(e.target.value)} />
        <input placeholder="Specialization" value={specialty} onChange={e => setSpecialty(e.target.value)} />
        <select value={sort} onChange={e => setSort(e.target.value)}>
          <option value="name">Name</option><option value="fee_asc">Lowest fee</option><option value="fee_desc">Highest fee</option>
        </select>
        <button className="primary-btn">Search</button>
      </form>
    </Panel>
    {error ? <Message error>{error}</Message> : <div className="card-grid">
      {doctors.map(doctor => <article className="card doctor-card" key={doctor.id}>
        <div className="doctor-avatar">{initials(doctor.name)}</div>
        <h3>{doctor.name}</h3><p>{doctor.specialization || "General Medicine"}</p>
        <p>{doctor.qualifications || "Qualifications not listed"}</p>
        <p>Fee: {formatCurrency(doctor.fee)}</p><p>Availability: {doctor.availability || "Contact hospital"}</p>
        <button className="secondary-btn" onClick={() => setSelected(doctor)}>View Profile</button>
        {user.role === "patient" && <button className="primary-btn" onClick={() => setBooking(doctor)}>Book Appointment</button>}
      </article>)}
      {!doctors.length && <Empty>No doctors found. Try another search.</Empty>}
    </div>}
    {selected && <Modal title={selected.name} onClose={() => setSelected(null)}>
      <p><strong>Specialization:</strong> {selected.specialization}</p>
      <p><strong>Qualifications:</strong> {selected.qualifications}</p>
      <p><strong>Experience:</strong> {selected.experience_years || 0} years</p>
      <p><strong>Department:</strong> {selected.department || "Not specified"}</p>
      <p><strong>Fee:</strong> {formatCurrency(selected.fee)}</p>
      <p><strong>Availability:</strong> {selected.availability || "Contact hospital"}</p>
      <p>{selected.bio || ""}</p>
      {user.role === "patient" && <button className="primary-btn" onClick={() => { setSelected(null); setBooking(selected); }}>Book Appointment</button>}
    </Modal>}
    {booking && <BookingModal doctor={booking} onClose={() => setBooking(null)} refresh={refresh} go={go} />}
  </>;
}

function RescheduleModal({ appointment, onClose, refresh }) {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const action = useSubmit(refresh, onClose);
  useEffect(() => {
    if (!date) { setSlots([]); return; }
    let active = true;
    apiRequest(`/slots?doctor_id=${appointment.doctor_id}&date=${encodeURIComponent(date)}`)
      .then(data => { if (active) setSlots(data.slots || []); })
      .catch(reason => action.report(reason.message, true));
    return () => { active = false; };
  }, [date, appointment.doctor_id]);
  return <Modal title="Reschedule Appointment" onClose={onClose}>
    <form className="form-grid" onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      return apiRequest(`/appointments/${appointment.id}/reschedule`, {
        method: "POST", body: { date, time: form.get("time") }
      });
    })}>
      <label>New Date<input type="date" min={todayISO()} required value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>New Time<select name="time" required defaultValue=""><option value="">Select a time</option>
        {slots.map(slot => <option key={slot.time || slot} value={slot.time || slot}>{slot.time || slot}</option>)}
      </select></label>
      <button className="primary-btn full-span" disabled={action.busy}>Reschedule</button>{action.view}
    </form>
  </Modal>;
}

export function Appointments({ user, refresh }) {
  const { data, error } = useApiData("/appointments", refresh);
  const [filter, setFilter] = useState("all");
  const [reschedule, setReschedule] = useState(null);
  const items = useMemo(() => (data?.appointments || []).filter(item =>
    filter === "all" || (item.date === todayISO(filter === "today" ? 0 : 1)
      && !["cancelled", "rejected"].includes(item.status)))
    .sort((a, b) => filter === "all"
      ? `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)
      : `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)), [data, filter]);
  const update = async (id, status) => {
    if (!window.confirm(`Change appointment status to ${status}?`)) return;
    try {
      await apiRequest(`/appointments/${id}`, { method: "PATCH", body: { status } });
      refresh();
    } catch (reason) { window.alert(reason.message); }
  };
  return <Panel title={user.role === "patient" ? "My Booking History" : "Appointments"}
    actions={user.role === "patient" ? null : <div className="filter-bar">
      {["all", "today", "tomorrow"].map(value => <button key={value}
        className={filter === value ? "primary-btn" : "secondary-btn"}
        onClick={() => setFilter(value)}>{titleCase(value)}</button>)}
    </div>}>
    {user.role === "patient" && <p>Appointments are confirmed instantly after booking.</p>}
    {error ? <Message error>{error}</Message> : <DataTable headings={["Patient / Doctor", "Date", "Time", "Reason", "Status", "Next Visit", "Actions"]}>
      {items.map(item => {
        const status = String(item.status).toLowerCase();
        const person = user.role === "doctor"
          ? `${item.patient_name || ""}${item.patient_age != null ? ` (Age ${item.patient_age})` : ""}`
          : user.role === "admin" ? `${item.patient_name || ""} / ${item.doctor_name || ""}` : item.doctor_name;
        return <tr key={item.id}><td>{person || "—"}</td><td>{formatDate(item.date)}</td><td>{item.time}</td>
          <td>{item.reason || "—"}</td><td><Status value={status} /></td>
          <td>{item.next_visit ? formatDate(item.next_visit) : "—"}</td><td className="actions">
            {user.role === "doctor" && ["confirmed", "accepted"].includes(status) &&
              <><button className="action-btn" onClick={() => update(item.id, "completed")}>Complete</button>
                <button className="action-btn danger" onClick={() => update(item.id, "cancelled")}>Cancel</button></>}
            {user.role === "patient" && ["pending", "confirmed", "accepted"].includes(status) &&
              <><button className="action-btn danger" onClick={() => update(item.id, "cancelled")}>Cancel</button>
                <button className="action-btn" onClick={() => setReschedule(item)}>Reschedule</button></>}
          </td></tr>;
      })}
    </DataTable>}
    {reschedule && <RescheduleModal appointment={reschedule} onClose={() => setReschedule(null)} refresh={refresh} />}
  </Panel>;
}

export function Profile({ user, onUser }) {
  const { data, error } = useApiData("/profile");
  const action = useSubmit(() => {}, result => result.user && onUser(result.user), false);
  const profile = data?.user || user;
  return <Panel title="My Profile">
    {error && <Message error>{error}</Message>}
    {profile && <form className="form-grid" onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      const body = Object.fromEntries(form.entries());
      if (user.role === "doctor") body.fee = body.fee === "" ? "" : Number(body.fee);
      return apiRequest("/profile", { method: "PUT", body });
    })}>
      <label>Full Name<input name="name" required defaultValue={profile.name || ""} /></label>
      <label>Email<input name="email" type="email" required defaultValue={profile.email || ""} /></label>
      <label>Phone<input name="phone" defaultValue={profile.phone || ""} /></label>
      <label>Address<input name="address" defaultValue={profile.address || ""} /></label>
      {user.role === "patient" && <label>Date of Birth<input name="dob" type="date" max={todayISO()} defaultValue={profile.dob || ""} /></label>}
      {user.role === "doctor" && <>
        <label>Specialization<input name="specialization" defaultValue={profile.specialization || ""} /></label>
        <label>Qualifications<input name="qualifications" defaultValue={profile.qualifications || ""} /></label>
        <label>Consultation Fee<input name="fee" type="number" min="0" defaultValue={profile.fee || 0} /></label>
        <label>Availability<input name="availability" defaultValue={profile.availability || ""} /></label>
        <label className="full-span">Professional Bio<textarea name="bio" defaultValue={profile.bio || ""} /></label>
      </>}
      <button className="primary-btn full-span" disabled={action.busy}>Save Profile</button>{action.view}
    </form>}
  </Panel>;
}

export function Notifications({ refresh, onCount }) {
  const { data, error } = useApiData("/notifications", refresh);
  const items = data?.notifications || [];
  useEffect(() => onCount(items.filter(item => !item.read).length), [items, onCount]);
  const markRead = async id => {
    try { await apiRequest(`/notifications/${id}/read`, { method: "POST", body: {} }); onCount(items.filter(n => n.id !== id && !n.read).length); }
    catch (reason) { window.alert(reason.message); }
  };
  return <Panel title="Notifications">{error ? <Message error>{error}</Message> : items.length
    ? items.map(item => <article className="notification-item" key={item.id}>
      <h3>{item.title || "Notification"}</h3><p>{item.message || ""}</p><small>{formatDateTime(item.created_at)}</small>
      {!item.read && <button className="action-btn" onClick={() => markRead(item.id)}>Mark read</button>}
    </article>) : <Empty>No notifications.</Empty>}</Panel>;
}

export function Prescriptions({ user, refresh }) {
  const { data, error } = useApiData("/prescriptions", refresh);
  const [search, setSearch] = useState("");
  const [appointments, setAppointments] = useState([]);
  const action = useSubmit(refresh);
  useEffect(() => {
    if (user.role !== "doctor") return;
    apiRequest("/appointments").then(result => setAppointments((result.appointments || [])
      .filter(item => ["completed", "confirmed", "accepted"].includes(item.status)))).catch(() => {});
  }, [user.role, refresh]);
  const list = (data?.prescriptions || []).filter(item => !search
    || String(item.patient_name || "").toLowerCase().includes(search.toLowerCase()));
  return <Panel title={user.role === "doctor" ? "Patient Prescriptions" : "Prescriptions"}>
    {user.role === "doctor" && <form className="form-grid" onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      return apiRequest("/prescriptions", { method: "POST", body: Object.fromEntries(form.entries()) });
    })}>
      <label className="full-span">Patient / Appointment<select name="appointment_id" required defaultValue="">
        <option value="">Select patient</option>{appointments.map(item => <option key={item.id} value={item.id}>
          {item.patient_name}{item.patient_age != null ? ` (Age ${item.patient_age})` : ""} — {formatDate(item.date)} {item.time}
        </option>)}
      </select></label>
      <label className="full-span">Diagnosis<textarea name="diagnosis" required /></label>
      <label className="full-span">Medicines and Dosage<textarea name="medicines" required /></label>
      <label className="full-span">Instructions / Advice<textarea name="instructions" /></label>
      <label>Next Visit<input type="date" name="next_visit" min={todayISO()} /></label>
      <button className="primary-btn full-span" disabled={action.busy}>Save Prescription</button>{action.view}
    </form>}
    {user.role === "doctor" && <input type="search" placeholder="Search by patient name" value={search} onChange={e => setSearch(e.target.value)} />}
    {error ? <Message error>{error}</Message> : list.length ? list.map(item => <article className="panel" key={item.id}>
      <h3>{item.patient_name}{item.patient_age != null ? ` (Age ${item.patient_age})` : ""}</h3>
      <p><strong>Date:</strong> {formatDate(item.appointment_date || item.created_at)}</p>
      <p><strong>Doctor:</strong> {item.doctor_name || "—"}</p>
      <p><strong>Diagnosis:</strong> {item.diagnosis || "—"}</p>
      <p><strong>Medicines:</strong></p><pre>{item.medicines || ""}</pre>
      <p><strong>Instructions:</strong> {item.instructions || "—"}</p>
      <p><strong>Next Visit:</strong> {item.next_visit ? formatDate(item.next_visit) : "Not scheduled"}</p>
    </article>) : <Empty>No prescriptions found.</Empty>}
  </Panel>;
}

export function MyPatients({ refresh }) {
  const { data, error } = useApiData("/doctor/patients", refresh);
  const [history, setHistory] = useState(null);
  const openHistory = async id => {
    try { setHistory(await apiRequest(`/patients/${id}/history`)); }
    catch (reason) { window.alert(reason.message); }
  };
  return <Panel title="My Patients">{error ? <Message error>{error}</Message> : <DataTable headings={["Name", "Age", "Email", "Phone", "Total Visits", "Completed", "Last Visit", "Actions"]}>
    {(data?.patients || []).map(patient => <tr key={patient.id}>
      <td>{patient.name}</td><td>{patient.age ?? "—"}</td><td>{patient.email}</td><td>{patient.phone || "—"}</td>
      <td>{patient.total_visits}</td><td>{patient.completed_visits}</td><td>{formatDate(patient.last_visit)}</td>
      <td><button className="action-btn" onClick={() => openHistory(patient.id)}>History</button></td>
    </tr>)}
  </DataTable>}
  {history && <Modal title={`${history.patient?.name || "Patient"} — History`} wide onClose={() => setHistory(null)}>
    <p>{history.patient?.age != null ? `Age ${history.patient.age} · ` : ""}{history.patient?.phone || ""}</p>
    <h3>Prescriptions</h3>{history.prescriptions?.length ? history.prescriptions.map(item =>
      <article className="history-item" key={item.id}><strong>{formatDate(item.appointment_date || item.created_at)}</strong>
        <p><strong>Diagnosis:</strong> {item.diagnosis}</p><p><strong>Medicines:</strong></p><pre>{item.medicines}</pre>
        <p><strong>Instructions:</strong> {item.instructions}</p><p><strong>Next visit:</strong> {formatDate(item.next_visit)}</p>
      </article>) : <p>No prescriptions yet.</p>}
    <h3>Documents</h3>{history.documents?.length ? history.documents.map(item =>
      <article className="history-item" key={item.id}><strong>{item.title || item.original_name}</strong>
        <p>{formatDate(item.created_at)} · uploaded by {item.uploaded_by_role === "patient" ? "patient" : item.uploaded_by}</p>
        <DownloadButton item={item} /></article>) : <p>No documents uploaded.</p>}
  </Modal>}
  </Panel>;
}

function DownloadButton({ item }) {
  const download = async () => {
    try {
      const response = await fetch(`/api/documents/${item.id}/download`, { credentials: "same-origin" });
      if (!response.ok) throw new Error("Unable to download document.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = item.original_name || "medical-document"; link.click();
      URL.revokeObjectURL(url);
    } catch (reason) { window.alert(reason.message); }
  };
  return <button className="action-btn" onClick={download}>Download</button>;
}

export function Documents({ user, refresh }) {
  const { data, error } = useApiData("/documents", refresh);
  const [patients, setPatients] = useState([]);
  const action = useSubmit(refresh);
  useEffect(() => {
    if (user.role === "doctor") apiRequest("/patients").then(result => setPatients(result.patients || [])).catch(() => {});
  }, [user.role, refresh]);
  return <Panel title={user.role === "patient" ? "My Reports and Documents" : "Patient Documents"}>
    {user.role === "patient" && <p className="section-subtitle">Upload your reports (PDF, image, DOC). Doctors you have booked with can see them in your patient history.</p>}
    <form className="form-grid" onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      return apiRequest("/documents", { method: "POST", body: form });
    })}>
      {user.role === "doctor" && <label>Patient<select name="patient_id" required defaultValue="">
        <option value="">Select patient</option>{patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
      </select></label>}
      <label>Document Title<input name="title" required maxLength="200" placeholder="e.g. Blood test report" /></label>
      <label>Document File<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" required /></label>
      <button className="primary-btn">Upload Document</button>{action.view}
    </form>
    {error ? <Message error>{error}</Message> : (data?.documents || []).map(item =>
      <article className="notification-item" key={item.id}>
        <strong>{item.title || item.original_name}</strong>
        <p>{item.patient_name} · {formatDate(item.created_at)} · uploaded by {item.uploaded_by}</p>
        <DownloadButton item={item} />
      </article>)}
  </Panel>;
}

export function Reviews({ user, refresh }) {
  const { data, error } = useApiData("/reviews", refresh);
  const [appointments, setAppointments] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (user.role === "patient") apiRequest("/appointments").then(result =>
      setAppointments((result.appointments || []).filter(item => item.status === "completed"))).catch(() => {});
  }, [user.role, refresh]);
  const submitReview = async event => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setFailed(false);
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const result = await apiRequest("/reviews", {
        method: "POST",
        body: {
          appointment_id: values.get("appointment_id"),
          rating: Number(values.get("rating")),
          comment: values.get("comment")
        }
      });
      setMessage(result.message || "Review submitted.");
      form.reset();
      refresh();
    } catch (reason) {
      setFailed(true);
      setMessage(reason.message);
    } finally {
      setBusy(false);
    }
  };
  return <Panel title="Doctor Reviews and Ratings">
    {user.role === "patient" && <form className="form-grid" onSubmit={submitReview}>
      <label>Completed Appointment<select name="appointment_id" required defaultValue="">
        <option value="">Select completed appointment</option>{appointments.map(item =>
          <option key={item.id} value={item.id}>{item.doctor_name} — {formatDate(item.date)}</option>)}
      </select></label>
      <label>Rating<select name="rating" defaultValue="5">{[5, 4, 3, 2, 1].map(value =>
        <option key={value} value={value}>{value} - {["", "Poor", "Fair", "Good", "Very Good", "Excellent"][value]}</option>)}</select></label>
      <label className="full-span">Comment<textarea name="comment" maxLength="1000" placeholder="Share your experience" /></label>
      <button className="primary-btn" disabled={busy}>{busy ? "Submitting..." : "Submit Review"}</button>
      <Message error={failed}>{message}</Message>
    </form>}
    {error ? <Message error>{error}</Message> : (data?.reviews || []).length
      ? data.reviews.map(item => <article className="notification-item" key={item.id}>
        <h3>{item.doctor_name || item.patient_name || "Review"}</h3>
        <p>{"★".repeat(Math.max(0, Math.min(5, Number(item.rating) || 0)))}</p><p>{item.comment}</p>
      </article>) : <Empty>No reviews yet.</Empty>}
  </Panel>;
}

export function Support({ user, refresh }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const submitSupport = async event => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setFailed(false);
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const result = await apiRequest("/support", {
        method: "POST",
        body: Object.fromEntries(values.entries())
      });
      setMessage(result.message || "Message sent.");
      form.reset();
      refresh();
    } catch (reason) {
      setFailed(true);
      setMessage(reason.message);
    } finally {
      setBusy(false);
    }
  };
  return <Panel title="Contact Support">
    <form className="form-grid" onSubmit={submitSupport}>
      {user.role === "guest" && <>
        <label>Your Name<input name="name" required /></label>
        <label>Email<input name="email" type="email" required /></label>
      </>}
      <label>Subject<input name="subject" required maxLength="200" /></label>
      <label className="full-span">Message<textarea name="message" required maxLength="3000" /></label>
      <button className="primary-btn" disabled={busy}>{busy ? "Sending..." : "Send Message"}</button>
      <Message error={failed}>{message}</Message>
    </form>
  </Panel>;
}

export function Applications({ refresh }) {
  const { data, error } = useApiData("/admin/applications?status=all", refresh);
  const [filter, setFilter] = useState("pending");
  const [interview, setInterview] = useState(null);
  const [letter, setLetter] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [interviewBusy, setInterviewBusy] = useState(false);
  const [interviewMessage, setInterviewMessage] = useState("");
  const [interviewError, setInterviewError] = useState(false);
  const items = (data?.applications || []).filter(item => filter === "all" || item.status === filter);
  const action = useSubmit(refresh, result => setLetter(result), false);
  const sendInterview = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    setInterviewBusy(true);
    setInterviewMessage("");
    setInterviewError(false);
    try {
      const values = new FormData(form);
      const result = await apiRequest(`/admin/applications/${interview.id}/interview`, {
        method: "POST",
        body: Object.fromEntries(values.entries())
      });
      setLetter(result);
      setInterview(null);
      refresh();
    } catch (reason) {
      setInterviewError(true);
      setInterviewMessage(reason.message);
    } finally {
      setInterviewBusy(false);
    }
  };
  const approve = async id => {
    if (!window.confirm("Approve this doctor application and create an account?")) return;
    try { setCredentials(await apiRequest(`/admin/applications/${id}/approve`, { method: "POST", body: {} })); refresh(); }
    catch (reason) { window.alert(reason.message); }
  };
  const reject = async id => {
    if (!window.confirm("Reject this application?")) return;
    try { await apiRequest(`/admin/applications/${id}/reject`, { method: "POST", body: {} }); refresh(); }
    catch (reason) { window.alert(reason.message); }
  };
  return <Panel title="Doctor Applications">
    <label>Filter<select value={filter} onChange={event => setFilter(event.target.value)}>
      {["pending", "interview", "approved", "rejected", "all"].map(value =>
        <option key={value} value={value}>{titleCase(value)}</option>)}
    </select></label>
    <p>Review applications, schedule interviews, and approve or reject applicants.</p>
    {error ? <Message error>{error}</Message> : items.length ? items.map(item =>
      <article className="panel" key={item.id}>
        <h3>{item.name}</h3>
        <p>Email: {item.email} · Phone: {item.phone || "—"}</p>
        <p>Specialization: {item.specialization || "—"} · Qualifications: {item.qualifications || "—"}</p>
        <p>License: {item.license_no || "—"} · Experience: {item.experience_years || 0} years · Fee: {formatCurrency(item.fee)}</p>
        <p>Status: <Status value={item.status} /></p>
        {item.status === "interview" && <p><strong>Interview:</strong> {formatDate(item.interview_date)} at {item.interview_time} · letter {item.interview_email_sent ? "emailed" : "not emailed"}</p>}
        {item.cv_original_name ? <p><a href={`/api/admin/applications/${item.id}/cv`} target="_blank" rel="noreferrer">Download CV</a></p> : <p>No CV attached.</p>}
        {["pending", "interview"].includes(item.status) && <div className="actions">
          <button className="secondary-btn" onClick={() => setInterview(item)}>{item.status === "interview" ? "Reschedule Interview" : "Call for Interview"}</button>
          <button className="primary-btn" onClick={() => approve(item.id)}>Approve</button>
          <button className="action-btn danger" onClick={() => reject(item.id)}>Reject</button>
        </div>}
      </article>) : <Empty>No applications found.</Empty>}
    {interview && <Modal title="Call for Interview" onClose={() => setInterview(null)}>
      <p>Applicant: {interview.name} ({interview.email})</p>
      <form className="form-grid" onSubmit={sendInterview}>
        <label>Interview Date<input name="date" type="date" min={todayISO()} required defaultValue={interview.interview_date || ""} /></label>
        <label>Interview Time<input name="time" type="time" required defaultValue={interview.interview_time || "10:00"} /></label>
        <label className="full-span">Additional Note<textarea name="note" maxLength="500" /></label>
        <button className="primary-btn full-span" disabled={interviewBusy}>
          {interviewBusy ? "Sending..." : "Send Interview Letter"}
        </button>
        {interviewMessage && <Message error={interviewError}>{interviewMessage}</Message>}
      </form>
    </Modal>}
    {letter && <Modal title="Interview Letter" wide onClose={() => setLetter(null)}>
      <Message error={!letter.email_sent}>{letter.message}</Message>
      <pre className="letter-box">{letter.letter || ""}</pre>
    </Modal>}
    {credentials && <Modal title="Doctor Login Credentials" onClose={() => setCredentials(null)}>
      <Message>{credentials.message}</Message>
      <p><strong>Username:</strong> {credentials.credentials?.username}</p>
      <p><strong>Password:</strong> {credentials.credentials?.password}</p>
      <p>Share these credentials securely with the doctor.</p>
    </Modal>}
  </Panel>;
}

export function ManageDoctors({ refresh }) {
  const { data, error } = useApiData("/admin/doctors", refresh);
  const [editing, setEditing] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const action = useSubmit(refresh, result => {
    if (result.credentials) setCredentials(result);
    setEditing(null);
  });
  const edit = doctor => setEditing(doctor);
  const doctorAction = async (id, name, method = "POST") => {
    if (!window.confirm(`${name}?`)) return;
    try {
      const result = await apiRequest(`/admin/doctors/${id}${method === "POST" ? "/reset-password" : ""}`, {
        method, ...(method === "POST" ? { body: {} } : {})
      });
      if (result.credentials) setCredentials(result);
      refresh();
    } catch (reason) { window.alert(reason.message); }
  };
  const doctor = editing || {};
  return <Panel title="Doctor Records">
    <p>Doctors normally join through the application form. Add or update a doctor account here.</p>
    <form className="form-grid" key={doctor.id || "new"} onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      const body = Object.fromEntries(form.entries());
      body.fee = Number(body.fee);
      return apiRequest(doctor.id ? `/admin/doctors/${doctor.id}` : "/admin/doctors", {
        method: doctor.id ? "PUT" : "POST", body
      });
    })}>
      <label>Full Name<input name="name" required defaultValue={doctor.name || ""} /></label>
      <label>Email<input name="email" type="email" required defaultValue={doctor.email || ""} /></label>
      <label>Specialization<input name="specialization" required defaultValue={doctor.specialization || ""} /></label>
      <label>Qualifications<input name="qualifications" defaultValue={doctor.qualifications || ""} /></label>
      <label>Consultation Fee<input name="fee" type="number" min="0" required defaultValue={doctor.fee || 0} /></label>
      <label>Department<input name="department" defaultValue={doctor.department || ""} /></label>
      <label>Availability<input name="availability" defaultValue={doctor.availability || ""} /></label>
      <div className="actions"><button className="primary-btn" disabled={action.busy}>{doctor.id ? "Update Doctor" : "Create Doctor"}</button>
        {doctor.id && <button type="button" className="secondary-btn" onClick={() => setEditing(null)}>Cancel edit</button>}</div>
      {action.view}
    </form>
    {error ? <Message error>{error}</Message> : (data?.doctors || []).map(item =>
      <article className="notification-item" key={item.id}>
        <strong>{item.name}</strong><p>{item.email} · {item.specialization || ""}</p>
        <p>{item.active ? "Active" : "Inactive"}</p>
        <div className="actions">
          <button className="action-btn" onClick={() => edit(item)}>Edit</button>
          <button className="action-btn" onClick={() => doctorAction(item.id, "Reset this doctor's password")}>Reset Password</button>
          {item.active && <button className="action-btn danger" onClick={() => doctorAction(item.id, "Deactivate this doctor account", "DELETE")}>Deactivate</button>}
        </div>
      </article>)}
    {credentials && <Modal title="Doctor Login Credentials" onClose={() => setCredentials(null)}>
      <p>{credentials.message}</p><p><strong>Username:</strong> {credentials.credentials?.username}</p>
      <p><strong>Password:</strong> {credentials.credentials?.password}</p>
    </Modal>}
  </Panel>;
}

export function ManagePatients({ refresh }) {
  const { data, error } = useApiData("/admin/patients", refresh);
  const [term, setTerm] = useState("");
  const deactivate = async patient => {
    if (!window.confirm("Deactivate this patient account?")) return;
    try { await apiRequest(`/admin/patients/${patient.id}`, { method: "DELETE" }); refresh(); }
    catch (reason) { window.alert(reason.message); }
  };
  const patients = (data?.patients || []).filter(patient => !term || [
    patient.name, patient.email, patient.phone, ...(patient.doctors || []).map(d => d.name)
  ].some(value => String(value || "").toLowerCase().includes(term.toLowerCase())));
  return <Panel title="All Patient Records">
    <input type="search" placeholder="Search by patient name, email, phone or doctor" value={term} onChange={e => setTerm(e.target.value)} />
    {error ? <Message error>{error}</Message> : <DataTable headings={["ID", "Name", "Email", "Phone", "Treated By (visits)", "Visits", "Completed", "Status", "Actions"]}>
      {patients.map(patient => <tr key={patient.id}>
        <td>{patient.id}</td><td>{patient.name}</td><td>{patient.email}</td><td>{patient.phone || "—"}</td>
        <td>{(patient.doctors || []).map(doc => `${doc.name} (${doc.visits})`).join(", ") || "—"}</td>
        <td>{patient.total_visits}</td><td>{patient.completed_visits}</td><td>{patient.active ? "Active" : "Inactive"}</td>
        <td>{patient.active && <button className="action-btn danger" onClick={() => deactivate(patient)}>Deactivate</button>}</td>
      </tr>)}
    </DataTable>}
  </Panel>;
}

export function Departments({ refresh }) {
  const { data, error } = useApiData("/departments", refresh);
  const action = useSubmit(refresh);
  const remove = async id => {
    if (!window.confirm("Delete this department?")) return;
    try { await apiRequest(`/admin/departments/${id}`, { method: "DELETE" }); refresh(); }
    catch (reason) { window.alert(reason.message); }
  };
  return <Panel title="Departments">
    <form className="form-grid" onSubmit={event => action.submit(event, () => {
      const form = new FormData(event.currentTarget);
      return apiRequest("/admin/departments", { method: "POST", body: Object.fromEntries(form.entries()) });
    })}>
      <label>Department Name<input name="name" required maxLength="120" /></label>
      <label>Description<textarea name="description" /></label>
      <button className="primary-btn">Add Department</button>{action.view}
    </form>
    {error ? <Message error>{error}</Message> : (data?.departments || []).map(item =>
      <article className="notification-item" key={item.id}><strong>{item.name}</strong><p>{item.description}</p>
        <button className="action-btn danger" onClick={() => remove(item.id)}>Delete</button></article>)}
  </Panel>;
}

export function Reports({ refresh }) {
  const { data, error } = useApiData("/admin/reports", refresh);
  if (error) return <Panel title="Sales, Reports and Booking Trends"><Message error>{error}</Message></Panel>;
  if (!data) return <Panel>Loading reports…</Panel>;
  return <>
    <Panel title="Sales, Reports and Booking Trends"><StatCards values={data.summary || {}} />
      <h3>Daily Sale (Last 30 Days)</h3>
      <DataTable headings={["Date", "Bookings", "Completed", "Sale"]}>
        {(data.daily || []).map(item => <tr key={item.date}><td>{formatDate(item.date)}</td><td>{item.bookings}</td><td>{item.completed}</td><td>{formatCurrency(item.sale)}</td></tr>)}
      </DataTable>
      <h3>Sale by Doctor</h3>
      <DataTable headings={["Doctor", "Specialization", "Bookings", "Done", "Sale"]}>
        {(data.doctors || []).map((item, index) => <tr key={`${item.name}-${index}`}><td>{item.name}</td><td>{item.specialization || "—"}</td><td>{item.total_bookings}</td><td>{item.patients_done}</td><td>{formatCurrency(item.sale)}</td></tr>)}
      </DataTable>
    </Panel>
    {data.chart && <Panel title="Sales per day">
      <div className="bar-chart">{data.chart.labels.map((label, index) =>
        <div className="bar-column" key={`${label}-${index}`}><span>{formatCurrency(data.chart.sales[index] || 0)}</span>
          <div className="bar" style={{ height: `${Math.max(3, (data.chart.sales[index] || 0) / 1000)}px` }} /><small>{label}</small>
        </div>)}</div>
    </Panel>}
  </>;
}

export function Performance({ refresh }) {
  const { data, error } = useApiData("/admin/performance", refresh);
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState(null);
  const doctors = (data?.doctors || []).filter(item => !term
    || item.name.toLowerCase().includes(term.toLowerCase())
    || String(item.specialization || "").toLowerCase().includes(term.toLowerCase()));
  return <Panel title="Doctor Performance">
    {error && <Message error>{error}</Message>}
    {data && <>
      <StatCards values={data.summary || {}} />
      <input type="search" placeholder="Search doctor by name or specialization" value={term} onChange={e => setTerm(e.target.value)} />
      <DataTable headings={["Doctor", "Specialization", "Today", "Last 7 Days", "Last 30 Days", "All Time", "Details"]}>
        {doctors.map(item => <tr key={item.id}><td>{item.name}{item.active ? "" : " (inactive)"}</td><td>{item.specialization || "—"}</td>
          {[item.today, item.week, item.month, item.total].map((window, index) =>
            <td key={index}>{window.patients} patients<br /><small>{formatCurrency(window.income)}</small></td>)}
          <td><button className="action-btn" onClick={() => setSelected(item)}>Details</button></td></tr>)}
      </DataTable>
      <h3>Patients Generating the Most Income</h3>
      <DataTable headings={["#", "Patient", "Age", "Visits", "Income", "Doctors Visited"]}>
        {(data.top_patients || []).map((item, index) => <tr key={`${item.name}-${index}`}><td>{index + 1}</td><td>{item.name}</td><td>{item.age ?? "—"}</td><td>{item.visits}</td><td>{formatCurrency(item.income)}</td><td>{(item.doctors || []).join(", ")}</td></tr>)}
      </DataTable>
    </>}
    {selected && <Modal title={`${selected.name} — Performance`} wide onClose={() => setSelected(null)}>
      <StatCards values={{ ...selected.today, ...selected.week, ...selected.month, ...selected.total }} />
      <DataTable headings={["Date", "Patients", "Income"]}>
        {(selected.daily || []).map(item => <tr key={item.date}><td>{formatDate(item.date)}</td><td>{item.patients}</td><td>{formatCurrency(item.income)}</td></tr>)}
      </DataTable>
      <h3>Top Patients</h3>{(selected.top_patients || []).map((item, index) =>
        <p key={`${item.name}-${index}`}>{item.name}: {item.visits} visits · {formatCurrency(item.income)}</p>)}
    </Modal>}
  </Panel>;
}
