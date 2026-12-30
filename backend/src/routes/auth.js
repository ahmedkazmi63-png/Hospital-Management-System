import { createHash, timingSafeEqual } from "node:crypto";

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const INVALID_RESET_MESSAGE = "This reset link is invalid or expired.";

function text(value) {
  return value == null ? "" : String(value);
}

function fail(ctx, res, message, status) {
  return ctx.fail(res, message, status);
}

function parseInteger(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : null;
  }
  const stringValue = text(value).trim();
  if (!/^[+-]?\d+$/.test(stringValue)) return null;
  const parsed = Number(stringValue);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const stringValue = text(value).trim();
  if (!stringValue) return null;
  const parsed = Number(stringValue);
  return Number.isFinite(parsed) ? parsed : null;
}

function hashPassword(ctx, password) {
  if (typeof ctx.generatePasswordHash !== "function") {
    throw new TypeError("ctx.generatePasswordHash must be provided for existing password-hash compatibility.");
  }
  return ctx.generatePasswordHash(password);
}

function verifyPassword(ctx, storedHash, password) {
  if (typeof ctx.checkPasswordHash !== "function") {
    throw new TypeError("ctx.checkPasswordHash must be provided for existing password-hash compatibility.");
  }
  return ctx.checkPasswordHash(storedHash || "", password);
}

function requestPayload(req) {
  return req.body && typeof req.body === "object" ? req.body : {};
}

function applicationId(req) {
  const raw = req.params.app_id;
  return /^\d+$/.test(String(raw)) ? Number(raw) : null;
}

function localDateTimeString(date) {
  const two = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
    `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

function resetExpiryIsValid(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)) {
    return false;
  }
  const expiry = new Date(value);
  return Number.isFinite(expiry.getTime()) && expiry.getTime() > Date.now();
}

function tokenMatches(storedHash, tokenHash) {
  if (typeof storedHash !== "string" || !/^[0-9a-f]{64}$/i.test(storedHash)) {
    return false;
  }
  const stored = Buffer.from(storedHash, "hex");
  const candidate = Buffer.from(tokenHash, "hex");
  return stored.length === candidate.length && timingSafeEqual(stored, candidate);
}

async function applicationDto(ctx, application) {
  const doctor = application.doctor_id
    ? await ctx.store.get("users", application.doctor_id)
    : null;
  const item = { ...application };
  item.username = doctor ? doctor.username : "";
  item.availability = ctx.availabilityText(
    application.days,
    application.start_time,
    application.end_time,
  );
  delete item.interview_letter;
  return item;
}

export function registerAuthRoutes(router, ctx) {
  router.post("/api/register", ctx.asyncHandler(async (req, res) => {
    const data = requestPayload(req);
    const name = text(data.name).trim();
    const email = text(data.email).trim().toLowerCase();
    const phone = text(data.phone).trim();
    const password = text(data.password);
    const dob = text(data.dob).trim();

    if (!name || name.length > 120) return fail(ctx, res, "Enter a valid name.");
    if (!email.includes("@") || email.length > 255) {
      return fail(ctx, res, "Enter a valid email address.");
    }
    if (password.length < 8) {
      return fail(ctx, res, "Password must contain at least 8 characters.");
    }
    const parsedDob = ctx.parseDate(dob);
    if (!parsedDob || parsedDob > ctx.dateToday()) {
      return fail(ctx, res, "Enter a valid date of birth.");
    }
    if (await ctx.userWithEmail(email, "patient")) {
      return fail(ctx, res, "A patient account with this email already exists.", 409);
    }

    const user = await ctx.store.add("users", {
      name,
      email,
      username: email,
      phone,
      role: "patient",
      dob,
      active: true,
      created_at: ctx.nowIso(),
      password_hash: await hashPassword(ctx, password),
    });
    await ctx.notify(user.id, "Welcome to MedCare", "Your patient account has been created.");
    await ctx.recordActivity(req, "Patient registered");
    await ctx.store.save();
    return res.status(201).json({ message: "Account created. You can now log in." });
  }));

  router.post("/api/login", ctx.asyncHandler(async (req, res) => {
    const data = requestPayload(req);
    const identifier = text(data.username || data.email).trim();
    const password = text(data.password);
    const wantedRole = text(data.role || "auto").toLowerCase();
    let candidates = (await ctx.usersByLogin(identifier)).filter((user) => user.active);
    if (["patient", "doctor", "admin"].includes(wantedRole)) {
      candidates = candidates.filter((user) => user.role === wantedRole);
    }

    const matches = [];
    for (const user of candidates) {
      if (await verifyPassword(ctx, user.password_hash, password)) matches.push(user);
    }
    if (!matches.length) return fail(ctx, res, "Invalid credentials.", 401);
    if (matches.length > 1) {
      return res.status(409).json({
        error: "This email has more than one account.",
        choose_role: matches.map((user) => user.role).sort(),
      });
    }

    req.session = null;
    req.session = { user_id: matches[0].id };
    req.session.user_id = matches[0].id;
    req.user = matches[0];
    await ctx.recordActivity(req, "User logged in");
    await ctx.store.save();
    return res.json({ user: ctx.publicUser(matches[0]) });
  }));

  router.post("/api/logout", (req, res) => {
    req.session = null;
    return res.json({ message: "Logged out successfully." });
  });

  router.get("/api/me", ctx.requireAuth, ctx.asyncHandler(async (req, res) => {
    return res.json({ user: ctx.publicUser(req.user) });
  }));

  router.post("/api/forgot-password", ctx.asyncHandler(async (req, res) => {
    const data = requestPayload(req);
    const email = text(data.email).trim().toLowerCase();
    const role = text(data.role).trim().toLowerCase();

    if (["patient", "doctor"].includes(role) && email.includes("@")) {
      const user = await ctx.userWithEmail(email, role);
      if (user && user.active) {
        const token = await ctx.tokenUrlSafe(32);
        user.password_reset_token_hash = createHash("sha256").update(token, "utf8").digest("hex");
        user.password_reset_expires_at = localDateTimeString(
          new Date(Date.now() + RESET_TOKEN_TTL_MS),
        );
        await ctx.store.save();

        const baseUrl = (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`)
          .replace(/\/+$/, "");
        console.log(`Password reset link (${role}): ${baseUrl}/#reset-token=${token}`);
      }
    }

    return res.json({
      message: "If an active account matches those details, a one-time reset link will be printed in the backend terminal. It expires in 30 minutes.",
    });
  }));

  router.post("/api/reset-password", ctx.asyncHandler(async (req, res) => {
    const data = requestPayload(req);
    const token = text(data.token).trim();
    const password = text(data.password);
    if (password.length < 8) {
      return fail(ctx, res, "Password must contain at least 8 characters.");
    }
    if (!token || token.length > 200) return fail(ctx, res, INVALID_RESET_MESSAGE, 400);

    const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
    const user = ctx.store.data.users.find((candidate) =>
      ["patient", "doctor"].includes(candidate.role) &&
      candidate.active &&
      tokenMatches(candidate.password_reset_token_hash, tokenHash),
    );
    if (!user || !resetExpiryIsValid(user.password_reset_expires_at)) {
      return fail(ctx, res, INVALID_RESET_MESSAGE, 400);
    }

    user.password_hash = await hashPassword(ctx, password);
    delete user.password_reset_token_hash;
    delete user.password_reset_expires_at;
    await ctx.store.save();
    return res.json({ message: "Password reset successfully. You can now sign in." });
  }));

  router.post(
    "/api/doctor-applications",
    ctx.upload.single("cv"),
    ctx.asyncHandler(async (req, res) => {
      const data = requestPayload(req);
      const name = text(data.name).trim();
      const email = text(data.email).trim().toLowerCase();
      const phone = text(data.phone).trim();
      const specialization = text(data.specialization).trim();
      const qualifications = text(data.qualifications).trim();
      const licenseNo = text(data.license_no).trim();
      const department = text(data.department).trim();
      const bio = text(data.bio).trim();
      const address = text(data.address).trim();
      const startTime = text(data.start_time);
      const endTime = text(data.end_time);

      const experience = parseInteger(
        Object.hasOwn(data, "experience_years") ? data.experience_years : 0,
      );
      const fee = parseNumber(Object.hasOwn(data, "fee") ? data.fee : 0);
      const rawDays = data.days || [];
      const daysInput = Array.isArray(rawDays) ? rawDays : [...String(rawDays)];
      const parsedDays = daysInput.map(parseInteger);
      if (experience === null || fee === null || parsedDays.some((day) => day === null)) {
        return fail(ctx, res, "Experience, fee and working days must be valid numbers.");
      }
      const days = [...new Set(parsedDays)].sort((a, b) => a - b);

      if (!name || name.length > 120) return fail(ctx, res, "Enter your full name.");
      if (!email.includes("@") || email.length > 255) {
        return fail(ctx, res, "Enter a valid email address.");
      }
      if (!phone || phone.length > 40) return fail(ctx, res, "Enter a valid phone number.");
      if (!specialization || !qualifications || !licenseNo) {
        return fail(ctx, res, "Specialization, qualifications and license number are required.");
      }
      if (experience < 0 || experience > 60 || fee < 0) {
        return fail(ctx, res, "Enter valid experience and consultation fee.");
      }
      if (!days.length || days.some((day) => day < 0 || day > 6)) {
        return fail(ctx, res, "Select at least one working day.");
      }
      if (!ctx.validTime(startTime) || !ctx.validTime(endTime) || startTime >= endTime) {
        return fail(ctx, res, "Enter a valid working-hours range.");
      }
      if (bio.length > 1500 || qualifications.length > 300) {
        return fail(ctx, res, "Bio or qualifications text is too long.");
      }

      const cvFile = req.file;
      let cvStoredName = "";
      let cvOriginalName = "";
      if (cvFile && cvFile.originalname) {
        cvOriginalName = ctx.secureFilename(cvFile.originalname);
        const extension = cvOriginalName.includes(".")
          ? cvOriginalName.split(".").pop().toLowerCase()
          : "";
        if (!["pdf", "doc", "docx"].includes(extension)) {
          return fail(ctx, res, "CV must be a PDF, DOC, or DOCX file.");
        }
        if (cvFile.size && cvFile.size > 10 * 1024 * 1024) {
          return fail(ctx, res, "CV file must be 10 MB or smaller.");
        }
        cvStoredName = `${ctx.tokenHex(20)}.${extension}`;
      }

      if (await ctx.userWithEmail(email, "doctor")) {
        return fail(ctx, res, "A doctor account with this email already exists.", 409);
      }
      if (ctx.store.data.doctor_applications.some((application) =>
        application.email === email && ["pending", "interview"].includes(application.status),
      )) {
        return fail(ctx, res, "An application with this email is already under review.", 409);
      }

      const application = await ctx.store.add("doctor_applications", {
        name,
        email,
        phone,
        address,
        specialization,
        qualifications,
        experience_years: experience,
        license_no: licenseNo,
        department,
        fee,
        days,
        start_time: startTime,
        end_time: endTime,
        bio,
        status: "pending",
        admin_note: "",
        doctor_id: null,
        created_at: ctx.nowIso(),
        reviewed_at: null,
        cv_stored_name: cvStoredName,
        cv_original_name: cvOriginalName,
      });
      if (cvFile && cvFile.originalname && cvStoredName) {
        await ctx.putUpload(cvFile, cvStoredName);
      }
      for (const admin of ctx.store.data.users) {
        if (admin.role === "admin" && admin.active) {
          await ctx.notify(
            admin.id,
            "New doctor application",
            `${name} (${specialization}) applied to join MedCare.`,
          );
        }
      }
      await ctx.store.save();
      return res.status(201).json({
        message: "Application submitted. The administrator will review it and contact you at your email address.",
      });
    }),
  );

  router.get(
    "/api/admin/applications/:app_id/cv",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const id = applicationId(req);
      const application = id === null ? null : await ctx.store.get("doctor_applications", id);
      if (!application) return fail(ctx, res, "Not found.", 404);
      const storedName = application.cv_stored_name;
      if (!storedName || !(await ctx.hasUpload(storedName))) {
        return fail(ctx, res, "No CV was uploaded for this application.", 404);
      }
      return ctx.sendUpload(res, storedName, application.cv_original_name || "doctor-cv");
    }),
  );

  router.get(
    "/api/admin/applications",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const status = req.query.status || "pending";
      let applications = ctx.store.data.doctor_applications;
      if (status !== "all") applications = applications.filter((item) => item.status === status);
      applications = [...applications].sort((a, b) =>
        String(b.created_at).localeCompare(String(a.created_at)),
      );
      const items = [];
      for (const application of applications) {
        items.push(await applicationDto(ctx, application));
      }
      return res.json({ applications: items });
    }),
  );

  router.post(
    "/api/admin/applications/:app_id/interview",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const id = applicationId(req);
      const application = id === null ? null : await ctx.store.get("doctor_applications", id);
      if (!application) return fail(ctx, res, "Not found.", 404);
      if (!["pending", "interview"].includes(application.status)) {
        return fail(ctx, res, "This application has already been reviewed.", 409);
      }

      const data = requestPayload(req);
      const interviewDate = ctx.parseDate(data.date);
      const interviewTime = text(data.time);
      const note = text(data.note).trim().slice(0, 500);
      if (!interviewDate || interviewDate < ctx.dateToday()) {
        return fail(ctx, res, "Choose a valid interview date (today or later).");
      }
      if (!ctx.validTime(interviewTime)) {
        return fail(ctx, res, "Choose a valid interview time.");
      }
      const interviewDateTime = new Date(`${interviewDate}T${interviewTime}:00`);
      if (!Number.isFinite(interviewDateTime.getTime()) || interviewDateTime.getTime() <= Date.now()) {
        return fail(ctx, res, "The interview time must be in the future.");
      }

      const letter = await ctx.buildInterviewLetter(
        application,
        interviewDate,
        interviewTime,
        note,
      );
      const subject = `Official Interview Letter - ${process.env.HOSPITAL_NAME || "MedCare Hospital"}`;
      const sent = await ctx.sendEmail(application.email, subject, letter);
      Object.assign(application, {
        status: "interview",
        interview_date: interviewDate,
        interview_time: interviewTime,
        interview_note: note,
        interview_letter: letter,
        interview_email_sent: sent,
        interview_sent_at: ctx.nowIso(),
      });
      await ctx.recordActivity(req, "Admin called doctor applicant for interview");
      await ctx.store.save();

      const message = sent
        ? `Interview letter was emailed to ${application.email}.`
        : "The interview is scheduled, but the email could NOT be sent (SMTP is not configured or failed). Copy the letter below and send it manually.";
      return res.json({
        message,
        email_sent: sent,
        email: application.email,
        letter,
      });
    }),
  );

  router.post(
    "/api/admin/applications/:app_id/approve",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const id = applicationId(req);
      const application = id === null ? null : await ctx.store.get("doctor_applications", id);
      if (!application) return fail(ctx, res, "Not found.", 404);
      if (!["pending", "interview"].includes(application.status)) {
        return fail(ctx, res, "This application has already been reviewed.", 409);
      }
      if (await ctx.userWithEmail(application.email, "doctor")) {
        return fail(ctx, res, "A doctor account with this email already exists.", 409);
      }

      const created = await ctx.createDoctor(application);
      const doctor = Array.isArray(created) ? created[0] : created.doctor;
      const password = Array.isArray(created) ? created[1] : created.password;
      Object.assign(application, {
        status: "approved",
        reviewed_at: ctx.nowIso(),
        doctor_id: doctor.id,
      });
      await ctx.notify(
        doctor.id,
        "Welcome to MedCare",
        "Your doctor application was approved. Your account is ready.",
      );
      await ctx.recordActivity(req, "Admin approved doctor application");
      await ctx.store.save();

      const sent = await ctx.sendEmail(
        application.email,
        "Your MedCare doctor account",
        `Hello Dr. ${application.name},\n\nYour application was approved.\n` +
          `Username: ${doctor.username}\nPassword: ${password}\n\n` +
          "Please change your password after logging in.",
      );
      return res.json({
        message: `Dr. ${application.name} was approved.`,
        credentials: {
          name: application.name,
          username: doctor.username,
          password,
          email_sent: sent,
        },
      });
    }),
  );

  router.post(
    "/api/admin/applications/:app_id/reject",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const id = applicationId(req);
      const application = id === null ? null : await ctx.store.get("doctor_applications", id);
      if (!application) return fail(ctx, res, "Not found.", 404);
      if (!["pending", "interview"].includes(application.status)) {
        return fail(ctx, res, "This application has already been reviewed.", 409);
      }
      const note = text(requestPayload(req).note).trim().slice(0, 500);
      Object.assign(application, {
        status: "rejected",
        reviewed_at: ctx.nowIso(),
        admin_note: note,
      });
      await ctx.recordActivity(req, "Admin rejected doctor application");
      await ctx.store.save();
      await ctx.sendEmail(
        application.email,
        "Your MedCare application",
        `Hello ${application.name},\n\nWe could not approve your application at this time.` +
          (note ? `\nNote: ${note}` : ""),
      );
      return res.json({ message: "Application rejected." });
    }),
  );
}
