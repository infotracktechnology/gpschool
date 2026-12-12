import { query } from '../config/database.js';

let financeTablesEnsured = false;

export const ensureFinanceTables = async () => {
  if (financeTablesEnsured) return;
  financeTablesEnsured = true;
};

const VALID_STATUSES = ['active', 'inactive'];
const VALID_CONCESSION_TYPES = ['percentage', 'fixed'];

// ==========================================
// 1. BANK CRUD
// ==========================================

export const getBanks = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { search } = req.query;

    let sql = `
      SELECT id, bank_name, bank_branch_name, ifsc_code, micr_code,
             account_holder_name, account_number, gst_no, address,
             created_at, updated_at
      FROM finance_banks
      WHERE 1=1
    `;
    const params = [];

    if (search && String(search).trim()) {
      const like = `%${String(search).trim()}%`;
      sql += ` AND (bank_name LIKE ? OR bank_branch_name LIKE ? OR ifsc_code LIKE ? OR account_holder_name LIKE ? OR account_number LIKE ?)`;
      params.push(like, like, like, like, like);
    }

    sql += ' ORDER BY id DESC';
    const banks = await query(sql, params);
    res.json({ success: true, banks });
  } catch (error) {
    next(error);
  }
};

export const createBank = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const {
      bank_name,
      bank_branch_name,
      ifsc_code,
      micr_code = null,
      account_holder_name = null,
      account_number = null,
      gst_no = null,
      address = null,
    } = req.body;

    if (!bank_name?.trim() || !bank_branch_name?.trim() || !ifsc_code?.trim()) {
      return res.status(400).json({
        message: 'Bank Name, Bank Branch Name, and IFSC Code are required.',
      });
    }

    const result = await query(
      `INSERT INTO finance_banks
        (bank_name, bank_branch_name, ifsc_code, micr_code, account_holder_name, account_number, gst_no, address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bank_name.trim(),
        bank_branch_name.trim(),
        ifsc_code.trim().toUpperCase(),
        micr_code?.trim() || null,
        account_holder_name?.trim() || null,
        account_number?.trim() || null,
        gst_no?.trim().toUpperCase() || null,
        address?.trim() || null,
      ]
    );

    const [bank] = await query('SELECT * FROM finance_banks WHERE id = ?', [result.insertId]);
    res.status(201).json({ success: true, message: 'Bank created successfully.', bank });
  } catch (error) {
    next(error);
  }
};

export const updateBank = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const {
      bank_name,
      bank_branch_name,
      ifsc_code,
      micr_code = null,
      account_holder_name = null,
      account_number = null,
      gst_no = null,
      address = null,
    } = req.body;

    if (!bank_name?.trim() || !bank_branch_name?.trim() || !ifsc_code?.trim()) {
      return res.status(400).json({
        message: 'Bank Name, Bank Branch Name, and IFSC Code are required.',
      });
    }

    const existing = await query('SELECT id FROM finance_banks WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bank record not found.' });
    }

    await query(
      `UPDATE finance_banks
       SET bank_name = ?, bank_branch_name = ?, ifsc_code = ?, micr_code = ?,
           account_holder_name = ?, account_number = ?, gst_no = ?, address = ?
       WHERE id = ?`,
      [
        bank_name.trim(),
        bank_branch_name.trim(),
        ifsc_code.trim().toUpperCase(),
        micr_code?.trim() || null,
        account_holder_name?.trim() || null,
        account_number?.trim() || null,
        gst_no?.trim().toUpperCase() || null,
        address?.trim() || null,
        id,
      ]
    );

    const [bank] = await query('SELECT * FROM finance_banks WHERE id = ?', [id]);
    res.json({ success: true, message: 'Bank updated successfully.', bank });
  } catch (error) {
    next(error);
  }
};

export const deleteBank = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const existing = await query('SELECT id FROM finance_banks WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bank record not found.' });
    }
    await query('DELETE FROM finance_banks WHERE id = ?', [id]);
    res.json({ success: true, message: 'Bank deleted successfully.' });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 2. SEGMENT CRUD
// ==========================================

export const getSegments = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { branch_id, status, search } = req.query;

    let sql = `
      SELECT fs.id, fs.segment_name, fs.branch_id, fs.status, fs.created_at, fs.updated_at,
             b.name AS branch_name, b.code AS branch_code
      FROM finance_segments fs
      LEFT JOIN branches b ON b.id = fs.branch_id
      WHERE 1=1
    `;
    const params = [];

    if (branch_id && branch_id !== 'all') {
      sql += ' AND fs.branch_id = ?';
      params.push(Number(branch_id));
    }
    if (status && VALID_STATUSES.includes(status)) {
      sql += ' AND fs.status = ?';
      params.push(status);
    }
    if (search && String(search).trim()) {
      const like = `%${String(search).trim()}%`;
      sql += ' AND (fs.segment_name LIKE ? OR b.name LIKE ?)';
      params.push(like, like);
    }

    sql += ' ORDER BY fs.id DESC';
    const segments = await query(sql, params);
    res.json({ success: true, segments });
  } catch (error) {
    next(error);
  }
};

export const createSegment = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { segment_name, branch_id, status = 'active' } = req.body;

    if (!segment_name?.trim() || !branch_id) {
      return res.status(400).json({ message: 'Segment Name and Branch are required.' });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const branchRows = await query('SELECT id FROM branches WHERE id = ? LIMIT 1', [Number(branch_id)]);
    if (branchRows.length === 0) {
      return res.status(400).json({ message: 'Selected branch does not exist.' });
    }

    const result = await query(
      'INSERT INTO finance_segments (segment_name, branch_id, status) VALUES (?, ?, ?)',
      [segment_name.trim(), Number(branch_id), status]
    );

    const [segment] = await query(
      `SELECT fs.*, b.name AS branch_name, b.code AS branch_code
       FROM finance_segments fs LEFT JOIN branches b ON b.id = fs.branch_id
       WHERE fs.id = ?`,
      [result.insertId]
    );
    res.status(201).json({ success: true, message: 'Segment created successfully.', segment });
  } catch (error) {
    next(error);
  }
};

export const updateSegment = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const { segment_name, branch_id, status = 'active' } = req.body;

    if (!segment_name?.trim() || !branch_id) {
      return res.status(400).json({ message: 'Segment Name and Branch are required.' });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const existing = await query('SELECT id FROM finance_segments WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Segment not found.' });
    }

    const branchRows = await query('SELECT id FROM branches WHERE id = ? LIMIT 1', [Number(branch_id)]);
    if (branchRows.length === 0) {
      return res.status(400).json({ message: 'Selected branch does not exist.' });
    }

    await query(
      'UPDATE finance_segments SET segment_name = ?, branch_id = ?, status = ? WHERE id = ?',
      [segment_name.trim(), Number(branch_id), status, id]
    );

    const [segment] = await query(
      `SELECT fs.*, b.name AS branch_name, b.code AS branch_code
       FROM finance_segments fs LEFT JOIN branches b ON b.id = fs.branch_id
       WHERE fs.id = ?`,
      [id]
    );
    res.json({ success: true, message: 'Segment updated successfully.', segment });
  } catch (error) {
    next(error);
  }
};

export const deleteSegment = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const existing = await query('SELECT id FROM finance_segments WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Segment not found.' });
    }
    await query('DELETE FROM finance_segments WHERE id = ?', [id]);
    res.json({ success: true, message: 'Segment deleted successfully.' });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 3. CONCESSION CRUD
// ==========================================

export const getConcessions = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { academic_year_id, type, status, search } = req.query;

    let sql = `
      SELECT fc.id, fc.academic_year_id, fc.concession_name, fc.type, fc.value_amount,
             fc.status, fc.created_at, fc.updated_at,
             ay.name AS academic_year_name, ay.is_current AS academic_year_is_current
      FROM finance_concessions fc
      LEFT JOIN academic_years ay ON ay.id = fc.academic_year_id
      WHERE 1=1
    `;
    const params = [];

    if (academic_year_id && academic_year_id !== 'all') {
      sql += ' AND fc.academic_year_id = ?';
      params.push(Number(academic_year_id));
    }
    if (type && VALID_CONCESSION_TYPES.includes(type)) {
      sql += ' AND fc.type = ?';
      params.push(type);
    }
    if (status && VALID_STATUSES.includes(status)) {
      sql += ' AND fc.status = ?';
      params.push(status);
    }
    if (search && String(search).trim()) {
      const like = `%${String(search).trim()}%`;
      sql += ' AND (fc.concession_name LIKE ? OR ay.name LIKE ?)';
      params.push(like, like);
    }

    sql += ' ORDER BY fc.id DESC';
    const concessions = await query(sql, params);
    res.json({ success: true, concessions });
  } catch (error) {
    next(error);
  }
};

export const createConcession = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const {
      academic_year_id,
      concession_name,
      type,
      value_amount,
      status = 'active',
    } = req.body;

    if (!academic_year_id || !concession_name?.trim() || !type || value_amount === undefined || value_amount === null || value_amount === '') {
      return res.status(400).json({
        message: 'Academic Year, Concession Name, Type, and Value Amount are required.',
      });
    }
    if (!VALID_CONCESSION_TYPES.includes(type)) {
      return res.status(400).json({ message: 'Type must be percentage or fixed.' });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const numericVal = Number(value_amount);
    if (!Number.isFinite(numericVal) || numericVal < 0) {
      return res.status(400).json({ message: 'Value Amount must be a valid non-negative number.' });
    }
    if (type === 'percentage' && numericVal > 100) {
      return res.status(400).json({ message: 'Percentage concession cannot exceed 100%.' });
    }

    const ayRows = await query('SELECT id FROM academic_years WHERE id = ? LIMIT 1', [Number(academic_year_id)]);
    if (ayRows.length === 0) {
      return res.status(400).json({ message: 'Selected academic year does not exist.' });
    }

    const result = await query(
      `INSERT INTO finance_concessions (academic_year_id, concession_name, type, value_amount, status)
       VALUES (?, ?, ?, ?, ?)`,
      [Number(academic_year_id), concession_name.trim(), type, numericVal.toFixed(2), status]
    );

    const [concession] = await query(
      `SELECT fc.*, ay.name AS academic_year_name
       FROM finance_concessions fc LEFT JOIN academic_years ay ON ay.id = fc.academic_year_id
       WHERE fc.id = ?`,
      [result.insertId]
    );
    res.status(201).json({ success: true, message: 'Concession created successfully.', concession });
  } catch (error) {
    next(error);
  }
};

export const updateConcession = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const {
      academic_year_id,
      concession_name,
      type,
      value_amount,
      status = 'active',
    } = req.body;

    if (!academic_year_id || !concession_name?.trim() || !type || value_amount === undefined || value_amount === null || value_amount === '') {
      return res.status(400).json({
        message: 'Academic Year, Concession Name, Type, and Value Amount are required.',
      });
    }
    if (!VALID_CONCESSION_TYPES.includes(type)) {
      return res.status(400).json({ message: 'Type must be percentage or fixed.' });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const numericVal = Number(value_amount);
    if (!Number.isFinite(numericVal) || numericVal < 0) {
      return res.status(400).json({ message: 'Value Amount must be a valid non-negative number.' });
    }
    if (type === 'percentage' && numericVal > 100) {
      return res.status(400).json({ message: 'Percentage concession cannot exceed 100%.' });
    }

    const existing = await query('SELECT id FROM finance_concessions WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Concession not found.' });
    }

    const ayRows = await query('SELECT id FROM academic_years WHERE id = ? LIMIT 1', [Number(academic_year_id)]);
    if (ayRows.length === 0) {
      return res.status(400).json({ message: 'Selected academic year does not exist.' });
    }

    await query(
      `UPDATE finance_concessions
       SET academic_year_id = ?, concession_name = ?, type = ?, value_amount = ?, status = ?
       WHERE id = ?`,
      [Number(academic_year_id), concession_name.trim(), type, numericVal.toFixed(2), status, id]
    );

    const [concession] = await query(
      `SELECT fc.*, ay.name AS academic_year_name
       FROM finance_concessions fc LEFT JOIN academic_years ay ON ay.id = fc.academic_year_id
       WHERE fc.id = ?`,
      [id]
    );
    res.json({ success: true, message: 'Concession updated successfully.', concession });
  } catch (error) {
    next(error);
  }
};

export const deleteConcession = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const existing = await query('SELECT id FROM finance_concessions WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Concession not found.' });
    }
    await query('DELETE FROM finance_concessions WHERE id = ?', [id]);
    res.json({ success: true, message: 'Concession deleted successfully.' });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 4. BILL TYPE CRUD
// ==========================================

export const getBillTypes = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { branch_id, bank_id, status, search } = req.query;

    let sql = `
      SELECT fbt.id, fbt.bill_type_name, fbt.branch_id, fbt.bank_id, fbt.status,
             fbt.created_at, fbt.updated_at,
             b.name AS branch_name, b.code AS branch_code,
             bk.bank_name, bk.bank_branch_name, bk.ifsc_code
      FROM finance_bill_types fbt
      LEFT JOIN branches b ON b.id = fbt.branch_id
      LEFT JOIN finance_banks bk ON bk.id = fbt.bank_id
      WHERE 1=1
    `;
    const params = [];

    if (branch_id && branch_id !== 'all') {
      sql += ' AND fbt.branch_id = ?';
      params.push(Number(branch_id));
    }
    if (bank_id && bank_id !== 'all') {
      sql += ' AND fbt.bank_id = ?';
      params.push(Number(bank_id));
    }
    if (status && VALID_STATUSES.includes(status)) {
      sql += ' AND fbt.status = ?';
      params.push(status);
    }
    if (search && String(search).trim()) {
      const like = `%${String(search).trim()}%`;
      sql += ' AND (fbt.bill_type_name LIKE ? OR b.name LIKE ? OR bk.bank_name LIKE ?)';
      params.push(like, like, like);
    }

    sql += ' ORDER BY fbt.id DESC';
    const billTypes = await query(sql, params);
    res.json({ success: true, billTypes });
  } catch (error) {
    next(error);
  }
};

export const createBillType = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { bill_type_name, branch_id, bank_id, status = 'active' } = req.body;

    if (!bill_type_name?.trim() || !branch_id || !bank_id) {
      return res.status(400).json({
        message: 'Bill Type name, Branch, and Bank are required.',
      });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const branchRows = await query('SELECT id FROM branches WHERE id = ? LIMIT 1', [Number(branch_id)]);
    if (branchRows.length === 0) {
      return res.status(400).json({ message: 'Selected branch does not exist.' });
    }

    const bankRows = await query('SELECT id FROM finance_banks WHERE id = ? LIMIT 1', [Number(bank_id)]);
    if (bankRows.length === 0) {
      return res.status(400).json({ message: 'Selected bank does not exist.' });
    }

    const result = await query(
      'INSERT INTO finance_bill_types (bill_type_name, branch_id, bank_id, status) VALUES (?, ?, ?, ?)',
      [bill_type_name.trim(), Number(branch_id), Number(bank_id), status]
    );

    const [billType] = await query(
      `SELECT fbt.*, b.name AS branch_name, b.code AS branch_code,
              bk.bank_name, bk.bank_branch_name, bk.ifsc_code
       FROM finance_bill_types fbt
       LEFT JOIN branches b ON b.id = fbt.branch_id
       LEFT JOIN finance_banks bk ON bk.id = fbt.bank_id
       WHERE fbt.id = ?`,
      [result.insertId]
    );
    res.status(201).json({ success: true, message: 'Bill Type created successfully.', billType });
  } catch (error) {
    next(error);
  }
};

export const updateBillType = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const { bill_type_name, branch_id, bank_id, status = 'active' } = req.body;

    if (!bill_type_name?.trim() || !branch_id || !bank_id) {
      return res.status(400).json({
        message: 'Bill Type name, Branch, and Bank are required.',
      });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Status must be active or inactive.' });
    }

    const existing = await query('SELECT id FROM finance_bill_types WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bill Type not found.' });
    }

    const branchRows = await query('SELECT id FROM branches WHERE id = ? LIMIT 1', [Number(branch_id)]);
    if (branchRows.length === 0) {
      return res.status(400).json({ message: 'Selected branch does not exist.' });
    }

    const bankRows = await query('SELECT id FROM finance_banks WHERE id = ? LIMIT 1', [Number(bank_id)]);
    if (bankRows.length === 0) {
      return res.status(400).json({ message: 'Selected bank does not exist.' });
    }

    await query(
      'UPDATE finance_bill_types SET bill_type_name = ?, branch_id = ?, bank_id = ?, status = ? WHERE id = ?',
      [bill_type_name.trim(), Number(branch_id), Number(bank_id), status, id]
    );

    const [billType] = await query(
      `SELECT fbt.*, b.name AS branch_name, b.code AS branch_code,
              bk.bank_name, bk.bank_branch_name, bk.ifsc_code
       FROM finance_bill_types fbt
       LEFT JOIN branches b ON b.id = fbt.branch_id
       LEFT JOIN finance_banks bk ON bk.id = fbt.bank_id
       WHERE fbt.id = ?`,
      [id]
    );
    res.json({ success: true, message: 'Bill Type updated successfully.', billType });
  } catch (error) {
    next(error);
  }
};

export const deleteBillType = async (req, res, next) => {
  try {
    await ensureFinanceTables();
    const { id } = req.params;
    const existing = await query('SELECT id FROM finance_bill_types WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bill Type not found.' });
    }
    await query('DELETE FROM finance_bill_types WHERE id = ?', [id]);
    res.json({ success: true, message: 'Bill Type deleted successfully.' });
  } catch (error) {
    next(error);
  }
};