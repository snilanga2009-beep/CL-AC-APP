import { encryptMfaSecret, hashPassword } from "@/lib/crypto";
import { getPool, query } from "@/lib/db";
import { createServicePlan } from "@/lib/plans";
import {
  addCalendarDays,
  colomboDateTimeToDate,
  toColomboDateString,
} from "@/lib/timezone";

export const DEMO_ADMIN_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
export const DEMO_DISPATCH_TOTP_SECRET = "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU";
export const DEMO_PARTNER_CLEAN_TOTP_SECRET = "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U";
export const DEMO_PARTNER_AC_TOTP_SECRET = "NBSWY3DPEB3W64TMMQ2W23TPOBYXE43U";

export async function seedDemoData() {
  console.log("Seeding Ceylon Spark & Cool demo data (Asia/Colombo)...");

  // Clear existing domain tables cleanly for repeatable seeding
  await query(`
    TRUNCATE TABLE
      live_events,
      audit_logs,
      background_tasks,
      job_ac_units,
      job_assignments,
      jobs,
      service_plans,
      ac_units,
      sites,
      customers,
      otp_challenges,
      mfa_challenges,
      user_sessions,
      users,
      partner_companies
    RESTART IDENTITY CASCADE
  `);

  // 1. Office Staff (Password Login, MFA removed by default; Sri Lankan mobiles registered for Forgot Password SMS OTP)
  const adminRes = await query<{ id: string }>(
    `INSERT INTO users (
       email, password_hash, mfa_secret_encrypted, mfa_enabled,
       phone_e164, full_name, role, avatar_color, skills
     ) VALUES ($1, $2, $3, FALSE, '+94770001122', $4, 'ADMIN', '#4f46e5', $5)
     RETURNING id`,
    [
      "admin@ceylonspark.lk",
      hashPassword("Admin@2026!"),
      encryptMfaSecret(DEMO_ADMIN_TOTP_SECRET),
      "Ruwan Perera",
      ["Operations", "Reporting"],
    ]
  );
  const adminId = adminRes.rows[0].id;

  const dispatchRes = await query<{ id: string }>(
    `INSERT INTO users (
       email, password_hash, mfa_secret_encrypted, mfa_enabled,
       phone_e164, full_name, role, avatar_color, skills
     ) VALUES ($1, $2, $3, FALSE, '+94770003344', $4, 'DISPATCHER', '#0284c7', $5)
     RETURNING id`,
    [
      "dispatch@ceylonspark.lk",
      hashPassword("Dispatch@2026!"),
      encryptMfaSecret(DEMO_DISPATCH_TOTP_SECRET),
      "Dilani Jayawardena",
      ["Dispatch", "Scheduling"],
    ]
  );
  const dispatcherId = dispatchRes.rows[0].id;

  // 2. Field Workers (Pre-registered Sri Lankan Mobile Numbers for SMS OTP + default password Work@2026!)
  const workerPasswordHash = hashPassword("Work@2026!");
  const cleaner1Res = await query<{ id: string }>(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, avatar_color, skills)
     VALUES ('+94771112233', $1, 'Kasun Silva', 'CLEANER', '#10b981', $2) RETURNING id`,
    [workerPasswordHash, ["Commercial Cleaning", "Floor Polishing", "Sanitization"]]
  );
  const cleaner2Res = await query<{ id: string }>(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, avatar_color, skills)
     VALUES ('+94772223344', $1, 'Nimali Fernando', 'CLEANER', '#14b8a6', $2) RETURNING id`,
    [workerPasswordHash, ["Executive Suites", "Glass & Pantry", "Hospitality"]]
  );
  const cleaner3Res = await query<{ id: string }>(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, avatar_color, skills)
     VALUES ('+94773334455', $1, 'Tharindu Bandara', 'CLEANER', '#059669', $2) RETURNING id`,
    [workerPasswordHash, ["Deep Clean", "Carpet Care"]]
  );
  const tech1Res = await query<{ id: string }>(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, avatar_color, skills)
     VALUES ('+94774445566', $1, 'Chaminda Rajapaksha', 'TECHNICIAN', '#f59e0b', $2) RETURNING id`,
    [workerPasswordHash, ["VRV/VRF Systems", "Inverter Diagnostics", "R32/R410A"]]
  );
  const tech2Res = await query<{ id: string }>(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, avatar_color, skills)
     VALUES ('+94775556677', $1, 'Ashan Wickramasinghe', 'TECHNICIAN', '#ef4444', $2) RETURNING id`,
    [workerPasswordHash, ["Chiller & Cassette AC", "PCB Repair", "Preventive Service"]]
  );

  const cleaner1Id = cleaner1Res.rows[0].id;
  const cleaner2Id = cleaner2Res.rows[0].id;
  const cleaner3Id = cleaner3Res.rows[0].id;
  const tech1Id = tech1Res.rows[0].id;
  const tech2Id = tech2Res.rows[0].id;

  // 3. Customers & Multiple Sites
  const cust1 = (
    await query<{ id: string }>(
      `INSERT INTO customers (name, company_code, category, contact_email, contact_phone, billing_address, notes)
       VALUES ('Lanka Horizon Holdings', 'LHH-01', 'CORPORATE', 'facilities@lankahorizon.lk', '+94112345678', 'Level 18, East Tower, WTC, Colombo 01', 'VIP corporate client with 2 Colombo offices')
       RETURNING id`
    )
  ).rows[0].id;

  const cust2 = (
    await query<{ id: string }>(
      `INSERT INTO customers (name, company_code, category, contact_email, contact_phone, billing_address, notes)
       VALUES ('Serendib Boutique Suites', 'SBS-02', 'HOSPITALITY', 'ops@serendibsuites.lk', '+94112987654', '42 Galle Road, Colombo 03', '24/7 front desk; quiet hours before 08:30')
       RETURNING id`
    )
  ).rows[0].id;

  const cust3 = (
    await query<{ id: string }>(
      `INSERT INTO customers (name, company_code, category, contact_email, contact_phone, billing_address, notes)
       VALUES ('Colombo MedCare Diagnostics', 'CMD-03', 'HEALTHCARE', 'admin@medcare.lk', '+94112555888', '19 Park Street, Colombo 02', 'Medical-grade sanitization & temperature-critical lab AC')
       RETURNING id`
    )
  ).rows[0].id;

  const siteWtc = (
    await query<{ id: string }>(
      `INSERT INTO sites (customer_id, name, city, address, contact_name, contact_phone, access_notes)
       VALUES ($1, 'WTC East Tower - Level 18', 'Colombo 01', 'World Trade Center, Echelon Square, Colombo 01', 'Mahesh Gunasekara', '+94718889900', 'Collect contractor pass from WTC Lobby Desk B. Service lift #4.')
       RETURNING id`,
      [cust1]
    )
  ).rows[0].id;

  const siteNawala = (
    await query<{ id: string }>(
      `INSERT INTO sites (customer_id, name, city, address, contact_name, contact_phone, access_notes)
       VALUES ($1, 'Nawala R&D Innovation Hub', 'Nawala', '114 Nawala Road, Narahenpita / Nawala', 'Shehani De Silva', '+94714445566', 'Basement parking bay B2. Gate intercom #18.')
       RETURNING id`,
      [cust1]
    )
  ).rows[0].id;

  const siteGalleFace = (
    await query<{ id: string }>(
      `INSERT INTO sites (customer_id, name, city, address, contact_name, contact_phone, access_notes)
       VALUES ($1, 'Galle Face Heritage Suites', 'Colombo 03', '42 Galle Road, Kollupitiya, Colombo 03', 'Roshan Alles', '+94769991122', 'Check in with Duty Manager at rear loading entrance.')
       RETURNING id`,
      [cust2]
    )
  ).rows[0].id;

  const siteParkSt = (
    await query<{ id: string }>(
      `INSERT INTO sites (customer_id, name, city, address, contact_name, contact_phone, access_notes)
       VALUES ($1, 'Park Street Lab & Clinic', 'Colombo 02', '19 Park Street, Colombo 02', 'Dr. Harsha Senanayake', '+94778001122', 'Shoe covers mandatory in Molecular Lab wing.')
       RETURNING id`,
      [cust3]
    )
  ).rows[0].id;

  // 4. AC Equipment Registry
  const acWtcServer = (
    await query<{ id: string }>(
      `INSERT INTO ac_units (site_id, asset_tag, brand, model, serial_number, btu_capacity, refrigerant_type, installation_location, installed_date, status, notes)
       VALUES ($1, 'AC-WTC-01', 'Daikin', 'FTXM50RVM Inverter', 'DKN-SL-2024-8810', 18000, 'R32', 'Server Room - North Wall', '2024-02-15', 'NEEDS_ATTENTION', '24/7 cooling duty; redundant unit #1')
       RETURNING id`,
      [siteWtc]
    )
  ).rows[0].id;

  const acWtcBoard = (
    await query<{ id: string }>(
      `INSERT INTO ac_units (site_id, asset_tag, brand, model, serial_number, btu_capacity, refrigerant_type, installation_location, installed_date, status, notes)
       VALUES ($1, 'AC-WTC-02', 'Daikin', 'FCFC36DVM Cassette', 'DKN-SL-2024-8811', 36000, 'R32', 'Main Boardroom Ceiling', '2024-02-15', 'OPERATIONAL', '4-way ceiling cassette')
       RETURNING id`,
      [siteWtc]
    )
  ).rows[0].id;

  const acNawalaOpen = (
    await query<{ id: string }>(
      `INSERT INTO ac_units (site_id, asset_tag, brand, model, serial_number, btu_capacity, refrigerant_type, installation_location, installed_date, status, notes)
       VALUES ($1, 'AC-NAW-01', 'Mitsubishi Electric', 'MSY-JW24VF', 'MIT-2023-4421', 24000, 'R32', '2nd Floor Engineering Studio', '2023-09-10', 'OPERATIONAL', 'Clean filters monthly')
       RETURNING id`,
      [siteNawala]
    )
  ).rows[0].id;

  const acHotelLobby = (
    await query<{ id: string }>(
      `INSERT INTO ac_units (site_id, asset_tag, brand, model, serial_number, btu_capacity, refrigerant_type, installation_location, installed_date, status, notes)
       VALUES ($1, 'AC-GFH-01', 'Carrier', '42CTU048 Ducted', 'CAR-2022-9012', 48000, 'R410A', 'Hotel Main Reception & Lounge', '2022-11-20', 'OPERATIONAL', 'High humidity coastal exposure')
       RETURNING id`,
      [siteGalleFace]
    )
  ).rows[0].id;

  const acLabClean = (
    await query<{ id: string }>(
      `INSERT INTO ac_units (site_id, asset_tag, brand, model, serial_number, btu_capacity, refrigerant_type, installation_location, installed_date, status, notes)
       VALUES ($1, 'AC-CMD-01', 'Panasonic', 'CS-XU18ZKH-8 nanoeX', 'PAN-2025-1104', 18000, 'R32', 'PCR Diagnostics Lab Room 2', '2025-01-12', 'OPERATIONAL', 'Strict 20C setpoint verification required')
       RETURNING id`,
      [siteParkSt]
    )
  ).rows[0].id;

  const todayColombo = toColomboDateString(new Date());
  const yesterdayColombo = addCalendarDays(todayColombo, -1);

  const adminActor = {
    id: adminId,
    email: "admin@ceylonspark.lk",
    phoneE164: null,
    fullName: "Ruwan Perera",
    role: "ADMIN" as const,
    avatarColor: "#4f46e5",
    isActive: true,
    partnerCompanyId: null,
    partnerCompanyName: null,
  };

  // 5. Recurring Service Plans
  await createServicePlan(
    {
      title: "WTC Executive Suite Morning Cleaning",
      siteId: siteWtc,
      jobType: "CLEANING",
      serviceSubtype: "Office Cleaning Services",
      schedulingMode: "FIXED_CALENDAR",
      frequency: "SELECTED_WEEKDAYS",
      weekdays: [1, 3, 5], // Mon, Wed, Fri
      startDate: addCalendarDays(todayColombo, 1),
      localStartTime: "07:30",
      durationMinutes: 90,
      defaultWorkerIds: [cleaner1Id, cleaner2Id],
      templatePayload: {
        areas: ["Reception Lobby", "Boardroom", "Executive Pantry", "Washrooms"],
        tasks: ["Microfiber desk sanitization", "Glass partition wipe-down", "Vacuum carpets", "Restock consumables"],
        checklist: [
          { id: "chk-1", label: "Sanitize reception & workstations", area: "Reception Lobby", required: true, completed: false },
          { id: "chk-2", label: "Clean boardroom glass & AV table", area: "Boardroom", required: true, completed: false },
          { id: "chk-3", label: "Disinfect pantry counters & coffee station", area: "Executive Pantry", required: true, completed: false },
          { id: "chk-4", label: "Sanitize washrooms & replenish soap/towels", area: "Washrooms", required: true, completed: false },
        ],
      },
    },
    adminActor,
    todayColombo
  );

  await createServicePlan(
    {
      title: "Park Street Lab Quarterly AC Preventive Service",
      siteId: siteParkSt,
      jobType: "AC_PREVENTIVE",
      schedulingMode: "COMPLETION_BASED",
      frequency: "QUARTERLY",
      startDate: addCalendarDays(todayColombo, 2),
      localStartTime: "14:00",
      durationMinutes: 90,
      defaultWorkerIds: [tech2Id],
      templatePayload: {
        acUnitIds: [acLabClean],
        equipmentChecks: {
          [acLabClean]: [
            { key: "filter", label: "Wash & sanitize HEPA/nanoeX pre-filters", checked: false },
            { key: "coil", label: "Evaporator & condenser coil chemical clean", checked: false },
            { key: "drain", label: "Flush condensate drain line & pan", checked: false },
            { key: "temp", label: "Verify supply air delta-T & 20°C calibration", checked: false },
          ],
        },
        checklist: [
          { id: "ac-chk-1", label: "Check refrigerant pressure & compressor amp draw", required: true, completed: false },
          { id: "ac-chk-2", label: "Sign lab equipment maintenance logbook", required: true, completed: false },
        ],
      },
    },
    adminActor,
    todayColombo
  );

  // 6. Seed Targeted Operational Jobs for Today & Yesterday (Live Dashboard Demonstration)
  // 6a. Completed job earlier today (06:00 - 07:10)
  const doneStart = colomboDateTimeToDate(todayColombo, "06:00");
  const doneEnd = colomboDateTimeToDate(todayColombo, "07:00");
  const doneJob = await query<{ id: string }>(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, worker_notes,
       actual_start_at, actual_end_at, completed_by, created_by
     ) VALUES (
       'ONE_TIME', $1, 'CLEANING', 'Medical Facility Cleaning Services', TRUE, 'Pre-Opening Clinic Sterile Cleaning',
       $2, $3, 60,
       'COMPLETED', 'HIGH', $4::jsonb, 'All lab zones disinfected on schedule.',
       $5, $6, $7, $8
     ) RETURNING id`,
    [
      siteParkSt,
      doneStart.toISOString(),
      doneEnd.toISOString(),
      JSON.stringify({
        areas: ["Waiting Lounge", "Sample Collection", "PCR Corridor"],
        tasks: ["Hospital-grade floor mopping", "Touchpoint disinfection"],
        checklist: [
          { id: "c1", label: "Mop & sanitize waiting lounge", completed: true },
          { id: "c2", label: "Disinfect sample collection chairs", completed: true },
        ],
      }),
      new Date(doneStart.getTime() + 2 * 60_000).toISOString(),
      new Date(doneStart.getTime() + 58 * 60_000).toISOString(),
      cleaner3Id,
      dispatcherId,
    ]
  );
  await query(
    `INSERT INTO job_assignments (job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by)
     VALUES ($1, $2, $3, $4, TRUE, $5)`,
    [doneJob.rows[0].id, cleaner3Id, doneStart.toISOString(), doneEnd.toISOString(), dispatcherId]
  );

  // 6b. Active IN_PROGRESS job right now
  const activeStart = new Date(Date.now() - 25 * 60_000);
  const activeEnd = new Date(Date.now() + 65 * 60_000);
  const activeJob = await query<{ id: string }>(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, worker_notes,
       actual_start_at, created_by
     ) VALUES (
       'ONE_TIME', $1, 'AC_REPAIR', 'Compressor / Inverter PCB Repair', TRUE, 'Server Room Daikin E5 Compressor Fault Repair',
       $2, $3, 90,
       'IN_PROGRESS', 'URGENT', $4::jsonb, 'Testing inverter PCB & fan capacitor load.',
       $5, $6
     ) RETURNING id`,
    [
      siteWtc,
      activeStart.toISOString(),
      activeEnd.toISOString(),
      JSON.stringify({
        acUnitIds: [acWtcServer],
        reportedFault: "Unit displaying Error E5 and warm air in WTC Server Room",
        diagnosis: "Outdoor condenser fan motor capacitor degraded causing compressor overload trip",
        workPerformed: "Replacing 3.5uF fan capacitor and cleaning outdoor condenser fins",
        partsUsed: [{ name: "3.5uF 450V Run Capacitor", partNumber: "CAP-DKN-35", quantity: 1 }],
        checklist: [
          { id: "r1", label: "Isolate breaker & verify zero voltage", completed: true },
          { id: "r2", label: "Monitor 20-minute full cooling load test", completed: false },
        ],
      }),
      new Date(Date.now() - 20 * 60_000).toISOString(),
      dispatcherId,
    ]
  );
  await query(
    `INSERT INTO job_assignments (job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by)
     VALUES ($1, $2, $3, $4, TRUE, $5)`,
    [activeJob.rows[0].id, tech1Id, activeStart.toISOString(), activeEnd.toISOString(), dispatcherId]
  );
  await query(
    `INSERT INTO job_ac_units (job_id, ac_unit_id, diagnosis, work_performed, parts_used, condition_status, updated_by)
     VALUES ($1, $2, 'Outdoor fan capacitor degraded', 'Replacing 3.5uF capacitor', $3::jsonb, 'NEEDS_FOLLOWUP', $4)`,
    [
      activeJob.rows[0].id,
      acWtcServer,
      JSON.stringify([{ name: "3.5uF 450V Run Capacitor", partNumber: "CAP-DKN-35", quantity: 1 }]),
      tech1Id,
    ]
  );

  // 6b-2. Second active IN_PROGRESS job right now (Cleaning with 2 cleaners & 2/4 checklist progress)
  const activeCleanStart = new Date(Date.now() - 18 * 60_000);
  const activeCleanEnd = new Date(Date.now() + 72 * 60_000);
  const activeCleanJob = await query<{ id: string }>(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, worker_notes,
       actual_start_at, created_by
     ) VALUES (
       'ONE_TIME', $1, 'CLEANING', 'Office Cleaning Services', TRUE, 'Nawala Hub Executive Wing Deep Sanitization',
       $2, $3, 90,
       'IN_PROGRESS', 'HIGH', $4::jsonb, 'Lobby and glass partitions completed; sanitizing workstations now.',
       $5, $6
     ) RETURNING id`,
    [
      siteNawala,
      activeCleanStart.toISOString(),
      activeCleanEnd.toISOString(),
      JSON.stringify({
        areas: ["Reception", "Engineering Studio", "Conference Room", "Pantry"],
        tasks: ["Sanitize desks", "Clean glass partitions", "Mop floors"],
        checklist: [
          { id: "ac-c1", label: "Sanitize reception & entrance glass", completed: true },
          { id: "ac-c2", label: "Disinfect conference room & AV tables", completed: true },
          { id: "ac-c3", label: "Vacuum engineering studio carpets", completed: false },
          { id: "ac-c4", label: "Sanitize pantry & washrooms", completed: false },
        ],
      }),
      new Date(Date.now() - 16 * 60_000).toISOString(),
      dispatcherId,
    ]
  );
  await query(
    `INSERT INTO job_assignments (job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by)
     VALUES ($1, $2, $3, $4, TRUE, $5), ($1, $6, $3, $4, TRUE, $5)`,
    [
      activeCleanJob.rows[0].id,
      cleaner1Id,
      activeCleanStart.toISOString(),
      activeCleanEnd.toISOString(),
      dispatcherId,
      cleaner2Id,
    ]
  );

  // 6c. Late-start job today (started 30m ago on schedule, still ASSIGNED, ends in 45m)
  const lateStart = new Date(Date.now() - 30 * 60_000);
  const lateEnd = new Date(Date.now() + 45 * 60_000);
  const lateJob = await query<{ id: string }>(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, created_by
     ) VALUES (
       'ONE_TIME', $1, 'AC_PREVENTIVE', 'Cassette / Ducted AC Preventive Service', TRUE, 'Hotel Reception Ducted AC Filter & Coil Service',
       $2, $3, 75,
       'ASSIGNED', 'HIGH', $4::jsonb, $5
     ) RETURNING id`,
    [
      siteGalleFace,
      lateStart.toISOString(),
      lateEnd.toISOString(),
      JSON.stringify({
        acUnitIds: [acHotelLobby],
        equipmentChecks: {
          [acHotelLobby]: [
            { key: "filter", label: "Clean return air filter bank", checked: false },
            { key: "drain", label: "Flush condensate trap & test float switch", checked: false },
          ],
        },
        checklist: [
          { id: "gf-1", label: "Measure supply grille airflow & temperature", completed: false },
        ],
      }),
      dispatcherId,
    ]
  );
  await query(
    `INSERT INTO job_assignments (job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by)
     VALUES ($1, $2, $3, $4, TRUE, $5)`,
    [lateJob.rows[0].id, tech2Id, lateStart.toISOString(), lateEnd.toISOString(), dispatcherId]
  );

  // 6d. Unassigned job later today (shows in Unassigned Jobs queue)
  const unassignedStart = new Date(Date.now() + 2 * 3600_000);
  const unassignedEnd = new Date(unassignedStart.getTime() + 90 * 60_000);
  await query(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, created_by
     ) VALUES (
       'ONE_TIME', $1, 'CLEANING', 'Commercial Cleaning Services', TRUE, 'Nawala Hub Post-Event Lounge & Pantry Deep Clean',
       $2, $3, 90,
       'SCHEDULED', 'NORMAL', $4::jsonb, $5
     )`,
    [
      siteNawala,
      unassignedStart.toISOString(),
      unassignedEnd.toISOString(),
      JSON.stringify({
        areas: ["Townhall Lounge", "2nd Floor Pantry", "Balcony Terrace"],
        tasks: ["Clear catering area", "Steam mop tile flooring", "Polish glass doors"],
        checklist: [
          { id: "u1", label: "Deep clean townhall lounge seating & tables", completed: false },
          { id: "u2", label: "Sanitize 2nd floor pantry sinks & microwave", completed: false },
        ],
      }),
      dispatcherId,
    ]
  );

  // 6e. Overdue visit from yesterday (not completed yet -> shows in Overdue Visits)
  const overdueStart = colomboDateTimeToDate(yesterdayColombo, "15:00");
  const overdueEnd = colomboDateTimeToDate(yesterdayColombo, "16:30");
  const overdueJob = await query<{ id: string }>(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, title,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, created_by
     ) VALUES (
       'ONE_TIME', $1, 'AC_PREVENTIVE', 'Nawala Studio Mitsubishi AC Routine Service',
       $2, $3, 90,
       'ASSIGNED', 'NORMAL', $4::jsonb, $5
     ) RETURNING id`,
    [
      siteNawala,
      overdueStart.toISOString(),
      overdueEnd.toISOString(),
      JSON.stringify({
        acUnitIds: [acNawalaOpen, acWtcBoard].slice(0, 1),
        checklist: [
          { id: "ov1", label: "Clean indoor filters & check R32 suction pressure", completed: false },
        ],
      }),
      dispatcherId,
    ]
  );
  await query(
    `INSERT INTO job_assignments (job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by)
     VALUES ($1, $2, $3, $4, TRUE, $5)`,
    [overdueJob.rows[0].id, tech1Id, overdueStart.toISOString(), overdueEnd.toISOString(), dispatcherId]
  );

  // 7. Partner Companies, Partner Admins (MFA required) & Partner Field Workers
  const metroCleanId = (
    await query<{ id: string }>(
      `INSERT INTO partner_companies (name, contact_person, phone_e164, email, supported_service_types, status, notes, created_by)
       VALUES ('MetroClean Lanka (Pvt) Ltd', 'Sajith Fernando', '+94776001122', 'ops@metroclean.lk', ARRAY['CLEANING'], 'ACTIVE', 'Western Province commercial cleaning partner', $1)
       RETURNING id`,
      [adminId]
    )
  ).rows[0].id;

  const coolTechId = (
    await query<{ id: string }>(
      `INSERT INTO partner_companies (name, contact_person, phone_e164, email, supported_service_types, status, notes, created_by)
       VALUES ('CoolTech Subcontracting (Pvt) Ltd', 'Rohan Jayaweera', '+94777001122', 'dispatch@cooltechpartners.lk', ARRAY['AC_PREVENTIVE', 'AC_REPAIR'], 'ACTIVE', 'Certified HVAC overflow & emergency AC subcontractor', $1)
       RETURNING id`,
      [adminId]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO users (
       email, password_hash, mfa_secret_encrypted, mfa_enabled,
       phone_e164, full_name, role, partner_company_id, avatar_color, skills
     ) VALUES ($1, $2, $3, FALSE, '+94776001122', 'Sajith Fernando', 'PARTNER_ADMIN', $4, '#0d9488', $5)`,
    [
      "partners@metroclean.lk",
      hashPassword("Partner@2026!"),
      encryptMfaSecret(DEMO_PARTNER_CLEAN_TOTP_SECRET),
      metroCleanId,
      ["Partner Admin", "Cleaning Operations"],
    ]
  );

  await query(
    `INSERT INTO users (
       email, password_hash, mfa_secret_encrypted, mfa_enabled,
       phone_e164, full_name, role, partner_company_id, avatar_color, skills
     ) VALUES ($1, $2, $3, FALSE, '+94777001122', 'Rohan Jayaweera', 'PARTNER_ADMIN', $4, '#b45309', $5)`,
    [
      "admin@cooltechpartners.lk",
      hashPassword("Partner@2026!"),
      encryptMfaSecret(DEMO_PARTNER_AC_TOTP_SECRET),
      coolTechId,
      ["Partner Admin", "HVAC Dispatch"],
    ]
  );

  const partnerCleanHours = JSON.stringify({
    start: "07:00",
    end: "18:00",
    days: [1, 2, 3, 4, 5, 6],
  });

  await query(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, partner_company_id, avatar_color, skills, working_hours, time_off_ranges)
     VALUES
       ('+94776112233', $5, 'Dinesh Kumara', 'CLEANER', $1, '#0d9488', $2, $3::jsonb, '[]'::jsonb),
       ('+94776223344', $5, 'Sanduni Perera', 'CLEANER', $1, '#14b8a6', $4, $3::jsonb, '[]'::jsonb)`,
    [
      metroCleanId,
      ["Commercial Cleaning Services", "Sweeping & Scrubbing Services"],
      partnerCleanHours,
      ["Office Cleaning Services", "Window Cleaning Services"],
      workerPasswordHash,
    ]
  );

  await query(
    `INSERT INTO users (phone_e164, password_hash, full_name, role, partner_company_id, avatar_color, skills, working_hours, time_off_ranges)
     VALUES ('+94777112233', $4, 'Pradeep Wijesinghe', 'TECHNICIAN', $1, '#d97706', $2, $3::jsonb, '[]'::jsonb)`,
    [
      coolTechId,
      ["Split & Cassette AC", "Compressor Diagnostics"],
      JSON.stringify({ start: "08:00", end: "18:00", days: [1, 2, 3, 4, 5, 6] }),
      workerPasswordHash,
    ]
  );

  // Sample outsourced visits (1 Today + 1 Tomorrow so Partner Today/Tomorrow/Upcoming/Calendar tabs are populated)
  const partnerTodayStart = colomboDateTimeToDate(todayColombo, "15:30");
  const partnerTodayEnd = colomboDateTimeToDate(todayColombo, "17:00");
  await query(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, title,
       provider_type, partner_company_id,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, created_by
     ) VALUES (
       'ONE_TIME', $1, 'CLEANING', 'Office Cleaning Services', 'Outsourced Nawala Hub Afternoon Sanitization',
       'PARTNER', $2,
       $3, $4, 90,
       'SCHEDULED', 'NORMAL', $5::jsonb, $6
     )`,
    [
      siteNawala,
      metroCleanId,
      partnerTodayStart.toISOString(),
      partnerTodayEnd.toISOString(),
      JSON.stringify({
        areas: ["Engineering Wing", "Cafeteria"],
        tasks: ["Wipe desks & touchpoints", "Sanitize pantry & waste bins"],
        checklist: [
          { id: "ptd-1", label: "Disinfect workstation desks & glass doors", required: true, completed: false },
          { id: "ptd-2", label: "Mop cafeteria & restock paper towels", required: true, completed: false },
        ],
        notes: "Today afternoon outsourced visit — MetroClean Lanka assign crew before 15:00.",
      }),
      adminId,
    ]
  );

  const tomorrowColombo = addCalendarDays(todayColombo, 1);
  const partnerStart = colomboDateTimeToDate(tomorrowColombo, "10:00");
  const partnerEnd = colomboDateTimeToDate(tomorrowColombo, "12:00");
  await query(
    `INSERT INTO jobs (
       scheduling_mode_snapshot, site_id, job_type, service_subtype, title,
       provider_type, partner_company_id,
       scheduled_start, scheduled_end, duration_minutes,
       status, priority, details_payload, created_by
     ) VALUES (
       'ONE_TIME', $1, 'CLEANING', 'Commercial Cleaning Services', 'Outsourced WTC Atrium & Corridor Deep Scrubbing',
       'PARTNER', $2,
       $3, $4, 120,
       'SCHEDULED', 'NORMAL', $5::jsonb, $6
     )`,
    [
      siteWtc,
      metroCleanId,
      partnerStart.toISOString(),
      partnerEnd.toISOString(),
      JSON.stringify({
        areas: ["East Lobby Atrium", "Ground Corridor"],
        tasks: ["Auto-scrubber floor pass", "Buff reception granite"],
        checklist: [
          { id: "pchk-1", label: "Confirm contractor entry pass & safety cones", required: true, completed: false },
          { id: "pchk-2", label: "Scrub & dry-buff main lobby floor", required: true, completed: false },
        ],
        notes: "Assigned to MetroClean Lanka — assign 2 cleaners before shift.",
      }),
      adminId,
    ]
  );

  console.log("Demo data seeded successfully!");
  console.log("  Office Admin:      admin@ceylonspark.lk / Admin@2026! (Forgot-PW OTP -> +94770001122)");
  console.log("  Office Dispatcher: dispatch@ceylonspark.lk / Dispatch@2026! (Forgot-PW OTP -> +94770003344)");
  console.log("  Partner Clean Adm: partners@metroclean.lk / Partner@2026! (Forgot-PW OTP -> +94776001122)");
  console.log("  Partner AC Adm:    admin@cooltechpartners.lk / Partner@2026! (Forgot-PW OTP -> +94777001122)");
  console.log("  Cleaners (OTP):    +94771112233 (Kasun), +94772223344 (Nimali), +94773334455 (Tharindu)");
  console.log("  Technicians (OTP): +94774445566 (Chaminda), +94775556677 (Ashan)");
  console.log("  Partner Staff OTP: +94776112233 (Dinesh), +94776223344 (Sanduni), +94777112233 (Pradeep)");
}

if (require.main === module || process.argv[1]?.endsWith("seed.ts")) {
  seedDemoData()
    .then(async () => {
      await getPool().end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await getPool().end();
      process.exit(1);
    });
}
