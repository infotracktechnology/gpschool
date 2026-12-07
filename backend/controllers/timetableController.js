import { query } from '../config/database.js';

let tablesEnsured = false;

export const ensureTimetableTables = async () => {
  if (tablesEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS timetable_structures (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      academic_year_id INT NOT NULL,
      name VARCHAR(150) NOT NULL,
      working_days TEXT,
      is_active TINYINT(1) DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS timetable_periods (
      id INT AUTO_INCREMENT PRIMARY KEY,
      structure_id INT NOT NULL,
      period_name VARCHAR(100) NOT NULL,
      period_type VARCHAR(50) DEFAULT 'teaching',
      start_time VARCHAR(20) NOT NULL,
      end_time VARCHAR(20) NOT NULL,
      display_order INT DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_tt_periods_structure FOREIGN KEY (structure_id)
        REFERENCES timetable_structures(id) ON DELETE CASCADE
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS timetable_class_mappings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      structure_id INT NOT NULL,
      class_id INT NOT NULL,
      section_id INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tt_class_sec (class_id, section_id),
      CONSTRAINT fk_tt_cm_structure FOREIGN KEY (structure_id)
        REFERENCES timetable_structures(id) ON DELETE CASCADE
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS timetable_subject_mappings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      academic_year_id INT NOT NULL,
      class_id INT NOT NULL,
      section_id INT NOT NULL DEFAULT 0,
      subject_id INT NOT NULL,
      teacher_id INT DEFAULT NULL,
      weekly_periods INT DEFAULT 5,
      preferred_room VARCHAR(100) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tt_sub_map (class_id, section_id, subject_id)
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS timetable_slots (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      academic_year_id INT NOT NULL,
      class_id INT NOT NULL,
      section_id INT NOT NULL DEFAULT 0,
      period_id INT NOT NULL,
      day_of_week VARCHAR(20) NOT NULL,
      subject_id INT DEFAULT NULL,
      teacher_id INT DEFAULT NULL,
      room_name VARCHAR(100) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tt_slot (class_id, section_id, period_id, day_of_week),
      CONSTRAINT fk_tt_slot_period FOREIGN KEY (period_id)
        REFERENCES timetable_periods(id) ON DELETE CASCADE
    )
  `);

  tablesEnsured = true;
};

// ── 1. Structures: List, Create, Delete ─────────────────────────────────────
export const getStructures = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { branch_id, academic_year_id } = req.query;

    let sql = 'SELECT * FROM timetable_structures WHERE 1=1';
    const params = [];
    if (branch_id && branch_id !== 'all') {
      sql += ' AND branch_id = ?';
      params.push(branch_id);
    }
    if (academic_year_id && academic_year_id !== 'all') {
      sql += ' AND academic_year_id = ?';
      params.push(academic_year_id);
    }
    sql += ' ORDER BY id DESC';

    const structures = await query(sql, params);

    for (const st of structures) {
      if (typeof st.working_days === 'string') {
        try {
          st.working_days = JSON.parse(st.working_days);
        } catch {
          st.working_days = [];
        }
      }

      const periods = await query(
        `SELECT * FROM timetable_periods
         WHERE structure_id = ?
         ORDER BY display_order ASC, start_time ASC`,
        [st.id]
      );
      st.periods = periods;

      const mappings = await query(
        `SELECT m.*, c.name AS class_name, sec.name AS section_name
         FROM timetable_class_mappings m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN branch_class_sections sec ON sec.id = m.section_id
         WHERE m.structure_id = ?`,
        [st.id]
      );
      st.classes = mappings;
    }

    res.json({ success: true, data: structures });
  } catch (err) {
    next(err);
  }
};

export const createStructure = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const {
      branch_id = 1,
      academic_year_id = 1,
      name,
      working_days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      periods = [],
    } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ success: false, message: 'Structure name is required.' });
    }

    const result = await query(
      `INSERT INTO timetable_structures (branch_id, academic_year_id, name, working_days, is_active)
       VALUES (?, ?, ?, ?, 1)`,
      [branch_id, academic_year_id, name.trim(), JSON.stringify(working_days)]
    );

    const structureId = result.insertId;

    if (Array.isArray(periods) && periods.length > 0) {
      let order = 1;
      for (const p of periods) {
        await query(
          `INSERT INTO timetable_periods (structure_id, period_name, period_type, start_time, end_time, display_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            structureId,
            p.period_name || `Period ${order}`,
            p.period_type || 'teaching',
            p.start_time || '09:00',
            p.end_time || '09:45',
            order++,
          ]
        );
      }
    }

    res.json({ success: true, message: 'Timetable structure created successfully!', id: structureId });
  } catch (err) {
    next(err);
  }
};

export const deleteStructure = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { id } = req.params;
    await query('DELETE FROM timetable_structures WHERE id = ?', [id]);
    res.json({ success: true, message: 'Structure deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

// ── 2. Class & Section Mapping ──────────────────────────────────────────────
export const saveClassMappings = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { structure_id, mappings = [] } = req.body;

    if (!structure_id) {
      return res.status(400).json({ success: false, message: 'structure_id is required.' });
    }

    await query('DELETE FROM timetable_class_mappings WHERE structure_id = ?', [structure_id]);

    for (const m of mappings) {
      if (m.section_id == null) {
        await query('DELETE FROM timetable_class_mappings WHERE class_id = ? AND section_id IS NULL', [m.class_id]);
      }
      await query(
        `INSERT INTO timetable_class_mappings (structure_id, class_id, section_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE structure_id = VALUES(structure_id)`,
        [structure_id, m.class_id, m.section_id || null]
      );
    }

    res.json({ success: true, message: 'Classes mapped to timetable structure successfully!' });
  } catch (err) {
    next(err);
  }
};

export const unassignClass = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { structure_id, class_id } = req.body;

    if (!class_id) {
      return res.status(400).json({ success: false, message: 'class_id is required.' });
    }

    if (structure_id) {
      await query('DELETE FROM timetable_class_mappings WHERE structure_id = ? AND class_id = ?', [
        structure_id,
        class_id,
      ]);
    } else {
      await query('DELETE FROM timetable_class_mappings WHERE class_id = ?', [class_id]);
    }

    res.json({ success: true, message: 'Class unassigned successfully.' });
  } catch (err) {
    next(err);
  }
};

// ── 2.1 Get Subjects for a Class with Teacher & Weekly Periods Mapping ──────
export const getClassSubjectMappings = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { class_id, section_id } = req.query;

    if (!class_id) {
      return res.status(400).json({ success: false, message: 'class_id is required.' });
    }

    const secId = !section_id || section_id === 'all' ? 0 : Number(section_id);

    const subjects = await query(
      `SELECT id AS subject_id, class_id, name AS subject_name, code AS subject_code,
              category AS category_name
       FROM subjects
       WHERE class_id = ? AND status = 'active'
       ORDER BY id ASC`,
      [class_id]
    );

    const existingMappings = await query(
      `SELECT * FROM timetable_subject_mappings
       WHERE class_id = ? AND section_id = ?`,
      [class_id, secId]
    );

    const mapBySubject = {};
    existingMappings.forEach((m) => {
      mapBySubject[m.subject_id] = m;
    });

    const teachers = await query(
      `SELECT id, name, username, role AS role_name
       FROM users
       WHERE status = 'active' AND role IN ('super_admin', 'admin', 'teacher')
       ORDER BY name ASC`
    );

    const result = subjects.map((s) => {
      const m = mapBySubject[s.subject_id] || {};
      return {
        subject_id: s.subject_id,
        class_id: s.class_id,
        subject_name: s.subject_name,
        subject_code: s.subject_code,
        short_name: s.subject_code || s.subject_name?.slice(0, 4)?.toUpperCase() || '',
        category_name: s.category_name || '',
        teacher_id: m.teacher_id !== undefined ? m.teacher_id : null,
        weekly_periods: m.weekly_periods !== undefined ? m.weekly_periods : 5,
        preferred_room: m.preferred_room || '',
      };
    });

    res.json({
      success: true,
      data: {
        class_id: Number(class_id),
        section_id: secId,
        subjects: result,
        teachers,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ── 2.2 Save Subjects Mapping for Class ─────────────────────────────────────
export const saveClassSubjectMappings = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { branch_id = 1, academic_year_id = 1, class_id, section_id, subjects = [] } = req.body;

    if (!class_id || !Array.isArray(subjects)) {
      return res.status(400).json({ success: false, message: 'class_id and subjects array are required.' });
    }

    const secId = !section_id || section_id === 'all' ? 0 : Number(section_id);

    for (const item of subjects) {
      await query(
        `INSERT INTO timetable_subject_mappings (
           branch_id, academic_year_id, class_id, section_id, subject_id, teacher_id, weekly_periods, preferred_room
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           teacher_id = VALUES(teacher_id),
           weekly_periods = VALUES(weekly_periods),
           preferred_room = VALUES(preferred_room),
           updated_at = NOW()`,
        [
          branch_id,
          academic_year_id,
          class_id,
          secId,
          item.subject_id,
          item.teacher_id || null,
          Number(item.weekly_periods || 5),
          item.preferred_room || null,
        ]
      );
    }

    res.json({ success: true, message: 'Class subject timetable mapping saved successfully!' });
  } catch (err) {
    next(err);
  }
};

// ── 3. Weekly Timetable Grid & Slots Allocation ─────────────────────────────
export const getWeeklyTimetable = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { class_id, section_id } = req.query;

    if (!class_id) {
      return res.status(400).json({ success: false, message: 'class_id is required.' });
    }

    const hasSection = section_id && section_id !== 'all';
    const mapping = await query(
      `SELECT structure_id FROM timetable_class_mappings
       WHERE class_id = ? ${hasSection ? 'AND (section_id = ? OR section_id IS NULL)' : ''}
       LIMIT 1`,
      hasSection ? [class_id, section_id] : [class_id]
    );

    const structureId = mapping[0]?.structure_id;
    let structure = null;
    let periods = [];

    if (structureId) {
      const stRows = await query('SELECT * FROM timetable_structures WHERE id = ?', [structureId]);
      structure = stRows[0] || null;
      if (structure && typeof structure.working_days === 'string') {
        try {
          structure.working_days = JSON.parse(structure.working_days);
        } catch {
          structure.working_days = [];
        }
      }

      periods = await query(
        `SELECT * FROM timetable_periods
         WHERE structure_id = ?
         ORDER BY display_order ASC, start_time ASC`,
        [structureId]
      );
    }

    const subjects = await query(
      `SELECT id, name AS subject_name, code AS subject_code
       FROM subjects
       WHERE class_id = ? AND status = 'active'
       ORDER BY id ASC`,
      [class_id]
    );

    const secId = !section_id || section_id === 'all' ? 0 : Number(section_id);
    const subjectMappings = await query(
      `SELECT subject_id, teacher_id, weekly_periods, preferred_room
       FROM timetable_subject_mappings
       WHERE class_id = ? AND (section_id = ? OR section_id = 0)`,
      [class_id, secId]
    );

    const teachers = await query(
      `SELECT id, name, username
       FROM users
       WHERE status = 'active' AND role IN ('super_admin', 'admin', 'teacher')
       ORDER BY name ASC`
    );

    let slotQuery = `
      SELECT ts.*, sub.name AS subject_name, u.name AS teacher_name
      FROM timetable_slots ts
      LEFT JOIN subjects sub ON sub.id = ts.subject_id
      LEFT JOIN users u ON u.id = ts.teacher_id
      WHERE ts.class_id = ?
    `;
    const slotParams = [class_id];
    if (hasSection) {
      slotQuery += ' AND ts.section_id = ?';
      slotParams.push(Number(section_id));
    } else {
      slotQuery += ' AND ts.section_id = 0';
    }
    const slots = await query(slotQuery, slotParams);

    res.json({
      success: true,
      data: {
        structure,
        periods,
        subjects: subjects.map((s) => ({
          ...s,
          short_name: s.subject_code || s.subject_name?.slice(0, 4)?.toUpperCase() || '',
        })),
        subjectMappings,
        teachers,
        slots,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const saveSlot = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const {
      branch_id = 1,
      academic_year_id = 1,
      class_id,
      section_id,
      period_id,
      day_of_week,
      subject_id,
      teacher_id,
      room_name,
    } = req.body;

    if (!class_id || !period_id || !day_of_week) {
      return res.status(400).json({
        success: false,
        message: 'class_id, period_id, and day_of_week are required.',
      });
    }

    const secId = !section_id || section_id === 'all' ? 0 : Number(section_id);

    if (teacher_id) {
      const conflict = await query(
        `SELECT ts.*, c.name AS class_name, sec.name AS section_name
         FROM timetable_slots ts
         LEFT JOIN classes c ON c.id = ts.class_id
         LEFT JOIN branch_class_sections sec ON sec.id = ts.section_id
         WHERE ts.teacher_id = ? AND ts.day_of_week = ? AND ts.period_id = ?
           AND (ts.class_id != ? OR ts.section_id != ?)
         LIMIT 1`,
        [teacher_id, day_of_week, period_id, class_id, secId]
      );

      if (conflict.length > 0) {
        const conf = conflict[0];
        return res.status(409).json({
          success: false,
          message: `Teacher Conflict! This teacher is already allocated to ${conf.class_name || 'Class'}${
            conf.section_name ? ` (${conf.section_name})` : ''
          } on ${day_of_week}.`,
        });
      }
    }

    await query(
      `INSERT INTO timetable_slots (
         branch_id, academic_year_id, class_id, section_id, period_id, day_of_week, subject_id, teacher_id, room_name
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         subject_id = VALUES(subject_id),
         teacher_id = VALUES(teacher_id),
         room_name = VALUES(room_name),
         updated_at = NOW()`,
      [
        branch_id,
        academic_year_id,
        class_id,
        secId,
        period_id,
        day_of_week,
        subject_id || null,
        teacher_id || null,
        room_name || null,
      ]
    );

    res.json({ success: true, message: 'Timetable slot updated successfully!' });
  } catch (err) {
    next(err);
  }
};

export const clearSlot = async (req, res, next) => {
  try {
    await ensureTimetableTables();
    const { class_id, section_id, period_id, day_of_week } = req.body;
    const secId = !section_id || section_id === 'all' ? 0 : Number(section_id);

    await query(
      'DELETE FROM timetable_slots WHERE class_id = ? AND section_id = ? AND period_id = ? AND day_of_week = ?',
      [class_id, secId, period_id, day_of_week]
    );

    res.json({ success: true, message: 'Slot cleared successfully.' });
  } catch (err) {
    next(err);
  }
};
