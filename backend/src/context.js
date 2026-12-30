import { randomBytes, pbkdf2Sync, scryptSync, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import multer from "multer";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ALPHANUMERIC = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PUBLIC_FIELDS = [
  "id", "name", "email", "username", "role", "phone", "address",
  "specialization", "qualifications", "department", "fee", "availability",
  "bio", "experience_years", "active", "dob"
];

export function nowIso() {
  const date = new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 19);
}

export function dateToday() {
  return nowIso().slice(0, 10);
}

export function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day) return null;
  return value;
}

export function validTime(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(":").map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

export function ageFromDob(dob) {
  const valid = parseDate(dob);
  if (!valid) return null;
  const [year, month, day] = valid.split("-").map(Number);
  const now = new Date();
  return now.getFullYear() - year -
    (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day) ? 1 : 0);
}

function randomSalt(length = 16) {
  const bytes = randomBytes(length);
  return [...bytes].map(byte => ALPHANUMERIC[byte % ALPHANUMERIC.length]).join("");
}

export function generatePasswordHash(password) {
  const salt = randomSalt();
  const hash = scryptSync(String(password), salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 128 * 1024 * 1024
  });
  return `scrypt:32768:8:1$${salt}$${hash.toString("hex")}`;
}

export function checkPasswordHash(storedHash, password) {
  if (typeof storedHash !== "string" || typeof password !== "string") return false;
  const [method, salt, encoded] = storedHash.split("$");
  if (!method || !salt || !encoded || !/^[0-9a-f]+$/i.test(encoded) ||
      encoded.length % 2 !== 0) return false;

  const expected = Buffer.from(encoded, "hex");
  let actual;
  try {
    if (method.startsWith("scrypt:")) {
      const [, n, r, p] = method.split(":");
      actual = scryptSync(password, salt, expected.length, {
        N: Number(n),
        r: Number(r),
        p: Number(p),
        maxmem: 128 * 1024 * 1024
      });
    } else if (method.startsWith("pbkdf2:")) {
      const [, digest, iterations = "600000"] = method.split(":");
      actual = pbkdf2Sync(password, salt, Number(iterations), expected.length, digest);
    } else {
      return false;
    }
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function localDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function lastNDays(count) {
  const today = localDate(dateToday());
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - count + index + 1);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  });
}

function formatDate(value, options) {
  return new Intl.DateTimeFormat("en-GB", options).format(localDate(value));
}

export function createContext(store, adapter) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 }
  });

  function userWithEmail(email, role) {
    const normalized = String(email || "").trim().toLowerCase();
    return store.data.users.find(user =>
      String(user.email || "").toLowerCase() === normalized && user.role === role
    ) || null;
  }

  function usersByLogin(identifier) {
    const normalized = String(identifier || "").trim().toLowerCase();
    if (!normalized) return [];
    return store.data.users.filter(user =>
      String(user.email || "").toLowerCase() === normalized ||
      String(user.username || "").toLowerCase() === normalized
    );
  }

  function userByLogin(identifier) {
    return usersByLogin(identifier)[0] || null;
  }

  function currentUser(req) {
    const id = req.session?.user_id;
    if (!id) return null;
    const user = store.get("users", id);
    if (!user || !user.active) {
      req.session = null;
      return null;
    }
    return user;
  }

  function requireAuth(req, res, next) {
    const user = currentUser(req);
    if (!user) return fail(res, "Please log in to continue.", 401);
    req.user = user;
    return next();
  }

  function requireRoles(...roles) {
    return (req, res, next) => {
      const user = currentUser(req);
      if (!user) return fail(res, "Please log in to continue.", 401);
      if (!roles.includes(user.role)) {
        return fail(res, "You are not authorized to perform this action.", 403);
      }
      req.user = user;
      return next();
    };
  }

  function fail(res, message, status = 400) {
    return res.status(status).json({ error: message });
  }

  function asyncHandler(handler) {
    return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
  }

  function publicUser(user) {
    const result = Object.fromEntries(PUBLIC_FIELDS.map(field => [
      field, user[field] === undefined ? "" : user[field]
    ]));
    result.age = user.role === "patient" ? ageFromDob(user.dob) : null;
    return result;
  }

  function nameOf(userId) {
    const user = store.get("users", userId);
    return user ? user.name : "Unknown";
  }

  function ageOf(userId) {
    const user = store.get("users", userId);
    return user ? ageFromDob(user.dob) : null;
  }

  function notify(userId, title, message) {
    return store.add("notifications", {
      user_id: userId,
      title,
      message,
      read: false,
      created_at: nowIso()
    });
  }

  function recordActivity(req, action) {
    return store.add("activity", {
      actor_id: req.session?.user_id ?? null,
      action,
      created_at: nowIso()
    });
  }

  function availabilityText(days, start, end) {
    return `${days.map(day => DAY_NAMES[day]).join(", ")} | ${start}-${end}`;
  }

  function doctorRating(doctorId) {
    const ratings = store.data.reviews
      .filter(review => review.doctor_id === doctorId)
      .map(review => review.rating);
    return ratings.length
      ? Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 10) / 10
      : null;
  }

  function nextVisitFor(appointmentId) {
    const items = store.data.prescriptions.filter(item =>
      item.appointment_id === appointmentId && item.next_visit
    );
    if (!items.length) return "";
    return [...items].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1).next_visit;
  }

  function appointmentDict(appointment) {
    return {
      id: appointment.id,
      patient_id: appointment.patient_id,
      patient_name: nameOf(appointment.patient_id),
      patient_age: ageOf(appointment.patient_id),
      doctor_id: appointment.doctor_id,
      doctor_name: nameOf(appointment.doctor_id),
      date: appointment.appointment_date,
      time: appointment.appointment_time,
      reason: appointment.reason,
      status: appointment.status,
      fee: appointment.fee,
      next_visit: nextVisitFor(appointment.id),
      created_at: appointment.created_at
    };
  }

  function documentDict(document) {
    const uploader = store.get("users", document.uploaded_by_id);
    return {
      id: document.id,
      patient_id: document.patient_id,
      patient_name: nameOf(document.patient_id),
      uploaded_by: nameOf(document.uploaded_by_id),
      uploaded_by_role: uploader?.role || "",
      title: document.title,
      created_at: document.created_at,
      original_name: document.original_name
    };
  }

  function prescriptionDict(prescription) {
    const appointment = store.get("appointments", prescription.appointment_id);
    return {
      id: prescription.id,
      appointment_id: prescription.appointment_id,
      appointment_date: appointment?.appointment_date || "",
      patient_id: prescription.patient_id,
      patient_name: nameOf(prescription.patient_id),
      patient_age: ageOf(prescription.patient_id),
      doctor_id: prescription.doctor_id,
      doctor_name: nameOf(prescription.doctor_id),
      diagnosis: prescription.diagnosis,
      medicines: prescription.medicines,
      instructions: prescription.instructions,
      next_visit: prescription.next_visit,
      created_at: prescription.created_at
    };
  }

  function reviewDict(review) {
    return {
      id: review.id,
      appointment_id: review.appointment_id,
      patient_name: nameOf(review.patient_id),
      doctor_name: nameOf(review.doctor_id),
      doctor_id: review.doctor_id,
      rating: review.rating,
      comment: review.comment,
      created_at: review.created_at
    };
  }

  function applicationDict(application) {
    const doctor = application.doctor_id
      ? store.get("users", application.doctor_id)
      : null;
    const item = { ...application };
    item.username = doctor?.username || "";
    item.availability = availabilityText(
      application.days, application.start_time, application.end_time
    );
    delete item.interview_letter;
    return item;
  }

  function hasRelationship(doctorId, patientId) {
    return store.data.appointments.some(appointment =>
      appointment.doctor_id === doctorId && appointment.patient_id === patientId
    );
  }

  function scheduleTimes(doctorId, date) {
    const parsedDate = localDate(date);
    const weekday = (parsedDate.getDay() + 6) % 7;
    const times = new Set();
    for (const schedule of store.data.schedules) {
      if (schedule.doctor_id !== doctorId || schedule.weekday !== weekday ||
          !schedule.active) continue;
      const [startHour, startMinute] = schedule.start_time.split(":").map(Number);
      const [endHour, endMinute] = schedule.end_time.split(":").map(Number);
      let cursor = startHour * 60 + startMinute;
      const end = endHour * 60 + endMinute;
      const step = Math.max(10, Math.min(schedule.slot_minutes, 180));
      while (cursor + step <= end) {
        times.add(`${String(Math.floor(cursor / 60)).padStart(2, "0")}:${String(cursor % 60).padStart(2, "0")}`);
        cursor += step;
      }
    }
    return [...times].sort();
  }

  function getAvailableSlots(doctorId, requestedDate) {
    if (requestedDate < dateToday()) return [];
    const taken = new Set(store.data.appointments
      .filter(appointment =>
        appointment.doctor_id === doctorId &&
        appointment.appointment_date === requestedDate &&
        ["pending", "confirmed", "accepted", "completed"].includes(appointment.status)
      )
      .map(appointment => appointment.appointment_time));
    const now = nowIso();
    return scheduleTimes(doctorId, requestedDate)
      .filter(time => `${requestedDate}T${time}:00` > now && !taken.has(time))
      .map(time => ({ time, available: true }));
  }

  function tokenHex(bytes) {
    return randomBytes(bytes).toString("hex");
  }

  function tokenUrlSafe(bytes) {
    return randomBytes(bytes).toString("base64url");
  }

  function secureFilename(filename) {
    return String(filename || "")
      .normalize("NFKD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[^A-Za-z0-9_.-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^[._]+/, "")
      .slice(0, 255);
  }

  function generateUsername(name) {
    const words = String(name).toLowerCase().match(/[a-z]+/g) || [];
    const base = (words.find(word => word !== "dr") || "doctor").slice(0, 12);
    while (true) {
      const candidate = `dr.${base}${100 + randomBytes(2).readUInt16BE() % 900}`;
      if (!userByLogin(candidate)) return candidate;
    }
  }

  function createDoctor(info, password, passwordHash) {
    const plainPassword = password || tokenUrlSafe(9);
    const days = info.days?.length ? info.days : [0, 1, 2, 3, 4];
    const start = info.start_time || "09:00";
    const end = info.end_time || "14:00";
    const doctor = store.add("users", {
      name: info.name,
      email: info.email,
      username: info.username || generateUsername(info.name),
      role: "doctor",
      phone: info.phone || "",
      address: info.address || "",
      active: true,
      created_at: nowIso(),
      specialization: info.specialization || "",
      qualifications: info.qualifications || "",
      department: info.department || "",
      fee: info.fee ?? 0,
      availability: info.availability || availabilityText(days, start, end),
      bio: info.bio || "",
      experience_years: info.experience_years ?? 0,
      license_no: info.license_no || "",
      dob: "",
      password_hash: passwordHash || generatePasswordHash(plainPassword)
    });
    for (const weekday of days) {
      store.add("schedules", {
        doctor_id: doctor.id,
        weekday,
        start_time: start,
        end_time: end,
        slot_minutes: 30,
        active: true
      });
    }
    return { doctor, password: plainPassword };
  }

  async function sendEmail(to, subject, body) {
    const host = process.env.SMTP_HOST;
    const from = process.env.MAIL_FROM;
    if (!host || !from || !to) return false;

    let transport;
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      transport = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        requireTLS: port !== 465,
        auth: process.env.SMTP_USER && process.env.SMTP_PASSWORD
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
          : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 10000
      });
      await transport.sendMail({ from, to, subject, text: body });
      return true;
    } catch (error) {
      console.error("Email delivery failed:", error);
      return false;
    } finally {
      transport?.close();
    }
  }

  function buildInterviewLetter(application, interviewDate, interviewTime, note = "") {
    const cleanName = application.name.replace(/^dr\.?\s+/i, "").trim();
    const dateObject = localDate(interviewDate);
    const dayText = formatDate(interviewDate, { weekday: "long" });
    const dateText = formatDate(interviewDate, {
      day: "2-digit", month: "long", year: "numeric"
    });
    const timeObject = new Date(`2000-01-01T${interviewTime}:00`);
    const timeText = new Intl.DateTimeFormat("en-US", {
      hour: "numeric", minute: "2-digit", hour12: true
    }).format(timeObject);
    const ref = `MC/INT/${dateObject.getFullYear()}/${String(application.id).padStart(4, "0")}`;
    const hospitalName = process.env.HOSPITAL_NAME || "MedCare Hospital";
    const hospitalAddress = process.env.HOSPITAL_ADDRESS || "MedCare Hospital, Main Campus";
    const lines = [
      hospitalName.toUpperCase(),
      "Office of the Medical Administration",
      hospitalAddress,
      "",
      `Date: ${formatDate(dateToday(), { day: "2-digit", month: "long", year: "numeric" })}`,
      `Ref No: ${ref}`,
      "",
      `Dr. ${cleanName}`,
      `Email: ${application.email}`,
      `Specialization: ${application.specialization || "-"}`,
      "",
      "SUBJECT: INVITATION TO INTERVIEW",
      "",
      `Dear Dr. ${cleanName},`,
      "",
      `Thank you for applying to join ${hospitalName}. After reviewing your application, we are pleased to invite you to an interview with the hospital administration.`,
      "",
      "INTERVIEW DETAILS",
      `  Day   : ${dayText}`,
      `  Date  : ${dateText}`,
      `  Time  : ${timeText}`,
      `  Venue : ${hospitalAddress}`,
      `  Position applied for : ${application.specialization || "Consultant"}`,
      "",
      "Please bring the following documents with you:",
      "  1. Original CNIC / identity document",
      `  2. Medical license / registration certificate (No. ${application.license_no || "-"})`,
      "  3. Original degrees and experience certificates",
      "  4. An updated copy of your CV",
      "",
      "Kindly arrive 15 minutes before the scheduled time."
    ];
    if (note) lines.push("", `Additional note from the administrator: ${note}`);
    lines.push(
      "",
      "If this time is not suitable for you, please reply to this email at least 24 hours before the interview so that we can arrange another time.",
      "",
      "Sincerely,",
      "",
      "System Administrator",
      hospitalName
    );
    return lines.join("\n");
  }

  async function putUpload(file, filename) {
    return adapter.putUpload(file.buffer, filename);
  }

  async function hasUpload(filename) {
    return adapter.hasUpload(filename);
  }

  async function sendUpload(res, filename, downloadName) {
    const sent = await adapter.sendUpload(res, filename, downloadName);
    if (!sent && !res.headersSent) return fail(res, "File not found.", 404);
  }

  return {
    store,
    adapter,
    upload,
    fail,
    asyncHandler,
    requireAuth,
    requireRoles,
    currentUser,
    publicUser,
    nowIso,
    dateToday,
    parseDate,
    validTime,
    ageFromDob,
    ageOf,
    nameOf,
    notify,
    recordActivity,
    userWithEmail,
    usersByLogin,
    userByLogin,
    availabilityText,
    doctorRating,
    nextVisitFor,
    appointmentDict,
    documentDict,
    prescriptionDict,
    reviewDict,
    applicationDict,
    hasRelationship,
    scheduleTimes,
    getAvailableSlots,
    tokenHex,
    tokenUrlSafe,
    secureFilename,
    generatePasswordHash,
    checkPasswordHash,
    createDoctor,
    sendEmail,
    buildInterviewLetter,
    lastNDays,
    putUpload,
    hasUpload,
    sendUpload,
    processEnvironment: process.env
  };
}
