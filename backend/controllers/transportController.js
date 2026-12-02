import { pool, query } from '../config/database.js';
import { buildScopeFilter, resolveWriteScope, sanitizeScopeId } from '../middleware/authMiddleware.js';
import { sendToStudent } from '../utils/fcmStudent.js';

export const ADMIN_ROLES = ['super_admin', 'admin', 'principal'];
export const MANAGER_ROLES = ['super_admin', 'admin', 'principal', 'transport_manager'];
export const WRITE_ROLES = MANAGER_ROLES;
export const TRIP_OPS_ROLES = [...MANAGER_ROLES, 'driver', 'attendant', 'staff', 'teacher'];
export const READ_ROLES = [...TRIP_OPS_ROLES];
export const STUDENT_ROLES = ['student', 'parent'];

const RESOURCES = {
  settings: {
    table: 'transport_settings',
    key: 'settings',
    fields: ['setting_key', 'setting_value', 'description'],
    required: ['setting_key'],
  },
  'vehicle-types': {
    table: 'transport_vehicle_types',
    key: 'vehicle_types',
    fields: ['name', 'capacity', 'description', 'status'],
    required: ['name'],
  },
  vehicles: {
    table: 'transport_vehicles',
    key: 'vehicles',
    fields: [
      'vehicle_type_id', 'registration_number', 'make', 'model', 'capacity', 'fuel_type',
      'rc_expiry', 'insurance_expiry', 'permit_expiry', 'fitness_expiry', 'puc_expiry',
      'status', 'notes',
    ],
    required: ['registration_number'],
  },
  drivers: {
    table: 'transport_drivers',
    key: 'drivers',
    fields: ['user_id', 'assigned_vehicle_id', 'badge_number', 'name', 'phone', 'license_number', 'license_expiry', 'address', 'emergency_contact', 'status'],
    required: ['name'],
  },
  attendants: {
    table: 'transport_attendants',
    key: 'attendants',
    fields: ['user_id', 'assigned_vehicle_id', 'badge_number', 'name', 'phone', 'address', 'emergency_contact', 'status'],
    required: ['name'],
  },
  routes: {
    table: 'transport_routes',
    key: 'routes',
    fields: ['name', 'route_code', 'description', 'vehicle_id', 'driver_id', 'attendant_id', 'shift', 'start_time', 'end_time', 'status'],
    required: ['name'],
  },
  stops: {
    table: 'transport_route_stops',
    key: 'stops',
    fields: ['route_id', 'name', 'address', 'sequence_no', 'pickup_time', 'drop_time', 'distance_km', 'zone', 'fee_slab', 'latitude', 'longitude'],
    required: ['route_id', 'name'],
  },
  allocations: {
    table: 'transport_allocations',
    key: 'allocations',
    fields: ['student_id', 'route_id', 'stop_id', 'allocation_mode', 'start_date', 'end_date', 'status', 'notes'],
    required: ['student_id', 'route_id'],
  },
  fees: {
    table: 'transport_fees',
    key: 'fees',
    fields: ['allocation_id', 'student_id', 'fee_name', 'amount', 'due_date', 'frequency', 'status', 'notes'],
    required: ['allocation_id', 'student_id', 'fee_name', 'amount'],
  },
  trips: {
    table: 'transport_trips',
    key: 'trips',
    fields: ['route_id', 'vehicle_id', 'driver_id', 'attendant_id', 'trip_date', 'trip_type', 'start_time', 'end_time', 'status', 'delay_minutes', 'notes'],
    required: ['route_id', 'trip_date', 'trip_type'],
  },
  'trip-stops': {
    table: 'transport_trip_stops',
    key: 'trip_stops',
    fields: ['trip_id', 'stop_id', 'reached_at', 'status', 'notes'],
    required: ['trip_id', 'stop_id'],
  },
  documents: {
    table: 'transport_documents',
    key: 'documents',
    fields: ['vehicle_id', 'driver_id', 'document_type', 'document_number', 'issue_date', 'expiry_date', 'file_url', 'notes'],
    required: ['document_type'],
  },
  maintenance: {
    table: 'transport_maintenance',
    key: 'maintenance',
    fields: ['vehicle_id', 'log_category', 'maintenance_type', 'description', 'service_date', 'next_service_date', 'odometer_reading', 'fuel_liters', 'cost', 'vendor', 'status'],
    required: ['vehicle_id', 'maintenance_type', 'service_date'],
  },
};

const REFERENCES = {
  vehicles: { vehicle_type_id: 'transport_vehicle_types' },
  drivers: { assigned_vehicle_id: 'transport_vehicles' },
  attendants: { assigned_vehicle_id: 'transport_vehicles' },
  routes: { vehicle_id: 'transport_vehicles', driver_id: 'transport_drivers', attendant_id: 'transport_attendants' },
  stops: { route_id: 'transport_routes' },
  allocations: { route_id: 'transport_routes', stop_id: 'transport_route_stops' },
  fees: { allocation_id: 'transport_allocations' },
  trips: { route_id: 'transport_routes', vehicle_id: 'transport_vehicles', driver_id: 'transport_drivers', attendant_id: 'transport_attendants' },
  'trip-stops': { trip_id: 'transport_trips', stop_id: 'transport_route_stops' },
  documents: { vehicle_id: 'transport_vehicles', driver_id: 'transport_drivers' },
  maintenance: { vehicle_id: 'transport_vehicles' },
};

const pickFields = (source, fields) => Object.fromEntries(
  fields
    .filter((field) => source[field] !== undefined)
    .map((field) => [field, source[field] === '' ? null : source[field]])
);

const numericId = (value) => sanitizeScopeId(value);
const respondError = (res, status, message) => res.status(status).json({ success: false, message });

// Normalize aliases coming from older/custom forms
const normalizeInputBody = (resourceName, body = {}) => {
  const normalized = { ...body };
  if (resourceName === 'documents') {
    if (normalized.issued_on !== undefined && normalized.issue_date === undefined) normalized.issue_date = normalized.issued_on;
    if (normalized.expires_on !== undefined && normalized.expiry_date === undefined) normalized.expiry_date = normalized.expires_on;
  }
  if (resourceName === 'maintenance') {
    if (normalized.service_type !== undefined && normalized.maintenance_type === undefined) normalized.maintenance_type = normalized.service_type;
    if (normalized.next_due_date !== undefined && normalized.next_service_date === undefined) normalized.next_service_date = normalized.next_due_date;
    if (normalized.notes !== undefined && normalized.description === undefined) normalized.description = normalized.notes;
  }
  if (resourceName === 'drivers' || resourceName === 'attendants') {
    if (normalized.full_name !== undefined && normalized.name === undefined) normalized.name = normalized.full_name;
  }
  return normalized;
};

/**
 * Resolve student profile & active branch/academic year for logged-in student or parent user
 */
const resolveStudentForUser = async (user) => {
  if (!user) return null;
  let student = null;
  if (user.student_id) {
    const rows = await query('SELECT * FROM students WHERE id = ? LIMIT 1', [user.student_id]);
    student = rows[0] || null;
  }
  if (!student && user.username) {
    const rows = await query(
      `SELECT * FROM students WHERE LOWER(admission_no) = ? LIMIT 1`,
      [String(user.username).trim().toLowerCase()]
    );
    student = rows[0] || null;
  }
  if (!student && user.role === 'parent') {
    const identifier = String(user.phone || user.username || '').trim();
    if (identifier) {
      const rows = await query(
        `SELECT * FROM students
         WHERE father_phone = ? OR mother_phone = ? OR guardian_phone = ? OR LOWER(father_email) = ?
         ORDER BY id DESC LIMIT 1`,
        [identifier, identifier, identifier, identifier.toLowerCase()]
      );
      student = rows[0] || null;
    }
  }
  if (!student) return null;

  const enrollments = await query(
    `SELECT se.*, c.name AS class_name, sec.name AS section_name
     FROM student_enrollments se
     LEFT JOIN classes c ON c.id = se.class_id
     LEFT JOIN branch_class_sections sec ON sec.id = se.section_id
     WHERE se.student_id = ?
     ORDER BY (se.enrollment_status = 'current') DESC, se.id DESC LIMIT 1`,
    [student.id]
  );
  const enr = enrollments[0] || {};
  return {
    ...student,
    branch_id: enr.branch_id || user.branch_id || 1,
    academic_year_id: enr.academic_year_id || null,
    class_id: enr.class_id || null,
    section_id: enr.section_id || null,
    class_name: enr.class_name || null,
    section_name: enr.section_name || null,
    roll_no: enr.roll_no || null,
  };
};

/**
 * Check if student belongs to branch via student_enrollments
 */
const verifyStudentInBranch = async (dbConn, studentId, branchId) => {
  const runner = dbConn ? (...args) => dbConn.query(...args).then(([r]) => r) : query;
  const rows = await runner(
    `SELECT s.id, s.student_name, s.admission_no, se.branch_id, se.academic_year_id
     FROM students s
     LEFT JOIN student_enrollments se ON se.student_id = s.id
     WHERE s.id = ? AND (se.branch_id = ? OR se.branch_id IS NULL)
     ORDER BY (se.enrollment_status = 'current') DESC, se.id DESC LIMIT 1`,
    [studentId, branchId]
  );
  return rows[0] || null;
};

/**
 * Enforce seating capacity on route's assigned vehicle
 */
const assertVehicleCapacity = async (connection, routeId, branchId, academicYearId, excludeAllocationId = null) => {
  const [routeRows] = await connection.query(
    `SELECT r.id, r.name, r.vehicle_id, v.registration_number, v.capacity
     FROM transport_routes r
     LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
     WHERE r.id = ? AND r.branch_id = ? AND r.academic_year_id = ?
     FOR UPDATE`,
    [routeId, branchId, academicYearId]
  );
  const route = routeRows[0];
  if (!route) return { ok: false, status: 400, message: 'Route not found in current branch & academic year scope' };
  if (!route.vehicle_id || !Number(route.capacity)) {
    return { ok: true, route, occupied: 0, capacity: Number(route.capacity || 0) };
  }

  let countSql = `
    SELECT COUNT(DISTINCT a.student_id) AS occupied
    FROM transport_allocations a
    JOIN transport_routes r ON r.id = a.route_id
    WHERE r.vehicle_id = ? AND a.branch_id = ? AND a.academic_year_id = ? AND a.status = 'active'
  `;
  const params = [route.vehicle_id, branchId, academicYearId];
  if (excludeAllocationId) {
    countSql += ' AND a.id <> ?';
    params.push(excludeAllocationId);
  }
  const [countRows] = await connection.query(countSql, params);
  const occupied = Number(countRows[0]?.occupied || 0);
  const capacity = Number(route.capacity);

  if (occupied >= capacity) {
    return {
      ok: false,
      status: 409,
      message: `Vehicle ${route.registration_number} is at full capacity (${occupied}/${capacity} seats occupied). Cannot allocate additional student.`,
    };
  }
  return { ok: true, route, occupied, capacity };
};

/**
 * Clean service hook: Generate transport fee linked to stop fee_slab & allocation_mode
 */
export const generateTransportFeeForAllocation = async (
  dbConn,
  { branchId, academicYearId, allocationId, studentId, routeId, stopId, allocationMode = 'both', frequency = 'monthly', dueDate = null, customAmount = null }
) => {
  const runner = dbConn ? (...args) => dbConn.query(...args).then(([r]) => r) : query;
  const routes = await runner('SELECT id, name FROM transport_routes WHERE id = ? LIMIT 1', [routeId]);
  const stops = stopId ? await runner('SELECT id, name, fee_slab, zone FROM transport_route_stops WHERE id = ? LIMIT 1', [stopId]) : [];
  const route = routes[0];
  const stop = stops[0];

  let oneWayPct = 60;
  try {
    const settingsRows = await runner(
      `SELECT setting_value FROM transport_settings WHERE branch_id = ? AND academic_year_id = ? AND setting_key = 'one_way_fee_percentage' LIMIT 1`,
      [branchId, academicYearId]
    );
    if (settingsRows.length && settingsRows[0].setting_value !== null) {
      const parsed = typeof settingsRows[0].setting_value === 'string'
        ? JSON.parse(settingsRows[0].setting_value)
        : settingsRows[0].setting_value;
      if (Number.isFinite(Number(parsed)) && Number(parsed) > 0) oneWayPct = Number(parsed);
    }
  } catch {}

  const slab = Number(stop?.fee_slab || 0);
  const computedAmount = customAmount !== null && customAmount !== undefined && Number(customAmount) > 0
    ? Number(customAmount)
    : (slab > 0 ? Math.round((allocationMode === 'both' ? slab : slab * (oneWayPct / 100)) * 100) / 100 : 0);

  if (!computedAmount || computedAmount <= 0) return null;

  const feeName = stop
    ? `Transport Fee - ${route?.name || 'Route'} (${stop.name}${allocationMode !== 'both' ? `, ${allocationMode} only` : ''})`
    : `Transport Fee - ${route?.name || 'Route'}`;

  const defaultDue = dueDate || new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
  const res = await runner(
    `INSERT INTO transport_fees (branch_id, academic_year_id, allocation_id, student_id, fee_name, amount, due_date, frequency, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    [
      branchId, academicYearId, allocationId, studentId, feeName, computedAmount, defaultDue, frequency,
      `Auto-linked from stop slab (${stop?.zone ? `${stop.zone} · ` : ''}Base ₹${slab})`,
    ]
  );
  return { id: res.insertId, fee_name: feeName, amount: computedAmount, due_date: defaultDue };
};

/**
 * Helper to dispatch and log transport notifications to students/parents
 */
const dispatchTransportEventNotification = async ({ branchId, academicYearId, title, message, notificationType = 'general', audience = 'selected', audienceId = null, studentIds = [], sentBy = null }) => {
  if (!studentIds.length) return { id: null, recipient_count: 0 };
  const uniqueIds = [...new Set(studentIds.map(Number).filter(Boolean))];
  const notifRes = await query(
    `INSERT INTO transport_notifications (branch_id, academic_year_id, title, message, notification_type, audience, audience_id, sent_by, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [branchId, academicYearId, title, message, notificationType, audience, audienceId, sentBy]
  );
  for (const sid of uniqueIds) {
    await query(
      `INSERT INTO transport_notification_recipients (branch_id, academic_year_id, notification_id, student_id)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE delivery_status = 'queued'`,
      [branchId, academicYearId, notifRes.insertId, sid]
    );
    const delivery = await sendToStudent(sid, {
      title,
      body: message,
      data: { type: 'transport', notification_id: notifRes.insertId, notification_type: notificationType },
    });
    await query(
      `UPDATE transport_notification_recipients SET delivery_status = ?, fcm_status = ?, error_message = ?
       WHERE notification_id = ? AND student_id = ?`,
      [delivery.success ? 'sent' : 'failed', delivery.success ? 'sent' : 'unavailable', delivery.error?.message || delivery.reason || null, notifRes.insertId, sid]
    );
  }
  return { id: notifRes.insertId, recipient_count: uniqueIds.length };
};

const validateReferences = async (resourceName, values, branchId, academicYearId) => {
  for (const [field, table] of Object.entries(REFERENCES[resourceName] || {})) {
    if (values[field] === undefined || values[field] === null) continue;
    const rows = await query(
      `SELECT branch_id, academic_year_id FROM ${table} WHERE id = ? LIMIT 1`,
      [values[field]]
    );
    if (!rows.length || Number(rows[0].branch_id) !== Number(branchId) || Number(rows[0].academic_year_id) !== Number(academicYearId)) {
      return `${field} is outside the current branch and academic-year scope`;
    }
  }
  return null;
};

const scopeRecord = async (req, table, id, alias = 't') => {
  const scope = buildScopeFilter(req, alias);
  const rows = await query(
    `SELECT ${alias}.* FROM ${table} ${alias} WHERE ${alias}.id = ?${scope.sql} LIMIT 1`,
    [id, ...scope.params]
  );
  return rows[0] || null;
};

const writeAudit = async (req, entity, entityId, action, previous, current, branchId, academicYearId) => {
  await query(
    `INSERT INTO transport_audit_trail
     (branch_id, academic_year_id, entity_type, entity_id, action, old_values, new_values, changed_by, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [branchId, academicYearId, entity, entityId, action,
      previous ? JSON.stringify(previous) : null, current ? JSON.stringify(current) : null,
      req.user?.id || null, req.ip || null]
  );
};

// ==========================================
// SETTINGS
// ==========================================
export const getTransportSettings = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 's');
    const rows = await query(
      `SELECT setting_key, setting_value FROM transport_settings s${scope.whereSql}`,
      scope.params
    );
    const settings = {};
    rows.forEach((row) => {
      let value = row.setting_value;
      if (typeof value === 'string') {
        try { value = JSON.parse(value); } catch {}
      }
      settings[row.setting_key] = value;
    });
    res.json({ success: true, settings: [settings] });
  } catch (error) { next(error); }
};

export const saveTransportSettings = async (req, res, next) => {
  try {
    const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });
    if (!branchId || !academicYearId) return respondError(res, 400, 'Branch and academic-year scope are required');
    const allowed = ['default_pickup_time', 'default_drop_time', 'grace_period_minutes', 'one_way_fee_percentage', 'expiry_alert_days', 'contact_phone', 'policy_notes'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        const value = req.body[key] === '' ? null : req.body[key];
        await query(
          `INSERT INTO transport_settings (branch_id, academic_year_id, setting_key, setting_value)
           VALUES (?, ?, ?, CAST(? AS JSON))
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP`,
          [branchId, academicYearId, key, JSON.stringify(value)]
        );
      }
    }
    res.json({ success: true });
  } catch (error) { next(error); }
};

// ==========================================
// GENERIC CRUD HANDLERS (WITH ENRICHED JOINS)
// ==========================================
export const listRecords = (resourceName) => async (req, res, next) => {
  try {
    const resource = RESOURCES[resourceName];
    if (!resource) return respondError(res, 404, 'Transport resource not found');
    const scope = buildScopeFilter(req, 't');
    const filters = [];
    const params = [...scope.params];
    for (const field of resource.fields) {
      if (req.query[field] !== undefined && req.query[field] !== '' && ['status', 'student_id', 'route_id', 'vehicle_id', 'driver_id', 'allocation_id', 'fee_id', 'document_type', 'log_category', 'shift'].includes(field)) {
        filters.push(`t.${field} = ?`);
        params.push(req.query[field]);
      }
    }
    const search = String(req.query.search || '').trim();
    const searchable = ['name', 'registration_number', 'route_code', 'phone', 'license_number', 'fee_name', 'document_type', 'maintenance_type'];
    const searchField = searchable.find((field) => resource.fields.includes(field));
    if (search && searchField) {
      filters.push(`t.${searchField} LIKE ?`);
      params.push(`%${search}%`);
    }
    if (resourceName === 'stops' && numericId(req.query.route_id)) {
      filters.push('t.route_id = ?');
      params.push(numericId(req.query.route_id));
    }

    // If user is driver or attendant, optionally scope trips/routes if needed, or let them read assigned operational data
    const where = [scope.sql.replace(/^\s*AND\s*/, ''), ...filters].filter(Boolean).join(' AND ');
    let selectSql = `SELECT t.* FROM ${resource.table} t`;
    let groupBy = '';
    let orderBy = 'ORDER BY t.id DESC';

    if (resourceName === 'vehicles') {
      selectSql = `
        SELECT t.*, vt.name AS vehicle_type_name, CONCAT_WS(' ', t.make, t.model) AS make_model,
               COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END) AS occupied_seats,
               GREATEST(COALESCE(t.capacity, 0) - COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END), 0) AS vacant_seats
        FROM transport_vehicles t
        LEFT JOIN transport_vehicle_types vt ON vt.id = t.vehicle_type_id
        LEFT JOIN transport_routes r ON r.vehicle_id = t.id
        LEFT JOIN transport_allocations a ON a.route_id = r.id AND a.status = 'active'`;
      groupBy = ' GROUP BY t.id';
    } else if (resourceName === 'drivers') {
      selectSql = `
        SELECT t.*, v.registration_number AS vehicle_registration
        FROM transport_drivers t
        LEFT JOIN transport_vehicles v ON v.id = t.assigned_vehicle_id`;
    } else if (resourceName === 'attendants') {
      selectSql = `
        SELECT t.*, v.registration_number AS vehicle_registration
        FROM transport_attendants t
        LEFT JOIN transport_vehicles v ON v.id = t.assigned_vehicle_id`;
    } else if (resourceName === 'routes') {
      selectSql = `
        SELECT t.*, v.registration_number AS vehicle_registration, v.capacity AS vehicle_capacity,
               d.name AS driver_name, d.phone AS driver_phone,
               at.name AS attendant_name, at.phone AS attendant_phone,
               (SELECT COUNT(DISTINCT a.student_id) FROM transport_allocations a WHERE a.route_id = t.id AND a.status = 'active') AS occupied_seats,
               GROUP_CONCAT(ts.name ORDER BY ts.sequence_no SEPARATOR ' → ') AS stops_summary
        FROM transport_routes t
        LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id
        LEFT JOIN transport_drivers d ON d.id = t.driver_id
        LEFT JOIN transport_attendants at ON at.id = t.attendant_id
        LEFT JOIN transport_route_stops ts ON ts.route_id = t.id`;
      groupBy = ' GROUP BY t.id';
    } else if (resourceName === 'stops') {
      orderBy = 'ORDER BY t.sequence_no ASC, t.id ASC';
    } else if (resourceName === 'allocations') {
      selectSql = `
        SELECT t.*, s.student_name, s.admission_no AS admission_number, s.father_phone,
               r.name AS route_name, r.route_code, r.vehicle_id,
               v.registration_number AS vehicle_registration, v.capacity AS vehicle_capacity,
               st.name AS stop_name, st.fee_slab AS stop_fee_slab, st.pickup_time, st.drop_time, st.zone,
               COALESCE((SELECT SUM(f.amount) FROM transport_fees f WHERE f.allocation_id = t.id AND f.status = 'active'), 0) AS total_billed,
               COALESCE((SELECT SUM(c.amount) FROM transport_fee_collections c JOIN transport_fees f2 ON f2.id = c.fee_id WHERE f2.allocation_id = t.id), 0) AS total_paid
        FROM transport_allocations t
        LEFT JOIN students s ON s.id = t.student_id
        LEFT JOIN transport_routes r ON r.id = t.route_id
        LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
        LEFT JOIN transport_route_stops st ON st.id = t.stop_id`;
    } else if (resourceName === 'fees') {
      selectSql = `
        SELECT t.*, s.student_name, s.admission_no AS admission_number,
               r.name AS route_name, st.name AS stop_name,
               COALESCE(SUM(c.amount), 0) AS paid,
               GREATEST(t.amount - COALESCE(SUM(c.amount), 0), 0) AS balance
        FROM transport_fees t
        LEFT JOIN students s ON s.id = t.student_id
        LEFT JOIN transport_allocations a ON a.id = t.allocation_id
        LEFT JOIN transport_routes r ON r.id = a.route_id
        LEFT JOIN transport_route_stops st ON st.id = a.stop_id
        LEFT JOIN transport_fee_collections c ON c.fee_id = t.id`;
      groupBy = ' GROUP BY t.id';
    } else if (resourceName === 'trips') {
      selectSql = `
        SELECT t.*, r.name AS route_name, r.route_code, v.registration_number AS vehicle_registration,
               d.name AS driver_name, at.name AS attendant_name,
               (SELECT COUNT(*) FROM transport_allocations a WHERE a.route_id = t.route_id AND a.status = 'active') AS expected_students,
               (SELECT COUNT(*) FROM transport_trip_attendance ta WHERE ta.trip_id = t.id AND ta.status = 'boarded') AS boarded_count,
               (SELECT COUNT(*) FROM transport_trip_attendance ta WHERE ta.trip_id = t.id AND ta.status = 'dropped') AS dropped_count,
               (SELECT COUNT(*) FROM transport_trip_attendance ta WHERE ta.trip_id = t.id AND ta.status = 'not_boarded') AS not_boarded_count
        FROM transport_trips t
        LEFT JOIN transport_routes r ON r.id = t.route_id
        LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id
        LEFT JOIN transport_drivers d ON d.id = t.driver_id
        LEFT JOIN transport_attendants at ON at.id = t.attendant_id`;
    } else if (resourceName === 'documents') {
      selectSql = `
        SELECT t.*, v.registration_number AS vehicle_registration, d.name AS driver_name,
               t.issue_date AS issued_on, t.expiry_date AS expires_on,
               CASE
                 WHEN t.expiry_date IS NULL THEN 'valid'
                 WHEN t.expiry_date < CURDATE() THEN 'expired'
                 WHEN t.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN 'expiring_soon'
                 ELSE 'valid'
               END AS status
        FROM transport_documents t
        LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id
        LEFT JOIN transport_drivers d ON d.id = t.driver_id`;
      orderBy = 'ORDER BY t.expiry_date ASC, t.id DESC';
    } else if (resourceName === 'maintenance') {
      selectSql = `
        SELECT t.*, v.registration_number AS vehicle_registration,
               t.maintenance_type AS service_type, t.next_service_date AS next_due_date, t.description AS notes
        FROM transport_maintenance t
        LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id`;
      orderBy = 'ORDER BY t.service_date DESC, t.id DESC';
    }

    const rows = await query(
      `${selectSql}${where ? ` WHERE ${where}` : ''}${groupBy} ${orderBy} LIMIT 1000`,
      params
    );

    // Hydrate ordered stops array on routes list
    if (resourceName === 'routes' && rows.length > 0) {
      const routeIds = rows.map((r) => r.id);
      const stopsRows = await query(
        `SELECT * FROM transport_route_stops WHERE route_id IN (${routeIds.map(() => '?').join(',')}) ORDER BY sequence_no ASC, id ASC`,
        routeIds
      );
      const byRoute = {};
      stopsRows.forEach((st) => {
        if (!byRoute[st.route_id]) byRoute[st.route_id] = [];
        byRoute[st.route_id].push(st);
      });
      rows.forEach((r) => {
        r.stops = byRoute[r.id] || [];
      });
    }

    res.json({ success: true, [resource.key]: rows });
  } catch (error) { next(error); }
};

export const getRecord = (resourceName) => async (req, res, next) => {
  try {
    const resource = RESOURCES[resourceName];
    const row = resource && await scopeRecord(req, resource.table, req.params.id);
    if (!row) return respondError(res, 404, 'Transport record not found');
    if (resourceName === 'routes') {
      row.stops = await query(
        'SELECT * FROM transport_route_stops WHERE route_id = ? ORDER BY sequence_no ASC, id ASC',
        [row.id]
      );
    }
    res.json({ success: true, [resource.key.replace(/s$/, '')]: row });
  } catch (error) { next(error); }
};

export const createRecord = (resourceName) => async (req, res, next) => {
  let connection = null;
  let transactionOpen = false;
  try {
    const resource = RESOURCES[resourceName];
    if (!resource) return respondError(res, 404, 'Transport resource not found');

    const body = normalizeInputBody(resourceName, req.body);
    const values = pickFields(body, resource.fields);
    for (const field of resource.required) {
      if (values[field] === undefined || values[field] === null || values[field] === '') {
        return respondError(res, 400, `${field} is required`);
      }
    }
    if (resourceName === 'settings' && values.setting_value !== undefined && values.setting_value !== null) {
      values.setting_value = JSON.stringify(values.setting_value);
    }
    const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });
    if (!branchId) return respondError(res, 400, 'Branch scope is required');
    if (!academicYearId) return respondError(res, 400, 'Academic year scope is required');

    const referenceError = await validateReferences(resourceName, values, branchId, academicYearId);
    if (referenceError) return respondError(res, 400, referenceError);

    if (resourceName === 'stops') {
      const parent = await scopeRecord(req, 'transport_routes', values.route_id, 'r');
      if (!parent || Number(parent.branch_id) !== Number(branchId) || Number(parent.academic_year_id) !== Number(academicYearId)) {
        return respondError(res, 400, 'Route is outside the current branch and academic-year scope');
      }
    }

    let generatedFee = null;
    if (resourceName === 'allocations') {
      if (!['pickup', 'drop', 'both'].includes(values.allocation_mode || 'both')) {
        return respondError(res, 400, 'Invalid allocation mode');
      }
      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionOpen = true;

      const student = await verifyStudentInBranch(connection, values.student_id, branchId);
      if (!student) {
        await connection.rollback();
        transactionOpen = false;
        return respondError(res, 400, 'Student not found in current branch scope');
      }

      if (values.stop_id) {
        const [stopRows] = await connection.query(
          'SELECT id, route_id FROM transport_route_stops WHERE id = ? AND branch_id = ? AND academic_year_id = ? LIMIT 1',
          [values.stop_id, branchId, academicYearId]
        );
        if (!stopRows.length || Number(stopRows[0].route_id) !== Number(values.route_id)) {
          await connection.rollback();
          transactionOpen = false;
          return respondError(res, 400, 'Selected stop does not belong to the route');
        }
      }

      const [duplicates] = await connection.query(
        `SELECT id, allocation_mode FROM transport_allocations
         WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' FOR UPDATE`,
        [values.student_id, branchId, academicYearId]
      );
      const mode = values.allocation_mode || 'both';
      if (duplicates.some((row) => row.allocation_mode === 'both' || mode === 'both' || row.allocation_mode === mode)) {
        await connection.rollback();
        transactionOpen = false;
        return respondError(res, 409, 'Student already has an active allocation for this transport mode');
      }

      if ((values.status || 'active') === 'active') {
        const capCheck = await assertVehicleCapacity(connection, values.route_id, branchId, academicYearId);
        if (!capCheck.ok) {
          await connection.rollback();
          transactionOpen = false;
          return respondError(res, capCheck.status, capCheck.message);
        }
      }
    }

    if (resourceName === 'fees') {
      const allocation = await scopeRecord(req, 'transport_allocations', values.allocation_id, 'a');
      if (!allocation || Number(allocation.branch_id) !== Number(branchId) || Number(allocation.academic_year_id) !== Number(academicYearId) || Number(allocation.student_id) !== Number(values.student_id)) {
        return respondError(res, 400, 'Fee must reference the student’s scoped allocation');
      }
      if (!Number.isFinite(Number(values.amount)) || Number(values.amount) <= 0) {
        return respondError(res, 400, 'Fee amount must be greater than zero');
      }
    }

    if (resourceName === 'trips') {
      const route = await scopeRecord(req, 'transport_routes', values.route_id, 'r');
      if (!route || Number(route.branch_id) !== Number(branchId) || Number(route.academic_year_id) !== Number(academicYearId)) {
        return respondError(res, 400, 'Route is outside the current branch and academic-year scope');
      }
      if (!['pickup', 'drop'].includes(values.trip_type)) return respondError(res, 400, 'Trip type must be pickup or drop');
      // Auto-fill vehicle/driver/attendant from route if omitted
      if (!values.vehicle_id && route.vehicle_id) values.vehicle_id = route.vehicle_id;
      if (!values.driver_id && route.driver_id) values.driver_id = route.driver_id;
      if (!values.attendant_id && route.attendant_id) values.attendant_id = route.attendant_id;
      if (values.status === 'in_progress' && !values.start_time) values.start_time = new Date().toISOString().slice(0, 19).replace('T', ' ');
    }

    if (resourceName === 'trip-stops') {
      const trip = await scopeRecord(req, 'transport_trips', values.trip_id, 't');
      const stop = await scopeRecord(req, 'transport_route_stops', values.stop_id, 's');
      if (!trip || !stop || Number(trip.branch_id) !== Number(branchId) || Number(trip.academic_year_id) !== Number(academicYearId)) {
        return respondError(res, 400, 'Trip or stop is outside the current scope');
      }
      if (Number(trip.route_id) !== Number(stop.route_id)) return respondError(res, 400, 'Stop does not belong to the trip route');
    }

    const withScope = { ...values, branch_id: branchId, academic_year_id: academicYearId };
    if (['allocations', 'trips', 'maintenance'].includes(resourceName)) withScope.created_by = req.user?.id || null;

    const columns = Object.keys(withScope);
    const insertSql = `INSERT INTO ${resource.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;

    let result;
    if (connection) {
      [result] = await connection.query(insertSql, columns.map((column) => withScope[column]));
      if (resourceName === 'allocations' && body.auto_generate_fee && (values.status || 'active') === 'active') {
        generatedFee = await generateTransportFeeForAllocation(connection, {
          branchId,
          academicYearId,
          allocationId: result.insertId,
          studentId: values.student_id,
          routeId: values.route_id,
          stopId: values.stop_id,
          allocationMode: values.allocation_mode || 'both',
          frequency: body.fee_frequency || 'monthly',
          customAmount: body.custom_fee_amount ?? null,
        });
      }
      await connection.commit();
      transactionOpen = false;
    } else {
      result = await query(insertSql, columns.map((column) => withScope[column]));
    }

    // Save ordered stops when creating route
    if (resourceName === 'routes' && Array.isArray(body.stops)) {
      for (let index = 0; index < body.stops.length; index += 1) {
        const stop = body.stops[index];
        if (!stop?.name) continue;
        await query(
          `INSERT INTO transport_route_stops
           (branch_id, academic_year_id, route_id, name, address, sequence_no, pickup_time, drop_time, distance_km, zone, fee_slab)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            branchId, academicYearId, result.insertId, stop.name.trim(), stop.address || null,
            Number(stop.sequence_no || stop.sequence || index + 1),
            stop.pickup_time || null, stop.drop_time || null,
            stop.distance_km !== undefined && stop.distance_km !== '' ? Number(stop.distance_km) : null,
            stop.zone || null,
            Number(stop.fee_slab ?? stop.fee ?? 0) || 0,
          ]
        );
      }
    }

    // Notify route students if trip created already in_progress
    if (resourceName === 'trips' && values.status === 'in_progress') {
      const routeStudents = await query(
        `SELECT student_id FROM transport_allocations WHERE route_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active'`,
        [values.route_id, branchId, academicYearId]
      );
      const rInfo = await query('SELECT name FROM transport_routes WHERE id = ? LIMIT 1', [values.route_id]);
      await dispatchTransportEventNotification({
        branchId, academicYearId,
        title: `Trip Started: ${rInfo[0]?.name || 'School Bus'}`,
        message: `The ${values.trip_type} trip for ${rInfo[0]?.name || 'your route'} has departed.`,
        notificationType: 'trip_started',
        audience: 'route',
        audienceId: values.route_id,
        studentIds: routeStudents.map((s) => s.student_id),
        sentBy: req.user?.id || null,
      });
    }

    await writeAudit(req, resourceName, result.insertId, 'create', null, withScope, branchId, academicYearId);
    res.status(201).json({ success: true, id: result.insertId, generated_fee: generatedFee });
  } catch (error) {
    if (connection && transactionOpen) { try { await connection.rollback(); } catch {} transactionOpen = false; }
    next(error);
  } finally {
    if (connection && transactionOpen) { try { await connection.rollback(); } catch {} }
    if (connection) connection.release();
  }
};

export const updateRecord = (resourceName) => async (req, res, next) => {
  let connection = null;
  let transactionOpen = false;
  try {
    const resource = RESOURCES[resourceName];
    const current = resource && await scopeRecord(req, resource.table, req.params.id);
    if (!current) return respondError(res, 404, 'Transport record not found');
    if (resourceName === 'fees') return respondError(res, 400, 'Fees with collections cannot be edited; create an adjustment fee instead');

    const body = normalizeInputBody(resourceName, req.body);

    if (resourceName === 'trips' && body.status !== undefined && body.status !== current.status) {
      const transitions = {
        scheduled: ['in_progress', 'delayed', 'cancelled'],
        delayed: ['in_progress', 'completed', 'cancelled'],
        in_progress: ['completed', 'delayed', 'cancelled'],
        completed: [],
        cancelled: [],
      };
      if (!transitions[current.status]?.includes(body.status)) {
        return respondError(res, 400, `Trip cannot transition from ${current.status} to ${body.status}`);
      }
    }

    const values = pickFields(body, resource.fields);
    if (!Object.keys(values).length && !(resourceName === 'routes' && Array.isArray(body.stops))) {
      return respondError(res, 400, 'No editable fields supplied');
    }

    if (resourceName === 'allocations' && values.allocation_mode && !['pickup', 'drop', 'both'].includes(values.allocation_mode)) {
      return respondError(res, 400, 'Invalid allocation mode');
    }

    const referenceError = await validateReferences(resourceName, values, current.branch_id, current.academic_year_id);
    if (referenceError) return respondError(res, 400, referenceError);

    if (resourceName === 'allocations') {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionOpen = true;

      const studentId = values.student_id || current.student_id;
      const student = await verifyStudentInBranch(connection, studentId, current.branch_id);
      if (!student) {
        await connection.rollback();
        transactionOpen = false;
        return respondError(res, 400, 'Student is outside the current branch scope');
      }

      const routeId = values.route_id || current.route_id;
      const stopId = values.stop_id === undefined ? current.stop_id : values.stop_id;
      if (stopId) {
        const [stopRows] = await connection.query(
          'SELECT route_id FROM transport_route_stops WHERE id = ? AND branch_id = ? AND academic_year_id = ? LIMIT 1',
          [stopId, current.branch_id, current.academic_year_id]
        );
        if (!stopRows.length || Number(stopRows[0].route_id) !== Number(routeId)) {
          await connection.rollback();
          transactionOpen = false;
          return respondError(res, 400, 'Selected stop does not belong to the route');
        }
      }

      if ((values.status || current.status) === 'active') {
        const [active] = await connection.query(
          `SELECT id, allocation_mode FROM transport_allocations
           WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' AND id <> ? FOR UPDATE`,
          [studentId, current.branch_id, current.academic_year_id, current.id]
        );
        const mode = values.allocation_mode || current.allocation_mode;
        if (active.some((row) => row.allocation_mode === 'both' || mode === 'both' || row.allocation_mode === mode)) {
          await connection.rollback();
          transactionOpen = false;
          return respondError(res, 409, 'Student already has an active allocation for this transport mode');
        }

        const capCheck = await assertVehicleCapacity(connection, routeId, current.branch_id, current.academic_year_id, current.id);
        if (!capCheck.ok) {
          await connection.rollback();
          transactionOpen = false;
          return respondError(res, capCheck.status, capCheck.message);
        }
      }
    }

    if (resourceName === 'trip-stops') {
      const tripId = values.trip_id || current.trip_id;
      const stopId = values.stop_id || current.stop_id;
      const [trip] = await query('SELECT route_id FROM transport_trips WHERE id = ? AND branch_id = ? AND academic_year_id = ? LIMIT 1', [tripId, current.branch_id, current.academic_year_id]);
      const [stop] = await query('SELECT route_id FROM transport_route_stops WHERE id = ? AND branch_id = ? AND academic_year_id = ? LIMIT 1', [stopId, current.branch_id, current.academic_year_id]);
      if (!trip || !stop || Number(trip.route_id) !== Number(stop.route_id)) return respondError(res, 400, 'Stop does not belong to the trip route');
    }

    if (resourceName === 'settings' && values.setting_value !== undefined && values.setting_value !== null) {
      values.setting_value = JSON.stringify(values.setting_value);
    }

    if (resourceName === 'trips') {
      if (values.status === 'in_progress' && !current.start_time && !values.start_time) {
        values.start_time = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
      if (values.status === 'completed' && !current.end_time && !values.end_time) {
        values.end_time = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
    }

    const columns = Object.keys(values);
    if (columns.length > 0) {
      const sql = `UPDATE ${resource.table} SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ? AND branch_id = ? AND academic_year_id = ?`;
      const sqlParams = [...columns.map((column) => values[column]), current.id, current.branch_id, current.academic_year_id];
      if (connection) {
        await connection.query(sql, sqlParams);
        await connection.commit();
        transactionOpen = false;
      } else {
        await query(sql, sqlParams);
      }
    } else if (connection) {
      await connection.commit();
      transactionOpen = false;
    }

    if (resourceName === 'routes' && Array.isArray(body.stops)) {
      // Preserve referenced stop IDs if possible, or upsert cleanly when route stops edited
      await query(
        'DELETE FROM transport_route_stops WHERE route_id = ? AND branch_id = ? AND academic_year_id = ?',
        [current.id, current.branch_id, current.academic_year_id]
      );
      for (let index = 0; index < body.stops.length; index += 1) {
        const stop = body.stops[index];
        if (!stop?.name) continue;
        await query(
          `INSERT INTO transport_route_stops
           (branch_id, academic_year_id, route_id, name, address, sequence_no, pickup_time, drop_time, distance_km, zone, fee_slab)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            current.branch_id, current.academic_year_id, current.id, stop.name.trim(), stop.address || null,
            Number(stop.sequence_no || stop.sequence || index + 1),
            stop.pickup_time || null, stop.drop_time || null,
            stop.distance_km !== undefined && stop.distance_km !== '' ? Number(stop.distance_km) : null,
            stop.zone || null,
            Number(stop.fee_slab ?? stop.fee ?? 0) || 0,
          ]
        );
      }
    }

    // Trigger parent notifications on trip status transitions
    if (resourceName === 'trips' && values.status && values.status !== current.status && ['in_progress', 'delayed', 'completed'].includes(values.status)) {
      const routeStudents = await query(
        `SELECT student_id FROM transport_allocations WHERE route_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active'`,
        [current.route_id, current.branch_id, current.academic_year_id]
      );
      const rInfo = await query('SELECT name FROM transport_routes WHERE id = ? LIMIT 1', [current.route_id]);
      const rName = rInfo[0]?.name || 'School Transport';
      const titleMap = {
        in_progress: `Bus Departed (${rName})`,
        delayed: `Bus Delayed (${rName})`,
        completed: `Trip Completed (${rName})`,
      };
      const msgMap = {
        in_progress: `Your ${current.trip_type} bus for ${rName} has started its route.`,
        delayed: `Your ${current.trip_type} bus for ${rName} is delayed${values.delay_minutes ? ` by approx. ${values.delay_minutes} min` : ''}.`,
        completed: `The ${current.trip_type} trip for ${rName} has been completed safely.`,
      };
      await dispatchTransportEventNotification({
        branchId: current.branch_id,
        academicYearId: current.academic_year_id,
        title: titleMap[values.status],
        message: msgMap[values.status],
        notificationType: values.status === 'in_progress' ? 'trip_started' : values.status,
        audience: 'route',
        audienceId: current.route_id,
        studentIds: routeStudents.map((s) => s.student_id),
        sentBy: req.user?.id || null,
      });
    }

    await writeAudit(req, resourceName, current.id, 'update', current, values, current.branch_id, current.academic_year_id);
    res.json({ success: true });
  } catch (error) {
    if (connection && transactionOpen) { try { await connection.rollback(); } catch {} transactionOpen = false; }
    next(error);
  } finally {
    if (connection && transactionOpen) { try { await connection.rollback(); } catch {} }
    if (connection) connection.release();
  }
};

export const deleteRecord = (resourceName) => async (req, res, next) => {
  try {
    if (['settings', 'fees'].includes(resourceName)) {
      return respondError(res, 400, 'This transport record cannot be deleted to preserve financial/system history');
    }
    const resource = RESOURCES[resourceName];
    const current = resource && await scopeRecord(req, resource.table, req.params.id);
    if (!current) return respondError(res, 404, 'Transport record not found');

    // Allow cancelling allocations/trips/documents/maintenance or hard-deleting unreferenced master items
    const dependents = {
      'vehicle-types': [['transport_vehicles', 'vehicle_type_id']],
      vehicles: [['transport_routes', 'vehicle_id'], ['transport_trips', 'vehicle_id'], ['transport_documents', 'vehicle_id'], ['transport_maintenance', 'vehicle_id']],
      drivers: [['transport_routes', 'driver_id'], ['transport_trips', 'driver_id'], ['transport_documents', 'driver_id']],
      attendants: [['transport_routes', 'attendant_id'], ['transport_trips', 'attendant_id']],
      routes: [['transport_allocations', 'route_id'], ['transport_trips', 'route_id']],
      allocations: [['transport_fees', 'allocation_id']],
    };
    for (const [table, column] of dependents[resourceName] || []) {
      const count = await query(
        `SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = ? AND branch_id = ? AND academic_year_id = ?`,
        [current.id, current.branch_id, current.academic_year_id]
      );
      if (Number(count[0].total) > 0) {
        return respondError(res, 400, 'Transport record is referenced by other records and cannot be deleted; mark it inactive instead');
      }
    }
    if (resourceName === 'routes') {
      await query('DELETE FROM transport_route_stops WHERE route_id = ? AND branch_id = ? AND academic_year_id = ?', [current.id, current.branch_id, current.academic_year_id]);
    }
    await query(`DELETE FROM ${resource.table} WHERE id = ? AND branch_id = ? AND academic_year_id = ?`, [current.id, current.branch_id, current.academic_year_id]);
    await writeAudit(req, resourceName, current.id, 'delete', current, null, current.branch_id, current.academic_year_id);
    res.json({ success: true });
  } catch (error) { next(error); }
};

// ==========================================
// TRANSPORT REQUESTS WORKFLOW (AVAILING / ROUTE CHANGE / WITHDRAWAL)
// ==========================================
export const listRequests = async (req, res, next) => {
  try {
    if (STUDENT_ROLES.includes(req.user.role)) {
      const student = await resolveStudentForUser(req.user);
      if (!student) return respondError(res, 404, 'Student profile not found');
      const rows = await query(
        `SELECT tr.*, r.name AS requested_route_name, st.name AS requested_stop_name, st.fee_slab AS requested_fee_slab
         FROM transport_requests tr
         LEFT JOIN transport_routes r ON r.id = tr.requested_route_id
         LEFT JOIN transport_route_stops st ON st.id = tr.requested_stop_id
         WHERE tr.student_id = ?
         ORDER BY tr.id DESC LIMIT 100`,
        [student.id]
      );
      return res.json({ success: true, requests: rows });
    }

    const scope = buildScopeFilter(req, 'tr');
    const filters = [];
    const params = [...scope.params];
    if (req.query.status) {
      filters.push('tr.status = ?');
      params.push(req.query.status);
    }
    const where = [scope.sql.replace(/^\s*AND\s*/, ''), ...filters].filter(Boolean).join(' AND ');
    const rows = await query(
      `SELECT tr.*, s.student_name, s.admission_no, s.father_phone,
              r.name AS requested_route_name, r.route_code,
              st.name AS requested_stop_name, st.fee_slab AS requested_fee_slab,
              u.name AS reviewed_by_name
       FROM transport_requests tr
       JOIN students s ON s.id = tr.student_id
       LEFT JOIN transport_routes r ON r.id = tr.requested_route_id
       LEFT JOIN transport_route_stops st ON st.id = tr.requested_stop_id
       LEFT JOIN users u ON u.id = tr.reviewed_by
       ${where ? `WHERE ${where}` : ''}
       ORDER BY (tr.status = 'pending') DESC, tr.id DESC LIMIT 500`,
      params
    );
    res.json({ success: true, requests: rows });
  } catch (error) { next(error); }
};

export const createRequest = async (req, res, next) => {
  try {
    const { request_type = 'availing', requested_route_id, requested_stop_id, allocation_mode = 'both', effective_date, reason, student_id: bodyStudentId } = req.body;
    if (!['availing', 'route_change', 'withdrawal'].includes(request_type)) {
      return respondError(res, 400, 'request_type must be availing, route_change, or withdrawal');
    }

    let studentId = numericId(bodyStudentId);
    let branchId;
    let academicYearId;

    if (STUDENT_ROLES.includes(req.user.role)) {
      const student = await resolveStudentForUser(req.user);
      if (!student) return respondError(res, 404, 'Student profile not found');
      studentId = student.id;
      branchId = student.branch_id;
      academicYearId = student.academic_year_id;
      if (!academicYearId) {
        const scoped = await resolveWriteScope(req, { fallbackBranchId: branchId, requireBranch: true });
        academicYearId = scoped.academicYearId;
      }
    } else {
      if (!studentId) return respondError(res, 400, 'student_id is required');
      const scoped = await resolveWriteScope(req, { requireBranch: true });
      branchId = scoped.branchId;
      academicYearId = scoped.academicYearId;
    }

    if (!branchId || !academicYearId) return respondError(res, 400, 'Branch and academic year scope are required');

    if (request_type !== 'withdrawal' && !numericId(requested_route_id)) {
      return respondError(res, 400, 'Requested route is required for availing or route change');
    }

    const activeAllocs = await query(
      `SELECT id FROM transport_allocations WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' LIMIT 1`,
      [studentId, branchId, academicYearId]
    );

    const resInsert = await query(
      `INSERT INTO transport_requests
       (branch_id, academic_year_id, student_id, request_type, current_allocation_id, requested_route_id, requested_stop_id, allocation_mode, effective_date, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branchId, academicYearId, studentId, request_type,
        activeAllocs[0]?.id || null,
        numericId(requested_route_id) || null,
        numericId(requested_stop_id) || null,
        allocation_mode || 'both',
        effective_date || new Date().toISOString().slice(0, 10),
        reason || null,
        req.user.id,
      ]
    );

    await writeAudit(req, 'request', resInsert.insertId, 'create', null, { student_id: studentId, request_type }, branchId, academicYearId);
    res.status(201).json({ success: true, id: resInsert.insertId });
  } catch (error) { next(error); }
};

export const reviewRequest = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { status, review_notes, auto_generate_fee = true } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      connection.release();
      return respondError(res, 400, 'Review status must be approved or rejected');
    }

    const requestRow = await scopeRecord(req, 'transport_requests', req.params.id, 'tr');
    if (!requestRow) {
      connection.release();
      return respondError(res, 404, 'Transport request not found');
    }
    if (requestRow.status !== 'pending') {
      connection.release();
      return respondError(res, 400, `Request is already ${requestRow.status}`);
    }

    await connection.beginTransaction();
    let resultAllocationId = requestRow.current_allocation_id;
    let generatedFee = null;

    if (status === 'approved') {
      if (requestRow.request_type === 'availing') {
        if (!requestRow.requested_route_id) {
          await connection.rollback();
          connection.release();
          return respondError(res, 400, 'Request is missing a target route');
        }
        const cap = await assertVehicleCapacity(connection, requestRow.requested_route_id, requestRow.branch_id, requestRow.academic_year_id);
        if (!cap.ok) {
          await connection.rollback();
          connection.release();
          return respondError(res, cap.status, cap.message);
        }
        const [ins] = await connection.query(
          `INSERT INTO transport_allocations (branch_id, academic_year_id, student_id, route_id, stop_id, allocation_mode, start_date, status, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
          [
            requestRow.branch_id, requestRow.academic_year_id, requestRow.student_id,
            requestRow.requested_route_id, requestRow.requested_stop_id, requestRow.allocation_mode || 'both',
            requestRow.effective_date || new Date().toISOString().slice(0, 10),
            `Approved from request #${requestRow.id}`, req.user.id,
          ]
        );
        resultAllocationId = ins.insertId;
        if (auto_generate_fee) {
          generatedFee = await generateTransportFeeForAllocation(connection, {
            branchId: requestRow.branch_id,
            academicYearId: requestRow.academic_year_id,
            allocationId: resultAllocationId,
            studentId: requestRow.student_id,
            routeId: requestRow.requested_route_id,
            stopId: requestRow.requested_stop_id,
            allocationMode: requestRow.allocation_mode || 'both',
          });
        }
      } else if (requestRow.request_type === 'route_change') {
        if (!requestRow.requested_route_id) {
          await connection.rollback();
          connection.release();
          return respondError(res, 400, 'Request is missing target route for change');
        }
        const cap = await assertVehicleCapacity(
          connection,
          requestRow.requested_route_id,
          requestRow.branch_id,
          requestRow.academic_year_id,
          requestRow.current_allocation_id || null
        );
        if (!cap.ok) {
          await connection.rollback();
          connection.release();
          return respondError(res, cap.status, cap.message);
        }
        if (requestRow.current_allocation_id) {
          await connection.query(
            `UPDATE transport_allocations SET route_id = ?, stop_id = ?, allocation_mode = ?, notes = CONCAT(COALESCE(notes,''), ?)
             WHERE id = ? AND branch_id = ?`,
            [
              requestRow.requested_route_id, requestRow.requested_stop_id,
              requestRow.allocation_mode || 'both', ` [Changed via req #${requestRow.id}]`,
              requestRow.current_allocation_id, requestRow.branch_id,
            ]
          );
        } else {
          const [ins] = await connection.query(
            `INSERT INTO transport_allocations (branch_id, academic_year_id, student_id, route_id, stop_id, allocation_mode, start_date, status, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
            [
              requestRow.branch_id, requestRow.academic_year_id, requestRow.student_id,
              requestRow.requested_route_id, requestRow.requested_stop_id, requestRow.allocation_mode || 'both',
              requestRow.effective_date || new Date().toISOString().slice(0, 10),
              `Route change request #${requestRow.id}`, req.user.id,
            ]
          );
          resultAllocationId = ins.insertId;
        }
      } else if (requestRow.request_type === 'withdrawal') {
        await connection.query(
          `UPDATE transport_allocations SET status = 'cancelled', end_date = COALESCE(?, CURDATE())
           WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active'`,
          [requestRow.effective_date, requestRow.student_id, requestRow.branch_id, requestRow.academic_year_id]
        );
      }
    }

    await connection.query(
      `UPDATE transport_requests SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_notes = ? WHERE id = ?`,
      [status, req.user.id, review_notes || null, requestRow.id]
    );

    await connection.commit();
    connection.release();

    await dispatchTransportEventNotification({
      branchId: requestRow.branch_id,
      academicYearId: requestRow.academic_year_id,
      title: `Transport Request ${status === 'approved' ? 'Approved' : 'Rejected'}`,
      message: `Your transport ${requestRow.request_type.replace('_', ' ')} request has been ${status}.${review_notes ? ` Note: ${review_notes}` : ''}`,
      notificationType: 'request_review',
      audience: 'selected',
      studentIds: [requestRow.student_id],
      sentBy: req.user.id,
    });

    await writeAudit(req, 'request', requestRow.id, status, requestRow, { status, review_notes }, requestRow.branch_id, requestRow.academic_year_id);
    res.json({ success: true, allocation_id: resultAllocationId, generated_fee: generatedFee });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    connection.release();
    next(error);
  }
};

// ==========================================
// DAILY TRIP ATTENDANCE & PARENT BOARDING ALERTS
// ==========================================
export const getTripAttendance = async (req, res, next) => {
  try {
    const trip = await scopeRecord(req, 'transport_trips', req.params.id, 't');
    if (!trip) return respondError(res, 404, 'Trip not found');

    const students = await query(
      `SELECT a.id AS allocation_id, a.student_id, a.stop_id, a.allocation_mode,
              s.student_name, s.admission_no, s.father_phone,
              st.name AS stop_name, st.sequence_no, st.pickup_time, st.drop_time,
              ta.status AS attendance_status, ta.marked_at, ta.notes AS attendance_notes
       FROM transport_allocations a
       JOIN students s ON s.id = a.student_id
       LEFT JOIN transport_route_stops st ON st.id = a.stop_id
       LEFT JOIN transport_trip_attendance ta ON ta.trip_id = ? AND ta.student_id = a.student_id
       WHERE a.route_id = ? AND a.branch_id = ? AND a.academic_year_id = ? AND a.status = 'active'
         AND (a.allocation_mode = 'both' OR a.allocation_mode = ?)
       ORDER BY COALESCE(st.sequence_no, 999) ASC, s.student_name ASC`,
      [trip.id, trip.route_id, trip.branch_id, trip.academic_year_id, trip.trip_type]
    );

    res.json({ success: true, trip, students });
  } catch (error) { next(error); }
};

export const markTripAttendance = async (req, res, next) => {
  try {
    const trip = await scopeRecord(req, 'transport_trips', req.params.id, 't');
    if (!trip) return respondError(res, 404, 'Trip not found');

    const payloadRecords = Array.isArray(req.body.records)
      ? req.body.records
      : (req.body.student_id ? [{ student_id: req.body.student_id, stop_id: req.body.stop_id, status: req.body.status, notes: req.body.notes }] : []);

    if (!payloadRecords.length) return respondError(res, 400, 'At least one attendance record is required');

    const routeRows = await query('SELECT name FROM transport_routes WHERE id = ? LIMIT 1', [trip.route_id]);
    const routeName = routeRows[0]?.name || 'School Bus';

    let saved = 0;
    const notifyBoarded = [];
    const notifyDropped = [];

    for (const rec of payloadRecords) {
      const sid = numericId(rec.student_id);
      if (!sid || !['boarded', 'not_boarded', 'dropped'].includes(rec.status)) continue;
      await query(
        `INSERT INTO transport_trip_attendance (branch_id, academic_year_id, trip_id, student_id, stop_id, status, marked_at, marked_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), stop_id = COALESCE(VALUES(stop_id), stop_id), marked_at = NOW(), marked_by = VALUES(marked_by), notes = VALUES(notes)`,
        [trip.branch_id, trip.academic_year_id, trip.id, sid, numericId(rec.stop_id) || null, rec.status, req.user.id, rec.notes || null]
      );
      saved += 1;
      if (rec.status === 'boarded') notifyBoarded.push(sid);
      if (rec.status === 'dropped') notifyDropped.push(sid);
    }

    if (notifyBoarded.length > 0 && req.body.notify_parents !== false) {
      await dispatchTransportEventNotification({
        branchId: trip.branch_id,
        academicYearId: trip.academic_year_id,
        title: `Boarded ${routeName}`,
        message: `Student has safely boarded the ${trip.trip_type} bus (${routeName}).`,
        notificationType: 'boarding',
        audience: 'selected',
        studentIds: notifyBoarded,
        sentBy: req.user.id,
      });
    }
    if (notifyDropped.length > 0 && req.body.notify_parents !== false) {
      await dispatchTransportEventNotification({
        branchId: trip.branch_id,
        academicYearId: trip.academic_year_id,
        title: `Dropped Off (${routeName})`,
        message: `Student has been safely dropped off at the designated point (${routeName}).`,
        notificationType: 'drop',
        audience: 'selected',
        studentIds: notifyDropped,
        sentBy: req.user.id,
      });
    }

    res.json({ success: true, saved_count: saved });
  } catch (error) { next(error); }
};

// ==========================================
// GPS / TELEMETRY WEBHOOK & LIVE FLEET STATUS
// ==========================================
export const recordGpsPing = async (req, res, next) => {
  try {
    const { vehicle_id, registration_number, latitude, longitude, speed = 0, heading = null } = req.body;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return respondError(res, 400, 'Valid latitude and longitude coordinates are required');
    }

    let vehicles = [];
    if (numericId(vehicle_id)) {
      vehicles = await query('SELECT id, branch_id, registration_number FROM transport_vehicles WHERE id = ? LIMIT 1', [numericId(vehicle_id)]);
    } else if (registration_number) {
      vehicles = await query('SELECT id, branch_id, registration_number FROM transport_vehicles WHERE registration_number = ? LIMIT 1', [String(registration_number).trim()]);
    }
    if (!vehicles.length) return respondError(res, 404, 'Vehicle not found for telemetry ping');
    const vehicle = vehicles[0];

    await query(
      `INSERT INTO transport_gps_logs (branch_id, vehicle_id, latitude, longitude, speed, heading, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [vehicle.branch_id, vehicle.id, lat, lng, Number(speed) || 0, heading !== null && heading !== undefined ? Number(heading) : null]
    );
    await query(
      `UPDATE transport_vehicles SET latest_lat = ?, latest_lng = ?, latest_speed = ?, last_ping_at = NOW() WHERE id = ?`,
      [lat, lng, Number(speed) || 0, vehicle.id]
    );

    res.json({ success: true, vehicle_id: vehicle.id, registration_number: vehicle.registration_number, latitude: lat, longitude: lng, speed: Number(speed) || 0 });
  } catch (error) { next(error); }
};

export const getLiveGpsFleet = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'v');
    const rows = await query(
      `SELECT v.id, v.registration_number, v.make, v.model, v.capacity, v.status,
              v.latest_lat, v.latest_lng, v.latest_speed, v.last_ping_at,
              r.id AS route_id, r.name AS route_name, r.route_code, d.name AS driver_name, d.phone AS driver_phone
       FROM transport_vehicles v
       LEFT JOIN transport_routes r ON r.vehicle_id = v.id AND r.status = 'active'
       LEFT JOIN transport_drivers d ON d.id = r.driver_id
       WHERE v.status != 'inactive'${scope.sql}
       ORDER BY (v.last_ping_at IS NOT NULL) DESC, v.last_ping_at DESC, v.id DESC`,
      scope.params
    );
    res.json({ success: true, vehicles: rows });
  } catch (error) { next(error); }
};

// ==========================================
// TRANSPORT FEES & COLLECTIONS
// ==========================================
export const generateFeeFromAllocation = async (req, res, next) => {
  try {
    const { allocation_id, frequency = 'monthly', due_date = null, amount = null } = req.body;
    if (!numericId(allocation_id)) return respondError(res, 400, 'allocation_id is required');
    const alloc = await scopeRecord(req, 'transport_allocations', allocation_id, 'a');
    if (!alloc) return respondError(res, 404, 'Allocation not found in scope');

    const fee = await generateTransportFeeForAllocation(null, {
      branchId: alloc.branch_id,
      academicYearId: alloc.academic_year_id,
      allocationId: alloc.id,
      studentId: alloc.student_id,
      routeId: alloc.route_id,
      stopId: alloc.stop_id,
      allocationMode: alloc.allocation_mode,
      frequency,
      dueDate: due_date,
      customAmount: amount,
    });
    if (!fee) return respondError(res, 400, 'Stop fee slab is 0; provide a custom amount or configure stop fee slab first');
    await writeAudit(req, 'fee', fee.id, 'create', null, fee, alloc.branch_id, alloc.academic_year_id);
    res.status(201).json({ success: true, fee });
  } catch (error) { next(error); }
};

export const collectFee = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { fee_id, amount, payment_date, payment_method, receipt_number, reference_number, notes } = req.body;
    if (!numericId(fee_id) || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return respondError(res, 400, 'A valid fee and positive payment amount are required');
    }
    const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });
    await connection.beginTransaction();
    const [fees] = await connection.query(
      `SELECT * FROM transport_fees WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' FOR UPDATE`,
      [fee_id, branchId, academicYearId]
    );
    if (!fees.length) {
      await connection.rollback();
      return respondError(res, 404, 'Fee not found in the current scope');
    }
    const fee = fees[0];
    const [totals] = await connection.query(
      'SELECT COALESCE(SUM(amount), 0) AS paid FROM transport_fee_collections WHERE fee_id = ? AND branch_id = ? AND academic_year_id = ?',
      [fee.id, branchId, academicYearId]
    );
    const due = Number(fee.amount) - Number(totals[0].paid);
    if (Number(amount) > due + 0.00001) {
      await connection.rollback();
      return respondError(res, 400, `Payment exceeds outstanding balance of ${Math.max(0, due).toFixed(2)}`);
    }
    const autoReceipt = receipt_number || `TR-${branchId}-${Date.now().toString().slice(-6)}`;
    const [result] = await connection.query(
      `INSERT INTO transport_fee_collections
       (branch_id, academic_year_id, fee_id, student_id, amount, payment_date, payment_method, receipt_number, reference_number, notes, collected_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, academicYearId, fee.id, fee.student_id, Number(amount), payment_date || new Date().toISOString().slice(0, 10),
        payment_method || null, autoReceipt, reference_number || null, notes || null, req.user?.id || null]
    );
    await connection.commit();
    await writeAudit(req, 'collection', result.insertId, 'create', null, { fee_id: fee.id, amount: Number(amount) }, branchId, academicYearId);
    res.status(201).json({ success: true, id: result.insertId, receipt_number: autoReceipt, outstanding: Math.max(0, due - Number(amount)) });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
};

export const listCollections = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'c');
    const rows = await query(
      `SELECT c.*, f.fee_name, f.amount AS fee_amount,
              s.student_name, s.admission_no AS admission_number
       FROM transport_fee_collections c
       LEFT JOIN transport_fees f ON f.id = c.fee_id
       LEFT JOIN students s ON s.id = c.student_id
       WHERE 1=1 ${scope.sql} ORDER BY c.payment_date DESC, c.id DESC LIMIT 1000`,
      scope.params
    );
    res.json({ success: true, collections: rows });
  } catch (error) { next(error); }
};

// ==========================================
// UNIFIED EXPIRY QUERY HELPER (VEHICLES 5 DOCS + DRIVER LICENSES + EXTRA DOCS)
// ==========================================
const fetchExpiringItems = async (req, days = 30) => {
  const vScope = buildScopeFilter(req, 'v');
  const dScope = buildScopeFilter(req, 'dr');
  const docScope = buildScopeFilter(req, 'd');

  const [vehicles, drivers, extraDocs] = await Promise.all([
    query(
      `SELECT v.id, v.registration_number, v.rc_expiry, v.insurance_expiry, v.permit_expiry, v.fitness_expiry, v.puc_expiry
       FROM transport_vehicles v WHERE v.status != 'inactive'${vScope.sql}`,
      vScope.params
    ),
    query(
      `SELECT dr.id, dr.name, dr.license_number, dr.license_expiry
       FROM transport_drivers dr WHERE dr.status = 'active' AND dr.license_expiry IS NOT NULL AND dr.license_expiry <= DATE_ADD(CURDATE(), INTERVAL ? DAY)${dScope.sql}`,
      [days, ...dScope.params]
    ),
    query(
      `SELECT d.*, v.registration_number AS vehicle_registration, dr.name AS driver_name
       FROM transport_documents d
       LEFT JOIN transport_vehicles v ON v.id = d.vehicle_id
       LEFT JOIN transport_drivers dr ON dr.id = d.driver_id
       WHERE d.expiry_date IS NOT NULL AND d.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)${docScope.sql}
       ORDER BY d.expiry_date ASC`,
      [days, ...docScope.params]
    ),
  ]);

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + Number(days));
  const todayStr = new Date().toISOString().slice(0, 10);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const items = [];
  const docCols = [
    ['rc_expiry', 'RC (Registration Certificate)'],
    ['insurance_expiry', 'Vehicle Insurance'],
    ['permit_expiry', 'Route Permit'],
    ['fitness_expiry', 'Fitness Certificate'],
    ['puc_expiry', 'Pollution / PUC'],
  ];

  vehicles.forEach((v) => {
    docCols.forEach(([col, label]) => {
      if (!v[col]) return;
      const expStr = typeof v[col] === 'string' ? v[col].slice(0, 10) : v[col].toISOString().slice(0, 10);
      if (expStr <= cutoffStr) {
        items.push({
          source: 'vehicle',
          entity_name: v.registration_number,
          vehicle_id: v.id,
          document_type: label,
          document_number: v.registration_number,
          expiry_date: expStr,
          status: expStr < todayStr ? 'expired' : 'expiring_soon',
        });
      }
    });
  });

  drivers.forEach((dr) => {
    const expStr = typeof dr.license_expiry === 'string' ? dr.license_expiry.slice(0, 10) : dr.license_expiry.toISOString().slice(0, 10);
    items.push({
      source: 'driver',
      entity_name: dr.name,
      driver_id: dr.id,
      document_type: 'Driving License',
      document_number: dr.license_number || '—',
      expiry_date: expStr,
      status: expStr < todayStr ? 'expired' : 'expiring_soon',
    });
  });

  extraDocs.forEach((d) => {
    const expStr = typeof d.expiry_date === 'string' ? d.expiry_date.slice(0, 10) : d.expiry_date.toISOString().slice(0, 10);
    items.push({
      source: 'document_log',
      entity_name: d.vehicle_registration || d.driver_name || 'Transport Asset',
      vehicle_id: d.vehicle_id,
      driver_id: d.driver_id,
      document_type: d.document_type,
      document_number: d.document_number || '—',
      expiry_date: expStr,
      status: expStr < todayStr ? 'expired' : 'expiring_soon',
    });
  });

  items.sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
  return items;
};

// ==========================================
// DASHBOARD & REPORTS
// ==========================================
export const dashboard = async (req, res, next) => {
  try {
    const a = buildScopeFilter(req, 'a');
    const v = buildScopeFilter(req, 'v');
    const t = buildScopeFilter(req, 't');
    const f = buildScopeFilter(req, 'f');
    const reqScope = buildScopeFilter(req, 'tr');

    const [allocations, vehicles, tripsToday, recentTrips, fees, pendingReqs, occupancyRows, expiring30] = await Promise.all([
      query(`SELECT COUNT(*) AS total FROM transport_allocations a WHERE a.status = 'active'${a.sql}`, a.params),
      query(`SELECT COUNT(*) AS total, COALESCE(SUM(v.capacity), 0) AS total_capacity FROM transport_vehicles v WHERE v.status = 'active'${v.sql}`, v.params),
      query(`SELECT COUNT(*) AS total FROM transport_trips t WHERE t.trip_date = CURDATE()${t.sql}`, t.params),
      query(
        `SELECT t.*, r.name AS route_name, v.registration_number AS vehicle_registration, d.name AS driver_name
         FROM transport_trips t
         LEFT JOIN transport_routes r ON r.id = t.route_id
         LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id
         LEFT JOIN transport_drivers d ON d.id = t.driver_id
         WHERE 1=1${t.sql} ORDER BY t.trip_date DESC, t.id DESC LIMIT 10`,
        t.params
      ),
      query(
        `SELECT COALESCE(SUM(f.amount), 0) AS billed,
                COALESCE((SELECT SUM(c.amount) FROM transport_fee_collections c WHERE 1=1${buildScopeFilter(req, 'c').sql}), 0) AS collected
         FROM transport_fees f WHERE f.status = 'active'${f.sql}`,
        [...buildScopeFilter(req, 'c').params, ...f.params]
      ),
      query(`SELECT COUNT(*) AS total FROM transport_requests tr WHERE tr.status = 'pending'${reqScope.sql}`, reqScope.params),
      query(
        `SELECT v.id, v.registration_number, v.capacity, v.status, v.latest_lat, v.latest_lng, v.latest_speed, v.last_ping_at,
                COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END) AS occupied_seats
         FROM transport_vehicles v
         LEFT JOIN transport_routes r ON r.vehicle_id = v.id
         LEFT JOIN transport_allocations a ON a.route_id = r.id AND a.status = 'active'
         WHERE v.status != 'inactive'${v.sql}
         GROUP BY v.id ORDER BY v.id ASC`,
        v.params
      ),
      fetchExpiringItems(req, 30),
    ]);

    const totalCapacity = Number(vehicles[0]?.total_capacity || 0);
    const activeAllocCount = Number(allocations[0]?.total || 0);
    const billed = Number(fees[0]?.billed || 0);
    const collected = Number(fees[0]?.collected || 0);
    const outstanding = Math.max(billed - collected, 0);

    const kpis = {
      vehicles: Number(vehicles[0]?.total || 0),
      total_capacity: totalCapacity,
      active_allocations: activeAllocCount,
      vacant_seats: Math.max(totalCapacity - activeAllocCount, 0),
      pending_requests: Number(pendingReqs[0]?.total || 0),
      trips_today: Number(tripsToday[0]?.total || 0),
      outstanding_fees: outstanding,
      billed_fees: billed,
      collected_fees: collected,
      expiring_documents: expiring30.length,
    };

    res.json({
      success: true,
      kpis,
      recent_trips: recentTrips,
      vehicle_occupancy: occupancyRows.map((row) => ({
        ...row,
        occupied_seats: Number(row.occupied_seats || 0),
        vacant_seats: Math.max(Number(row.capacity || 0) - Number(row.occupied_seats || 0), 0),
      })),
      expiring_alerts: expiring30.slice(0, 15),
      dashboard: { ...kpis, today_trips: recentTrips },
    });
  } catch (error) { next(error); }
};

export const report = (reportType) => async (req, res, next) => {
  try {
    let rows = [];
    if (reportType === 'fees') {
      const scope = buildScopeFilter(req, 'f');
      rows = await query(
        `SELECT f.id, s.student_name, s.admission_no, f.fee_name, f.amount AS billed_amount,
                COALESCE(SUM(c.amount),0) AS paid_amount, GREATEST(f.amount - COALESCE(SUM(c.amount),0),0) AS outstanding,
                f.due_date, f.frequency, f.status
         FROM transport_fees f
         LEFT JOIN students s ON s.id = f.student_id
         LEFT JOIN transport_fee_collections c ON c.fee_id = f.id
         WHERE 1=1 ${scope.sql} GROUP BY f.id ORDER BY f.due_date, f.id`,
        scope.params
      );
    } else if (reportType === 'allocations' || reportType === 'roster') {
      const scope = buildScopeFilter(req, 'a');
      rows = await query(
        `SELECT r.route_code, r.name AS route_name, v.registration_number AS vehicle,
                st.sequence_no AS stop_seq, st.name AS stop_name, st.pickup_time, st.drop_time, st.fee_slab,
                s.admission_no, s.student_name, c.name AS class_name, sec.name AS section_name,
                s.father_phone, a.allocation_mode, a.start_date, a.status
         FROM transport_allocations a
         JOIN students s ON s.id = a.student_id
         LEFT JOIN student_enrollments se ON se.student_id = s.id AND se.academic_year_id = a.academic_year_id
         LEFT JOIN classes c ON c.id = se.class_id
         LEFT JOIN branch_class_sections sec ON sec.id = se.section_id
         LEFT JOIN transport_routes r ON r.id = a.route_id
         LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
         LEFT JOIN transport_route_stops st ON st.id = a.stop_id
         WHERE a.status = 'active' ${scope.sql}
         ORDER BY r.name, COALESCE(st.sequence_no, 999), s.student_name`,
        scope.params
      );
    } else if (reportType === 'occupancy') {
      const scope = buildScopeFilter(req, 'v');
      rows = await query(
        `SELECT v.registration_number, vt.name AS vehicle_type, v.capacity AS total_seats,
                COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END) AS occupied_seats,
                GREATEST(v.capacity - COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END), 0) AS vacant_seats,
                ROUND(CASE WHEN v.capacity > 0 THEN (COUNT(DISTINCT CASE WHEN a.status = 'active' THEN a.student_id END) / v.capacity) * 100 ELSE 0 END, 1) AS occupancy_pct,
                GROUP_CONCAT(DISTINCT r.name SEPARATOR ', ') AS assigned_routes,
                v.status
         FROM transport_vehicles v
         LEFT JOIN transport_vehicle_types vt ON vt.id = v.vehicle_type_id
         LEFT JOIN transport_routes r ON r.vehicle_id = v.id
         LEFT JOIN transport_allocations a ON a.route_id = r.id AND a.status = 'active'
         WHERE 1=1 ${scope.sql}
         GROUP BY v.id ORDER BY v.registration_number`,
        scope.params
      );
    } else if (reportType === 'maintenance') {
      const scope = buildScopeFilter(req, 'm');
      rows = await query(
        `SELECT v.registration_number AS vehicle, m.log_category, m.maintenance_type AS service_or_fuel_type,
                m.service_date, m.odometer_reading, m.fuel_liters, m.cost, m.vendor, m.next_service_date, m.status
         FROM transport_maintenance m
         LEFT JOIN transport_vehicles v ON v.id = m.vehicle_id
         WHERE 1=1 ${scope.sql} ORDER BY m.service_date DESC, m.id DESC`,
        scope.params
      );
    } else if (reportType === 'trips') {
      const scope = buildScopeFilter(req, 't');
      rows = await query(
        `SELECT t.trip_date, r.name AS route_name, t.trip_type, v.registration_number AS vehicle, d.name AS driver,
                t.status, t.delay_minutes,
                (SELECT COUNT(*) FROM transport_trip_attendance ta WHERE ta.trip_id = t.id AND ta.status = 'boarded') AS boarded,
                (SELECT COUNT(*) FROM transport_trip_attendance ta WHERE ta.trip_id = t.id AND ta.status = 'dropped') AS dropped
         FROM transport_trips t
         LEFT JOIN transport_routes r ON r.id = t.route_id
         LEFT JOIN transport_vehicles v ON v.id = t.vehicle_id
         LEFT JOIN transport_drivers d ON d.id = t.driver_id
         WHERE 1=1 ${scope.sql} ORDER BY t.trip_date DESC LIMIT 500`,
        scope.params
      );
    } else {
      const days = Number(req.query.days) || 30;
      rows = await fetchExpiringItems(req, days);
    }
    res.json({ success: true, report: reportType, rows });
  } catch (error) { next(error); }
};

// ==========================================
// STUDENT / PARENT PORTAL TRANSPORT DOSSIER
// ==========================================
export const studentTransport = async (req, res, next) => {
  try {
    const student = await resolveStudentForUser(req.user);
    if (!student) return respondError(res, 404, 'Student profile not found');

    const allocations = await query(
      `SELECT a.*, r.name AS route_name, r.route_code, r.shift, r.start_time, r.end_time,
              v.id AS vehicle_id, v.registration_number AS vehicle_registration, v.make, v.model,
              v.latest_lat, v.latest_lng, v.latest_speed, v.last_ping_at,
              d.name AS driver_name, d.phone AS driver_phone,
              at.name AS attendant_name, at.phone AS attendant_phone,
              st.name AS stop_name, st.address AS stop_address, st.pickup_time, st.drop_time, st.fee_slab, st.zone
       FROM transport_allocations a
       LEFT JOIN transport_routes r ON r.id = a.route_id
       LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
       LEFT JOIN transport_drivers d ON d.id = r.driver_id
       LEFT JOIN transport_attendants at ON at.id = r.attendant_id
       LEFT JOIN transport_route_stops st ON st.id = a.stop_id
       WHERE a.student_id = ? AND a.status = 'active'
       ORDER BY a.id DESC`,
      [student.id]
    );

    const fees = await query(
      `SELECT f.*, COALESCE(SUM(c.amount),0) AS paid, GREATEST(f.amount - COALESCE(SUM(c.amount),0),0) AS outstanding
       FROM transport_fees f LEFT JOIN transport_fee_collections c ON c.fee_id = f.id
       WHERE f.student_id = ? AND f.status = 'active'
       GROUP BY f.id ORDER BY f.due_date, f.id`,
      [student.id]
    );

    const trips = await query(
      `SELECT t.id, t.trip_date, t.trip_type AS direction, t.status, t.delay_minutes, r.name AS route_name,
              ta.status AS student_boarding_status, ta.marked_at
       FROM transport_trips t
       JOIN transport_routes r ON r.id = t.route_id
       JOIN transport_allocations a ON a.route_id = t.route_id AND a.student_id = ? AND a.status = 'active'
       LEFT JOIN transport_trip_attendance ta ON ta.trip_id = t.id AND ta.student_id = ?
       WHERE t.trip_date >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
       ORDER BY t.trip_date DESC, t.id DESC LIMIT 20`,
      [student.id, student.id]
    );

    const notifications = await query(
      `SELECT n.id, n.title, n.message, n.notification_type, n.sent_at, n.created_at, nr.delivery_status, nr.read_at
       FROM transport_notification_recipients nr
       JOIN transport_notifications n ON n.id = nr.notification_id
       WHERE nr.student_id = ? ORDER BY n.id DESC LIMIT 50`,
      [student.id]
    );

    const requests = await query(
      `SELECT tr.*, r.name AS requested_route_name, st.name AS requested_stop_name
       FROM transport_requests tr
       LEFT JOIN transport_routes r ON r.id = tr.requested_route_id
       LEFT JOIN transport_route_stops st ON st.id = tr.requested_stop_id
       WHERE tr.student_id = ? ORDER BY tr.id DESC LIMIT 20`,
      [student.id]
    );

    // Available routes & stops in student's branch for submitting transport request
    const availableRoutes = await query(
      `SELECT r.id, r.name, r.route_code, r.shift, v.registration_number AS vehicle_registration, v.capacity,
              (SELECT COUNT(DISTINCT a2.student_id) FROM transport_allocations a2 WHERE a2.route_id = r.id AND a2.status = 'active') AS occupied_seats
       FROM transport_routes r
       LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
       WHERE r.branch_id = ? AND r.status = 'active'
       ORDER BY r.name ASC`,
      [student.branch_id]
    );
    for (const r of availableRoutes) {
      r.stops = await query(
        'SELECT id, name, sequence_no, pickup_time, drop_time, fee_slab, zone FROM transport_route_stops WHERE route_id = ? ORDER BY sequence_no ASC',
        [r.id]
      );
    }

    const allocation = allocations[0] || null;
    if (allocation) {
      allocation.mode = allocation.allocation_mode;
      allocation.pickup_stop_name = allocation.stop_name;
      allocation.drop_stop_name = allocation.stop_name;
    }

    const feeSummary = fees.reduce((summary, fee) => {
      summary.total_due += Number(fee.amount || 0);
      summary.paid += Number(fee.paid || 0);
      summary.balance += Number(fee.outstanding || 0);
      return summary;
    }, { total_due: 0, paid: 0, balance: 0 });

    res.json({
      success: true,
      allocation,
      route: allocation ? { name: allocation.route_name, route_code: allocation.route_code, shift: allocation.shift } : null,
      vehicle: allocation ? {
        registration_number: allocation.vehicle_registration,
        make: allocation.make,
        model: allocation.model,
        latest_lat: allocation.latest_lat,
        latest_lng: allocation.latest_lng,
        latest_speed: allocation.latest_speed,
        last_ping_at: allocation.last_ping_at,
      } : null,
      driver: allocation ? { full_name: allocation.driver_name, phone: allocation.driver_phone } : null,
      attendant: allocation ? { full_name: allocation.attendant_name, phone: allocation.attendant_phone } : null,
      fees: fees.length ? { ...feeSummary, status: feeSummary.balance > 0 ? 'due' : 'paid', items: fees } : null,
      trips,
      notifications,
      requests,
      available_routes: availableRoutes,
      transport: { allocation, fees, trips, notifications, requests },
    });
  } catch (error) { next(error); }
};

export const listCollectionsForStudent = async (req, res, next) => {
  try {
    const student = await resolveStudentForUser(req.user);
    if (!student) return respondError(res, 404, 'Student profile not found');
    const rows = await query(
      `SELECT c.*, f.fee_name FROM transport_fee_collections c
       JOIN transport_fees f ON f.id = c.fee_id WHERE c.student_id = ?
       ORDER BY c.payment_date DESC, c.id DESC`,
      [student.id]
    );
    res.json({ success: true, collections: rows });
  } catch (error) { next(error); }
};

export const markStudentNotificationRead = async (req, res, next) => {
  try {
    const student = await resolveStudentForUser(req.user);
    if (!student) return respondError(res, 404, 'Student profile not found');
    const result = await query(
      `UPDATE transport_notification_recipients SET delivery_status = 'read', read_at = NOW()
       WHERE notification_id = ? AND student_id = ?`,
      [req.params.id, student.id]
    );
    if (!result.affectedRows) return respondError(res, 404, 'Notification not found');
    res.json({ success: true });
  } catch (error) { next(error); }
};

// ==========================================
// NOTIFICATIONS & EXPIRY ALERT SCANNER
// ==========================================
export const createNotification = async (req, res, next) => {
  try {
    const { title, message, notification_type = 'general', audience = 'all', audience_id = null, student_ids = [] } = req.body;
    if (!String(title || '').trim() || !String(message || '').trim()) {
      return respondError(res, 400, 'Title and message are required');
    }
    const normalizedAudience = audience === 'all_students' ? 'students' : (audience === 'student' ? 'selected' : audience);
    if (!['all', 'students', 'route', 'vehicle', 'selected'].includes(normalizedAudience)) {
      return respondError(res, 400, 'Invalid notification audience');
    }

    const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });
    if (!branchId || !academicYearId) return respondError(res, 400, 'Branch and academic-year scope are required');

    let targetStudentIds = [];
    if (normalizedAudience === 'all' || normalizedAudience === 'students') {
      const rows = await query(
        `SELECT DISTINCT a.student_id FROM transport_allocations a
         WHERE a.branch_id = ? AND a.academic_year_id = ? AND a.status = 'active'`,
        [branchId, academicYearId]
      );
      targetStudentIds = rows.map((r) => r.student_id);
    } else if (normalizedAudience === 'route') {
      const rId = numericId(audience_id);
      if (!rId) return respondError(res, 400, 'Route ID is required for route audience');
      const rows = await query(
        `SELECT DISTINCT a.student_id FROM transport_allocations a
         WHERE a.branch_id = ? AND a.academic_year_id = ? AND a.route_id = ? AND a.status = 'active'`,
        [branchId, academicYearId, rId]
      );
      targetStudentIds = rows.map((r) => r.student_id);
    } else if (normalizedAudience === 'vehicle') {
      const vId = numericId(audience_id);
      if (!vId) return respondError(res, 400, 'Vehicle ID is required for vehicle audience');
      const rows = await query(
        `SELECT DISTINCT a.student_id FROM transport_allocations a
         JOIN transport_routes r ON r.id = a.route_id
         WHERE a.branch_id = ? AND a.academic_year_id = ? AND r.vehicle_id = ? AND a.status = 'active'`,
        [branchId, academicYearId, vId]
      );
      targetStudentIds = rows.map((r) => r.student_id);
    } else {
      const candidateIds = Array.isArray(student_ids) && student_ids.length
        ? student_ids
        : (numericId(audience_id) ? [numericId(audience_id)] : []);
      if (!candidateIds.length) return respondError(res, 400, 'Provide at least one student');
      targetStudentIds = candidateIds.map(Number);
    }

    // Create notification record even if 0 active allocations (so ops log still records broadcast), or dispatch to all matched targets
    const notifRes = await query(
      `INSERT INTO transport_notifications (branch_id, academic_year_id, title, message, notification_type, audience, audience_id, sent_by, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [branchId, academicYearId, String(title).trim(), String(message).trim(), notification_type, normalizedAudience, numericId(audience_id) || null, req.user.id]
    );

    for (const sid of [...new Set(targetStudentIds)]) {
      await query(
        `INSERT INTO transport_notification_recipients (branch_id, academic_year_id, notification_id, student_id)
         VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE delivery_status = 'queued'`,
        [branchId, academicYearId, notifRes.insertId, sid]
      );
      const delivery = await sendToStudent(sid, {
        title: String(title).trim(),
        body: String(message).trim(),
        data: { type: 'transport', notification_id: notifRes.insertId, notification_type },
      });
      await query(
        `UPDATE transport_notification_recipients SET delivery_status = ?, fcm_status = ?, error_message = ?
         WHERE notification_id = ? AND student_id = ?`,
        [delivery.success ? 'sent' : 'failed', delivery.success ? 'sent' : 'unavailable', delivery.error?.message || delivery.reason || null, notifRes.insertId, sid]
      );
    }

    await writeAudit(req, 'notification', notifRes.insertId, 'create', null, { recipient_count: targetStudentIds.length }, branchId, academicYearId);
    res.status(201).json({ success: true, id: notifRes.insertId, recipient_count: targetStudentIds.length });
  } catch (error) { next(error); }
};

export const checkExpiringDocumentsAlert = async (req, res, next) => {
  try {
    const days = Number(req.body?.days || req.query?.days) || 30;
    const items = await fetchExpiringItems(req, days);
    const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });

    if (items.length > 0 && branchId && academicYearId) {
      const summary = items.slice(0, 5).map((i) => `${i.entity_name}: ${i.document_type} (${i.expiry_date})`).join('; ');
      await query(
        `INSERT INTO transport_notifications (branch_id, academic_year_id, title, message, notification_type, audience, sent_by, sent_at)
         VALUES (?, ?, ?, ?, 'document_expiry', 'all', ?, NOW())`,
        [
          branchId, academicYearId,
          `Compliance Alert: ${items.length} Document(s) Expiring Within ${days} Days`,
          `${summary}${items.length > 5 ? ` (+${items.length - 5} more)` : ''}`,
          req.user.id,
        ]
      );
    }

    res.json({ success: true, expiring_count: items.length, items });
  } catch (error) { next(error); }
};

export const listNotifications = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'n');
    const rows = await query(
      `SELECT n.*, COUNT(nr.id) AS recipient_count,
       SUM(nr.delivery_status = 'sent' OR nr.delivery_status = 'read') AS delivered_count,
       SUM(nr.delivery_status = 'failed') AS failed_count,
       CASE
         WHEN COUNT(nr.id) = 0 THEN 'logged'
         WHEN SUM(nr.delivery_status = 'sent' OR nr.delivery_status = 'read') > 0 THEN 'sent'
         ELSE 'queued'
       END AS delivery_status
       FROM transport_notifications n
       LEFT JOIN transport_notification_recipients nr ON nr.notification_id = n.id
       WHERE 1=1 ${scope.sql} GROUP BY n.id ORDER BY n.id DESC LIMIT 500`,
      scope.params
    );
    res.json({ success: true, notifications: rows });
  } catch (error) { next(error); }
};

export const getTransportAudit = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'a');
    const rows = await query(`SELECT * FROM transport_audit_trail a WHERE 1=1 ${scope.sql} ORDER BY a.id DESC LIMIT 500`, scope.params);
    res.json({ success: true, audit: rows });
  } catch (error) { next(error); }
};
