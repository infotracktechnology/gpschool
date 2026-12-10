import { query } from '../config/database.js';

let classColumnEnsured = false;

// Lazily add class_id column & attendance_timing_classes junction table
export const ensureTimingClassColumn = async () => {
  if (classColumnEnsured) return;
  const cols = await query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attendance_timings' AND COLUMN_NAME = 'class_id'`
  );
  if (cols.length === 0) {
    await query('ALTER TABLE attendance_timings ADD COLUMN class_id INT NULL');
    await query('ALTER TABLE attendance_timings ADD INDEX idx_at_class (class_id)').catch(() => {});
  }

  await query(`
    CREATE TABLE IF NOT EXISTS attendance_timing_classes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      timing_id INT NOT NULL,
      class_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_timing_class (timing_id, class_id),
      INDEX idx_atc_timing (timing_id),
      INDEX idx_atc_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // Backfill legacy single class_id rows once
  await query(`
    INSERT IGNORE INTO attendance_timing_classes (timing_id, class_id)
    SELECT id, class_id FROM attendance_timings WHERE class_id IS NOT NULL
  `).catch(() => {});

  classColumnEnsured = true;
};

const normalizeClassIds = (classIds, legacyClassId) => {
  const raw = Array.isArray(classIds)
    ? classIds
    : legacyClassId !== undefined && legacyClassId !== null && legacyClassId !== ''
      ? [legacyClassId]
      : [];
  return [...new Set(raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
};

const validateBranchClasses = async (classIds, branchId) => {
  if (classIds.length === 0) return true;
  const placeholders = classIds.map(() => '?').join(',');
  const rows = await query(
    `SELECT id FROM classes WHERE id IN (${placeholders}) AND (branch_id = ? OR branch_id IS NULL)`,
    [...classIds, Number(branchId)]
  );
  return rows.length === classIds.length;
};

const syncTimingClasses = async (timingId, classIds) => {
  await query('DELETE FROM attendance_timing_classes WHERE timing_id = ?', [timingId]);
  if (classIds.length === 0) return;
  const values = classIds.map(() => '(?, ?)').join(', ');
  const params = classIds.flatMap((cid) => [timingId, cid]);
  await query(
    `INSERT IGNORE INTO attendance_timing_classes (timing_id, class_id) VALUES ${values}`,
    params
  );
};

const getTimingClassIds = async (timingId, legacyClassId = null) => {
  const rows = await query(
    'SELECT class_id FROM attendance_timing_classes WHERE timing_id = ? ORDER BY class_id ASC',
    [timingId]
  );
  const ids = rows.map((r) => Number(r.class_id));
  if (ids.length === 0 && legacyClassId) {
    ids.push(Number(legacyClassId));
  }
  return ids;
};

const attachAssignedClasses = async (timings) => {
  if (!timings || timings.length === 0) return [];
  const timingIds = timings.map((t) => t.id);
  const placeholders = timingIds.map(() => '?').join(',');
  const classRows = await query(
    `SELECT atc.timing_id, c.id, c.name, c.code
     FROM attendance_timing_classes atc
     JOIN classes c ON c.id = atc.class_id
     WHERE atc.timing_id IN (${placeholders})
     ORDER BY c.id ASC`,
    timingIds
  );

  const byTiming = new Map();
  for (const row of classRows) {
    if (!byTiming.has(row.timing_id)) byTiming.set(row.timing_id, []);
    byTiming.get(row.timing_id).push({
      id: Number(row.id),
      name: row.name,
      code: row.code,
    });
  }

  return timings.map((t) => {
    const assigned = byTiming.get(t.id) || [];
    if (assigned.length === 0 && t.class_id) {
      assigned.push({
        id: Number(t.class_id),
        name: t.class_name || `Class #${t.class_id}`,
        code: t.class_code || null,
      });
    }
    return {
      ...t,
      assigned_classes: assigned,
      class_ids: assigned.map((c) => c.id),
    };
  });
};

const findOverlappingActiveTimings = async (branchId, academicYearId, classIds, excludeTimingId = null) => {
  const params = [Number(branchId), Number(academicYearId)];
  let scopeSql = '';

  if (classIds.length === 0) {
    scopeSql = `at.class_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM attendance_timing_classes atc WHERE atc.timing_id = at.id
    )`;
  } else {
    const placeholders = classIds.map(() => '?').join(',');
    scopeSql = `(
      at.class_id IN (${placeholders})
      OR EXISTS (
        SELECT 1 FROM attendance_timing_classes atc
        WHERE atc.timing_id = at.id AND atc.class_id IN (${placeholders})
      )
    )`;
    params.push(...classIds, ...classIds);
  }

  let excludeSql = '';
  if (excludeTimingId) {
    excludeSql = ' AND at.id <> ?';
    params.push(Number(excludeTimingId));
  }

  return query(
    `SELECT at.id FROM attendance_timings at
     WHERE at.branch_id = ? AND at.academic_year_id = ? AND at.is_active = 1
       AND ${scopeSql}${excludeSql}`,
    params
  );
};

const deactivateOverlappingActiveTimings = async (branchId, academicYearId, classIds, excludeTimingId = null) => {
  const overlapping = await findOverlappingActiveTimings(branchId, academicYearId, classIds, excludeTimingId);
  if (overlapping.length === 0) return;
  const ids = overlapping.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  await query(`UPDATE attendance_timings SET is_active = 0 WHERE id IN (${placeholders})`, ids);
};

// GET /attendance/timings — list timing configs with optional filters
export const getTimings = async (req, res, next) => {
  try {
    await ensureTimingClassColumn();
    const { branch_id, academic_year_id } = req.query;

    let sql = `
      SELECT
        at.id,
        at.branch_id,
        at.academic_year_id,
        at.class_id,
        at.timing_name,
        at.session1_start,
        at.session1_end,
        at.session2_enabled,
        at.session2_name,
        at.session2_start,
        at.session2_end,
        at.is_active,
        at.created_at,
        at.updated_at,
        b.name AS branch_name,
        c.name AS class_name,
        c.code AS class_code
      FROM attendance_timings at
      LEFT JOIN branches b ON at.branch_id = b.id
      LEFT JOIN classes c ON at.class_id = c.id
      WHERE 1=1
    `;
    const params = [];

    if (branch_id) {
      sql += ' AND at.branch_id = ?';
      params.push(Number(branch_id));
    }
    if (academic_year_id) {
      sql += ' AND at.academic_year_id = ?';
      params.push(Number(academic_year_id));
    }

    sql += ' ORDER BY at.is_active DESC, at.created_at DESC';

    const rawTimings = await query(sql, params);
    const timings = await attachAssignedClasses(rawTimings);
    res.json({ timings });
  } catch (error) {
    next(error);
  }
};

// POST /attendance/timings — create a new timing config
export const createTiming = async (req, res, next) => {
  try {
    const {
      branch_id,
      academic_year_id,
      class_id,
      class_ids,
      timing_name,
      session1_start,
      session1_end,
      session2_enabled = 0,
      session2_name,
      session2_start,
      session2_end,
      is_active,
    } = req.body;

    if (!branch_id || !academic_year_id || !timing_name || !session1_start || !session1_end) {
      return res.status(400).json({
        message: 'branch_id, academic_year_id, timing_name, session1_start, and session1_end are required.',
      });
    }

    if (Number(session2_enabled) === 1 && (!session2_start || !session2_end)) {
      return res.status(400).json({
        message: 'session2_start and session2_end are required when session2 is enabled.',
      });
    }

    await ensureTimingClassColumn();

    const normalizedClassIds = normalizeClassIds(class_ids, class_id);
    if (!(await validateBranchClasses(normalizedClassIds, branch_id))) {
      return res.status(400).json({ message: 'One or more selected classes are invalid for this branch.' });
    }
    const targetClassId = normalizedClassIds.length === 1 ? normalizedClassIds[0] : null;

    // Check if an active timing already exists for this branch + year + overlapping scope
    const existingActive = await findOverlappingActiveTimings(branch_id, academic_year_id, normalizedClassIds);

    // Activate automatically if it's the first config in scope OR user explicitly requested active
    const makeActive = Boolean(is_active) || existingActive.length === 0 ? 1 : 0;

    if (makeActive === 1 && existingActive.length > 0) {
      await deactivateOverlappingActiveTimings(branch_id, academic_year_id, normalizedClassIds);
    }

    const result = await query(
      `INSERT INTO attendance_timings
        (branch_id, academic_year_id, class_id, timing_name, session1_start, session1_end,
         session2_enabled, session2_name, session2_start, session2_end, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(branch_id),
        Number(academic_year_id),
        targetClassId,
        timing_name.trim(),
        session1_start,
        session1_end,
        Number(session2_enabled) ? 1 : 0,
        Number(session2_enabled) ? (session2_name || 'Afternoon Session') : null,
        Number(session2_enabled) ? session2_start : null,
        Number(session2_enabled) ? session2_end : null,
        makeActive,
      ]
    );

    await syncTimingClasses(result.insertId, normalizedClassIds);

    res.status(201).json({
      message: 'Timing config created successfully',
      id: result.insertId,
      is_active: makeActive,
      class_ids: normalizedClassIds,
    });
  } catch (error) {
    next(error);
  }
};

// PUT /attendance/timings/:id — update a timing config
export const updateTiming = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      branch_id,
      academic_year_id,
      class_id,
      class_ids,
      timing_name,
      session1_start,
      session1_end,
      session2_enabled = 0,
      session2_name,
      session2_start,
      session2_end,
    } = req.body;

    if (!branch_id || !academic_year_id || !timing_name || !session1_start || !session1_end) {
      return res.status(400).json({
        message: 'branch_id, academic_year_id, timing_name, session1_start, and session1_end are required.',
      });
    }

    if (Number(session2_enabled) === 1 && (!session2_start || !session2_end)) {
      return res.status(400).json({
        message: 'session2_start and session2_end are required when session2 is enabled.',
      });
    }

    await ensureTimingClassColumn();

    const normalizedClassIds = normalizeClassIds(class_ids, class_id);
    if (!(await validateBranchClasses(normalizedClassIds, branch_id))) {
      return res.status(400).json({ message: 'One or more selected classes are invalid for this branch.' });
    }
    const targetClassId = normalizedClassIds.length === 1 ? normalizedClassIds[0] : null;

    const existing = await query('SELECT id, is_active FROM attendance_timings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Timing config not found.' });
    }

    if (existing[0].is_active) {
      await deactivateOverlappingActiveTimings(branch_id, academic_year_id, normalizedClassIds, id);
    }

    await query(
      `UPDATE attendance_timings
       SET branch_id = ?, academic_year_id = ?, class_id = ?, timing_name = ?,
           session1_start = ?, session1_end = ?,
           session2_enabled = ?, session2_name = ?, session2_start = ?, session2_end = ?
       WHERE id = ?`,
      [
        Number(branch_id),
        Number(academic_year_id),
        targetClassId,
        timing_name.trim(),
        session1_start,
        session1_end,
        Number(session2_enabled) ? 1 : 0,
        Number(session2_enabled) ? (session2_name || 'Afternoon Session') : null,
        Number(session2_enabled) ? session2_start : null,
        Number(session2_enabled) ? session2_end : null,
        id,
      ]
    );

    await syncTimingClasses(Number(id), normalizedClassIds);

    res.json({ message: 'Timing config updated successfully', class_ids: normalizedClassIds });
  } catch (error) {
    next(error);
  }
};

// DELETE /attendance/timings/:id — delete a timing config (not if active)
export const deleteTiming = async (req, res, next) => {
  try {
    const { id } = req.params;

    const rows = await query('SELECT id, is_active FROM attendance_timings WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Timing config not found.' });
    }
    if (rows[0].is_active) {
      return res.status(400).json({
        message: 'Cannot delete an active timing config. Deactivate it first.',
      });
    }

    await ensureTimingClassColumn();
    await query('DELETE FROM attendance_timing_classes WHERE timing_id = ?', [id]);
    await query('DELETE FROM attendance_timings WHERE id = ?', [id]);
    res.json({ message: 'Timing config deleted successfully' });
  } catch (error) {
    next(error);
  }
};

// PATCH /attendance/timings/:id/set-active — set one config as active for its branch+year
export const setActiveTiming = async (req, res, next) => {
  try {
    await ensureTimingClassColumn();
    const { id } = req.params;

    const rows = await query('SELECT * FROM attendance_timings WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Timing config not found.' });
    }

    const { branch_id, academic_year_id, class_id } = rows[0];
    const classIds = await getTimingClassIds(Number(id), class_id);

    // Deactivate only overlapping active timings within the same branch+year scope
    await deactivateOverlappingActiveTimings(branch_id, academic_year_id, classIds, id);

    await query('UPDATE attendance_timings SET is_active = 1 WHERE id = ?', [id]);

    const updatedRaw = await query(
      `SELECT
         at.id, at.branch_id, at.academic_year_id, at.class_id, at.timing_name,
         at.session1_start, at.session1_end,
         at.session2_enabled, at.session2_name, at.session2_start, at.session2_end,
         at.is_active, at.created_at, at.updated_at,
         b.name AS branch_name,
         c.name AS class_name,
         c.code AS class_code
       FROM attendance_timings at
       LEFT JOIN branches b ON at.branch_id = b.id
       LEFT JOIN classes c ON at.class_id = c.id
       WHERE at.id = ?`,
      [id]
    );

    const [timing] = await attachAssignedClasses(updatedRaw);
    res.json({ message: 'Timing config set as active', timing });
  } catch (error) {
    next(error);
  }
};

// GET /attendance/timings/active — get active timing for a branch+year (+ optional class override)
export const getActiveTiming = async (req, res, next) => {
  try {
    await ensureTimingClassColumn();
    const { branch_id, academic_year_id, class_id } = req.query;

    if (!branch_id || !academic_year_id) {
      return res.status(400).json({ message: 'branch_id and academic_year_id are required.' });
    }

    const selectSql = `
      SELECT
        at.id, at.branch_id, at.academic_year_id, at.class_id, at.timing_name,
        at.session1_start, at.session1_end,
        at.session2_enabled, at.session2_name, at.session2_start, at.session2_end,
        at.is_active, at.created_at, at.updated_at,
        b.name AS branch_name,
        c.name AS class_name,
        c.code AS class_code
      FROM attendance_timings at
      LEFT JOIN branches b ON at.branch_id = b.id
      LEFT JOIN classes c ON at.class_id = c.id
    `;

    // Prefer class-specific active timing (via junction table or legacy class_id), fall back to branch-wide default
    let rows = [];
    if (class_id) {
      const targetCid = Number(class_id);
      rows = await query(
        `${selectSql}
         LEFT JOIN attendance_timing_classes atc ON atc.timing_id = at.id AND atc.class_id = ?
         WHERE at.branch_id = ? AND at.academic_year_id = ? AND at.is_active = 1
           AND (atc.class_id IS NOT NULL OR at.class_id = ?)
         ORDER BY at.updated_at DESC, at.id DESC
         LIMIT 1`,
        [targetCid, Number(branch_id), Number(academic_year_id), targetCid]
      );
    }
    if (rows.length === 0) {
      rows = await query(
        `${selectSql}
         WHERE at.branch_id = ? AND at.academic_year_id = ? AND at.class_id IS NULL AND at.is_active = 1
           AND NOT EXISTS (
             SELECT 1 FROM attendance_timing_classes atc WHERE atc.timing_id = at.id
           )
         ORDER BY at.updated_at DESC, at.id DESC
         LIMIT 1`,
        [Number(branch_id), Number(academic_year_id)]
      );
    }

    const enriched = await attachAssignedClasses(rows);
    res.json({ timing: enriched.length > 0 ? enriched[0] : null });
  } catch (error) {
    next(error);
  }
};