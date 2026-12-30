const ACTIVE_STATUSES = new Set(["pending", "confirmed", "accepted"]);
const BILLABLE_STATUSES = new Set(["confirmed", "accepted", "completed"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function registerAdminRoutes(router, ctx) {
  const { store } = ctx;

  const byDateAndTimeDesc = (a, b) =>
    `${b.appointment_date} ${b.appointment_time}`.localeCompare(
      `${a.appointment_date} ${a.appointment_time}`,
    );
  const asText = (value) => (value === undefined ? "" : String(value));
  const asNumber = (value) => {
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
      throw new TypeError("Invalid number");
    }
    const number = Number(value);
    if (Number.isNaN(number)) throw new TypeError("Invalid number");
    return number;
  };
  const dateLabel = (value) => {
    const [, month, day] = String(value).split("-").map(Number);
    return `${String(day).padStart(2, "0")} ${MONTHS[month - 1]}`;
  };
  const saleOf = (appointments) =>
    appointments.reduce((total, appointment) => total + (appointment.fee || 0), 0);
  const publicUser = (user) => ctx.publicUser(user);
  const findOrFail = (collection, id, res, message = "Not found.") => {
    const item = store.get(collection, id);
    if (!item) {
      ctx.fail(res, message, 404);
      return null;
    }
    return item;
  };
  const documentDict = (document) => {
    const uploader = store.get("users", document.uploaded_by_id);
    return {
      id: document.id,
      patient_id: document.patient_id,
      patient_name: ctx.nameOf(document.patient_id),
      uploaded_by: ctx.nameOf(document.uploaded_by_id),
      uploaded_by_role: uploader ? uploader.role : "",
      title: document.title,
      created_at: document.created_at,
      original_name: document.original_name,
    };
  };

  router.get(
    "/api/dashboard",
    ctx.requireAuth,
    ctx.asyncHandler(async (req, res) => {
      const user = req.user;
      const today = ctx.dateToday();
      const start30 = ctx.lastNDays(30)[0];
      const appointments = store.data.appointments;
      const newest = (items) =>
        [...items].sort(byDateAndTimeDesc).slice(0, 5);

      if (user.role === "patient") {
        const mine = appointments.filter((item) => item.patient_id === user.id);
        const upcoming = mine
          .filter(
            (item) =>
              ACTIVE_STATUSES.has(item.status) && item.appointment_date >= today,
          )
          .sort((a, b) =>
            `${a.appointment_date} ${a.appointment_time}`.localeCompare(
              `${b.appointment_date} ${b.appointment_time}`,
            ),
          );
        const prescriptions = store.data.prescriptions.filter(
          (item) => item.patient_id === user.id,
        );
        const followUps = prescriptions
          .filter((item) => item.next_visit && item.next_visit >= today)
          .sort((a, b) => a.next_visit.localeCompare(b.next_visit));
        const stats = {
          total_bookings: mine.length,
          upcoming_visits: upcoming.length,
          completed_visits: mine.filter((item) => item.status === "completed").length,
          cancelled_bookings: mine.filter((item) => item.status === "cancelled").length,
          prescriptions: prescriptions.length,
        };
        const nextAppointment = upcoming.length
          ? `${upcoming[0].appointment_date} at ${upcoming[0].appointment_time} with Dr. ${ctx.nameOf(upcoming[0].doctor_id)}`
          : "No upcoming appointment";
        const advisedNextVisit = followUps.length
          ? `${followUps[0].next_visit} (Dr. ${ctx.nameOf(followUps[0].doctor_id)})`
          : "None advised";

        return res.json({
          stats,
          overview: {
            next_appointment: nextAppointment,
            doctor_advised_next_visit: advisedNextVisit,
          },
          appointments: newest(mine).map(ctx.appointmentDict),
        });
      }

      if (user.role === "doctor") {
        const mine = appointments.filter((item) => item.doctor_id === user.id);
        const billable = mine.filter((item) => BILLABLE_STATUSES.has(item.status));
        const todayList = billable.filter((item) => item.appointment_date === today);
        const recent30 = billable.filter(
          (item) => start30 <= item.appointment_date && item.appointment_date <= today,
        );
        return res.json({
          stats: {
            total_patients_today: new Set(todayList.map((item) => item.patient_id)).size,
            total_fees_today: saleOf(todayList),
            total_bookings: mine.length,
            patients_last_30_days: new Set(recent30.map((item) => item.patient_id)).size,
            fees_last_30_days: saleOf(recent30),
          },
          overview: {},
          appointments: [],
        });
      }

      const billable = appointments.filter((item) => BILLABLE_STATUSES.has(item.status));
      const completedByDay = new Map();
      for (const appointment of appointments) {
        if (appointment.status === "completed") {
          completedByDay.set(
            appointment.appointment_date,
            (completedByDay.get(appointment.appointment_date) || 0) + 1,
          );
        }
      }
      const chartDays = ctx.lastNDays(14);
      const stats = {
        total_patients: store.data.users.filter(
          (item) => item.role === "patient" && item.active,
        ).length,
        total_doctors: store.data.users.filter(
          (item) => item.role === "doctor" && item.active,
        ).length,
        total_appointments: appointments.length,
        patients_done_today: completedByDay.get(today) || 0,
        patients_done_total: [...completedByDay.values()].reduce(
          (total, count) => total + count,
          0,
        ),
        total_departments: store.data.departments.length,
        total_sale_today: saleOf(
          billable.filter((item) => item.appointment_date === today),
        ),
        sale_last_30_days: saleOf(
          billable.filter(
            (item) => start30 <= item.appointment_date && item.appointment_date <= today,
          ),
        ),
      };
      return res.json({
        stats,
        overview: { system_status: "Operational" },
        appointments: newest(appointments).map(ctx.appointmentDict),
        chart: {
          labels: chartDays.map(dateLabel),
          values: chartDays.map((day) => completedByDay.get(day) || 0),
        },
      });
    }),
  );

  router.get(
    "/api/doctor/patients",
    ctx.requireRoles("doctor"),
    ctx.asyncHandler(async (req, res) => {
      const mine = store.data.appointments.filter(
        (item) => item.doctor_id === req.user.id,
      );
      const patientIds = [...new Set(mine.map((item) => item.patient_id))].sort(
        (a, b) => a - b,
      );
      const patients = [];
      for (const patientId of patientIds) {
        const patient = store.get("users", patientId);
        if (!patient) continue;
        const visits = mine.filter((item) => item.patient_id === patientId);
        patients.push({
          id: patientId,
          name: patient.name,
          email: patient.email,
          phone: patient.phone,
          age: ctx.ageFromDob(patient.dob),
          total_visits: visits.length,
          completed_visits: visits.filter((item) => item.status === "completed").length,
          last_visit: visits.reduce(
            (latest, item) =>
              item.appointment_date > latest ? item.appointment_date : latest,
            "",
          ),
        });
      }
      patients.sort((a, b) => b.last_visit.localeCompare(a.last_visit));
      return res.json({ patients });
    }),
  );

  router.get(
    "/api/patients/:patient_id/history",
    ctx.requireRoles("doctor", "admin"),
    ctx.asyncHandler(async (req, res) => {
      const patientId = Number(req.params.patient_id);
      const user = req.user;
      const patient = findOrFail("users", patientId, res);
      if (!patient) return;
      if (patient.role !== "patient") return ctx.fail(res, "Patient not found.", 404);
      if (
        user.role === "doctor" &&
        !ctx.hasRelationship(user.id, patientId)
      ) {
        return ctx.fail(res, "You can only view your own patients.", 403);
      }

      const isMine = (item) =>
        user.role === "admin" || item.doctor_id === user.id;
      const appointments = store.data.appointments
        .filter((item) => item.patient_id === patientId && isMine(item))
        .sort(byDateAndTimeDesc);
      const prescriptions = store.data.prescriptions
        .filter((item) => item.patient_id === patientId && isMine(item))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const documents = store.data.documents
        .filter((item) => item.patient_id === patientId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      return res.json({
        patient: {
          id: patient.id,
          name: patient.name,
          email: patient.email,
          phone: patient.phone,
          address: patient.address,
          age: ctx.ageFromDob(patient.dob),
        },
        appointments: appointments.map(ctx.appointmentDict),
        prescriptions: prescriptions.map(ctx.prescriptionDict),
        documents: documents.map(documentDict),
      });
    }),
  );

  router.get(
    "/api/patients",
    ctx.requireRoles("doctor", "admin"),
    ctx.asyncHandler(async (req, res) => {
      let patients;
      if (req.user.role === "doctor") {
        const ids = new Set(
          store.data.appointments
            .filter((item) => item.doctor_id === req.user.id)
            .map((item) => item.patient_id),
        );
        patients = store.data.users.filter(
          (item) => ids.has(item.id) && item.role === "patient",
        );
      } else {
        patients = store.data.users.filter(
          (item) => item.role === "patient" && item.active,
        );
      }
      patients.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      return res.json({
        patients: patients.map((patient) => ({
          id: patient.id,
          name: patient.name,
          email: patient.email,
        })),
      });
    }),
  );

  router.get(
    "/api/admin/doctors",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const doctors = store.data.users
        .filter((item) => item.role === "doctor")
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      const result = doctors.map((doctor) => {
        const item = publicUser(doctor);
        const mine = store.data.appointments.filter(
          (appointment) => appointment.doctor_id === doctor.id,
        );
        item.total_bookings = mine.length;
        item.patients_done = mine.filter(
          (appointment) => appointment.status === "completed",
        ).length;
        item.license_no = doctor.license_no || "";
        return item;
      });
      return res.json({ doctors: result });
    }),
  );

  router.post(
    "/api/admin/doctors",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const data = req.body || {};
      const name = asText(data.name).trim();
      const email = asText(data.email).trim().toLowerCase();
      if (!name || !email.includes("@")) {
        return ctx.fail(res, "Doctor name and valid email are required.");
      }
      if (ctx.userWithEmail(email, "doctor")) {
        return ctx.fail(res, "A doctor with this email already exists.", 409);
      }
      let fee;
      try {
        fee = Math.max(0, asNumber(data.fee === undefined ? 0 : data.fee));
      } catch {
        return ctx.fail(res, "Invalid consultation fee.");
      }

      const created = await ctx.createDoctor({
        name,
        email,
        specialization: asText(data.specialization).trim(),
        qualifications: asText(data.qualifications).trim(),
        department: asText(data.department).trim(),
        availability: asText(data.availability).trim(),
        fee,
      });
      const doctor = Array.isArray(created) ? created[0] : created.doctor;
      const password = Array.isArray(created) ? created[1] : created.password;
      await ctx.notify(
        doctor.id,
        "Your MedCare account",
        "Your doctor account has been created by the administrator.",
      );
      await ctx.recordActivity(req, "Admin created doctor");
      await store.save();
      return res.status(201).json({
        message: "Doctor account created.",
        doctor: publicUser(doctor),
        credentials: {
          name,
          username: doctor.username,
          password,
          email_sent: false,
        },
      });
    }),
  );

  router.put(
    "/api/admin/doctors/:doctor_id",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const doctor = findOrFail("users", Number(req.params.doctor_id), res);
      if (!doctor) return;
      if (doctor.role !== "doctor") return ctx.fail(res, "Doctor not found.", 404);

      const data = req.body || {};
      for (const field of [
        "name",
        "specialization",
        "qualifications",
        "department",
        "availability",
        "bio",
      ]) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
          doctor[field] = asText(data[field]).trim();
        }
      }
      if (Object.prototype.hasOwnProperty.call(data, "email")) {
        const email = asText(data.email).trim().toLowerCase();
        const other = ctx.userWithEmail(email, "doctor");
        if (!email.includes("@") || (other && other.id !== doctor.id)) {
          return ctx.fail(res, "Email is invalid or already in use.");
        }
        doctor.email = email;
      }
      if (Object.prototype.hasOwnProperty.call(data, "fee")) {
        let fee;
        try {
          fee = asNumber(data.fee);
        } catch {
          return ctx.fail(res, "Invalid consultation fee.");
        }
        if (fee < 0) {
          return ctx.fail(res, "Invalid consultation fee.");
        }
        doctor.fee = fee;
      }

      await store.save();
      return res.json({ message: "Doctor updated.", doctor: publicUser(doctor) });
    }),
  );

  router.post(
    "/api/admin/doctors/:doctor_id/reset-password",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const doctor = findOrFail("users", Number(req.params.doctor_id), res);
      if (!doctor) return;
      if (doctor.role !== "doctor") return ctx.fail(res, "Doctor not found.", 404);
      const password = ctx.tokenUrlSafe(9);
      doctor.password_hash = await ctx.generatePasswordHash(password);
      await ctx.recordActivity(req, "Admin reset doctor password");
      await store.save();
      const emailSent = await ctx.sendEmail(
        doctor.email,
        "Your MedCare password was reset",
        `Username: ${doctor.username}\nNew password: ${password}`,
      );
      return res.json({
        message: "Password reset.",
        credentials: {
          name: doctor.name,
          username: doctor.username,
          password,
          email_sent: emailSent,
        },
      });
    }),
  );

  router.delete(
    "/api/admin/doctors/:doctor_id",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const doctor = findOrFail("users", Number(req.params.doctor_id), res);
      if (!doctor) return;
      if (doctor.role !== "doctor") return ctx.fail(res, "Doctor not found.", 404);
      doctor.active = false;
      await ctx.recordActivity(req, "Admin deactivated doctor");
      await store.save();
      return res.json({ message: "Doctor deactivated." });
    }),
  );

  router.get(
    "/api/admin/patients",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const patients = store.data.users
        .filter((item) => item.role === "patient")
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      const byPatient = new Map();
      for (const appointment of store.data.appointments) {
        if (!byPatient.has(appointment.patient_id)) {
          byPatient.set(appointment.patient_id, []);
        }
        byPatient.get(appointment.patient_id).push(appointment);
      }
      const result = patients.map((patient) => {
        const mine = byPatient.get(patient.id) || [];
        const treated = new Map();
        for (const appointment of mine) {
          if (["cancelled", "rejected"].includes(appointment.status)) continue;
          let entry = treated.get(appointment.doctor_id);
          if (!entry) {
            const doctor = store.get("users", appointment.doctor_id);
            entry = {
              id: appointment.doctor_id,
              name: doctor ? doctor.name : "Unknown",
              specialization: doctor ? doctor.specialization : "",
              visits: 0,
              completed: 0,
            };
            treated.set(appointment.doctor_id, entry);
          }
          entry.visits += 1;
          if (appointment.status === "completed") entry.completed += 1;
        }
        return {
          id: patient.id,
          name: patient.name,
          email: patient.email,
          phone: patient.phone,
          active: patient.active,
          total_visits: mine.length,
          completed_visits: mine.filter(
            (appointment) => appointment.status === "completed",
          ).length,
          doctors: [...treated.values()].sort((a, b) => b.visits - a.visits),
        };
      });
      return res.json({ patients: result });
    }),
  );

  router.delete(
    "/api/admin/patients/:patient_id",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const patient = findOrFail("users", Number(req.params.patient_id), res);
      if (!patient) return;
      if (patient.role !== "patient") return ctx.fail(res, "Patient not found.", 404);
      patient.active = false;
      await ctx.recordActivity(req, "Admin deactivated patient");
      await store.save();
      return res.json({ message: "Patient deactivated." });
    }),
  );

  router.get(
    "/api/departments",
    ctx.asyncHandler(async (req, res) => {
      const departments = [...store.data.departments].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return res.json({ departments });
    }),
  );

  router.post(
    "/api/admin/departments",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const data = req.body || {};
      const name = asText(data.name).trim();
      const description = asText(data.description).trim();
      if (!name || name.length > 120) {
        return ctx.fail(res, "Enter a valid department name.");
      }
      if (
        store.data.departments.some(
          (department) => department.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        return ctx.fail(res, "Department already exists.", 409);
      }
      const department = await store.add("departments", { name, description });
      await ctx.recordActivity(req, "Admin created department");
      await store.save();
      return res.status(201).json({ message: "Department added.", id: department.id });
    }),
  );

  router.delete(
    "/api/admin/departments/:department_id",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const department = findOrFail(
        "departments",
        Number(req.params.department_id),
        res,
      );
      if (!department) return;
      const index = store.data.departments.indexOf(department);
      if (index !== -1) store.data.departments.splice(index, 1);
      await ctx.recordActivity(req, "Admin deleted department");
      await store.save();
      return res.json({ message: "Department deleted." });
    }),
  );

  router.get(
    "/api/admin/reports",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const appointments = store.data.appointments;
      const billable = appointments.filter((item) =>
        BILLABLE_STATUSES.has(item.status),
      );
      const bookings = new Map();
      const completed = new Map();
      const sales = new Map();
      for (const appointment of appointments) {
        bookings.set(
          appointment.appointment_date,
          (bookings.get(appointment.appointment_date) || 0) + 1,
        );
        if (appointment.status === "completed") {
          completed.set(
            appointment.appointment_date,
            (completed.get(appointment.appointment_date) || 0) + 1,
          );
        }
      }
      for (const appointment of billable) {
        sales.set(
          appointment.appointment_date,
          (sales.get(appointment.appointment_date) || 0) + (appointment.fee || 0),
        );
      }

      const chartDays = ctx.lastNDays(30);
      const labels = chartDays.map(dateLabel);
      const bookingValues = chartDays.map((day) => bookings.get(day) || 0);
      const completedValues = chartDays.map((day) => completed.get(day) || 0);
      const saleValues = chartDays.map((day) => sales.get(day) || 0);
      const daily = chartDays.map((day, index) => ({
        date: day,
        bookings: bookingValues[index],
        completed: completedValues[index],
        sale: saleValues[index],
      }));
      const doctors = store.data.users
        .filter((user) => user.role === "doctor")
        .map((doctor) => {
          const mine = appointments.filter(
            (appointment) => appointment.doctor_id === doctor.id,
          );
          return {
            name: doctor.name,
            specialization: doctor.specialization,
            total_bookings: mine.length,
            patients_done: mine.filter(
              (appointment) => appointment.status === "completed",
            ).length,
            sale: saleOf(
              mine.filter((appointment) =>
                BILLABLE_STATUSES.has(appointment.status),
              ),
            ),
            active: doctor.active,
          };
        })
        .sort((a, b) => b.sale - a.sale);

      const users = store.data.users;
      const today = ctx.dateToday();
      const summary = {
        total_sale_today: sales.get(today) || 0,
        sale_last_30_days: saleValues.reduce((total, value) => total + value, 0),
        total_sale_all_time: [...sales.values()].reduce((total, value) => total + value, 0),
        total_patients: users.filter((user) => user.role === "patient").length,
        active_patients: users.filter(
          (user) => user.role === "patient" && user.active,
        ).length,
        total_doctors: users.filter((user) => user.role === "doctor").length,
        total_appointments: appointments.length,
        completed_appointments: appointments.filter(
          (appointment) => appointment.status === "completed",
        ).length,
        cancelled_appointments: appointments.filter(
          (appointment) => appointment.status === "cancelled",
        ).length,
        patients_done_today: completed.get(today) || 0,
        total_prescriptions: store.data.prescriptions.length,
      };
      return res.json({
        summary,
        chart: {
          labels,
          bookings: bookingValues,
          completed: completedValues,
          sales: saleValues,
        },
        daily: daily.reverse(),
        doctors,
      });
    }),
  );

  router.get(
    "/api/admin/performance",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const today = ctx.dateToday();
      const days = ctx.lastNDays(30);
      const weekStart = days[23];
      const monthStart = days[0];
      const completed = store.data.appointments.filter(
        (appointment) => appointment.status === "completed",
      );
      const byDoctor = new Map();
      for (const appointment of completed) {
        if (!byDoctor.has(appointment.doctor_id)) {
          byDoctor.set(appointment.doctor_id, []);
        }
        byDoctor.get(appointment.doctor_id).push(appointment);
      }
      const window = (items, start) => {
        const chosen = items.filter(
          (appointment) =>
            start <= appointment.appointment_date &&
            appointment.appointment_date <= today,
        );
        return { patients: chosen.length, income: saleOf(chosen) };
      };
      const doctors = store.data.users
        .filter((user) => user.role === "doctor")
        .map((doctor) => {
          const mine = byDoctor.get(doctor.id) || [];
          const perDay = new Map();
          const incomeByPatient = new Map();
          for (const appointment of mine) {
            let day = perDay.get(appointment.appointment_date);
            if (!day) {
              day = { patients: 0, income: 0 };
              perDay.set(appointment.appointment_date, day);
            }
            day.patients += 1;
            day.income += appointment.fee || 0;

            let patient = incomeByPatient.get(appointment.patient_id);
            if (!patient) {
              patient = {
                name: ctx.nameOf(appointment.patient_id),
                visits: 0,
                income: 0,
              };
              incomeByPatient.set(appointment.patient_id, patient);
            }
            patient.visits += 1;
            patient.income += appointment.fee || 0;
          }
          return {
            id: doctor.id,
            name: doctor.name,
            specialization: doctor.specialization,
            active: doctor.active,
            today: window(mine, today),
            week: window(mine, weekStart),
            month: window(mine, monthStart),
            total: { patients: mine.length, income: saleOf(mine) },
            unique_patients: new Set(mine.map((item) => item.patient_id)).size,
            daily: days.map((day) => ({
              date: day,
              ...(perDay.get(day) || { patients: 0, income: 0 }),
            })),
            top_patients: [...incomeByPatient.values()]
              .sort((a, b) => b.income - a.income)
              .slice(0, 5),
          };
        })
        .sort(
          (a, b) =>
            b.month.patients - a.month.patients ||
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
        );

      const totals = new Map();
      for (const appointment of completed) {
        let entry = totals.get(appointment.patient_id);
        if (!entry) {
          entry = {
            name: ctx.nameOf(appointment.patient_id),
            age: ctx.ageOf(appointment.patient_id),
            visits: 0,
            income: 0,
            doctor_ids: new Set(),
          };
          totals.set(appointment.patient_id, entry);
        }
        entry.visits += 1;
        entry.income += appointment.fee || 0;
        entry.doctor_ids.add(appointment.doctor_id);
      }
      const topPatients = [...totals.values()]
        .sort((a, b) => b.income - a.income)
        .slice(0, 15)
        .map((entry) => ({
          name: entry.name,
          age: entry.age,
          visits: entry.visits,
          income: entry.income,
          doctors: [...entry.doctor_ids].map(ctx.nameOf).sort(),
        }));
      return res.json({
        summary: {
          patients_today: window(completed, today).patients,
          patients_last_7_days: window(completed, weekStart).patients,
          patients_last_30_days: window(completed, monthStart).patients,
          income_today: window(completed, today).income,
          income_last_7_days: window(completed, weekStart).income,
          income_last_30_days: window(completed, monthStart).income,
        },
        doctors,
        top_patients: topPatients,
      });
    }),
  );

  router.post(
    "/api/support",
    ctx.asyncHandler(async (req, res) => {
      const data = req.body || {};
      const user = req.user;
      let name = asText(data.name).trim();
      let email = asText(data.email).trim().toLowerCase();
      const subject = asText(data.subject).trim();
      const message = asText(data.message).trim();
      if (user) {
        name = user.name;
        email = user.email;
      }
      if (
        !subject ||
        subject.length > 200 ||
        !message ||
        message.length > 3000
      ) {
        return ctx.fail(res, "Enter a valid subject and message.");
      }
      if (!user && (!email.includes("@") || !name)) {
        return ctx.fail(res, "Name and a valid email are required.");
      }

      await store.add("support", {
        user_id: user ? user.id : null,
        name,
        email,
        subject,
        message,
        created_at: ctx.nowIso(),
      });
      await ctx.recordActivity(req, "Support request submitted");
      await store.save();
      const supportEmail = process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL;
      if (supportEmail) {
        await ctx.sendEmail(
          supportEmail,
          `MedCare support: ${subject}`,
          `From: ${name} <${email}>\n\n${message}`,
        );
      }
      await ctx.sendEmail(
        email,
        "MedCare support request received",
        `Hello ${name},\n\nYour support request has been received.\n\nSubject: ${subject}\n\n${message}\n\nThe MedCare team will review it and contact you if follow-up is needed.`,
      );
      return res.status(201).json({
        message: "Your support request has been submitted.",
      });
    }),
  );

  router.get(
    "/api/admin/activity",
    ctx.requireRoles("admin"),
    ctx.asyncHandler(async (req, res) => {
      const activity = [...store.data.activity]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 200);
      return res.json({ activity });
    }),
  );
}
