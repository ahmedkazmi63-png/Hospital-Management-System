import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./api.js";
import { initials } from "./helpers.js";
import { Message, Panel } from "./components.jsx";
import {
  Applications, Appointments, Dashboard, Departments, Documents, Doctors,
  ManageDoctors, ManagePatients, MyPatients, Notifications, Performance,
  Prescriptions, Profile, Reports, Reviews, Support
} from "./views.jsx";

const MENUS = {
  patient: [
    ["dashboard", "▦ Dashboard"], ["doctors", "⚕ Find Doctors"],
    ["appointments", "▣ Booking History"], ["prescriptions", "℞ Prescriptions"],
    ["documents", "▤ My Reports"], ["reviews", "★ Reviews"],
    ["profile", "◉ My Profile"], ["notifications", "♧ Notifications"],
    ["contact", "✉ Support"]
  ],
  doctor: [
    ["dashboard", "▦ Dashboard"], ["appointments", "▣ Appointments"],
    ["my-patients", "♙ My Patients"], ["prescriptions", "℞ Prescriptions"],
    ["documents", "▤ Patient Documents"], ["reviews", "★ My Reviews"],
    ["profile", "◉ My Profile"], ["notifications", "♧ Notifications"],
    ["contact", "✉ Support"]
  ],
  admin: [
    ["dashboard", "▦ Dashboard"], ["applications", "✚ Doctor Applications"],
    ["appointments", "▣ Appointments"], ["manage-doctors", "⚙ Doctor Records"],
    ["manage-patients", "♙ Patient Records"], ["performance", "▲ Doctor Performance"],
    ["departments", "▤ Departments"], ["reviews", "★ Reviews"],
    ["reports", "▥ Sales and Reports"], ["doctors", "⚕ Doctor Directory"],
    ["profile", "◉ My Profile"], ["notifications", "♧ Notifications"],
    ["contact", "✉ Support"]
  ]
};

const TITLES = {
  dashboard: "Dashboard", doctors: "Find a Doctor", appointments: "Appointments",
  "my-patients": "My Patients", prescriptions: "Prescriptions", profile: "My Profile",
  documents: "Patient Documents", notifications: "Notifications", reviews: "Reviews and Ratings",
  applications: "Doctor Applications", "manage-doctors": "Doctor Records",
  "manage-patients": "Patient Records", departments: "Departments", reports: "Sales and Reports",
  performance: "Doctor Performance", contact: "Support"
};

function Home({ go }) {
  return <section className="page active">
    <div className="hero"><div className="hero-content">
      <span className="eyebrow">YOUR HEALTH, OUR PRIORITY</span>
      <h1>Healthcare made <span>simple.</span></h1>
      <p>Find qualified doctors, book appointments, manage your healthcare records, and stay connected with your care team.</p>
      <button className="primary-btn" onClick={() => go("auth")}>Patient Login / Sign Up</button>
      <button className="secondary-btn" onClick={() => go("doctor-apply")}>Register as a Doctor</button>
    </div><div className="hero-card"><div className="hero-icon">✚</div>
      <h2>Better care starts here</h2><p>Appointments, prescriptions, and healthcare information in one place.</p>
    </div></div>
    <section className="section"><h2>Our Services</h2>
      <div className="card-grid">
        <article className="card"><h3>Find Doctors</h3><p>Search doctors by name and specialization.</p></article>
        <article className="card"><h3>Book Appointments</h3><p>Pick an available time and your appointment is confirmed instantly.</p></article>
        <article className="card"><h3>Healthcare Records</h3><p>Manage prescriptions, reports, and communication with your care team.</p></article>
      </div>
    </section>
    <section className="section faq-section"><h2>Frequently Asked Questions</h2>
      <details><summary>How do I book an appointment?</summary><p>Create a patient account, log in, find a doctor, select an available date and time, and submit.</p></details>
      <details><summary>Can I cancel an appointment?</summary><p>Eligible appointments can be cancelled from your booking history.</p></details>
      <details><summary>How do I join as a doctor?</summary><p>Submit a doctor application. The administrator reviews it and may invite you for an interview.</p></details>
      <details><summary>Can I use the same email for a patient and doctor account?</summary><p>Yes. If both accounts use the same password, choose which portal to open at login.</p></details>
    </section>
  </section>;
}

function Auth({ onLogin, go }) {
  const [mode, setMode] = useState("login");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [roles, setRoles] = useState([]);
  const report = (text, error = false) => { setMessage(text); setFailed(error); };
  const login = async (event, role) => {
    event.preventDefault();
    const formElement = event.currentTarget.matches("form")
      ? event.currentTarget
      : event.currentTarget.closest("form");
    const form = new FormData(formElement);
    try {
      const body = { username: form.get("username"), password: form.get("password") };
      if (role) body.role = role;
      const result = await apiRequest("/login", { method: "POST", body });
      setRoles([]);
      await onLogin(result.user);
    } catch (reason) {
      if (reason.data?.choose_role) {
        setRoles(reason.data.choose_role);
        report("This email has more than one account. Choose a role.");
      } else report(reason.message, true);
    }
  };
  const register = async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await apiRequest("/register", { method: "POST", body: Object.fromEntries(form.entries()) });
      report(result.message || "Account created. You can now log in.");
      formElement.reset();
      setMode("login");
    } catch (reason) { report(reason.message, true); }
  };
  return <section className="page active"><div className="auth-container">
    <div className="auth-intro"><span className="eyebrow">WELCOME TO MEDCARE</span>
      <h1>Your health journey starts here.</h1>
      <p>Patients can create an account here. Doctors apply for administrator approval, then sign in with their issued credentials. Both account types can reset their passwords.</p>
    </div>
    <div className="auth-card">
      <div className="auth-tabs">
        <button className={`tab${mode === "login" ? " active" : ""}`} onClick={() => { setMode("login"); report(""); }}>Login</button>
        <button className={`tab${mode === "signup" ? " active" : ""}`} onClick={() => { setMode("signup"); report(""); }}>Create Account</button>
      </div>
      {mode === "login" ? <form onSubmit={event => login(event)}>
        <h2>Welcome back</h2><p>Patients, doctors and administrators all log in here.</p>
        <label>Username or Email<input name="username" required autoComplete="username" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="primary-btn full-width">Login</button>
        <button type="button" className="text-btn" onClick={() => go("forgot")}>Forgot password?</button>
        {roles.length > 0 && <div className="actions">{roles.map(role =>
          <button type="button" className="secondary-btn" key={role} onClick={event => login(event, role)}>{role}</button>)}</div>}
        <Message error={failed}>{message}</Message>
      </form> : <form onSubmit={register}>
        <h2>Create your patient account</h2>
        <label>Full Name<input name="name" required maxLength="120" autoComplete="name" /></label>
        <label>Email Address<input name="email" type="email" required autoComplete="email" /></label>
        <label>Phone Number<input name="phone" autoComplete="tel" /></label>
        <label>Date of Birth<input name="dob" type="date" max={new Date().toLocaleDateString("en-CA")} required /></label>
        <label>Password<input name="password" type="password" minLength="8" required autoComplete="new-password" /></label>
        <button className="primary-btn full-width">Create Patient Account</button>
        <Message error={failed}>{message}</Message>
      </form>}
      <div className="auth-doctor"><p>Are you a doctor?</p>
        <button className="secondary-btn full-width" onClick={() => go("doctor-apply")}>Register as a Doctor</button>
      </div>
    </div>
  </div></section>;
}

function DoctorApply({ go }) {
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const submit = async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const days = form.getAll("days");
    if (!days.length) { setFailed(true); setMessage("Select at least one working day."); return; }
    if (!form.get("confirmed")) { setFailed(true); setMessage("Confirm that the information is accurate."); return; }
    form.delete("confirmed");
    try {
      const result = await apiRequest("/doctor-applications", { method: "POST", body: form });
      setFailed(false); setMessage(result.message || "Application submitted.");
      formElement.reset();
    } catch (reason) { setFailed(true); setMessage(reason.message); }
  };
  return <section className="page active"><div className="form-card wide">
    <span className="eyebrow">JOIN OUR TEAM</span><h1>Doctor Registration</h1>
    <p>Submit your details for administrator review. Approved doctors receive account credentials.</p>
    <form onSubmit={submit}><div className="form-grid">
      <label>Full Name *<input name="name" required maxLength="120" /></label>
      <label>Email Address *<input name="email" type="email" required /></label>
      <label>Phone Number *<input name="phone" required /></label>
      <label>Address<input name="address" /></label>
      <label>Specialization *<input name="specialization" required /></label>
      <label>Qualifications *<input name="qualifications" required /></label>
      <label>Years of Experience *<input name="experience_years" type="number" min="0" max="60" required /></label>
      <label>Medical License / Registration No. *<input name="license_no" required /></label>
      <label>Preferred Department<input name="department" /></label>
      <label>Consultation Fee (PKR) *<input name="fee" type="number" min="0" required /></label>
      <label>Working Hours From *<input name="start_time" type="time" defaultValue="09:00" required /></label>
      <label>Working Hours To *<input name="end_time" type="time" defaultValue="14:00" required /></label>
      <label className="full-span">CV / Resume (PDF, DOC, DOCX; max 10 MB)
        <input name="cv" type="file" accept=".pdf,.doc,.docx" /></label>
      <fieldset className="full-span"><legend>Working Days *</legend>
        <div className="day-picker">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, index) =>
          <label key={day}><input name="days" type="checkbox" value={index} defaultChecked={index < 5} /> {day}</label>)}</div>
      </fieldset>
      <label className="full-span">Professional Bio<textarea name="bio" maxLength="1500" /></label>
      <label className="full-span checkbox-line"><input name="confirmed" type="checkbox" /> I confirm that the information provided is accurate.</label>
      <button className="primary-btn full-span">Submit Application</button>
    </div><Message error={failed}>{message}</Message></form>
    <button className="text-btn" onClick={() => go("auth")}>Back to login</button>
  </div></section>;
}

function Forgot({ go }) {
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const submit = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest("/forgot-password", {
        method: "POST",
        body: { email: form.get("email"), role: form.get("role") }
      });
      setFailed(false); setMessage(result.message);
    } catch (reason) { setFailed(true); setMessage(reason.message); }
  };
  return <section className="page active"><div className="form-card">
    <h1>Reset Password</h1><p>Choose your account type and enter its registered email. The one-time reset link prints in the backend terminal.</p>
    <form onSubmit={submit}>
      <label>Account Type<select name="role" required defaultValue="patient">
        <option value="patient">Patient</option><option value="doctor">Doctor</option>
      </select></label>
      <label>Email Address<input name="email" type="email" required autoComplete="email" /></label>
      <button className="primary-btn full-width">Request Reset Link</button><Message error={failed}>{message}</Message></form>
    <button className="text-btn" onClick={() => go("auth")}>Back to login</button>
  </div></section>;
}

function ResetPassword({ token, go }) {
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [complete, setComplete] = useState(false);
  const submit = async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const password = form.get("password");
    if (password !== form.get("confirmPassword")) {
      setFailed(true);
      setMessage("The passwords do not match.");
      return;
    }
    try {
      const result = await apiRequest("/reset-password", {
        method: "POST",
        body: { token, password }
      });
      setFailed(false);
      setComplete(true);
      setMessage(result.message);
      formElement.reset();
    } catch (reason) {
      setFailed(true);
      setMessage(reason.message);
    }
  };
  return <section className="page active"><div className="form-card">
    <h1>Choose a new password</h1>
    {!complete && <form onSubmit={submit}>
      <label>New Password<input name="password" type="password" minLength="8" required autoComplete="new-password" /></label>
      <label>Confirm Password<input name="confirmPassword" type="password" minLength="8" required autoComplete="new-password" /></label>
      <button className="primary-btn full-width">Reset Password</button>
    </form>}
    <Message error={failed}>{message}</Message>
    {complete && <button className="primary-btn full-width" onClick={() => go("auth")}>Continue to sign in</button>}
  </div></section>;
}

function PortalView({ view, user, refresh, go, setUser, onCount }) {
  switch (view) {
    case "dashboard": return <Dashboard user={user} refresh={refresh} />;
    case "doctors": return <Doctors user={user} refresh={refresh} go={go} />;
    case "appointments": return <Appointments user={user} refresh={refresh} />;
    case "my-patients": return <MyPatients refresh={refresh} />;
    case "prescriptions": return <Prescriptions user={user} refresh={refresh} />;
    case "profile": return <Profile user={user} onUser={setUser} />;
    case "documents": return <Documents user={user} refresh={refresh} />;
    case "notifications": return <Notifications refresh={refresh} onCount={onCount} />;
    case "reviews": return <Reviews user={user} refresh={refresh} />;
    case "applications": return <Applications refresh={refresh} />;
    case "manage-doctors": return <ManageDoctors refresh={refresh} />;
    case "manage-patients": return <ManagePatients refresh={refresh} />;
    case "departments": return <Departments refresh={refresh} />;
    case "reports": return <Reports refresh={refresh} />;
    case "performance": return <Performance refresh={refresh} />;
    case "contact": return <Support user={user} refresh={refresh} />;
    default: return <Dashboard user={user} refresh={refresh} />;
  }
}

export default function App() {
  const [resetToken] = useState(() => {
    const fragment = window.location.hash.slice(1);
    return new URLSearchParams(fragment).get("reset-token") || "";
  });
  const [user, setUser] = useState(null);
  const [page, setPage] = useState(() => resetToken ? "reset-password" : "home");
  const [view, setView] = useState("dashboard");
  const [refreshKey, setRefreshKey] = useState(0);
  const [notificationCount, setNotificationCount] = useState(0);
  const refresh = useCallback(() => setRefreshKey(value => value + 1), []);
  const setCount = useCallback(value => setNotificationCount(value), []);
  const menus = useMemo(() => MENUS[user?.role] || [], [user?.role]);

  useEffect(() => {
    if (resetToken) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      return undefined;
    }
    let active = true;
    apiRequest("/me").then(result => {
      if (active && result.user) { setUser(result.user); setPage("portal"); setView("dashboard"); }
    }).catch(() => {});
    return () => { active = false; };
  }, [resetToken]);

  useEffect(() => {
    if (!user) { setNotificationCount(0); return; }
    let active = true;
    apiRequest("/notifications").then(result => {
      if (active) setNotificationCount((result.notifications || []).filter(item => !item.read).length);
    }).catch(() => {});
    return () => { active = false; };
  }, [user, refreshKey]);

  useEffect(() => {
    const close = event => { if (event.key === "Escape") document.activeElement?.blur(); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, []);

  const go = name => {
    if (name === "doctors" && !user) { setPage("auth"); return; }
    if (name === "home" || name === "auth" || name === "forgot" || name === "doctor-apply") {
      setPage(name);
      return;
    }
    if (!user) { setPage("auth"); return; }
    const permitted = menus.some(([key]) => key === name);
    setView(permitted ? name : "dashboard");
    setPage("portal");
  };

  const login = async loggedInUser => {
    if (!loggedInUser?.role || !["patient", "doctor", "admin"].includes(loggedInUser.role)) {
      throw new Error("The server returned an unsupported account role.");
    }
    setUser(loggedInUser);
    setView("dashboard");
    setPage("portal");
  };

  const logout = async () => {
    try { await apiRequest("/logout", { method: "POST" }); }
    catch (error) { console.error("Logout request failed:", error.message); }
    setUser(null);
    setNotificationCount(0);
    setPage("home");
  };

  const activeTitle = view === "appointments" && user?.role === "patient"
    ? "My Booking History" : TITLES[view] || "Dashboard";

  return <>
    <header className="navbar">
      <button className="logo" onClick={() => go("home")}><span>✚</span> MedCare</button>
      <nav>
        {!user && <button onClick={() => go("home")}>Home</button>}
        {user && user.role !== "doctor" && <button onClick={() => go("doctors")}>Find Doctors</button>}
        <button onClick={() => go("doctor-apply")}>For Doctors</button>
        {!user && <button onClick={() => setPage("contact")}>Contact</button>}
        {!user ? <button id="navLogin" onClick={() => go("auth")}>Login / Sign Up</button>
          : <button id="navLogout" onClick={logout}>Logout</button>}
      </nav>
    </header>
    <main>
      {page === "home" && <Home go={go} />}
      {page === "auth" && <Auth onLogin={login} go={go} />}
      {page === "doctor-apply" && <DoctorApply go={go} />}
      {page === "forgot" && <Forgot go={go} />}
      {page === "reset-password" && <ResetPassword token={resetToken} go={go} />}
      {page === "contact" && <section className="page active"><div className="section contact-layout">
        <div><span className="eyebrow">WE ARE HERE TO HELP</span><h1>Contact MedCare</h1>
          <p>Send a question to our support team.</p></div>
        <Support user={user || { role: "guest" }} refresh={refresh} />
      </div></section>}
      {page === "portal" && user && <section className="page active">
        <div className="portal-layout">
          <aside className="sidebar">
            <div className="sidebar-user"><div className="avatar">{initials(user.name)}</div>
              <h3>{user.name || "User"}</h3><p>{user.role}</p></div>
            <nav id="portalNav">{menus.map(([key, label]) => <button key={key}
              className={view === key ? "active" : ""} onClick={() => go(key)}>
              {label}{key === "notifications" && notificationCount > 0 ? ` (${notificationCount})` : ""}
            </button>)}</nav>
            <button className="logout-btn" onClick={logout}>Sign Out</button>
          </aside>
          <div className="portal-main">
            <div className="portal-topbar"><div><h1>{activeTitle}</h1>
              <p>Welcome, {user.name || "User"}.</p></div>
              <button className="secondary-btn" onClick={() => go("notifications")}>
                Notifications {notificationCount > 0 && <span>{notificationCount}</span>}
              </button>
            </div>
            <div className="portal-view">
              <PortalView view={view} user={user} refresh={refreshKey} go={go}
                setUser={setUser} onCount={setCount} />
            </div>
          </div>
        </div>
      </section>}
    </main>
    <footer className="footer"><p>© {new Date().getFullYear()} MedCare Hospital Management System.</p>
      <p>Healthcare management made simpler.</p></footer>
  </>;
}
