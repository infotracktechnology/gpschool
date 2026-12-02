import { pool, query } from '../../config/database.js';
import { buildScopeFilter, resolveWriteScope, sanitizeScopeId } from '../../middleware/authMiddleware.js';
import { sendToStudent } from '../../utils/fcmStudent.js';

export const ADMIN_ROLES = ['super_admin', 'admin', 'principal'];
export const WARDEN_ROLES = ['super_admin', 'admin', 'principal', 'hostel_warden'];
export const MESS_ROLES = ['super_admin', 'admin', 'principal', 'hostel_warden', 'mess_manager'];
export const SECURITY_ROLES = ['super_admin', 'admin', 'principal', 'hostel_warden', 'security_gatekeeper'];
export const READ_ROLES = ['super_admin', 'admin', 'principal', 'hostel_warden', 'mess_manager', 'security_gatekeeper', 'teacher', 'staff', 'coordinator'];
export const STUDENT_PARENT_ROLES = ['student', 'parent'];

const respondError = (res, status, message) => res.status(status).json({ success: false, message });

const RESOURCES = {
  hostels: {
    table: 'hostel_hostels',
    fields: ['name', 'code', 'hostel_type', 'address', 'status'],
    required: ['name'],
  },
  'room-types': {
    table: 'hostel_room_types',
    fields: ['name', 'ac_type', 'default_capacity', 'fee_slab', 'caution_deposit', 'mess_monthly_fee', 'description', 'status'],
    required: ['name'],
  },
  wardens: {
    table: 'hostel_wardens',
    fields: ['hostel_id', 'staff_id', 'user_id', 'name', 'phone', 'email', 'status'],
    required: ['hostel_id', 'name'],
    references: { hostel_id: 'hostel_hostels' },
  },
  blocks: {
    table: 'hostel_blocks',
    fields: ['hostel_id', 'name', 'floor_count', 'status'],
    required: ['hostel_id', 'name'],
    references: { hostel_id: 'hostel_hostels' },
  },
  floors: {
    table: 'hostel_floors',
    fields: ['block_id', 'name', 'floor_number', 'status'],
    required: ['block_id', 'name'],
    references: { block_id: 'hostel_blocks' },
  },
  rooms: {
    table: 'hostel_rooms',
    fields: ['floor_id', 'room_type_id', 'room_number', 'room_type', 'capacity', 'asset_checklist', 'status', 'notes'],
    required: ['floor_id', 'room_number'],
    references: { floor_id: 'hostel_floors', room_type_id: 'hostel_room_types' },
  },
  beds: {
    table: 'hostel_beds',
    fields: ['room_id', 'bed_number', 'label', 'asset_notes', 'status'],
    required: ['room_id', 'bed_number'],
    references: { room_id: 'hostel_rooms' },
  },
  allocations: {
    table: 'hostel_allocations',
    fields: ['student_id', 'bed_id', 'academic_term', 'dietary_preference', 'allergies', 'mess_subscribed', 'start_date', 'end_date', 'status', 'notes'],
    required: ['student_id', 'bed_id', 'start_date'],
    references: { bed_id: 'hostel_beds' },
  },
  'gate-passes': {
    table: 'hostel_gate_passes',
    fields: ['student_id', 'pass_type', 'reason', 'departure_at', 'expected_return_at', 'parent_consent_status'],
    required: ['student_id', 'reason', 'departure_at', 'expected_return_at'],
  },
  visitors: {
    table: 'hostel_visitors',
    fields: ['hostel_id', 'student_id', 'visitor_name', 'relationship', 'phone', 'id_proof_type', 'id_proof_ref', 'purpose', 'warden_approval_status', 'entry_time', 'exit_time', 'remarks'],
    required: ['student_id', 'visitor_name', 'relationship', 'purpose'],
    references: { hostel_id: 'hostel_hostels' },
  },
  attendance: {
    table: 'hostel_attendance',
    fields: ['student_id', 'attendance_date', 'movement', 'movement_time', 'remarks'],
  },
  fees: {
    table: 'hostel_fees',
    fields: ['student_id', 'allocation_id', 'fee_category', 'fee_name', 'amount', 'due_date', 'frequency', 'status', 'notes'],
    required: ['student_id', 'fee_name', 'amount'],
    references: { allocation_id: 'hostel_allocations' },
  },
  'fee-collections': {
    table: 'hostel_fee_collections',
    fields: ['fee_id', 'student_id', 'amount', 'payment_date', 'payment_method', 'receipt_number', 'reference_number', 'notes'],
  },
  mess: {
    table: 'hostel_mess_menu',
    fields: ['hostel_id', 'menu_date', 'meal_type', 'menu', 'dietary_tags', 'notes'],
    required: ['hostel_id', 'menu_date', 'meal_type', 'menu'],
    references: { hostel_id: 'hostel_hostels' },
  },
  complaints: {
    table: 'hostel_complaints',
    fields: ['student_id', 'room_id', 'category', 'subject', 'description', 'status', 'assigned_to', 'resolution'],
    required: ['student_id', 'category', 'subject', 'description'],
    references: { room_id: 'hostel_rooms' },
  },
  maintenance: {
    table: 'hostel_maintenance',
    fields: ['room_id', 'bed_id', 'issue_type', 'description', 'priority', 'status', 'assigned_to', 'cost', 'scheduled_date'],
    required: ['issue_type', 'description'],
    references: { room_id: 'hostel_rooms', bed_id: 'hostel_beds' },
  },
  'warden-notes': {
    table: 'hostel_warden_notes',
    fields: ['hostel_id', 'block_id', 'student_id', 'note_type', 'title', 'content', 'allergy_alert', 'shift_label'],
    required: ['title', 'content'],
    references: { hostel_id: 'hostel_hostels', block_id: 'hostel_blocks' },
  },
};

const pickFields = (source, fields) => Object.fromEntries(
  fields
    .filter((field) => source[field] !== undefined)
    .map((field) => [field, source[field] === '' ? null : source[field]])
);

const getResource = (name) => RESOURCES[name] || null;

const getScopedRecord = async (req, table, id, alias = 't') => {
  const scope = buildScopeFilter(req, alias);
  const rows = await query(
    `SELECT ${alias}.* FROM ${table} ${alias} WHERE ${alias}.id = ?${scope.sql} LIMIT 1`,
    [id, ...scope.params]
  );
  return rows[0] || null;
};

const validateReferences = async (resource, values, branchId, academicYearId) => {
  for (const [field, table] of Object.entries(resource.references || {})) {
    if (values[field] === undefined || values[field] === null) continue;
    const id = sanitizeScopeId(values[field]);
    if (!id) return `${field} must be a valid ID`;
    const rows = await query(
      `SELECT id FROM ${table} WHERE id = ? AND branch_id = ? AND academic_year_id = ? LIMIT 1`,
      [id, branchId, academicYearId]
    );
    if (!rows.length) return `${field} is outside the current branch and academic-year scope`;
  }
  return null;
};

const resolveResourceScope = async (req) => {
  const { branchId, academicYearId } = await resolveWriteScope(req, { requireBranch: true });
  if (!branchId) return { error: 'Branch scope is required' };
  if (!academicYearId) return { error: 'Academic-year scope is required' };
  return { branchId, academicYearId };
};

const verifyStudentInBranch = async (dbConn, studentId, branchId) => {
  const runner = dbConn ? (...args) => dbConn.query(...args).then(([r]) => r) : query;
  const rows = await runner(
    `SELECT s.id, s.student_name, s.admission_no, s.gender, se.branch_id, se.academic_year_id
     FROM students s
     LEFT JOIN student_enrollments se ON se.student_id = s.id
     WHERE s.id = ? AND (se.branch_id = ? OR se.branch_id IS NULL)
     ORDER BY (se.enrollment_status = 'current') DESC, se.id DESC LIMIT 1`,
    [studentId, branchId]
  );
  return rows[0] || null;
};

const getStudentRecord = async (req) => {
  const user = req.user;
  if (!user) return null;
  let student = null;
  if (user.student_id) {
    const rows = await query('SELECT * FROM students WHERE id = ? LIMIT 1', [user.student_id]);
    student = rows[0] || null;
  }
  if (!student && user.username) {
    const rows = await query(
      'SELECT * FROM students WHERE LOWER(admission_no) = ? LIMIT 1',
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
    `SELECT branch_id, academic_year_id, class_id, section_id FROM student_enrollments
     WHERE student_id = ? ORDER BY (enrollment_status = 'current') DESC, id DESC LIMIT 1`,
    [student.id]
  );
  const enr = enrollments[0] || {};
  return {
    ...student,
    branch_id: enr.branch_id || user.branch_id || null,
    academic_year_id: enr.academic_year_id || null,
  };
};

const assertHostelGenderMatch = (hostelType, studentGender) => {
  const ht = String(hostelType || 'co-ed').toLowerCase();
  const sg = String(studentGender || '').toLowerCase();
  if (ht === 'co-ed' || !sg) return null;
  if (ht === 'boys' && sg !== 'male' && sg !== 'boy') {
    return `Gender rule violation: Student (${studentGender}) cannot be placed in a Boys hostel`;
  }
  if (ht === 'girls' && sg !== 'female' && sg !== 'girl') {
    return `Gender rule violation: Student (${studentGender}) cannot be placed in a Girls hostel`;
  }
  return null;
};

/**
 * Clean Fee Linkage Hook: posts Room Rent, Caution Deposit, and Mess Fee from Room Type slab
 */
export const generateHostelFeesForAllocation = async (
  dbConn,
  { branchId, academicYearId, allocationId, studentId, bedId, messSubscribed = true, frequency = 'monthly', dueDate = null, includeCautionDeposit = true }
) => {
  const runner = dbConn ? (...args) => dbConn.query(...args).then(([r]) => r) : query;
  const info = await runner(
    `SELECT r.room_number, r.room_type, rt.name AS room_type_name, rt.fee_slab, rt.caution_deposit, rt.mess_monthly_fee
     FROM hostel_beds b
     JOIN hostel_rooms r ON r.id = b.room_id
     LEFT JOIN hostel_room_types rt ON rt.id = r.room_type_id
     WHERE b.id = ? LIMIT 1`,
    [bedId]
  );
  const meta = info[0];
  if (!meta) return [];
  const created = [];
  const defaultDue = dueDate || new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);

  if (Number(meta.fee_slab) > 0) {
    const res = await runner(
      `INSERT INTO hostel_fees (branch_id, academic_year_id, student_id, allocation_id, fee_category, fee_name, amount, due_date, frequency, status, notes)
       VALUES (?, ?, ?, ?, 'room_rent', ?, ?, ?, ?, 'active', ?)`,
      [branchId, academicYearId, studentId, allocationId, `Hostel Room Rent - ${meta.room_type_name || meta.room_type || `Room ${meta.room_number}`}`, Number(meta.fee_slab), defaultDue, frequency, `Auto-linked from Room Type (${frequency})`]
    );
    created.push({ id: res.insertId, category: 'room_rent', amount: Number(meta.fee_slab) });
  }
  if (includeCautionDeposit && Number(meta.caution_deposit) > 0) {
    const res = await runner(
      `INSERT INTO hostel_fees (branch_id, academic_year_id, student_id, allocation_id, fee_category, fee_name, amount, due_date, frequency, status, notes)
       VALUES (?, ?, ?, ?, 'caution_deposit', 'Hostel Caution Deposit (Refundable)', ?, ?, 'one_time', 'active', 'Refundable security deposit on checkout clearance')`,
      [branchId, academicYearId, studentId, allocationId, Number(meta.caution_deposit), defaultDue]
    );
    created.push({ id: res.insertId, category: 'caution_deposit', amount: Number(meta.caution_deposit) });
  }
  if (messSubscribed && Number(meta.mess_monthly_fee) > 0) {
    const res = await runner(
      `INSERT INTO hostel_fees (branch_id, academic_year_id, student_id, allocation_id, fee_category, fee_name, amount, due_date, frequency, status, notes)
       VALUES (?, ?, ?, ?, 'mess_fee', 'Hostel Mess Subscription Fee', ?, ?, 'monthly', 'active', 'Linked with resident mess subscription')`,
      [branchId, academicYearId, studentId, allocationId, Number(meta.mess_monthly_fee), defaultDue]
    );
    created.push({ id: res.insertId, category: 'mess_fee', amount: Number(meta.mess_monthly_fee) });
  }
  return created;
};

// ==========================================
// DASHBOARD & VISUAL OCCUPANCY MATRIX
// ==========================================
export const getHostelDashboard = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'h');
    const params = [...scope.params];
    const [hostels, beds, occupied, pendingPasses, outsideNow, openComplaints, openMaintenance, todaysMovements, unaccountedToday, pendingVisitors] = await Promise.all([
      query(`SELECT COUNT(*) AS count FROM hostel_hostels h WHERE h.status = 'active'${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count, SUM(h.status = 'available') AS available_count FROM hostel_beds h WHERE h.status != 'maintenance'${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_allocations h WHERE h.status = 'active'${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_gate_passes h WHERE h.status = 'pending'${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_gate_passes h WHERE h.status = 'departed'${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_complaints h WHERE h.status IN ('open','in_progress')${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_maintenance h WHERE h.status IN ('open','in_progress')${scope.sql}`, params),
      query(
        `SELECT movement, COUNT(*) AS count FROM hostel_attendance h
         WHERE h.attendance_date = CURRENT_DATE()${scope.sql} GROUP BY movement`,
        params
      ),
      query(`SELECT COUNT(*) AS count FROM hostel_roll_call h WHERE h.roll_date = CURRENT_DATE() AND h.is_unaccounted = 1${scope.sql}`, params),
      query(`SELECT COUNT(*) AS count FROM hostel_visitors h WHERE h.warden_approval_status = 'pending'${scope.sql}`, params),
    ]);
    const movementCounts = Object.fromEntries(todaysMovements.map((row) => [row.movement, Number(row.count)]));
    res.json({
      success: true,
      kpis: {
        hostels: Number(hostels[0]?.count || 0),
        beds: Number(beds[0]?.count || 0),
        available_beds: Number(beds[0]?.available_count || 0),
        active_allocations: Number(occupied[0]?.count || 0),
        pending_gate_passes: Number(pendingPasses[0]?.count || 0),
        outside_campus: Number(outsideNow[0]?.count || 0),
        open_complaints: Number(openComplaints[0]?.count || 0),
        open_maintenance: Number(openMaintenance[0]?.count || 0),
        check_ins_today: movementCounts.in || 0,
        check_outs_today: movementCounts.out || 0,
        unaccounted_absences_today: Number(unaccountedToday[0]?.count || 0),
        pending_visitors: Number(pendingVisitors[0]?.count || 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getOccupancyMatrix = async (req, res, next) => {
  try {
    const scope = buildScopeFilter(req, 'h');
    const hostels = await query(
      `SELECT h.* FROM hostel_hostels h WHERE h.status = 'active'${scope.sql} ORDER BY h.name ASC`,
      scope.params
    );
    const blocks = await query(
      `SELECT b.* FROM hostel_blocks b WHERE b.status = 'active'${buildScopeFilter(req, 'b').sql} ORDER BY b.name ASC`,
      buildScopeFilter(req, 'b').params
    );
    const floors = await query(
      `SELECT f.* FROM hostel_floors f WHERE f.status = 'active'${buildScopeFilter(req, 'f').sql} ORDER BY f.floor_number ASC`,
      buildScopeFilter(req, 'f').params
    );
    const rooms = await query(
      `SELECT r.*, rt.name AS room_type_name, rt.ac_type, rt.fee_slab
       FROM hostel_rooms r LEFT JOIN hostel_room_types rt ON rt.id = r.room_type_id
       WHERE 1=1${buildScopeFilter(req, 'r').sql} ORDER BY r.room_number ASC`,
      buildScopeFilter(req, 'r').params
    );
    const beds = await query(
      `SELECT bd.*, a.id AS allocation_id, a.student_id, a.dietary_preference, a.allergies,
              s.student_name, s.admission_no, s.gender
       FROM hostel_beds bd
       LEFT JOIN hostel_allocations a ON a.bed_id = bd.id AND a.status = 'active'
       LEFT JOIN students s ON s.id = a.student_id
       WHERE 1=1${buildScopeFilter(req, 'bd').sql} ORDER BY bd.bed_number ASC`,
      buildScopeFilter(req, 'bd').params
    );

    const bedsByRoom = {};
    beds.forEach((b) => {
      if (!bedsByRoom[b.room_id]) bedsByRoom[b.room_id] = [];
      bedsByRoom[b.room_id].push(b);
    });
    const roomsByFloor = {};
    rooms.forEach((r) => {
      r.beds = bedsByRoom[r.id] || [];
      if (!roomsByFloor[r.floor_id]) roomsByFloor[r.floor_id] = [];
      roomsByFloor[r.floor_id].push(r);
    });
    const floorsByBlock = {};
    floors.forEach((f) => {
      f.rooms = roomsByFloor[f.id] || [];
      if (!floorsByBlock[f.block_id]) floorsByBlock[f.block_id] = [];
      floorsByBlock[f.block_id].push(f);
    });
    const blocksByHostel = {};
    blocks.forEach((bl) => {
      bl.floors = floorsByBlock[bl.id] || [];
      if (!blocksByHostel[bl.hostel_id]) blocksByHostel[bl.hostel_id] = [];
      blocksByHostel[bl.hostel_id].push(bl);
    });
    const matrix = hostels.map((h) => ({ ...h, blocks: blocksByHostel[h.id] || [] }));

    res.json({ success: true, matrix });
  } catch (error) {
    next(error);
  }
};

export const listHostelStudents = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const search = String(req.query.search || '').trim();
    const like = `%${search}%`;
    const rows = await query(
      `SELECT DISTINCT s.id, s.student_name, s.admission_no, s.gender, se.branch_id,
              c.name AS class_name, sec.name AS section_name
       FROM students s
       JOIN student_enrollments se ON se.student_id = s.id
       LEFT JOIN classes c ON c.id = se.class_id
       LEFT JOIN branch_class_sections sec ON sec.id = se.section_id
       WHERE se.branch_id = ?
         AND (se.academic_year_id = ? OR se.enrollment_status IN ('current','active'))
         AND (? = '' OR s.student_name LIKE ? OR s.admission_no LIKE ? OR CAST(s.id AS CHAR) LIKE ?)
       ORDER BY s.student_name ASC LIMIT 150`,
      [branchId, academicYearId, search, like, like, like]
    );
    res.json({ success: true, students: rows });
  } catch (error) {
    next(error);
  }
};

export const listHostelResource = (resourceName) => async (req, res, next) => {
  try {
    const resource = getResource(resourceName);
    if (!resource) return respondError(res, 404, 'Hostel resource not found');
    const scope = buildScopeFilter(req, 't');
    const filters = [];
    const params = [...scope.params];
    for (const field of resource.fields) {
      if (req.query[field] !== undefined && req.query[field] !== '' && ['status', 'hostel_id', 'block_id', 'floor_id', 'room_id', 'bed_id', 'student_id', 'fee_id', 'meal_type', 'category', 'note_type', 'warden_approval_status'].includes(field)) {
        filters.push(`t.${field} = ?`);
        params.push(req.query[field]);
      }
    }
    const where = [scope.sql.replace(/^\s*AND\s*/, ''), ...filters].filter(Boolean).join(' AND ');

    let selectSql = `SELECT t.* FROM ${resource.table} t`;
    if (resourceName === 'wardens') {
      selectSql = `SELECT t.*, h.name AS hostel_name FROM hostel_wardens t LEFT JOIN hostel_hostels h ON h.id = t.hostel_id`;
    } else if (resourceName === 'blocks') {
      selectSql = `SELECT t.*, h.name AS hostel_name FROM hostel_blocks t LEFT JOIN hostel_hostels h ON h.id = t.hostel_id`;
    } else if (resourceName === 'floors') {
      selectSql = `SELECT t.*, b.name AS block_name, h.name AS hostel_name FROM hostel_floors t LEFT JOIN hostel_blocks b ON b.id = t.block_id LEFT JOIN hostel_hostels h ON h.id = b.hostel_id`;
    } else if (resourceName === 'rooms') {
      selectSql = `SELECT t.*, f.name AS floor_name, b.name AS block_name, h.name AS hostel_name, rt.name AS room_type_name, rt.fee_slab
                   FROM hostel_rooms t
                   LEFT JOIN hostel_floors f ON f.id = t.floor_id
                   LEFT JOIN hostel_blocks b ON b.id = f.block_id
                   LEFT JOIN hostel_hostels h ON h.id = b.hostel_id
                   LEFT JOIN hostel_room_types rt ON rt.id = t.room_type_id`;
    } else if (resourceName === 'beds') {
      selectSql = `SELECT t.*, r.room_number, f.name AS floor_name, b.name AS block_name, h.name AS hostel_name, h.hostel_type
                   FROM hostel_beds t
                   LEFT JOIN hostel_rooms r ON r.id = t.room_id
                   LEFT JOIN hostel_floors f ON f.id = r.floor_id
                   LEFT JOIN hostel_blocks b ON b.id = f.block_id
                   LEFT JOIN hostel_hostels h ON h.id = b.hostel_id`;
    } else if (resourceName === 'allocations') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no, s.gender,
                          bd.bed_number, r.room_number, f.name AS floor_name, b.name AS block_name, h.name AS hostel_name,
                          COALESCE((SELECT SUM(hf.amount) FROM hostel_fees hf WHERE hf.student_id = t.student_id AND hf.status = 'active'), 0) AS total_billed,
                          COALESCE((SELECT SUM(hc.amount) FROM hostel_fee_collections hc WHERE hc.student_id = t.student_id), 0) AS total_paid
                   FROM hostel_allocations t
                   LEFT JOIN students s ON s.id = t.student_id
                   LEFT JOIN hostel_beds bd ON bd.id = t.bed_id
                   LEFT JOIN hostel_rooms r ON r.id = bd.room_id
                   LEFT JOIN hostel_floors f ON f.id = r.floor_id
                   LEFT JOIN hostel_blocks b ON b.id = f.block_id
                   LEFT JOIN hostel_hostels h ON h.id = b.hostel_id`;
    } else if (resourceName === 'gate-passes') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no
                   FROM hostel_gate_passes t
                   LEFT JOIN students s ON s.id = t.student_id`;
    } else if (resourceName === 'visitors') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no, h.name AS hostel_name
                   FROM hostel_visitors t
                   LEFT JOIN students s ON s.id = t.student_id
                   LEFT JOIN hostel_hostels h ON h.id = t.hostel_id`;
    } else if (resourceName === 'fees') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no,
                          COALESCE((SELECT SUM(c.amount) FROM hostel_fee_collections c WHERE c.fee_id = t.id), 0) AS paid,
                          GREATEST(t.amount - COALESCE((SELECT SUM(c.amount) FROM hostel_fee_collections c WHERE c.fee_id = t.id), 0), 0) AS balance
                   FROM hostel_fees t
                   LEFT JOIN students s ON s.id = t.student_id`;
    } else if (resourceName === 'fee-collections') {
      selectSql = `SELECT t.*, f.fee_name, s.student_name, s.admission_no
                   FROM hostel_fee_collections t
                   LEFT JOIN hostel_fees f ON f.id = t.fee_id
                   LEFT JOIN students s ON s.id = t.student_id`;
    } else if (resourceName === 'attendance') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no
                   FROM hostel_attendance t
                   LEFT JOIN students s ON s.id = t.student_id`;
    } else if (resourceName === 'mess') {
      selectSql = `SELECT t.*, h.name AS hostel_name
                   FROM hostel_mess_menu t
                   LEFT JOIN hostel_hostels h ON h.id = t.hostel_id`;
    } else if (resourceName === 'complaints') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no, r.room_number
                   FROM hostel_complaints t
                   LEFT JOIN students s ON s.id = t.student_id
                   LEFT JOIN hostel_rooms r ON r.id = t.room_id`;
    } else if (resourceName === 'maintenance') {
      selectSql = `SELECT t.*, r.room_number, bd.bed_number
                   FROM hostel_maintenance t
                   LEFT JOIN hostel_rooms r ON r.id = t.room_id
                   LEFT JOIN hostel_beds bd ON bd.id = t.bed_id`;
    } else if (resourceName === 'warden-notes') {
      selectSql = `SELECT t.*, s.student_name, s.admission_no, h.name AS hostel_name, b.name AS block_name, u.name AS author_name
                   FROM hostel_warden_notes t
                   LEFT JOIN students s ON s.id = t.student_id
                   LEFT JOIN hostel_hostels h ON h.id = t.hostel_id
                   LEFT JOIN hostel_blocks b ON b.id = t.block_id
                   LEFT JOIN users u ON u.id = t.created_by`;
    }

    const rows = await query(
      `${selectSql}${where ? ` WHERE ${where}` : ''} ORDER BY t.id DESC LIMIT 1000`,
      params
    );
    res.json({ success: true, records: rows });
  } catch (error) {
    next(error);
  }
};

export const createHostelResource = (resourceName) => async (req, res, next) => {
  const resource = getResource(resourceName);
  if (!resource) return respondError(res, 404, 'Hostel resource not found');
  if (['attendance', 'fee-collections'].includes(resourceName)) {
    return respondError(res, 405, 'Use the dedicated workflow for this resource');
  }
  const values = pickFields(req.body, resource.fields);
  for (const field of resource.required) {
    if (values[field] === undefined || values[field] === null || values[field] === '') {
      return respondError(res, 400, `${field} is required`);
    }
  }
  if (resourceName === 'allocations') return createAllocation(req, res, next, values);
  if (resourceName === 'gate-passes') return createGatePass(req, res, next, values);
  if (resourceName === 'beds') values.status = 'available';
  if (resourceName === 'complaints') values.status = 'open';

  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const referenceError = await validateReferences(resource, values, branchId, academicYearId);
    if (referenceError) return respondError(res, 400, referenceError);

    if (values.student_id !== undefined && values.student_id !== null) {
      const stu = await verifyStudentInBranch(null, values.student_id, branchId);
      if (!stu) return respondError(res, 400, 'Student is outside the current branch');
    }
    if (resourceName === 'fees' && values.amount !== undefined && (!Number.isFinite(Number(values.amount)) || Number(values.amount) <= 0)) {
      return respondError(res, 400, 'Fee amount must be greater than zero');
    }
    if (resourceName === 'rooms') {
      if (values.room_type_id) {
        const rts = await query('SELECT name, ac_type, default_capacity FROM hostel_room_types WHERE id = ? LIMIT 1', [values.room_type_id]);
        if (rts.length) {
          if (!values.room_type) values.room_type = `${rts[0].name} (${rts[0].ac_type})`;
          if (!values.capacity) values.capacity = rts[0].default_capacity;
        }
      }
      if (values.capacity !== undefined && (!Number.isInteger(Number(values.capacity)) || Number(values.capacity) < 1)) {
        return respondError(res, 400, 'Room capacity must be a positive whole number');
      }
    }
    if (resourceName === 'fees' && values.allocation_id) {
      const allocations = await query(
        `SELECT student_id FROM hostel_allocations WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
        [values.allocation_id, branchId, academicYearId]
      );
      if (!allocations.length || Number(allocations[0].student_id) !== Number(values.student_id)) {
        return respondError(res, 400, 'Allocation must belong to the selected student and scope');
      }
    }
    if (resourceName === 'beds') {
      const rooms = await query(
        `SELECT room_number, capacity FROM hostel_rooms WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
        [values.room_id, branchId, academicYearId]
      );
      const counts = await query(
        `SELECT COUNT(*) AS count FROM hostel_beds WHERE room_id = ? AND branch_id = ? AND academic_year_id = ?`,
        [values.room_id, branchId, academicYearId]
      );
      if (!rooms.length) return respondError(res, 400, 'Room is outside the current scope');
      if (Number(counts[0]?.count || 0) >= Number(rooms[0].capacity)) {
        return respondError(res, 409, 'Room has reached its configured bed capacity');
      }
      if (!values.label) values.label = `${rooms[0].room_number}-${values.bed_number}`;
    }

    const columns = [...Object.keys(values), 'branch_id', 'academic_year_id'];
    const params = [...Object.values(values), branchId, academicYearId];
    if (['mess', 'visitors', 'warden-notes', 'maintenance'].includes(resourceName)) {
      columns.push(resourceName === 'maintenance' ? 'reported_by' : 'created_by');
      params.push(req.user.id);
    }
    const columnSql = columns.map((column) => `\`${column}\``).join(', ');
    const placeholders = columns.map(() => '?').join(', ');
    const result = await query(
      `INSERT INTO ${resource.table} (${columnSql}) VALUES (${placeholders})`,
      params
    );
    const record = await getScopedRecord(req, resource.table, result.insertId);
    res.status(201).json({ success: true, record });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return respondError(res, 409, 'A record with the same unique value already exists');
    next(error);
  }
};

const createAllocation = async (req, res, next, values) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const studentId = sanitizeScopeId(values.student_id);
    const bedId = sanitizeScopeId(values.bed_id);
    if (!studentId || !bedId) return respondError(res, 400, 'A valid student and bed are required');

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const student = await verifyStudentInBranch(connection, studentId, branchId);
    if (!student) {
      await connection.rollback();
      return respondError(res, 400, 'Student is outside the current branch');
    }

    const [beds] = await connection.query(
      `SELECT bd.id, bd.status, h.hostel_type, h.name AS hostel_name
       FROM hostel_beds bd
       JOIN hostel_rooms r ON r.id = bd.room_id
       JOIN hostel_floors f ON f.id = r.floor_id
       JOIN hostel_blocks b ON b.id = f.block_id
       JOIN hostel_hostels h ON h.id = b.hostel_id
       WHERE bd.id = ? AND bd.branch_id = ? AND bd.academic_year_id = ? FOR UPDATE`,
      [bedId, branchId, academicYearId]
    );
    if (!beds.length || beds[0].status !== 'available') {
      await connection.rollback();
      return respondError(res, 409, 'The selected bed is not available in this scope');
    }

    const genderError = assertHostelGenderMatch(beds[0].hostel_type, student.gender);
    if (genderError) {
      await connection.rollback();
      return respondError(res, 409, genderError);
    }

    const [activeByBed] = await connection.query(
      `SELECT id FROM hostel_allocations WHERE bed_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [bedId, branchId, academicYearId]
    );
    const [activeByStudent] = await connection.query(
      `SELECT id FROM hostel_allocations WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [studentId, branchId, academicYearId]
    );
    if (activeByBed.length || activeByStudent.length) {
      await connection.rollback();
      return respondError(res, 409, activeByBed.length ? 'The bed already has an active allocation' : 'Student already has an active hostel bed allocation');
    }

    const messSubscribed = values.mess_subscribed === undefined ? 1 : (Number(values.mess_subscribed) ? 1 : 0);
    const [insert] = await connection.query(
      `INSERT INTO hostel_allocations
       (branch_id, academic_year_id, student_id, bed_id, academic_term, dietary_preference, allergies, mess_subscribed, start_date, end_date, status, checkout_status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'active', ?, ?)`,
      [
        branchId, academicYearId, studentId, bedId,
        values.academic_term || null,
        values.dietary_preference || 'veg',
        values.allergies || null,
        messSubscribed,
        values.start_date, values.end_date || null, values.notes || null, req.user.id,
      ]
    );
    await connection.query('UPDATE hostel_beds SET status = ? WHERE id = ?', ['occupied', bedId]);

    let generatedFees = [];
    if (req.body.auto_generate_fees !== false) {
      generatedFees = await generateHostelFeesForAllocation(connection, {
        branchId,
        academicYearId,
        allocationId: insert.insertId,
        studentId,
        bedId,
        messSubscribed: Boolean(messSubscribed),
      });
    }

    await connection.commit();
    const record = await getScopedRecord(req, 'hostel_allocations', insert.insertId);
    res.status(201).json({ success: true, record, generated_fees: generatedFees });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

// ==========================================
// TRANSFER / EXCHANGE REQUESTS & CHECKOUT CLEARANCE
// ==========================================
export const listTransferRequests = async (req, res, next) => {
  try {
    if (STUDENT_PARENT_ROLES.includes(req.user.role)) {
      const student = await getStudentRecord(req);
      if (!student) return respondError(res, 404, 'Student profile not found');
      const rows = await query(
        `SELECT tr.*, bd.bed_number AS target_bed_number, r.room_number AS target_room_number, h.name AS target_hostel_name
         FROM hostel_transfer_requests tr
         LEFT JOIN hostel_beds bd ON bd.id = tr.target_bed_id
         LEFT JOIN hostel_rooms r ON r.id = bd.room_id
         LEFT JOIN hostel_floors f ON f.id = r.floor_id
         LEFT JOIN hostel_blocks b ON b.id = f.block_id
         LEFT JOIN hostel_hostels h ON h.id = b.hostel_id
         WHERE tr.student_id = ? ORDER BY tr.id DESC LIMIT 50`,
        [student.id]
      );
      return res.json({ success: true, records: rows });
    }
    const scope = buildScopeFilter(req, 'tr');
    const rows = await query(
      `SELECT tr.*, s.student_name, s.admission_no, s.gender,
              bd.bed_number AS target_bed_number, r.room_number AS target_room_number, h.name AS target_hostel_name
       FROM hostel_transfer_requests tr
       JOIN students s ON s.id = tr.student_id
       LEFT JOIN hostel_beds bd ON bd.id = tr.target_bed_id
       LEFT JOIN hostel_rooms r ON r.id = bd.room_id
       LEFT JOIN hostel_floors f ON f.id = r.floor_id
       LEFT JOIN hostel_blocks b ON b.id = f.block_id
       LEFT JOIN hostel_hostels h ON h.id = b.hostel_id
       WHERE 1=1 ${scope.sql} ORDER BY (tr.status = 'pending') DESC, tr.id DESC LIMIT 500`,
      scope.params
    );
    res.json({ success: true, records: rows });
  } catch (error) { next(error); }
};

export const createTransferRequest = async (req, res, next) => {
  try {
    const { request_type = 'transfer', target_bed_id, reason, student_id: bodyStuId } = req.body;
    if (!['transfer', 'exchange', 'vacate'].includes(request_type)) {
      return respondError(res, 400, 'request_type must be transfer, exchange, or vacate');
    }

    let student;
    let branchId;
    let academicYearId;
    if (STUDENT_PARENT_ROLES.includes(req.user.role)) {
      student = await getStudentRecord(req);
      if (!student) return respondError(res, 404, 'Student profile not found');
      branchId = student.branch_id;
      academicYearId = student.academic_year_id || sanitizeScopeId(req.scope?.academicYearId);
    } else {
      const scoped = await resolveResourceScope(req);
      if (scoped.error) return respondError(res, 400, scoped.error);
      branchId = scoped.branchId;
      academicYearId = scoped.academicYearId;
      student = await verifyStudentInBranch(null, sanitizeScopeId(bodyStuId), branchId);
      if (!student) return respondError(res, 400, 'Student not found in branch scope');
    }

    const activeAllocs = await query(
      `SELECT id FROM hostel_allocations WHERE student_id = ? AND branch_id = ? AND status = 'active' LIMIT 1`,
      [student.id, branchId]
    );
    if (!activeAllocs.length) return respondError(res, 409, 'Student has no active hostel allocation');
    if (request_type !== 'vacate' && !sanitizeScopeId(target_bed_id)) {
      return respondError(res, 400, 'Target bed is required for room transfer or exchange');
    }

    const ins = await query(
      `INSERT INTO hostel_transfer_requests (branch_id, academic_year_id, student_id, current_allocation_id, request_type, target_bed_id, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, academicYearId, student.id, activeAllocs[0].id, request_type, sanitizeScopeId(target_bed_id) || null, reason || null, req.user.id]
    );
    res.status(201).json({ success: true, id: ins.insertId });
  } catch (error) { next(error); }
};

export const reviewTransferRequest = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) { connection.release(); return respondError(res, 400, error); }
    const { status, review_notes } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      connection.release();
      return respondError(res, 400, 'Decision must be approved or rejected');
    }

    await connection.beginTransaction();
    const [reqs] = await connection.query(
      `SELECT tr.*, s.gender FROM hostel_transfer_requests tr JOIN students s ON s.id = tr.student_id
       WHERE tr.id = ? AND tr.branch_id = ? AND tr.academic_year_id = ? FOR UPDATE`,
      [req.params.id, branchId, academicYearId]
    );
    const reqRow = reqs[0];
    if (!reqRow || reqRow.status !== 'pending') {
      await connection.rollback();
      connection.release();
      return respondError(res, 404, 'Pending transfer request not found');
    }

    if (status === 'approved') {
      if (reqRow.request_type === 'vacate' && reqRow.current_allocation_id) {
        await connection.query(
          `UPDATE hostel_allocations SET checkout_status = 'pending_clearance' WHERE id = ?`,
          [reqRow.current_allocation_id]
        );
      } else if (reqRow.target_bed_id && reqRow.current_allocation_id) {
        const [targetBeds] = await connection.query(
          `SELECT bd.id, bd.status, h.hostel_type
           FROM hostel_beds bd
           JOIN hostel_rooms r ON r.id = bd.room_id
           JOIN hostel_floors f ON f.id = r.floor_id
           JOIN hostel_blocks b ON b.id = f.block_id
           JOIN hostel_hostels h ON h.id = b.hostel_id
           WHERE bd.id = ? AND bd.branch_id = ? AND bd.academic_year_id = ? FOR UPDATE`,
          [reqRow.target_bed_id, branchId, academicYearId]
        );
        if (!targetBeds.length || targetBeds[0].status !== 'available') {
          await connection.rollback();
          connection.release();
          return respondError(res, 409, 'Target bed is no longer available');
        }
        const genderError = assertHostelGenderMatch(targetBeds[0].hostel_type, reqRow.gender);
        if (genderError) {
          await connection.rollback();
          connection.release();
          return respondError(res, 409, genderError);
        }
        const [curAllocs] = await connection.query('SELECT bed_id FROM hostel_allocations WHERE id = ? FOR UPDATE', [reqRow.current_allocation_id]);
        if (curAllocs.length) {
          await connection.query("UPDATE hostel_beds SET status = 'available' WHERE id = ?", [curAllocs[0].bed_id]);
          await connection.query('UPDATE hostel_allocations SET bed_id = ? WHERE id = ?', [reqRow.target_bed_id, reqRow.current_allocation_id]);
          await connection.query("UPDATE hostel_beds SET status = 'occupied' WHERE id = ?", [reqRow.target_bed_id]);
        }
      }
    }

    await connection.query(
      `UPDATE hostel_transfer_requests SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_notes = ? WHERE id = ?`,
      [status, req.user.id, review_notes || null, reqRow.id]
    );
    await connection.commit();
    connection.release();
    res.json({ success: true });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    connection.release();
    next(error);
  }
};

export const updateAllocation = async (req, res, next) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const id = sanitizeScopeId(req.params.id);
    const status = req.body.status || 'completed';
    if (!['completed', 'cancelled'].includes(status)) return respondError(res, 400, 'Allocation status must be completed or cancelled');

    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [allocations] = await connection.query(
      `SELECT id, student_id, bed_id, status FROM hostel_allocations
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? FOR UPDATE`,
      [id, branchId, academicYearId]
    );
    if (!allocations.length) {
      await connection.rollback();
      return respondError(res, 404, 'Hostel allocation not found');
    }
    if (allocations[0].status !== 'active') {
      await connection.rollback();
      return respondError(res, 409, 'Only active allocations can be ended');
    }

    const damageCharge = Number(req.body.damage_charge || 0) || 0;
    const assetDamageCheck = req.body.asset_damage_check || 'All room furniture & keys verified intact';
    const duesVerified = req.body.dues_verified === undefined ? true : Boolean(req.body.dues_verified);

    // Check outstanding hostel dues
    const [dueRows] = await connection.query(
      `SELECT COALESCE(SUM(f.amount), 0) - COALESCE((SELECT SUM(c.amount) FROM hostel_fee_collections c WHERE c.student_id = ? AND c.branch_id = ? AND c.academic_year_id = ?), 0) AS balance
       FROM hostel_fees f WHERE f.student_id = ? AND f.branch_id = ? AND f.academic_year_id = ? AND f.status = 'active'`,
      [allocations[0].student_id, branchId, academicYearId, allocations[0].student_id, branchId, academicYearId]
    );
    const pendingBalance = Math.max(Number(dueRows[0]?.balance || 0), 0);
    if (req.body.require_zero_dues && pendingBalance > 0) {
      await connection.rollback();
      return respondError(res, 409, `Cannot clear checkout: Student has ₹${pendingBalance.toFixed(2)} in pending hostel/mess dues.`);
    }

    if (damageCharge > 0) {
      await connection.query(
        `INSERT INTO hostel_fees (branch_id, academic_year_id, student_id, allocation_id, fee_category, fee_name, amount, due_date, frequency, status, notes)
         VALUES (?, ?, ?, ?, 'damage_charge', 'Hostel Asset Damage / Checkout Recovery', ?, CURRENT_DATE(), 'one_time', 'active', ?)`,
        [branchId, academicYearId, allocations[0].student_id, id, damageCharge, assetDamageCheck]
      );
    }

    await connection.query(
      `UPDATE hostel_allocations
       SET status = ?, checkout_status = ?, end_date = COALESCE(?, CURRENT_DATE()),
           asset_damage_check = ?, damage_charge = ?, dues_verified = ?, cleared_by = ?, cleared_at = NOW(),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        status, status === 'completed' ? 'cleared' : 'cancelled',
        req.body.end_date || null, assetDamageCheck, damageCharge, duesVerified ? 1 : 0, req.user.id,
        req.body.notes || null, id,
      ]
    );
    await connection.query(
      `UPDATE hostel_beds SET status = 'available' WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
      [allocations[0].bed_id, branchId, academicYearId]
    );
    await connection.commit();
    res.json({ success: true, record: await getScopedRecord(req, 'hostel_allocations', id), pending_balance: pendingBalance });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

// ==========================================
// MESS ATTENDANCE & NIGHT ROLL-CALL
// ==========================================
export const getMessAttendance = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const mealType = req.query.meal_type || 'breakfast';
    const hostelId = sanitizeScopeId(req.query.hostel_id);

    let sql = `
      SELECT a.student_id, s.student_name, s.admission_no, a.dietary_preference, a.allergies,
             h.id AS hostel_id, h.name AS hostel_name, r.room_number,
             ma.status AS meal_status, ma.notes AS meal_notes
      FROM hostel_allocations a
      JOIN students s ON s.id = a.student_id
      JOIN hostel_beds bd ON bd.id = a.bed_id
      JOIN hostel_rooms r ON r.id = bd.room_id
      JOIN hostel_floors f ON f.id = r.floor_id
      JOIN hostel_blocks b ON b.id = f.block_id
      JOIN hostel_hostels h ON h.id = b.hostel_id
      LEFT JOIN hostel_mess_attendance ma ON ma.student_id = a.student_id AND ma.attendance_date = ? AND ma.meal_type = ?
      WHERE a.branch_id = ? AND a.academic_year_id = ? AND a.status = 'active' AND a.mess_subscribed = 1
    `;
    const params = [date, mealType, branchId, academicYearId];
    if (hostelId) { sql += ' AND h.id = ?'; params.push(hostelId); }
    sql += ' ORDER BY h.name, r.room_number, s.student_name';

    const students = await query(sql, params);
    res.json({ success: true, date, meal_type: mealType, students });
  } catch (error) { next(error); }
};

export const markMessAttendance = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const date = req.body.date || new Date().toISOString().slice(0, 10);
    const mealType = req.body.meal_type || 'breakfast';
    if (!['breakfast', 'lunch', 'snacks', 'dinner'].includes(mealType)) {
      return respondError(res, 400, 'Invalid meal_type');
    }
    const records = Array.isArray(req.body.records)
      ? req.body.records
      : (req.body.student_id ? [{ student_id: req.body.student_id, hostel_id: req.body.hostel_id, status: req.body.status, notes: req.body.notes }] : []);

    let saved = 0;
    for (const rec of records) {
      const sid = sanitizeScopeId(rec.student_id);
      if (!sid || !['present', 'skipped'].includes(rec.status)) continue;
      await query(
        `INSERT INTO hostel_mess_attendance (branch_id, academic_year_id, hostel_id, student_id, attendance_date, meal_type, status, marked_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), marked_by = VALUES(marked_by), notes = VALUES(notes)`,
        [branchId, academicYearId, sanitizeScopeId(rec.hostel_id) || null, sid, date, mealType, rec.status, req.user.id, rec.notes || null]
      );
      saved += 1;
    }
    res.json({ success: true, saved_count: saved });
  } catch (error) { next(error); }
};

export const getNightRollCall = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const hostelId = sanitizeScopeId(req.query.hostel_id);
    const blockId = sanitizeScopeId(req.query.block_id);
    const floorId = sanitizeScopeId(req.query.floor_id);

    let sql = `
      SELECT a.student_id, a.bed_id, s.student_name, s.admission_no, s.father_phone,
             h.id AS hostel_id, h.name AS hostel_name, b.id AS block_id, b.name AS block_name,
             f.id AS floor_id, f.name AS floor_name, r.room_number, bd.bed_number,
             rc.status AS roll_status, rc.is_unaccounted, rc.remarks AS roll_remarks, rc.marked_at,
             gp.id AS active_gate_pass_id, gp.status AS gate_pass_status, gp.pass_type
      FROM hostel_allocations a
      JOIN students s ON s.id = a.student_id
      JOIN hostel_beds bd ON bd.id = a.bed_id
      JOIN hostel_rooms r ON r.id = bd.room_id
      JOIN hostel_floors f ON f.id = r.floor_id
      JOIN hostel_blocks b ON b.id = f.block_id
      JOIN hostel_hostels h ON h.id = b.hostel_id
      LEFT JOIN hostel_roll_call rc ON rc.student_id = a.student_id AND rc.roll_date = ?
      LEFT JOIN hostel_gate_passes gp ON gp.student_id = a.student_id AND gp.status IN ('approved','departed')
        AND ? BETWEEN DATE(gp.departure_at) AND DATE(gp.expected_return_at)
      WHERE a.branch_id = ? AND a.academic_year_id = ? AND a.status = 'active'
    `;
    const params = [date, date, branchId, academicYearId];
    if (hostelId) { sql += ' AND h.id = ?'; params.push(hostelId); }
    if (blockId) { sql += ' AND b.id = ?'; params.push(blockId); }
    if (floorId) { sql += ' AND f.id = ?'; params.push(floorId); }
    sql += ' ORDER BY h.name, b.name, f.floor_number, r.room_number, s.student_name';

    const students = await query(sql, params);
    res.json({ success: true, date, students });
  } catch (error) { next(error); }
};

export const markNightRollCall = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const date = req.body.date || new Date().toISOString().slice(0, 10);
    const records = Array.isArray(req.body.records)
      ? req.body.records
      : (req.body.student_id ? [req.body] : []);

    let saved = 0;
    const unaccountedStudents = [];

    for (const rec of records) {
      const sid = sanitizeScopeId(rec.student_id);
      if (!sid || !['present', 'absent', 'on_outpass'].includes(rec.status)) continue;

      let isUnaccounted = 0;
      if (rec.status === 'absent') {
        const activePasses = await query(
          `SELECT id FROM hostel_gate_passes
           WHERE student_id = ? AND branch_id = ? AND status IN ('approved','departed')
             AND ? BETWEEN DATE(departure_at) AND DATE(expected_return_at)
           LIMIT 1`,
          [sid, branchId, date]
        );
        if (!activePasses.length) {
          isUnaccounted = 1;
          unaccountedStudents.push(sid);
        }
      }

      await query(
        `INSERT INTO hostel_roll_call
         (branch_id, academic_year_id, roll_date, hostel_id, block_id, floor_id, student_id, bed_id, status, is_unaccounted, remarks, marked_by, marked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE status = VALUES(status), is_unaccounted = VALUES(is_unaccounted), remarks = VALUES(remarks), marked_by = VALUES(marked_by), marked_at = NOW()`,
        [
          branchId, academicYearId, date,
          sanitizeScopeId(rec.hostel_id) || null,
          sanitizeScopeId(rec.block_id) || null,
          sanitizeScopeId(rec.floor_id) || null,
          sid, sanitizeScopeId(rec.bed_id) || null, rec.status, isUnaccounted, rec.remarks || null, req.user.id,
        ]
      );
      saved += 1;

      if (isUnaccounted) {
        await sendToStudent(sid, {
          title: 'Urgent Hostel Roll-Call Alert',
          body: `Resident student was marked absent without an approved outpass during night roll-call on ${date}.`,
          data: { type: 'hostel_roll_call_alert', date, student_id: sid },
        });
      }
    }

    res.json({ success: true, saved_count: saved, unaccounted_count: unaccountedStudents.length, unaccounted_student_ids: unaccountedStudents });
  } catch (error) { next(error); }
};

// ==========================================
// DIGITAL GATE PASS WORKFLOW & HOSTEL VISITORS
// ==========================================
const createGatePass = async (req, res, next, values) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const studentId = sanitizeScopeId(values.student_id);
    const stu = studentId ? await verifyStudentInBranch(null, studentId, branchId) : null;
    if (!studentId || !stu) return respondError(res, 400, 'Student is outside the current branch');
    const departureAt = new Date(values.departure_at);
    const returnAt = new Date(values.expected_return_at);
    if (Number.isNaN(departureAt.getTime()) || Number.isNaN(returnAt.getTime()) || returnAt <= departureAt) {
      return respondError(res, 400, 'Expected return must be later than departure');
    }
    const allocations = await query(
      `SELECT id FROM hostel_allocations WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' LIMIT 1`,
      [studentId, branchId, academicYearId]
    );
    if (!allocations.length) return respondError(res, 409, 'Only students with an active hostel allocation can request a pass');
    const result = await query(
      `INSERT INTO hostel_gate_passes
       (branch_id, academic_year_id, student_id, pass_type, reason, departure_at, expected_return_at, parent_consent_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branchId, academicYearId, studentId,
        values.pass_type || 'day_outing',
        String(values.reason).trim(), values.departure_at, values.expected_return_at,
        values.parent_consent_status || 'pending',
      ]
    );
    const record = await getScopedRecord(req, 'hostel_gate_passes', result.insertId);
    res.status(201).json({ success: true, record });
  } catch (error) {
    next(error);
  }
};

export const recordParentConsent = async (req, res, next) => {
  try {
    const decision = req.body.consent || req.body.status;
    if (!['approved', 'rejected'].includes(decision)) {
      return respondError(res, 400, 'Parent consent must be approved or rejected');
    }
    if (STUDENT_PARENT_ROLES.includes(req.user.role)) {
      const student = await getStudentRecord(req);
      if (!student) return respondError(res, 404, 'Student profile not found');
      const result = await query(
        `UPDATE hostel_gate_passes SET parent_consent_status = ?, parent_consent_at = NOW(), parent_consent_by = ?
         WHERE id = ? AND student_id = ? AND status = 'pending'`,
        [decision, req.user.id, req.params.id, student.id]
      );
      if (!result.affectedRows) return respondError(res, 404, 'Pending gate pass not found for student');
      return res.json({ success: true });
    }
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const result = await query(
      `UPDATE hostel_gate_passes SET parent_consent_status = ?, parent_consent_at = NOW(), parent_consent_by = ?
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'pending'`,
      [decision, req.user.id, req.params.id, branchId, academicYearId]
    );
    if (!result.affectedRows) return respondError(res, 404, 'Pending gate pass not found');
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const reviewGatePass = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const status = req.body.status;
    if (!['approved', 'rejected'].includes(status)) return respondError(res, 400, 'Gate pass decision must be approved or rejected');

    const rows = await query(
      `SELECT id, student_id, parent_consent_status, reason FROM hostel_gate_passes
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'pending'`,
      [req.params.id, branchId, academicYearId]
    );
    if (!rows.length) return respondError(res, 409, 'Gate pass is not pending or is outside the current scope');
    if (status === 'approved' && rows[0].parent_consent_status === 'rejected') {
      return respondError(res, 409, 'Cannot approve outpass because parent consent was rejected');
    }

    await query(
      `UPDATE hostel_gate_passes
       SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_note = ?
       WHERE id = ?`,
      [status, req.user.id, req.body.review_note || null, rows[0].id]
    );
    await sendToStudent(rows[0].student_id, {
      title: `Hostel Gate Pass ${status === 'approved' ? 'Approved' : 'Rejected'}`,
      body: `Your outpass (${rows[0].reason}) has been ${status} by the Warden.`,
      data: { type: 'hostel_gate_pass', pass_id: rows[0].id, status },
    });
    res.json({ success: true, record: await getScopedRecord(req, 'hostel_gate_passes', req.params.id) });
  } catch (error) {
    next(error);
  }
};

export const checkoutGatePass = async (req, res, next) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [passes] = await connection.query(
      `SELECT id, student_id, reason FROM hostel_gate_passes
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'approved' FOR UPDATE`,
      [req.params.id, branchId, academicYearId]
    );
    if (!passes.length) {
      await connection.rollback();
      return respondError(res, 409, 'Only an approved gate pass can be checked out at the gate');
    }
    await connection.query(
      `UPDATE hostel_gate_passes SET status = 'departed', actual_departure_at = CURRENT_TIMESTAMP, checkout_by = ? WHERE id = ?`,
      [req.user.id, passes[0].id]
    );
    await connection.query(
      `INSERT INTO hostel_attendance (branch_id, academic_year_id, student_id, attendance_date, movement, movement_time, recorded_by, remarks)
       VALUES (?, ?, ?, CURRENT_DATE(), 'out', CURRENT_TIMESTAMP, ?, ?)`,
      [branchId, academicYearId, passes[0].student_id, req.user.id, `Security Gate Outpass #${passes[0].id}`]
    );
    await connection.commit();
    await sendToStudent(passes[0].student_id, {
      title: 'Hostel Gate Check-Out Recorded',
      body: `Resident student checked out at security gate for approved outpass (${passes[0].reason}).`,
      data: { type: 'hostel_checkout', pass_id: passes[0].id },
    });
    res.json({ success: true, record: await getScopedRecord(req, 'hostel_gate_passes', req.params.id) });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

export const completeGatePass = async (req, res, next) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [passes] = await connection.query(
      `SELECT id, student_id, reason FROM hostel_gate_passes
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'departed' FOR UPDATE`,
      [req.params.id, branchId, academicYearId]
    );
    if (!passes.length) {
      await connection.rollback();
      return respondError(res, 409, 'Only a departed gate pass can be completed upon return');
    }
    await connection.query(
      `UPDATE hostel_gate_passes SET status = 'completed', actual_return_at = CURRENT_TIMESTAMP, checkin_by = ? WHERE id = ?`,
      [req.user.id, passes[0].id]
    );
    await connection.query(
      `INSERT INTO hostel_attendance
       (branch_id, academic_year_id, student_id, attendance_date, movement, movement_time, recorded_by, remarks)
       VALUES (?, ?, ?, CURRENT_DATE(), 'in', CURRENT_TIMESTAMP, ?, ?)`,
      [branchId, academicYearId, passes[0].student_id, req.user.id, `Security Gate Return #${passes[0].id}`]
    );
    await connection.commit();
    await sendToStudent(passes[0].student_id, {
      title: 'Hostel Gate Check-In Recorded',
      body: `Resident student safely returned and checked in at the hostel gate.`,
      data: { type: 'hostel_checkin', pass_id: passes[0].id },
    });
    res.json({ success: true, record: await getScopedRecord(req, 'hostel_gate_passes', req.params.id) });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

export const reviewHostelVisitor = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const decision = req.body.status;
    if (!['approved', 'rejected'].includes(decision)) return respondError(res, 400, 'Approval decision must be approved or rejected');
    const resUp = await query(
      `UPDATE hostel_visitors SET warden_approval_status = ?, approved_by = ? WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
      [decision, req.user.id, req.params.id, branchId, academicYearId]
    );
    if (!resUp.affectedRows) return respondError(res, 404, 'Hostel visitor record not found');
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const exitHostelVisitor = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const resUp = await query(
      `UPDATE hostel_visitors SET exit_time = CURRENT_TIMESTAMP WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
      [req.params.id, branchId, academicYearId]
    );
    if (!resUp.affectedRows) return respondError(res, 404, 'Hostel visitor record not found');
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const createHostelMovement = async (req, res, next) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const studentId = sanitizeScopeId(req.body.student_id);
    const movement = req.body.movement;
    if (!studentId || !['in', 'out'].includes(movement)) return respondError(res, 400, 'A valid student and in/out movement are required');
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [allocations] = await connection.query(
      `SELECT id FROM hostel_allocations WHERE student_id = ? AND branch_id = ?
       AND academic_year_id = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
      [studentId, branchId, academicYearId]
    );
    if (!allocations.length) {
      await connection.rollback();
      return respondError(res, 409, 'Student does not have an active hostel allocation');
    }
    const [latest] = await connection.query(
      `SELECT movement FROM hostel_attendance
       WHERE student_id = ? AND branch_id = ? AND academic_year_id = ?
       ORDER BY movement_time DESC, id DESC LIMIT 1 FOR UPDATE`,
      [studentId, branchId, academicYearId]
    );
    if (latest[0]?.movement === movement) {
      await connection.rollback();
      return respondError(res, 409, `Student is already marked ${movement === 'in' ? 'inside' : 'outside'}`);
    }

    let passId = null;
    if (movement === 'out') {
      const [passes] = await connection.query(
        `SELECT id FROM hostel_gate_passes
         WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'approved'
           AND departure_at <= DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 2 HOUR)
           AND expected_return_at > CURRENT_TIMESTAMP
         ORDER BY departure_at ASC LIMIT 1 FOR UPDATE`,
        [studentId, branchId, academicYearId]
      );
      if (!passes.length) {
        await connection.rollback();
        return respondError(res, 409, 'Student needs an approved gate pass valid for departure');
      }
      passId = passes[0].id;
      await connection.query(
        `UPDATE hostel_gate_passes SET status = 'departed', actual_departure_at = CURRENT_TIMESTAMP, checkout_by = ? WHERE id = ?`,
        [req.user.id, passId]
      );
    } else if (latest[0]?.movement === 'out') {
      const [passes] = await connection.query(
        `SELECT id FROM hostel_gate_passes
         WHERE student_id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'departed'
         ORDER BY actual_departure_at DESC, id DESC LIMIT 1 FOR UPDATE`,
        [studentId, branchId, academicYearId]
      );
      if (passes.length) {
        passId = passes[0].id;
        await connection.query(
          `UPDATE hostel_gate_passes SET status = 'completed', actual_return_at = CURRENT_TIMESTAMP, checkin_by = ? WHERE id = ?`,
          [req.user.id, passId]
        );
      }
    }

    const [result] = await connection.query(
      `INSERT INTO hostel_attendance
       (branch_id, academic_year_id, student_id, attendance_date, movement, movement_time, recorded_by, remarks)
       VALUES (?, ?, ?, CURRENT_DATE(), ?, CURRENT_TIMESTAMP, ?, ?)`,
      [branchId, academicYearId, studentId, movement, req.user.id, req.body.remarks || null]
    );
    await connection.commit();
    res.status(201).json({ success: true, record: { id: result.insertId, student_id: studentId, movement, gate_pass_id: passId } });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

export const updateHostelResource = (resourceName) => async (req, res, next) => {
  const resource = getResource(resourceName);
  if (!resource) return respondError(res, 404, 'Hostel resource not found');
  if (['allocations', 'gate-passes', 'fee-collections', 'attendance'].includes(resourceName)) {
    return respondError(res, 405, 'Use the dedicated workflow for this resource');
  }
  try {
    const previous = await getScopedRecord(req, resource.table, req.params.id);
    if (!previous) return respondError(res, 404, 'Hostel record not found');
    const values = pickFields(req.body, resource.fields);
    if (!Object.keys(values).length) return respondError(res, 400, 'No supported fields to update');
    if (resourceName === 'beds' && values.status === 'occupied') {
      return respondError(res, 400, 'Beds become occupied only through a student allocation');
    }
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const referenceError = await validateReferences(resource, values, branchId, academicYearId);
    if (referenceError) return respondError(res, 400, referenceError);
    if (resourceName === 'beds' && previous.status === 'occupied' && values.status && values.status !== 'occupied') {
      return respondError(res, 409, 'End the active allocation before changing an occupied bed status');
    }
    if (resourceName === 'rooms' && values.capacity !== undefined) {
      const beds = await query(
        'SELECT COUNT(*) AS count FROM hostel_beds WHERE room_id = ? AND branch_id = ? AND academic_year_id = ?',
        [req.params.id, branchId, academicYearId]
      );
      if (!Number.isInteger(Number(values.capacity)) || Number(values.capacity) < Number(beds[0]?.count || 0)) {
        return respondError(res, 409, 'Room capacity cannot be less than the number of configured beds');
      }
    }
    if (resourceName === 'fees' && values.amount !== undefined) {
      const collections = await query('SELECT COALESCE(SUM(amount), 0) AS paid FROM hostel_fee_collections WHERE fee_id = ?', [req.params.id]);
      if (Number(values.amount) < Number(collections[0]?.paid || 0)) {
        return respondError(res, 409, 'Fee amount cannot be less than the amount already collected');
      }
    }
    if (resourceName === 'complaints' && values.status === 'resolved' && !previous.resolved_at) {
      values.resolved_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
    }
    if (resourceName === 'maintenance' && values.status === 'completed' && !previous.completed_at) {
      values.completed_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
    }

    const assignments = Object.keys(values).map((field) => `\`${field}\` = ?`).join(', ');
    await query(
      `UPDATE ${resource.table} SET ${assignments}, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND branch_id = ? AND academic_year_id = ?`,
      [...Object.values(values), req.params.id, branchId, academicYearId]
    );
    res.json({ success: true, record: await getScopedRecord(req, resource.table, req.params.id) });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return respondError(res, 409, 'A record with the same unique value already exists');
    next(error);
  }
};

export const generateFeeForAllocation = async (req, res, next) => {
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const allocId = sanitizeScopeId(req.body.allocation_id);
    if (!allocId) return respondError(res, 400, 'allocation_id is required');
    const rows = await query(
      `SELECT id, student_id, bed_id, mess_subscribed FROM hostel_allocations
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' LIMIT 1`,
      [allocId, branchId, academicYearId]
    );
    if (!rows.length) return respondError(res, 404, 'Active allocation not found');
    const created = await generateHostelFeesForAllocation(null, {
      branchId,
      academicYearId,
      allocationId: rows[0].id,
      studentId: rows[0].student_id,
      bedId: rows[0].bed_id,
      messSubscribed: Boolean(rows[0].mess_subscribed),
      frequency: req.body.frequency || 'monthly',
      dueDate: req.body.due_date || null,
      includeCautionDeposit: Boolean(req.body.include_caution_deposit),
    });
    res.status(201).json({ success: true, generated_fees: created });
  } catch (error) { next(error); }
};

export const collectHostelFee = async (req, res, next) => {
  let connection;
  try {
    const { branchId, academicYearId, error } = await resolveResourceScope(req);
    if (error) return respondError(res, 400, error);
    const feeId = sanitizeScopeId(req.body.fee_id);
    const amount = Number(req.body.amount);
    if (!feeId || !Number.isFinite(amount) || amount <= 0) return respondError(res, 400, 'A valid fee and positive collection amount are required');
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [fees] = await connection.query(
      `SELECT id, student_id, amount FROM hostel_fees
       WHERE id = ? AND branch_id = ? AND academic_year_id = ? AND status = 'active' FOR UPDATE`,
      [feeId, branchId, academicYearId]
    );
    if (!fees.length) {
      await connection.rollback();
      return respondError(res, 404, 'Active Hostel fee not found');
    }
    const [totals] = await connection.query(`SELECT COALESCE(SUM(amount), 0) AS paid FROM hostel_fee_collections WHERE fee_id = ?`, [feeId]);
    const balance = Number(fees[0].amount) - Number(totals[0].paid);
    if (amount > balance + 0.00001) {
      await connection.rollback();
      return respondError(res, 400, `Collection exceeds outstanding balance (${Math.max(0, balance).toFixed(2)})`);
    }
    const receiptNumber = String(req.body.receipt_number || `HST-${branchId}-${Date.now().toString().slice(-6)}`);
    const [insert] = await connection.query(
      `INSERT INTO hostel_fee_collections
       (branch_id, academic_year_id, fee_id, student_id, amount, payment_date, payment_method, receipt_number, reference_number, notes, collected_by)
       VALUES (?, ?, ?, ?, ?, COALESCE(?, CURRENT_DATE()), ?, ?, ?, ?, ?)`,
      [branchId, academicYearId, feeId, fees[0].student_id, amount, req.body.payment_date || null,
        req.body.payment_method || null, receiptNumber, req.body.reference_number || null, req.body.notes || null, req.user.id]
    );
    await connection.commit();
    res.status(201).json({ success: true, record: { id: insert.insertId, receipt_number: receiptNumber } });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return respondError(res, 409, 'Receipt number already exists');
    next(error);
  } finally {
    connection?.release();
  }
};

export const getHostelReport = async (req, res, next) => {
  try {
    const type = String(req.params.type || '');
    const scope = buildScopeFilter(req, 't');
    const branchId = scope.branchId;
    const academicYearId = scope.academicYearId;
    if (!branchId || !academicYearId) return respondError(res, 400, 'Select one branch and academic year to view reports');

    const reports = {
      occupancy: `SELECT h.name AS hostel, h.hostel_type, COUNT(DISTINCT b.id) AS total_beds,
          SUM(b.status = 'occupied') AS occupied_beds, SUM(b.status = 'available') AS available_beds,
          SUM(b.status = 'maintenance') AS maintenance_beds
        FROM hostel_hostels h
        LEFT JOIN hostel_blocks bl ON bl.hostel_id = h.id
        LEFT JOIN hostel_floors f ON f.block_id = bl.id
        LEFT JOIN hostel_rooms r ON r.floor_id = f.id
        LEFT JOIN hostel_beds b ON b.room_id = r.id
        WHERE h.branch_id = ? AND h.academic_year_id = ?
        GROUP BY h.id, h.name, h.hostel_type ORDER BY h.name`,
      outside: `SELECT gp.id AS pass_id, s.admission_no, s.student_name, s.father_phone, gp.pass_type, gp.reason,
          gp.actual_departure_at, gp.expected_return_at, h.name AS hostel, r.room_number
        FROM hostel_gate_passes gp
        JOIN students s ON s.id = gp.student_id
        LEFT JOIN hostel_allocations a ON a.student_id = s.id AND a.status = 'active'
        LEFT JOIN hostel_beds bd ON bd.id = a.bed_id
        LEFT JOIN hostel_rooms r ON r.id = bd.room_id
        LEFT JOIN hostel_floors f ON f.id = r.floor_id
        LEFT JOIN hostel_blocks b ON b.id = f.block_id
        LEFT JOIN hostel_hostels h ON h.id = b.hostel_id
        WHERE gp.branch_id = ? AND gp.academic_year_id = ? AND gp.status = 'departed'
        ORDER BY gp.actual_departure_at DESC`,
      rollcall: `SELECT rc.roll_date, h.name AS hostel, b.name AS block, r.room_number,
          s.admission_no, s.student_name, rc.status, rc.is_unaccounted, rc.remarks
        FROM hostel_roll_call rc
        JOIN students s ON s.id = rc.student_id
        LEFT JOIN hostel_hostels h ON h.id = rc.hostel_id
        LEFT JOIN hostel_blocks b ON b.id = rc.block_id
        LEFT JOIN hostel_beds bd ON bd.id = rc.bed_id
        LEFT JOIN hostel_rooms r ON r.id = bd.room_id
        WHERE rc.branch_id = ? AND rc.academic_year_id = ?
        ORDER BY rc.roll_date DESC, rc.is_unaccounted DESC, s.student_name LIMIT 500`,
      mess: `SELECT ma.attendance_date, ma.meal_type, COUNT(*) AS total_marked,
          SUM(ma.status = 'present') AS meals_served, SUM(ma.status = 'skipped') AS meals_skipped
        FROM hostel_mess_attendance ma
        WHERE ma.branch_id = ? AND ma.academic_year_id = ?
        GROUP BY ma.attendance_date, ma.meal_type ORDER BY ma.attendance_date DESC LIMIT 200`,
      fees: `SELECT f.student_id, s.admission_no, s.student_name, SUM(f.amount) AS billed,
          COALESCE(SUM(c.paid), 0) AS paid, GREATEST(SUM(f.amount) - COALESCE(SUM(c.paid), 0), 0) AS balance
        FROM hostel_fees f JOIN students s ON s.id = f.student_id
        LEFT JOIN (SELECT fee_id, SUM(amount) AS paid FROM hostel_fee_collections GROUP BY fee_id) c ON c.fee_id = f.id
        WHERE f.branch_id = ? AND f.academic_year_id = ? AND f.status = 'active'
        GROUP BY f.student_id, s.admission_no, s.student_name ORDER BY balance DESC`,
      attendance: `SELECT attendance_date, movement, COUNT(*) AS count
        FROM hostel_attendance t WHERE t.branch_id = ? AND t.academic_year_id = ?
        GROUP BY attendance_date, movement ORDER BY attendance_date DESC LIMIT 1000`,
      complaints: `SELECT status, category, COUNT(*) AS count FROM hostel_complaints t
        WHERE t.branch_id = ? AND t.academic_year_id = ? GROUP BY status, category ORDER BY status, category`,
      maintenance: `SELECT status, priority, COUNT(*) AS count, COALESCE(SUM(cost), 0) AS cost
        FROM hostel_maintenance t WHERE t.branch_id = ? AND t.academic_year_id = ?
        GROUP BY status, priority ORDER BY status, priority`,
    };
    if (!reports[type]) return respondError(res, 404, 'Hostel report not found');
    const rows = await query(reports[type], [branchId, academicYearId]);
    res.json({ success: true, report: type, rows });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// STUDENT & PARENT PORTAL HOSTEL DOSSIER
// ==========================================
export const getStudentHostelDashboard = async (req, res, next) => {
  try {
    const student = await getStudentRecord(req);
    if (!student) return respondError(res, 404, 'Student profile not found');
    if (!sanitizeScopeId(student.branch_id)) return respondError(res, 409, 'Student account is not assigned to a branch');
    const branchId = Number(student.branch_id);
    const academicYearId = student.academic_year_id || sanitizeScopeId(req.scope?.academicYearId) || null;
    const ayClause = academicYearId ? ' AND a.academic_year_id = ?' : '';
    const scopeParams = academicYearId ? [student.id, branchId, academicYearId] : [student.id, branchId];

    const allocations = await query(
      `SELECT a.id AS allocation_id, a.academic_term, a.dietary_preference, a.allergies, a.mess_subscribed,
              a.start_date, a.end_date, a.status AS allocation_status, a.checkout_status,
              h.id AS hostel_id, h.name AS hostel_name, b.name AS block_name, f.name AS floor_name,
              r.room_number, r.asset_checklist, bed.bed_number, bed.label AS bed_label
       FROM hostel_allocations a
       JOIN hostel_beds bed ON bed.id = a.bed_id
       JOIN hostel_rooms r ON r.id = bed.room_id
       JOIN hostel_floors f ON f.id = r.floor_id
       JOIN hostel_blocks b ON b.id = f.block_id
       JOIN hostel_hostels h ON h.id = b.hostel_id
       WHERE a.student_id = ? AND a.branch_id = ? AND a.status = 'active'${ayClause}
       ORDER BY a.id DESC LIMIT 1`,
      scopeParams
    );

    const feeParams = academicYearId ? [student.id, branchId, academicYearId] : [student.id, branchId];
    const fees = await query(
      `SELECT f.id, f.fee_category, f.fee_name, f.amount, f.due_date, f.frequency,
          COALESCE(SUM(c.amount), 0) AS paid, GREATEST(f.amount - COALESCE(SUM(c.amount), 0), 0) AS balance
       FROM hostel_fees f LEFT JOIN hostel_fee_collections c ON c.fee_id = f.id
       WHERE f.student_id = ? AND f.branch_id = ? AND f.status = 'active'${academicYearId ? ' AND f.academic_year_id = ?' : ''}
       GROUP BY f.id ORDER BY f.due_date`,
      feeParams
    );
    const passes = await query(
      `SELECT id, pass_type, reason, departure_at, expected_return_at, actual_departure_at, actual_return_at,
              parent_consent_status, status, review_note
       FROM hostel_gate_passes WHERE student_id = ? AND branch_id = ?${academicYearId ? ' AND academic_year_id = ?' : ''}
       ORDER BY id DESC LIMIT 15`,
      feeParams
    );
    const complaints = await query(
      `SELECT id, category, subject, status, created_at, resolution
       FROM hostel_complaints WHERE student_id = ? AND branch_id = ?${academicYearId ? ' AND academic_year_id = ?' : ''}
       ORDER BY id DESC LIMIT 15`,
      feeParams
    );
    const attendance = await query(
      `SELECT attendance_date, movement, movement_time, remarks FROM hostel_attendance
       WHERE student_id = ? AND branch_id = ?${academicYearId ? ' AND academic_year_id = ?' : ''}
       ORDER BY movement_time DESC LIMIT 20`,
      feeParams
    );
    const rollCalls = await query(
      `SELECT roll_date, status, is_unaccounted, remarks FROM hostel_roll_call
       WHERE student_id = ? AND branch_id = ? ORDER BY roll_date DESC LIMIT 14`,
      [student.id, branchId]
    );
    const transfers = await query(
      `SELECT id, request_type, status, reason, review_notes, created_at
       FROM hostel_transfer_requests WHERE student_id = ? ORDER BY id DESC LIMIT 10`,
      [student.id]
    );

    const hostelId = allocations[0]?.hostel_id;
    const mess = hostelId
      ? await query(
        `SELECT menu_date, meal_type, menu, dietary_tags, notes FROM hostel_mess_menu
         WHERE hostel_id = ? AND branch_id = ? AND menu_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY)
           ${academicYearId ? 'AND academic_year_id = ?' : ''}
         ORDER BY menu_date, FIELD(meal_type, 'breakfast','lunch','snacks','dinner') LIMIT 28`,
        academicYearId ? [hostelId, branchId, academicYearId] : [hostelId, branchId]
      )
      : [];

    const availableBeds = await query(
      `SELECT bd.id, bd.bed_number, bd.label, r.room_number, h.name AS hostel_name, h.hostel_type
       FROM hostel_beds bd
       JOIN hostel_rooms r ON r.id = bd.room_id
       JOIN hostel_floors f ON f.id = r.floor_id
       JOIN hostel_blocks b ON b.id = f.block_id
       JOIN hostel_hostels h ON h.id = b.hostel_id
       WHERE bd.branch_id = ? AND bd.status = 'available'`,
      [branchId]
    );

    res.json({
      success: true,
      allocation: allocations[0] || null,
      fees,
      gate_passes: passes,
      complaints,
      attendance,
      roll_calls: rollCalls,
      transfers,
      mess,
      available_beds: availableBeds,
    });
  } catch (error) {
    next(error);
  }
};

export const createStudentGatePass = async (req, res, next) => {
  try {
    const student = await getStudentRecord(req);
    if (!student) return respondError(res, 404, 'Student profile not found');
    const branchId = Number(student.branch_id);
    const academicYearId = student.academic_year_id || sanitizeScopeId(req.scope?.academicYearId);
    const { pass_type = 'day_outing', reason, departure_at: departureAt, expected_return_at: expectedReturnAt } = req.body;
    const departureDate = new Date(departureAt);
    const returnDate = new Date(expectedReturnAt);
    if (!String(reason || '').trim() || !departureAt || !expectedReturnAt
      || Number.isNaN(departureDate.getTime()) || Number.isNaN(returnDate.getTime()) || returnDate <= departureDate) {
      return respondError(res, 400, 'Reason and valid departure/return times are required');
    }
    const allocation = await query(
      `SELECT id, academic_year_id FROM hostel_allocations WHERE student_id = ? AND branch_id = ? AND status = 'active' LIMIT 1`,
      [student.id, branchId]
    );
    if (!allocation.length) return respondError(res, 409, 'An active hostel allocation is required to request a gate pass');
    const actualAy = academicYearId || allocation[0].academic_year_id;
    const parentConsent = req.user.role === 'parent' ? 'approved' : 'pending';
    const result = await query(
      `INSERT INTO hostel_gate_passes
       (branch_id, academic_year_id, student_id, pass_type, reason, departure_at, expected_return_at, parent_consent_status, parent_consent_at, parent_consent_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branchId, actualAy, student.id, pass_type, String(reason).trim(), departureAt, expectedReturnAt,
        parentConsent, parentConsent === 'approved' ? new Date() : null, parentConsent === 'approved' ? req.user.id : null,
      ]
    );
    res.status(201).json({ success: true, id: result.insertId });
  } catch (error) {
    next(error);
  }
};

export const getStudentComplaints = async (req, res, next) => {
  try {
    const student = await getStudentRecord(req);
    if (!student) return respondError(res, 404, 'Student profile not found');
    const rows = await query(
      `SELECT id, category, subject, description, status, resolution, created_at
       FROM hostel_complaints WHERE student_id = ? AND branch_id = ? ORDER BY id DESC LIMIT 100`,
      [student.id, student.branch_id]
    );
    res.json({ success: true, complaints: rows });
  } catch (error) {
    next(error);
  }
};

export const createStudentComplaint = async (req, res, next) => {
  try {
    const student = await getStudentRecord(req);
    if (!student) return respondError(res, 404, 'Student profile not found');
    const { category, subject, description } = req.body;
    if (!String(category || '').trim() || !String(subject || '').trim() || !String(description || '').trim()) {
      return respondError(res, 400, 'Category, subject, and description are required');
    }
    const allocations = await query(
      `SELECT a.academic_year_id, bd.room_id FROM hostel_allocations a
       JOIN hostel_beds bd ON bd.id = a.bed_id
       WHERE a.student_id = ? AND a.branch_id = ? AND a.status = 'active' ORDER BY a.id DESC LIMIT 1`,
      [student.id, student.branch_id]
    );
    const actualAcademicYearId = allocations[0]?.academic_year_id;
    if (!actualAcademicYearId) return respondError(res, 409, 'An active hostel allocation is required');
    const result = await query(
      `INSERT INTO hostel_complaints (branch_id, academic_year_id, student_id, room_id, category, subject, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [student.branch_id, actualAcademicYearId, student.id, allocations[0].room_id || null, String(category).trim(), String(subject).trim(), String(description).trim()]
    );
    res.status(201).json({ success: true, id: result.insertId });
  } catch (error) {
    next(error);
  }
};
