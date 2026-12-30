import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  cases,
  cities,
  extraDoctors,
  firstNames,
  lastNames,
  seedDoctors as seedDoctorData,
  visitReasons
} from "./seedData.js";
import { StorageError } from "./store.js";

class SeededRandom {
  constructor(seed) {
    this.state = seed >>> 0;
  }

  next() {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 0x100000000;
  }

  integer(minimum, maximum) {
    return Math.floor(this.next() * (maximum - minimum + 1)) + minimum;
  }

  choice(items) {
    return items[this.integer(0, items.length - 1)];
  }

  sample(items, count) {
    const remaining = [...items];
    for (let index = remaining.length - 1; index > 0; index -= 1) {
      const swap = this.integer(0, index);
      [remaining[index], remaining[swap]] = [remaining[swap], remaining[index]];
    }
    return remaining.slice(0, count);
  }
}

function dayOffset(dateString, offset) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function seedDoctor(ctx, data, index, password) {
  const [name, specialization, qualifications, department, fee, experienceYears,
    days, startTime, endTime] = data;
  const parts = name.replace("Dr. ", "").toLowerCase().split(/\s+/);
  const first = parts[0];
  const last = parts.at(-1);
  const email = `${first}.${last}@medcare.local`;
  if (ctx.userWithEmail(email, "doctor")) return;
  ctx.createDoctor({
    name,
    email,
    username: `dr.${first}`,
    specialization,
    qualifications,
    department,
    fee,
    experience_years: experienceYears,
    days,
    start_time: startTime,
    end_time: endTime,
    license_no: `PMDC-${10000 + index}`,
    bio: `${name} is an experienced ${specialization.toLowerCase()} with ${experienceYears} years of practice.`
  }, password);
}

function placeSeedVisit(ctx, random, doctor, patient, today, now) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const offset = random.next() < 0.12
      ? random.integer(0, 1)
      : random.integer(-60, 3);
    const date = dayOffset(today, offset);
    const times = ctx.scheduleTimes(doctor.id, date);
    if (!times.length) continue;

    const busy = new Set(ctx.store.data.appointments
      .filter(appointment =>
        appointment.doctor_id === doctor.id &&
        appointment.appointment_date === date &&
        ["pending", "confirmed", "accepted", "completed"].includes(appointment.status)
      )
      .map(appointment => appointment.appointment_time));
    const patientBusy = new Set(ctx.store.data.appointments
      .filter(appointment =>
        appointment.patient_id === patient.id && appointment.appointment_date === date
      )
      .map(appointment => appointment.appointment_time));
    const available = times.filter(time => !busy.has(time) && !patientBusy.has(time));
    if (!available.length) continue;

    const time = random.choice(available);
    const slot = new Date(`${date}T${time}:00`);
    const status = slot <= now ? "completed" : "confirmed";
    return ctx.store.add("appointments", {
      patient_id: patient.id,
      doctor_id: doctor.id,
      appointment_date: date,
      appointment_time: time,
      reason: random.choice(visitReasons),
      status,
      fee: doctor.fee || 0,
      created_at: `${dayOffset(date, -1)}T${time}:00`
    });
  }
  return null;
}

function seedBaseDoctors(ctx) {
  const password = process.env.SEED_DOCTOR_PASSWORD || "Doctor@123";
  seedDoctorData.forEach((doctor, index) => seedDoctor(ctx, doctor, index + 1, password));
}

function seedExtra(ctx) {
  const { store } = ctx;
  if (store.data.meta.seed_v2) return;

  const random = new SeededRandom(2026);
  const password = process.env.SEED_EXTRA_PASSWORD || "Mighty111";
  const passwordHash = ctx.generatePasswordHash(password);
  const existingDepartments = new Set(store.data.departments.map(item => item.name.toLowerCase()));

  extraDoctors.forEach((doctor, index) => {
    const [name, specialization, qualifications, department, fee, experienceYears,
      days, startTime, endTime] = doctor;
    const parts = name.replace("Dr. ", "").toLowerCase().split(/\s+/);
    const first = parts[0];
    const last = parts.at(-1);
    const email = `${first}.${last}@medcare.local`;
    const username = `dr.${first}.${last}`;
    if (ctx.userWithEmail(email, "doctor") || ctx.userByLogin(username)) return;

    ctx.createDoctor({
      name,
      email,
      username,
      specialization,
      qualifications,
      department,
      fee,
      experience_years: experienceYears,
      days,
      start_time: startTime,
      end_time: endTime,
      license_no: `PMDC-${20000 + index + 1}`,
      bio: `${name} is an experienced ${specialization.toLowerCase()} with ${experienceYears} years of practice.`
    }, password, passwordHash);
    if (!existingDepartments.has(department.toLowerCase())) {
      store.add("departments", { name: department, description: `${department} care` });
      existingDepartments.add(department.toLowerCase());
    }
  });

  const patients = [];
  const usedUsernames = new Set();
  for (let index = 0; index < 50; index += 1) {
    const first = firstNames[index % 25];
    const last = lastNames[(index * 3 + Math.floor(index / 25) * 7) % 20];
    let username = `${first}.${last}`.toLowerCase();
    let suffix = 1;
    while (
      usedUsernames.has(username) ||
      ctx.userByLogin(username) ||
      ctx.userByLogin(`${username}@example.com`)
    ) {
      suffix += 1;
      username = `${first}.${last}${suffix}`.toLowerCase();
    }
    usedUsernames.add(username);
    const year = random.integer(1950, 2008);
    const month = random.integer(1, 12);
    const day = random.integer(1, 28);
    const dob = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    patients.push(store.add("users", {
      name: `${first} ${last}`,
      email: `${username}@example.com`,
      username,
      role: "patient",
      phone: `03${String(random.integer(0, 49)).padStart(2, "0")}${random.integer(1000000, 9999999)}`,
      address: random.choice(cities),
      active: true,
      created_at: ctx.nowIso(),
      specialization: "",
      qualifications: "",
      department: "",
      fee: 0,
      availability: "",
      bio: "",
      experience_years: 0,
      license_no: "",
      dob,
      password_hash: passwordHash
    }));
  }

  const doctors = store.data.users.filter(user => user.role === "doctor" && user.active);
  const now = new Date();
  for (const patient of patients) {
    for (const doctor of random.sample(doctors, random.choice([2, 3]))) {
      const appointment = placeSeedVisit(ctx, random, doctor, patient, ctx.dateToday(), now);
      if (!appointment || appointment.status !== "completed") continue;
      if (random.next() < 0.8) {
        const [diagnosis, medicines, instructions] = random.choice(cases);
        const nextVisit = random.next() < 0.4
          ? dayOffset(appointment.appointment_date, random.integer(14, 35))
          : "";
        store.add("prescriptions", {
          appointment_id: appointment.id,
          patient_id: patient.id,
          doctor_id: doctor.id,
          diagnosis,
          medicines,
          instructions,
          next_visit: nextVisit,
          created_at: `${appointment.appointment_date}T${appointment.appointment_time}:00`
        });
      }
      if (random.next() < 0.25) {
        store.add("reviews", {
          appointment_id: appointment.id,
          patient_id: patient.id,
          doctor_id: doctor.id,
          rating: random.choice([3, 4, 4, 5, 5]),
          comment: random.choice([
            "Very helpful doctor.",
            "Good experience.",
            "Explained everything clearly.",
            "Short waiting time."
          ]),
          created_at: `${appointment.appointment_date}T20:00:00`
        });
      }
    }
  }

  store.data.meta.seed_v2 = true;
}

async function migrateLegacyUploads(ctx, projectRoot) {
  const directory = path.join(projectRoot, "private_uploads");
  let names;
  try {
    names = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const entry of names) {
    if (!entry.isFile() || await ctx.hasUpload(entry.name)) continue;
    const buffer = await readFile(path.join(directory, entry.name));
    await ctx.putUpload({ buffer }, entry.name);
  }
}

export async function initializeData(ctx, projectRoot) {
  const { store } = ctx;
  await migrateLegacyUploads(ctx, projectRoot);

  const adminUsername = process.env.ADMIN_USERNAME || "aneeq1122";
  const admin = ctx.userByLogin(adminUsername);
  if (!admin) {
    store.add("users", {
      name: "System Administrator",
      email: (process.env.ADMIN_EMAIL || "admin@medcare.local").toLowerCase(),
      username: adminUsername,
      role: "admin",
      phone: "",
      address: "",
      active: true,
      created_at: ctx.nowIso(),
      specialization: "",
      qualifications: "",
      department: "",
      fee: 0,
      availability: "",
      bio: "",
      experience_years: 0,
      license_no: "",
      dob: "",
      password_hash: ctx.generatePasswordHash(process.env.ADMIN_INITIAL_PASSWORD || "mighty1")
    });
  } else if (process.env.RESET_ADMIN_PASSWORD === "1") {
    admin.password_hash = ctx.generatePasswordHash(process.env.ADMIN_INITIAL_PASSWORD || "mighty1");
    admin.active = true;
    admin.role = "admin";
  }

  const defaults = [
    ["Cardiology", "Heart and cardiovascular care"],
    ["Dermatology", "Skin, hair and nail care"],
    ["Neurology", "Brain and nervous system care"],
    ["Pediatrics", "Healthcare for children"],
    ["General Medicine", "General health consultations"],
    ["Gynecology", "Women's health and maternity care"],
    ["Orthopedics", "Bones, joints and muscles"],
    ["ENT", "Ear, nose and throat care"],
    ["Ophthalmology", "Eye care"],
    ["Urology", "Urinary tract and kidney surgery"],
    ["Psychiatry", "Mental health care"],
    ["Gastroenterology", "Digestive system care"],
    ["Endocrinology", "Hormones and diabetes care"],
    ["Pulmonology", "Lung and respiratory care"],
    ["Dentistry", "Dental and oral care"],
    ["Nephrology", "Kidney care"],
    ["Oncology", "Cancer care"],
    ["General Surgery", "Surgical procedures"]
  ];
  const existing = new Set(store.data.departments.map(item => item.name.toLowerCase()));
  for (const [name, description] of defaults) {
    if (!existing.has(name.toLowerCase())) store.add("departments", { name, description });
  }

  for (const appointment of store.data.appointments) {
    if (appointment.status === "pending") appointment.status = "confirmed";
  }
  if (!store.data.users.some(user => user.role === "doctor")) seedBaseDoctors(ctx);
  seedExtra(ctx);

  try {
    await store.save(false);
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    console.warn("WARNING:", error.message);
  }
}
