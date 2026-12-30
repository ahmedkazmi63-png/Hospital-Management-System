const ACTIVE_STATUSES = new Set(["pending", "confirmed", "accepted"]);
const APPOINTMENT_STATUSES = new Set([
  "pending",
  "confirmed",
  "accepted",
  "rejected",
  "cancelled",
  "completed",
]);
const ALLOWED_EXTENSIONS = new Set(["pdf", "png", "jpg", "jpeg", "doc", "docx"]);

export function registerClinicalRoutes(router, ctx) {
  const { store } = ctx;
  const wrap = (handler) => ctx.asyncHandler(handler);
  const bodyOf = (req) => req.body || {};
  const text = (value) => (value === undefined ? "" : String(value));
  const integer = (value) => {
    if (value == null || text(value).trim() === "") return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : null;
  };
  const recordOrFail = (collection, id, res, message = "Not found.") => {
    const record = store.get(collection, id);
    if (!record) {
      ctx.fail(res, message, 404);
      return null;
    }
    return record;
  };
  const save = async () => store.save();
  const add = async (collection, record) => store.add(collection, record);
  const notify = async (userId, title, message) => ctx.notify(userId, title, message);
  const activity = async (req, action) => ctx.recordActivity(req, action);
  const sendEmail = async (to, subject, message) => {
    if (typeof ctx.sendEmail === "function") {
      await ctx.sendEmail(to, subject, message);
    }
  };

  router.get(
    "/api/profile",
    ctx.requireAuth,
    wrap(async (req, res) => res.json({ user: ctx.publicUser(req.user) })),
  );

  router.put(
    "/api/profile",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      const data = bodyOf(req);

      for (const field of ["name", "phone", "address"]) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
          const value = text(data[field]).trim();
          if (field === "name" && !value) return ctx.fail(res, "Name cannot be empty.");
          user[field] = value;
        }
      }

      if (Object.prototype.hasOwnProperty.call(data, "email")) {
        const email = text(data.email).trim().toLowerCase();
        const existing = ctx.userWithEmail(email, user.role);
        if (!email.includes("@") || (existing && existing.id !== user.id)) {
          return ctx.fail(res, "Email is invalid or already in use.");
        }
        user.email = email;
        if (user.role === "patient") user.username = email;
      }

      if (user.role === "patient" && Object.prototype.hasOwnProperty.call(data, "dob")) {
        const dob = text(data.dob).trim();
        const parsed = ctx.parseDate(dob);
        if (!parsed || parsed > ctx.dateToday()) {
          return ctx.fail(res, "Enter a valid date of birth.");
        }
        user.dob = dob;
      }

      if (user.role === "doctor") {
        for (const field of [
          "specialization",
          "qualifications",
          "department",
          "availability",
          "bio",
        ]) {
          if (Object.prototype.hasOwnProperty.call(data, field)) {
            user[field] = text(data[field]).trim();
          }
        }
        if (text(data.fee).trim() !== "") {
          const fee = Number(data.fee);
          if (!Number.isFinite(fee) || fee < 0) {
            return ctx.fail(res, "Consultation fee must be a non-negative number.");
          }
          user.fee = fee;
        }
      }

      await save();
      return res.json({ message: "Profile updated.", user: ctx.publicUser(user) });
    }),
  );

  router.get(
    "/api/doctors",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const name = text(req.query.name).trim().toLowerCase();
      const specialization = text(req.query.specialization).trim().toLowerCase();
      const doctors = store.data.users
        .filter(
          (user) =>
            user.role === "doctor" &&
            user.active &&
            (!name || text(user.name).toLowerCase().includes(name)) &&
            (!specialization ||
              text(user.specialization).toLowerCase().includes(specialization)),
        )
        .sort((a, b) => text(a.name).toLowerCase().localeCompare(text(b.name).toLowerCase()));

      return res.json({
        doctors: doctors.slice(0, 200).map((doctor) => ({
          ...ctx.publicUser(doctor),
          average_rating: ctx.doctorRating(doctor.id),
        })),
      });
    }),
  );

  router.get(
    "/api/doctors/:doctor_id",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const doctorId = integer(req.params.doctor_id);
      const doctor = doctorId == null ? null : store.get("users", doctorId);
      if (!doctor || doctor.role !== "doctor" || !doctor.active) {
        return ctx.fail(res, "Doctor not found.", 404);
      }
      return res.json({
        doctor: {
          ...ctx.publicUser(doctor),
          average_rating: ctx.doctorRating(doctorId),
        },
      });
    }),
  );

  router.get(
    "/api/slots",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const doctorId = integer(req.query.doctor_id);
      if (doctorId == null) return ctx.fail(res, "Invalid doctor ID.");

      const requestedDate = ctx.parseDate(req.query.date);
      const doctor = store.get("users", doctorId);
      if (!doctor || doctor.role !== "doctor" || !doctor.active) {
        return ctx.fail(res, "Doctor not found.", 404);
      }
      if (!requestedDate) return ctx.fail(res, "Enter a valid date.");
      return res.json({ slots: ctx.getAvailableSlots(doctorId, requestedDate) });
    }),
  );

  router.get(
    "/api/doctor/schedules",
    ctx.requireRoles("doctor", "admin"),
    wrap(async (req, res) => {
      const user = req.user;
      const requestedDoctorId = integer(req.query.doctor_id);
      const doctorId = requestedDoctorId || user.id;
      if (user.role === "doctor" && doctorId !== user.id) {
        return ctx.fail(res, "You cannot view another doctor's schedule.", 403);
      }
      const schedules = store.data.schedules
        .filter((schedule) => schedule.doctor_id === doctorId)
        .sort(
          (a, b) =>
            a.weekday - b.weekday || text(a.start_time).localeCompare(text(b.start_time)),
        );
      return res.json({ schedules });
    }),
  );

  router.post(
    "/api/doctor/schedules",
    ctx.requireRoles("doctor", "admin"),
    wrap(async (req, res) => {
      const user = req.user;
      const data = bodyOf(req);
      const doctorId =
        user.role === "doctor" ? user.id : integer(data.doctor_id);
      const weekday = integer(data.weekday);
      const slotMinutes = Object.prototype.hasOwnProperty.call(data, "slot_minutes")
        ? integer(data.slot_minutes)
        : 30;
      if (doctorId == null || weekday == null || slotMinutes == null) {
        return ctx.fail(res, "Invalid schedule values.");
      }

      const doctor = store.get("users", doctorId);
      const startTime = text(data.start_time);
      const endTime = text(data.end_time);
      if (!doctor || doctor.role !== "doctor") return ctx.fail(res, "Doctor not found.");
      if (
        weekday < 0 ||
        weekday > 6 ||
        !ctx.validTime(startTime) ||
        !ctx.validTime(endTime)
      ) {
        return ctx.fail(res, "Enter a valid weekday and time.");
      }
      if (startTime >= endTime || slotMinutes < 10 || slotMinutes > 180) {
        return ctx.fail(res, "Invalid schedule time range or slot length.");
      }

      const schedule = await add("schedules", {
        doctor_id: doctorId,
        weekday,
        start_time: startTime,
        end_time: endTime,
        slot_minutes: slotMinutes,
        active: true,
      });
      await activity(req, "Doctor schedule created");
      await save();
      return res.status(201).json({ message: "Schedule created.", id: schedule.id });
    }),
  );

  router.delete(
    "/api/doctor/schedules/:schedule_id",
    ctx.requireRoles("doctor", "admin"),
    wrap(async (req, res) => {
      const user = req.user;
      const scheduleId = integer(req.params.schedule_id);
      const schedule =
        scheduleId == null ? null : recordOrFail("schedules", scheduleId, res);
      if (!schedule) return;
      if (user.role === "doctor" && schedule.doctor_id !== user.id) {
        return ctx.fail(res, "You cannot edit another doctor's schedule.", 403);
      }
      schedule.active = false;
      await save();
      return res.json({ message: "Schedule deactivated." });
    }),
  );

  router.get(
    "/api/appointments",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      let items = store.data.appointments;
      if (user.role === "patient") {
        items = items.filter((appointment) => appointment.patient_id === user.id);
      } else if (user.role === "doctor") {
        items = items.filter((appointment) => appointment.doctor_id === user.id);
      }
      items = items
        .slice()
        .sort(
          (a, b) =>
            text(b.appointment_date).localeCompare(text(a.appointment_date)) ||
            text(b.appointment_time).localeCompare(text(a.appointment_time)),
        )
        .slice(0, 500);
      return res.json({ appointments: items.map((appointment) => ctx.appointmentDict(appointment)) });
    }),
  );

  router.post(
    "/api/appointments",
    ctx.requireRoles("patient"),
    wrap(async (req, res) => {
      const user = req.user;
      const data = bodyOf(req);
      const doctorId = integer(data.doctor_id);
      if (doctorId == null) return ctx.fail(res, "Select a valid doctor.");

      const doctor = store.get("users", doctorId);
      const requestedDate = ctx.parseDate(data.date);
      const requestedTime = text(data.time);
      const reason = text(data.reason).trim();
      if (!doctor || doctor.role !== "doctor" || !doctor.active) {
        return ctx.fail(res, "Doctor not found.", 404);
      }
      if (!requestedDate || requestedDate < ctx.dateToday()) {
        return ctx.fail(res, "Choose a valid future date.");
      }
      if (!ctx.validTime(requestedTime)) {
        return ctx.fail(res, "Choose a valid appointment time.");
      }
      if (reason.length > 1000) return ctx.fail(res, "Reason is too long.");

      const slots = new Set(
        ctx.getAvailableSlots(doctorId, requestedDate).map((slot) => slot.time),
      );
      if (!slots.has(requestedTime)) {
        return ctx.fail(res, "This appointment slot is already booked. Please choose another slot.", 409);
      }

      if (
        store.data.appointments.some(
          (appointment) =>
            appointment.patient_id === user.id &&
            appointment.appointment_date === requestedDate &&
            appointment.appointment_time === requestedTime &&
            ACTIVE_STATUSES.has(appointment.status),
        )
      ) {
        return ctx.fail(res, "You already have another appointment at that time.", 409);
      }

      const appointment = await add("appointments", {
        patient_id: user.id,
        doctor_id: doctor.id,
        appointment_date: requestedDate,
        appointment_time: requestedTime,
        reason,
        status: "confirmed",
        fee: doctor.fee || 0,
        created_at: ctx.nowIso(),
      });
      await notify(
        doctor.id,
        "New appointment booked",
        `${user.name} booked ${requestedDate} at ${requestedTime}.`,
      );
      await notify(
        user.id,
        "Appointment confirmed",
        `Your appointment with Dr. ${doctor.name} on ${requestedDate} at ${requestedTime} is confirmed.`,
      );
      await activity(req, "Appointment booked");
      await save();

      await sendEmail(
        doctor.email,
        "New MedCare appointment",
        `${user.name} booked an appointment on ${requestedDate} at ${requestedTime}.`,
      );
      await sendEmail(
        user.email,
        "MedCare appointment confirmed",
        `Your appointment with Dr. ${doctor.name} on ${requestedDate} at ${requestedTime} is confirmed.`,
      );
      const adminEmail = process.env.ADMIN_EMAIL || process.env.SUPPORT_EMAIL;
      await sendEmail(
        adminEmail,
        "New MedCare appointment booked",
        `A new appointment has been booked.\n\nPatient: ${user.name} <${user.email}>\nDoctor: Dr. ${doctor.name} <${doctor.email}>\nDate: ${requestedDate}\nTime: ${requestedTime}\nReason: ${reason || "Not provided"}\nAppointment ID: ${appointment.id}`,
      );

      return res.status(201).json({
        message: "Appointment booked and confirmed.",
        appointment: ctx.appointmentDict(appointment),
      });
    }),
  );

  router.patch(
    "/api/appointments/:appointment_id",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      const appointmentId = integer(req.params.appointment_id);
      const appointment =
        appointmentId == null ? null : recordOrFail("appointments", appointmentId, res);
      if (!appointment) return;
      const newStatus = text(bodyOf(req).status).toLowerCase();
      if (!APPOINTMENT_STATUSES.has(newStatus)) {
        return ctx.fail(res, "Invalid appointment status.");
      }

      if (user.role === "patient") {
        if (appointment.patient_id !== user.id) {
          return ctx.fail(res, "Appointment not found.", 404);
        }
        if (newStatus !== "cancelled") {
          return ctx.fail(res, "Patients can only cancel appointments here.");
        }
        if (!ACTIVE_STATUSES.has(appointment.status)) {
          return ctx.fail(res, "This appointment cannot be cancelled.");
        }
      } else if (user.role === "doctor") {
        if (appointment.doctor_id !== user.id) {
          return ctx.fail(res, "Appointment not found.", 404);
        }
        const allowed = {
          pending: new Set(["confirmed", "rejected"]),
          confirmed: new Set(["completed", "cancelled"]),
          accepted: new Set(["completed", "cancelled"]),
        };
        if (!allowed[appointment.status] || !allowed[appointment.status].has(newStatus)) {
          return ctx.fail(res, "This status change is not allowed.");
        }
      } else if (user.role !== "admin") {
        return ctx.fail(res, "Not authorized.", 403);
      }

      appointment.status = newStatus;
      const doctorName = ctx.nameOf(appointment.doctor_id);
      await notify(
        appointment.patient_id,
        "Appointment status updated",
        `Your appointment with Dr. ${doctorName} is now ${newStatus}.`,
      );
      if (user.role !== "patient") {
        await notify(
          appointment.doctor_id,
          "Appointment updated",
          `Appointment #${appointment.id} is now ${newStatus}.`,
        );
      }
      await activity(req, `Appointment status changed to ${newStatus}`);
      await save();

      const patient = store.get("users", appointment.patient_id);
      await sendEmail(
        patient.email,
        "MedCare appointment update",
        `Your appointment with Dr. ${doctorName} on ${appointment.appointment_date} at ${appointment.appointment_time} is now ${newStatus}.`,
      );
      return res.json({
        message: "Appointment updated.",
        appointment: ctx.appointmentDict(appointment),
      });
    }),
  );

  router.post(
    "/api/appointments/:appointment_id/reschedule",
    ctx.requireRoles("patient"),
    wrap(async (req, res) => {
      const user = req.user;
      const appointmentId = integer(req.params.appointment_id);
      const appointment =
        appointmentId == null ? null : recordOrFail("appointments", appointmentId, res);
      if (!appointment) return;
      if (appointment.patient_id !== user.id) {
        return ctx.fail(res, "Appointment not found.", 404);
      }
      if (!ACTIVE_STATUSES.has(appointment.status)) {
        return ctx.fail(res, "This appointment cannot be rescheduled.");
      }

      const data = bodyOf(req);
      const newDate = ctx.parseDate(data.date);
      const newTime = text(data.time);
      if (!newDate || newDate < ctx.dateToday() || !ctx.validTime(newTime)) {
        return ctx.fail(res, "Choose a valid future date and time.");
      }
      if (newDate === appointment.appointment_date && newTime === appointment.appointment_time) {
        return res.json({ message: "Appointment date and time are unchanged." });
      }

      const slots = new Set(
        ctx.getAvailableSlots(appointment.doctor_id, newDate).map((slot) => slot.time),
      );
      if (!slots.has(newTime)) return ctx.fail(res, "That time slot is unavailable.", 409);

      appointment.appointment_date = newDate;
      appointment.appointment_time = newTime;
      appointment.status = "confirmed";
      await notify(
        appointment.doctor_id,
        "Appointment rescheduled",
        `${user.name} moved an appointment to ${newDate} at ${newTime}.`,
      );
      await notify(
        user.id,
        "Appointment rescheduled",
        `Your appointment is now confirmed for ${newDate} at ${newTime}.`,
      );
      await activity(req, "Appointment rescheduled");
      await save();
      return res.json({ message: "Appointment rescheduled and confirmed." });
    }),
  );

  router.get(
    "/api/notifications",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const items = store.data.notifications
        .filter((notification) => notification.user_id === req.user.id)
        .slice()
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))
        .slice(0, 200);
      return res.json({
        notifications: items.map((notification) => ({
          id: notification.id,
          title: notification.title,
          message: notification.message,
          read: notification.read,
          created_at: notification.created_at,
        })),
      });
    }),
  );

  router.post(
    "/api/notifications/:notification_id/read",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const notificationId = integer(req.params.notification_id);
      const notification =
        notificationId == null ? null : recordOrFail("notifications", notificationId, res);
      if (!notification) return;
      if (notification.user_id !== req.user.id) {
        return ctx.fail(res, "Notification not found.", 404);
      }
      notification.read = true;
      await save();
      return res.json({ message: "Notification marked as read." });
    }),
  );

  router.get(
    "/api/prescriptions",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      let items = store.data.prescriptions;
      if (user.role === "patient") {
        items = items.filter((prescription) => prescription.patient_id === user.id);
      } else if (user.role === "doctor") {
        items = items.filter((prescription) => prescription.doctor_id === user.id);
      }
      items = items
        .slice()
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))
        .slice(0, 500);
      return res.json({ prescriptions: items.map((item) => ctx.prescriptionDict(item)) });
    }),
  );

  router.post(
    "/api/prescriptions",
    ctx.requireRoles("doctor"),
    wrap(async (req, res) => {
      const user = req.user;
      const data = bodyOf(req);
      const appointmentId = integer(data.appointment_id);
      if (appointmentId == null) return ctx.fail(res, "Select a patient.");

      const appointment = store.get("appointments", appointmentId);
      if (!appointment || appointment.doctor_id !== user.id) {
        return ctx.fail(res, "Appointment not found.", 404);
      }
      if (!new Set(["confirmed", "accepted", "completed"]).has(appointment.status)) {
        return ctx.fail(
          res,
          "Prescriptions can only be written for confirmed or completed appointments.",
        );
      }

      const diagnosis = text(data.diagnosis).trim();
      const medicines = text(data.medicines).trim();
      const instructions = text(data.instructions).trim();
      const nextVisit = text(data.next_visit).trim();
      if (!diagnosis || !medicines) {
        return ctx.fail(res, "Diagnosis and medicines are required.");
      }
      if (Math.max(diagnosis.length, medicines.length, instructions.length) > 3000) {
        return ctx.fail(res, "Text is too long.");
      }
      if (nextVisit) {
        const parsed = ctx.parseDate(nextVisit);
        if (!parsed || parsed < ctx.dateToday()) {
          return ctx.fail(res, "Next visit must be a valid future date.");
        }
      }

      const prescription = await add("prescriptions", {
        appointment_id: appointment.id,
        patient_id: appointment.patient_id,
        doctor_id: user.id,
        diagnosis,
        medicines,
        instructions,
        next_visit: nextVisit,
        created_at: ctx.nowIso(),
      });
      let message = `Dr. ${user.name} added a prescription.`;
      if (nextVisit) message += ` Next visit advised on ${nextVisit}.`;
      await notify(appointment.patient_id, "New prescription", message);
      await activity(req, "Prescription created");
      await save();
      return res.status(201).json({
        message: "Prescription saved.",
        prescription: ctx.prescriptionDict(prescription),
      });
    }),
  );

  router.get(
    "/api/documents",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      let items = store.data.documents;
      if (user.role === "patient") {
        items = items.filter((document) => document.patient_id === user.id);
      } else if (user.role === "doctor") {
        items = items.filter((document) =>
          ctx.hasRelationship(user.id, document.patient_id),
        );
      }
      items = items
        .slice()
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))
        .slice(0, 500);
      return res.json({ documents: items.map((document) => ctx.documentDict(document)) });
    }),
  );

  router.post(
    "/api/documents",
    ctx.requireRoles("doctor", "patient"),
    ctx.upload.single("file"),
    wrap(async (req, res) => {
      const user = req.user;
      const title = text(bodyOf(req).title).trim();
      const uploaded = req.file;
      let patient;
      if (user.role === "patient") {
        patient = user;
      } else {
        const patientId = integer(bodyOf(req).patient_id);
        patient = patientId == null ? null : store.get("users", patientId);
        if (!patient || patient.role !== "patient" || !patient.active) {
          return ctx.fail(res, "Select a valid patient.");
        }
      }

      if (!title || title.length > 200) return ctx.fail(res, "Enter a document title.");
      if (!uploaded || !uploaded.originalname) return ctx.fail(res, "Choose a file.");

      const originalName = ctx.secureFilename(uploaded.originalname);
      const extension = originalName.includes(".")
        ? originalName.split(".").pop().toLowerCase()
        : "";
      if (!ALLOWED_EXTENSIONS.has(extension)) {
        return ctx.fail(res, "Unsupported file type. Use PDF, PNG, JPG, DOC or DOCX.");
      }
      if (
        user.role === "doctor" &&
        !ctx.hasRelationship(user.id, patient.id)
      ) {
        return ctx.fail(res, "You can only upload documents for your patients.", 403);
      }

      const storedName = `${ctx.tokenHex(20)}.${extension}`;
      await ctx.putUpload(uploaded, storedName);
      const item = await add("documents", {
        patient_id: patient.id,
        uploaded_by_id: user.id,
        title,
        stored_name: storedName,
        original_name: originalName,
        created_at: ctx.nowIso(),
      });

      if (user.role === "patient") {
        const doctorIds = new Set(
          store.data.appointments
            .filter((appointment) => appointment.patient_id === patient.id)
            .map((appointment) => appointment.doctor_id),
        );
        for (const doctorId of doctorIds) {
          await notify(
            doctorId,
            "New patient document",
            `${patient.name} uploaded '${title}'.`,
          );
        }
      } else {
        await notify(
          patient.id,
          "New medical document",
          `A document titled '${title}' is available.`,
        );
      }

      await activity(req, "Medical document uploaded");
      await save();
      return res.status(201).json({
        message: "Document uploaded successfully.",
        document: ctx.documentDict(item),
      });
    }),
  );

  router.get(
    "/api/documents/:document_id/download",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const documentId = integer(req.params.document_id);
      const item = documentId == null ? null : recordOrFail("documents", documentId, res);
      if (!item) return;

      let permitted;
      if (req.user.role === "admin") permitted = true;
      else if (req.user.role === "doctor") {
        permitted = ctx.hasRelationship(req.user.id, item.patient_id);
      } else {
        permitted = item.patient_id === req.user.id;
      }
      if (!permitted) {
        return ctx.fail(res, "You are not allowed to access this document.", 403);
      }
      return ctx.sendUpload(res, item.stored_name, item.original_name);
    }),
  );

  router.get(
    "/api/reviews",
    ctx.requireAuth,
    wrap(async (req, res) => {
      const user = req.user;
      let items = store.data.reviews;
      if (user.role === "doctor") {
        items = items.filter((review) => review.doctor_id === user.id);
      } else if (user.role === "patient") {
        items = items.filter((review) => review.patient_id === user.id);
      }
      items = items
        .slice()
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))
        .slice(0, 500);
      return res.json({ reviews: items.map((review) => ctx.reviewDict(review)) });
    }),
  );

  router.post(
    "/api/reviews",
    ctx.requireRoles("patient"),
    wrap(async (req, res) => {
      const user = req.user;
      const data = bodyOf(req);
      const appointmentId = integer(data.appointment_id);
      const rating = integer(data.rating);
      if (appointmentId == null || rating == null) {
        return ctx.fail(res, "Select an appointment and rating.");
      }

      const comment = text(data.comment).trim();
      const appointment = store.get("appointments", appointmentId);
      if (!appointment || appointment.patient_id !== user.id) {
        return ctx.fail(res, "Appointment not found.", 404);
      }
      if (appointment.status !== "completed") {
        return ctx.fail(res, "You can review only completed appointments.");
      }
      if (rating < 1 || rating > 5) {
        return ctx.fail(res, "Rating must be between 1 and 5.");
      }
      if (comment.length > 2000) return ctx.fail(res, "Review is too long.");
      if (store.data.reviews.some((review) => review.appointment_id === appointment.id)) {
        return ctx.fail(
          res,
          "A review has already been submitted for this appointment.",
          409,
        );
      }

      const item = await add("reviews", {
        appointment_id: appointment.id,
        patient_id: user.id,
        doctor_id: appointment.doctor_id,
        rating,
        comment,
        created_at: ctx.nowIso(),
      });
      await notify(
        appointment.doctor_id,
        "New patient review",
        `${user.name} submitted a ${rating}-star review.`,
      );
      await save();
      return res.status(201).json({
        message: "Review submitted.",
        review: ctx.reviewDict(item),
      });
    }),
  );
}
