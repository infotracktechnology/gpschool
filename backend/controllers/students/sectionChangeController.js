import crypto from 'crypto';
import { pool, query } from '../../config/database.js';

let logTableEnsured = false;

const ensureSectionChangeLogTable = async () => {
  if (logTableEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS student_section_change_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      batch_id VARCHAR(64) NOT NULL,
      branch_id INT NOT NULL,
      academic_year_id INT DEFAULT NULL,
      class_id INT DEFAULT NULL,
      student_id INT NOT NULL,
      admission_no VARCHAR(50) DEFAULT NULL,
      student_name VARCHAR(150) DEFAULT NULL,
      source_section_id INT DEFAULT NULL,
      source_section_name VARCHAR(100) DEFAULT NULL,
      source_class_name VARCHAR(100) DEFAULT NULL,
      source_roll_no VARCHAR(20) DEFAULT NULL,
      target_section_id INT NOT NULL,
      target_section_name VARCHAR(100) DEFAULT NULL,
      target_class_name VARCHAR(100) DEFAULT NULL,
      new_roll_no VARCHAR(20) DEFAULT NULL,
      reason TEXT DEFAULT NULL,
      auto_renumber TINYINT(1) DEFAULT 0,
      performed_by INT DEFAULT NULL,
      performer_name VARCHAR(150) DEFAULT NULL,
      performer_role VARCHAR(50) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sscl_branch (branch_id),
      INDEX idx_sscl_student (student_id),
      INDEX idx_sscl_created (created_at),
      INDEX idx_sscl_batch (batch_id)
    )
  `);
  logTableEnsured = true;
};

export const changeSectionBatch = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const {
      student_ids,
      target_section_id,
      auto_renumber = false,
      reason,
      branch_id,
      academic_year_id,
    } = req.body;

    if (!Array.isArray(student_ids) || student_ids.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'No students selected for section change' });
    }

    if (!target_section_id) {
      conn.release();
      return res.status(400).json({ message: 'Target section ID is required' });
    }

    // Verify target section
    const [sections] = await conn.query(
      `SELECT s.*, c.name AS class_name
       FROM branch_class_sections s
       JOIN classes c ON s.class_id = c.id
       WHERE s.id = ?`,
      [Number(target_section_id)]
    );

    if (sections.length === 0) {
      conn.release();
      return res.status(404).json({ message: 'Target section not found' });
    }

    const targetSection = sections[0];

    // Branch authorization check
    if (req.user.role !== 'super_admin' && req.user.branch_id && req.user.branch_id !== targetSection.branch_id) {
      conn.release();
      return res.status(403).json({ message: 'Target section belongs to a different branch' });
    }

    await ensureSectionChangeLogTable();
    await conn.beginTransaction();

    // Capture each student's current enrollment details before the move
    const [sourceRows] = await conn.query(
      `SELECT se.student_id, s.admission_no, s.student_name,
              se.section_id, se.roll_no, se.class_id, se.branch_id, se.academic_year_id,
              sec.name AS source_section_name, c.name AS source_class_name
       FROM student_enrollments se
       JOIN students s ON s.id = se.student_id
       LEFT JOIN branch_class_sections sec ON sec.id = se.section_id
       LEFT JOIN classes c ON c.id = se.class_id
       WHERE se.student_id IN (?) AND se.enrollment_status = 'current'
       ORDER BY se.id DESC`,
      [student_ids]
    );

    // Keep only the latest current enrollment per student
    const sourceByStudent = new Map();
    for (const row of sourceRows) {
      if (!sourceByStudent.has(Number(row.student_id))) {
        sourceByStudent.set(Number(row.student_id), row);
      }
    }

    // Update section_id for active enrollments
    const [updateResult] = await conn.query(
      `UPDATE student_enrollments
       SET section_id = ?, updated_at = NOW()
       WHERE student_id IN (?) AND enrollment_status = 'current'`,
      [targetSection.id, student_ids]
    );

    let renumberedCount = 0;
    const newRollByStudent = new Map();
    if (auto_renumber) {
      // Fetch all current students in the target section, sort alphabetically by student_name
      const [roster] = await conn.query(
        `SELECT se.id AS enrollment_id, s.id AS student_id, s.student_name
         FROM student_enrollments se
         JOIN students s ON se.student_id = s.id
         WHERE se.section_id = ? AND se.enrollment_status = 'current'
         ORDER BY s.student_name ASC`,
        [targetSection.id]
      );

      for (let i = 0; i < roster.length; i++) {
        const newRoll = String(i + 1);
        await conn.query(
          `UPDATE student_enrollments SET roll_no = ?, updated_at = NOW() WHERE id = ?`,
          [newRoll, roster[i].enrollment_id]
        );
        newRollByStudent.set(Number(roster[i].student_id), newRoll);
      }
      renumberedCount = roster.length;
    }

    // Write audit log rows inside the same transaction
    const batchId = `sc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const logReason = reason && String(reason).trim()
      ? String(reason).trim()
      : 'Section change reallocation';

    for (const studentId of student_ids) {
      const src = sourceByStudent.get(Number(studentId)) || null;
      await conn.query(
        `INSERT INTO student_section_change_logs
         (batch_id, branch_id, academic_year_id, class_id, student_id,
          admission_no, student_name,
          source_section_id, source_section_name, source_class_name, source_roll_no,
          target_section_id, target_section_name, target_class_name,
          new_roll_no, reason, auto_renumber,
          performed_by, performer_name, performer_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          batchId,
          src?.branch_id || targetSection.branch_id || req.scope?.branchId || null,
          academic_year_id ? Number(academic_year_id) : (src?.academic_year_id || req.scope?.academicYearId || null),
          targetSection.class_id,
          Number(studentId),
          src?.admission_no || null,
          src?.student_name || null,
          src?.section_id || null,
          src?.source_section_name || null,
          src?.source_class_name || null,
          src?.roll_no != null ? String(src.roll_no) : null,
          targetSection.id,
          targetSection.name,
          targetSection.class_name,
          auto_renumber ? (newRollByStudent.get(Number(studentId)) || null) : null,
          logReason,
          auto_renumber ? 1 : 0,
          req.user?.id || null,
          req.user?.name || null,
          req.user?.role || null,
        ]
      );
    }

    await conn.commit();

    res.json({
      message: `Successfully transferred ${updateResult.affectedRows} student(s) to Section "${targetSection.name}" (${targetSection.class_name})`,
      transferred_count: updateResult.affectedRows,
      batch_id: batchId,
      auto_renumbered: auto_renumber,
      roster_size: renumberedCount,
      target_section: {
        id: targetSection.id,
        name: targetSection.name,
        class_id: targetSection.class_id,
        class_name: targetSection.class_name,
      },
    });
  } catch (error) {
    await conn.rollback();
    next(error);
  } finally {
    conn.release();
  }
};

export const getSectionChangeLogs = async (req, res, next) => {
  try {
    await ensureSectionChangeLogTable();

    const {
      branch_id,
      academic_year_id,
      class_id,
      section_id,
      search,
      date_from,
      date_to,
      page = 1,
      limit = 50,
    } = req.query;

    const conditions = ['1=1'];
    const params = [];

    const effectiveBranchId =
      req.scope?.branchId ?? (branch_id && branch_id !== 'all' ? Number(branch_id) : null);
    if (effectiveBranchId) {
      conditions.push('l.branch_id = ?');
      params.push(effectiveBranchId);
    }
    if (academic_year_id && academic_year_id !== 'all') {
      conditions.push('l.academic_year_id = ?');
      params.push(Number(academic_year_id));
    }
    if (class_id && class_id !== 'all') {
      conditions.push('l.class_id = ?');
      params.push(Number(class_id));
    }
    if (section_id && section_id !== 'all') {
      conditions.push('(l.source_section_id = ? OR l.target_section_id = ?)');
      params.push(Number(section_id), Number(section_id));
    }
    if (search && String(search).trim()) {
      const q = `%${String(search).trim()}%`;
      conditions.push('(l.student_name LIKE ? OR l.admission_no LIKE ?)');
      params.push(q, q);
    }
    if (date_from) {
      conditions.push('DATE(l.created_at) >= ?');
      params.push(date_from);
    }
    if (date_to) {
      conditions.push('DATE(l.created_at) <= ?');
      params.push(date_to);
    }

    const whereSql = conditions.join(' AND ');

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (pageNum - 1) * pageSize;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM student_section_change_logs l WHERE ${whereSql}`,
      params
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.query(
      `SELECT l.*,
              ay.name AS academic_year_name,
              c.name AS class_name,
              src_sec.name AS source_section_display,
              tgt_sec.name AS target_section_display
       FROM student_section_change_logs l
       LEFT JOIN academic_years ay ON ay.id = l.academic_year_id
       LEFT JOIN classes c ON c.id = l.class_id
       LEFT JOIN branch_class_sections src_sec ON src_sec.id = l.source_section_id
       LEFT JOIN branch_class_sections tgt_sec ON tgt_sec.id = l.target_section_id
       WHERE ${whereSql}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    res.json({
      logs: rows,
      total,
      page: pageNum,
      limit: pageSize,
      total_pages: Math.ceil(total / pageSize),
    });
  } catch (error) {
    next(error);
  }
};
