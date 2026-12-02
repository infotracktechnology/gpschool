import { pool, query } from '../../config/database.js';
import { sanitizeScopeId } from '../../middleware/authMiddleware.js';
import {
  generateDailyCode,
  generateAssetTag,
  auditLog,
  adjustStock,
  calculateDepreciation,
} from './inventoryHelpers.js';

const todayStr = () => new Date().toISOString().slice(0, 10);

// ============ STORES / WAREHOUSES ============
export const getStores = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { store_type, status, search } = req.query;
    let sql = `
      SELECT s.*, b.name AS branch_name,
             TRIM(CONCAT(COALESCE(sp.first_name,''), ' ', COALESCE(sp.last_name,''))) AS incharge_name,
             sp.emp_no AS incharge_emp_no,
             COALESCE((SELECT SUM(ss.quantity) FROM inventory_store_stock ss WHERE ss.store_id = s.id), 0) AS total_stock_qty,
             COALESCE((SELECT SUM(ss.quantity * i.unit_cost) FROM inventory_store_stock ss JOIN inventory_items i ON ss.item_id = i.id WHERE ss.store_id = s.id), 0) AS total_stock_value,
             (SELECT COUNT(*) FROM inventory_assets a WHERE a.store_id = s.id AND a.status != 'disposed') AS asset_count
      FROM inventory_stores s
      LEFT JOIN branches b ON s.branch_id = b.id
      LEFT JOIN staff_profiles sp ON s.incharge_staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND s.branch_id = ?`; params.push(branchId); }
    if (store_type) { sql += ` AND s.store_type = ?`; params.push(store_type); }
    if (status) { sql += ` AND s.status = ?`; params.push(status); }
    if (search) { sql += ` AND (s.name LIKE ? OR s.store_code LIKE ? OR s.location LIKE ?)`; const q = `%${search}%`; params.push(q, q, q); }
    sql += ` ORDER BY s.branch_id ASC, (s.store_type = 'main') DESC, s.name ASC`;
    const rows = await query(sql, params);
    res.json({ success: true, stores: rows });
  } catch (e) { next(e); }
};

export const getStoreById = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT s.*, b.name AS branch_name,
              TRIM(CONCAT(COALESCE(sp.first_name,''), ' ', COALESCE(sp.last_name,''))) AS incharge_name
       FROM inventory_stores s
       LEFT JOIN branches b ON s.branch_id = b.id
       LEFT JOIN staff_profiles sp ON s.incharge_staff_id = sp.id
       WHERE s.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Store not found' });
    const stock = await query(
      `SELECT ss.*, i.item_code, i.name AS item_name, i.tracking_mode, i.unit_cost, u.symbol AS unit_symbol
       FROM inventory_store_stock ss
       JOIN inventory_items i ON ss.item_id = i.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE ss.store_id = ? ORDER BY i.name ASC`,
      [req.params.id]
    );
    res.json({ success: true, store: rows[0], stock });
  } catch (e) { next(e); }
};

export const createStore = async (req, res, next) => {
  try {
    const b = req.body;
    const branchId = Number(b.branch_id || req.scope?.branchId || req.user?.branch_id || 2);
    if (!b.name?.trim()) return res.status(400).json({ message: 'Store name is required' });
    const storeCode = b.store_code?.trim() || `STR-${branchId}-${Date.now().toString().slice(-4)}`;
    const result = await query(
      `INSERT INTO inventory_stores (branch_id, store_code, name, store_type, location, incharge_staff_id, description, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branchId,
        storeCode,
        b.name.trim(),
        b.store_type || 'other',
        b.location || null,
        b.incharge_staff_id ? Number(b.incharge_staff_id) : null,
        b.description || null,
        b.status || 'active',
      ]
    );
    await auditLog('store', result.insertId, 'create', null, { ...b, store_code: storeCode }, req.user?.id, req);
    res.status(201).json({ success: true, id: result.insertId, store_code: storeCode });
  } catch (e) { next(e); }
};

export const updateStore = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_stores WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Store not found' });
    const b = req.body;
    await query(
      `UPDATE inventory_stores SET
         name = COALESCE(?, name),
         store_type = COALESCE(?, store_type),
         location = ?,
         incharge_staff_id = ?,
         description = ?,
         status = COALESCE(?, status)
       WHERE id = ?`,
      [
        b.name?.trim() || null,
        b.store_type || null,
        b.location !== undefined ? (b.location || null) : existing[0].location,
        b.incharge_staff_id !== undefined ? (b.incharge_staff_id ? Number(b.incharge_staff_id) : null) : existing[0].incharge_staff_id,
        b.description !== undefined ? (b.description || null) : existing[0].description,
        b.status || null,
        req.params.id,
      ]
    );
    await auditLog('store', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const deleteStore = async (req, res, next) => {
  try {
    const stock = await query('SELECT COUNT(*) AS c FROM inventory_store_stock WHERE store_id = ? AND quantity > 0', [req.params.id]);
    const assets = await query(`SELECT COUNT(*) AS c FROM inventory_assets WHERE store_id = ? AND status != 'disposed'`, [req.params.id]);
    if (stock[0].c > 0 || assets[0].c > 0) {
      return res.status(400).json({ message: 'Store has active stock or assets and cannot be deleted. Set inactive instead.' });
    }
    await query('DELETE FROM inventory_stores WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const getStoreStock = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { store_id, item_id, expiring_within_days } = req.query;
    let sql = `
      SELECT ss.*, i.item_code, i.name AS item_name, i.tracking_mode, i.unit_cost, i.reorder_level,
             u.symbol AS unit_symbol, s.name AS store_name, s.store_type, b.name AS branch_name,
             DATEDIFF(ss.expiry_date, CURDATE()) AS days_to_expiry
      FROM inventory_store_stock ss
      JOIN inventory_items i ON ss.item_id = i.id
      LEFT JOIN inventory_units u ON i.unit_id = u.id
      LEFT JOIN inventory_stores s ON ss.store_id = s.id
      LEFT JOIN branches b ON ss.branch_id = b.id
      WHERE ss.quantity > 0`;
    const params = [];
    if (branchId) { sql += ` AND ss.branch_id = ?`; params.push(branchId); }
    if (store_id) { sql += ` AND ss.store_id = ?`; params.push(store_id); }
    if (item_id) { sql += ` AND ss.item_id = ?`; params.push(item_id); }
    if (expiring_within_days) {
      sql += ` AND ss.expiry_date IS NOT NULL AND ss.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`;
      params.push(Number(expiring_within_days));
    }
    sql += ` ORDER BY ss.expiry_date IS NULL, ss.expiry_date ASC, i.name ASC`;
    const rows = await query(sql, params);
    res.json({ success: true, stock: rows });
  } catch (e) { next(e); }
};

// ============ PURCHASE REQUISITIONS (PR -> PO) ============
export const getPRs = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { status, priority, search } = req.query;
    let sql = `
      SELECT pr.*, b.name AS branch_name, s.name AS store_name,
             u1.name AS requested_by_name, u2.name AS approved_by_name,
             po.po_number AS converted_po_number,
             (SELECT COUNT(*) FROM inventory_pr_items pri WHERE pri.pr_id = pr.id) AS item_count,
             (SELECT COALESCE(SUM(pri.quantity * pri.estimated_unit_price), 0) FROM inventory_pr_items pri WHERE pri.pr_id = pr.id) AS estimated_total
      FROM inventory_purchase_requisitions pr
      LEFT JOIN branches b ON pr.branch_id = b.id
      LEFT JOIN inventory_stores s ON pr.store_id = s.id
      LEFT JOIN users u1 ON pr.requested_by = u1.id
      LEFT JOIN users u2 ON pr.approved_by = u2.id
      LEFT JOIN inventory_purchase_orders po ON pr.converted_po_id = po.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND pr.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND pr.status = ?`; params.push(status); }
    if (priority) { sql += ` AND pr.priority = ?`; params.push(priority); }
    if (search) { sql += ` AND (pr.pr_number LIKE ? OR pr.department_name LIKE ?)`; const q = `%${search}%`; params.push(q, q); }
    sql += ` ORDER BY pr.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, purchase_requisitions: rows });
  } catch (e) { next(e); }
};

export const getPRById = async (req, res, next) => {
  try {
    const prs = await query(
      `SELECT pr.*, b.name AS branch_name, s.name AS store_name,
              u1.name AS requested_by_name, u2.name AS approved_by_name,
              po.po_number AS converted_po_number
       FROM inventory_purchase_requisitions pr
       LEFT JOIN branches b ON pr.branch_id = b.id
       LEFT JOIN inventory_stores s ON pr.store_id = s.id
       LEFT JOIN users u1 ON pr.requested_by = u1.id
       LEFT JOIN users u2 ON pr.approved_by = u2.id
       LEFT JOIN inventory_purchase_orders po ON pr.converted_po_id = po.id
       WHERE pr.id = ?`,
      [req.params.id]
    );
    if (prs.length === 0) return res.status(404).json({ message: 'Purchase Requisition not found' });
    const items = await query(
      `SELECT pri.*, i.name AS item_name, i.item_code, i.tracking_mode, i.tax_rate, i.unit_cost, u.symbol AS unit_symbol
       FROM inventory_pr_items pri
       JOIN inventory_items i ON pri.item_id = i.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE pri.pr_id = ?`,
      [req.params.id]
    );
    res.json({ success: true, purchase_requisition: prs[0], items });
  } catch (e) { next(e); }
};

export const createPR = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const branchId = Number(b.branch_id || req.scope?.branchId || req.user?.branch_id || 2);
    if (!Array.isArray(b.items) || b.items.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'At least one item is required for requisition' });
    }
    const prNumber = await generateDailyCode('PR', 'inventory_purchase_requisitions', 'pr_number', conn);
    await conn.beginTransaction();
    const initialStatus = b.status === 'draft' ? 'draft' : 'pending_approval';
    const [prRes] = await conn.query(
      `INSERT INTO inventory_purchase_requisitions
       (pr_number, branch_id, store_id, department_name, requested_by, request_date, required_by_date, priority, status, justification)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        prNumber,
        branchId,
        b.store_id ? Number(b.store_id) : null,
        b.department_name || null,
        req.user?.id || null,
        b.request_date || todayStr(),
        b.required_by_date || null,
        b.priority || 'normal',
        initialStatus,
        b.justification || null,
      ]
    );
    const prId = prRes.insertId;
    for (const it of b.items) {
      await conn.query(
        `INSERT INTO inventory_pr_items (pr_id, item_id, quantity, estimated_unit_price, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [prId, Number(it.item_id), Number(it.quantity) || 1, Number(it.estimated_unit_price) || 0, it.notes || null]
      );
    }
    await conn.commit();
    conn.release();
    await auditLog('purchase_requisition', prId, 'create', null, { pr_number: prNumber, status: initialStatus }, req.user?.id, req);
    res.status(201).json({ success: true, id: prId, pr_number: prNumber, status: initialStatus });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const submitPR = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_requisitions WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PR not found' });
    if (existing[0].status !== 'draft') return res.status(400).json({ message: 'Only draft PRs can be submitted' });
    await query(`UPDATE inventory_purchase_requisitions SET status = 'pending_approval' WHERE id = ?`, [req.params.id]);
    res.json({ success: true, status: 'pending_approval' });
  } catch (e) { next(e); }
};

export const approvePR = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_requisitions WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PR not found' });
    if (!['draft', 'pending_approval'].includes(existing[0].status)) {
      return res.status(400).json({ message: `Cannot approve PR in status ${existing[0].status}` });
    }
    await query(
      `UPDATE inventory_purchase_requisitions SET status = 'approved', approved_by = ?, approved_at = NOW(), rejection_reason = NULL WHERE id = ?`,
      [req.user?.id || null, req.params.id]
    );
    await auditLog('purchase_requisition', req.params.id, 'status_change', existing[0], { status: 'approved' }, req.user?.id, req);
    res.json({ success: true, status: 'approved' });
  } catch (e) { next(e); }
};

export const rejectPR = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_requisitions WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PR not found' });
    if (!['draft', 'pending_approval'].includes(existing[0].status)) {
      return res.status(400).json({ message: `Cannot reject PR in status ${existing[0].status}` });
    }
    await query(
      `UPDATE inventory_purchase_requisitions SET status = 'rejected', approved_by = ?, approved_at = NOW(), rejection_reason = ? WHERE id = ?`,
      [req.user?.id || null, req.body?.reason || 'Rejected', req.params.id]
    );
    await auditLog('purchase_requisition', req.params.id, 'status_change', existing[0], { status: 'rejected' }, req.user?.id, req);
    res.json({ success: true, status: 'rejected' });
  } catch (e) { next(e); }
};

export const convertPRToPO = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const prRows = await query('SELECT * FROM inventory_purchase_requisitions WHERE id = ?', [req.params.id]);
    if (prRows.length === 0) { conn.release(); return res.status(404).json({ message: 'PR not found' }); }
    const pr = prRows[0];
    if (pr.status !== 'approved') {
      conn.release();
      return res.status(400).json({ message: 'Only approved PRs can be converted to PO' });
    }
    const { supplier_id, order_date, expected_date, payment_terms, shipping_address, billing_address, remarks } = req.body;
    if (!supplier_id) {
      conn.release();
      return res.status(400).json({ message: 'Supplier is required to create PO from PR' });
    }
    const prItems = await query(
      `SELECT pri.*, i.tax_rate, i.unit_cost FROM inventory_pr_items pri JOIN inventory_items i ON pri.item_id = i.id WHERE pri.pr_id = ?`,
      [pr.id]
    );
    if (prItems.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'PR has no line items' });
    }
    const poNumber = await generateDailyCode('PO', 'inventory_purchase_orders', 'po_number', conn);
    await conn.beginTransaction();

    let subtotal = 0, taxAmount = 0;
    const computedLines = prItems.map((it) => {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.estimated_unit_price) || Number(it.unit_cost) || 0;
      const taxRate = Number(it.tax_rate) || 0;
      const lineTotal = qty * price;
      const lineTax = lineTotal * taxRate / 100;
      subtotal += lineTotal;
      taxAmount += lineTax;
      return { item_id: it.item_id, qty, price, taxRate, lineTotal, lineTax };
    });

    const [poRes] = await conn.query(
      `INSERT INTO inventory_purchase_orders
       (po_number, pr_id, branch_id, store_id, supplier_id, order_date, expected_date, status, subtotal, tax_amount, total_amount,
        payment_terms, shipping_address, billing_address, remarks, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        poNumber, pr.id, pr.branch_id, pr.store_id || null, Number(supplier_id),
        order_date || todayStr(), expected_date || pr.required_by_date || null,
        subtotal, taxAmount, subtotal + taxAmount,
        payment_terms || null, shipping_address || null, billing_address || null,
        remarks || `Converted from ${pr.pr_number}`, req.user?.id || null,
      ]
    );
    const poId = poRes.insertId;
    for (const l of computedLines) {
      await conn.query(
        `INSERT INTO inventory_purchase_order_items (po_id, item_id, quantity, unit_price, tax_rate, tax_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [poId, l.item_id, l.qty, l.price, l.taxRate, l.lineTax, l.lineTotal]
      );
    }
    await conn.query(
      `UPDATE inventory_purchase_requisitions SET status = 'converted_to_po', converted_po_id = ? WHERE id = ?`,
      [poId, pr.id]
    );
    await conn.commit();
    conn.release();
    await auditLog('purchase_order', poId, 'create', null, { po_number: poNumber, pr_id: pr.id }, req.user?.id, req);
    res.status(201).json({ success: true, id: poId, po_number: poNumber, pr_number: pr.pr_number });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

// ============ FIXED ASSET REGISTRY & LIFECYCLE ============
export const getAssets = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { store_id, status, custodian_staff_id, department_name, location_room, item_id, search, warranty_expiring_days } = req.query;
    let sql = `
      SELECT a.*, i.name AS item_name, i.item_code, c.name AS category_name,
             b.name AS branch_name, s.name AS store_name,
             sup.name AS amc_vendor_name,
             TRIM(CONCAT(COALESCE(sp.first_name,''), ' ', COALESCE(sp.last_name,''))) AS custodian_name,
             sp.emp_no AS custodian_emp_no
      FROM inventory_assets a
      JOIN inventory_items i ON a.item_id = i.id
      LEFT JOIN inventory_categories c ON i.category_id = c.id
      LEFT JOIN branches b ON a.branch_id = b.id
      LEFT JOIN inventory_stores s ON a.store_id = s.id
      LEFT JOIN inventory_suppliers sup ON a.amc_vendor_id = sup.id
      LEFT JOIN staff_profiles sp ON a.custodian_staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND a.branch_id = ?`; params.push(branchId); }
    if (store_id) { sql += ` AND a.store_id = ?`; params.push(store_id); }
    if (status) { sql += ` AND a.status = ?`; params.push(status); }
    if (custodian_staff_id) { sql += ` AND a.custodian_staff_id = ?`; params.push(custodian_staff_id); }
    if (department_name) { sql += ` AND a.department_name LIKE ?`; params.push(`%${department_name}%`); }
    if (location_room) { sql += ` AND (a.location_room LIKE ? OR a.location_building LIKE ?)`; params.push(`%${location_room}%`, `%${location_room}%`); }
    if (item_id) { sql += ` AND a.item_id = ?`; params.push(item_id); }
    if (search) {
      sql += ` AND (a.asset_tag LIKE ? OR a.serial_number LIKE ? OR i.name LIKE ? OR a.location_room LIKE ?)`;
      const q = `%${search}%`;
      params.push(q, q, q, q);
    }
    if (warranty_expiring_days) {
      const d = Number(warranty_expiring_days);
      sql += ` AND ((a.warranty_expiry IS NOT NULL AND a.warranty_expiry <= DATE_ADD(CURDATE(), INTERVAL ? DAY))
                 OR (a.amc_expiry IS NOT NULL AND a.amc_expiry <= DATE_ADD(CURDATE(), INTERVAL ? DAY)))`;
      params.push(d, d);
    }
    sql += ` ORDER BY a.created_at DESC`;
    const rows = await query(sql, params);
    const enriched = rows.map((r) => ({ ...r, depreciation: calculateDepreciation(r) }));
    res.json({ success: true, assets: enriched });
  } catch (e) { next(e); }
};

export const getAssetById = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT a.*, i.name AS item_name, i.item_code, c.name AS category_name,
              b.name AS branch_name, s.name AS store_name, sup.name AS amc_vendor_name,
              TRIM(CONCAT(COALESCE(sp.first_name,''), ' ', COALESCE(sp.last_name,''))) AS custodian_name,
              sp.emp_no AS custodian_emp_no
       FROM inventory_assets a
       JOIN inventory_items i ON a.item_id = i.id
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN branches b ON a.branch_id = b.id
       LEFT JOIN inventory_stores s ON a.store_id = s.id
       LEFT JOIN inventory_suppliers sup ON a.amc_vendor_id = sup.id
       LEFT JOIN staff_profiles sp ON a.custodian_staff_id = sp.id
       WHERE a.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Asset not found' });
    const [transfers, checkouts, maintenance, disposals] = await Promise.all([
      query(
        `SELECT t.*, b1.name AS from_branch_name, b2.name AS to_branch_name,
                TRIM(CONCAT(COALESCE(sp1.first_name,''), ' ', COALESCE(sp1.last_name,''))) AS from_custodian_name,
                TRIM(CONCAT(COALESCE(sp2.first_name,''), ' ', COALESCE(sp2.last_name,''))) AS to_custodian_name
         FROM inventory_asset_transfers t
         LEFT JOIN branches b1 ON t.from_branch_id = b1.id
         LEFT JOIN branches b2 ON t.to_branch_id = b2.id
         LEFT JOIN staff_profiles sp1 ON t.from_custodian_id = sp1.id
         LEFT JOIN staff_profiles sp2 ON t.to_custodian_id = sp2.id
         WHERE t.asset_id = ? ORDER BY t.transfer_date DESC, t.id DESC`,
        [req.params.id]
      ),
      query(`SELECT * FROM inventory_asset_checkouts WHERE asset_id = ? ORDER BY checkout_date DESC`, [req.params.id]),
      query(`SELECT * FROM inventory_asset_maintenance WHERE asset_id = ? ORDER BY service_date DESC`, [req.params.id]),
      query(`SELECT * FROM inventory_asset_disposals WHERE asset_id = ? ORDER BY created_at DESC`, [req.params.id]),
    ]);
    const asset = { ...rows[0], depreciation: calculateDepreciation(rows[0]) };
    res.json({ success: true, asset, transfers, checkouts, maintenance, disposals });
  } catch (e) { next(e); }
};

export const createAsset = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.item_id) return res.status(400).json({ message: 'Item is required' });
    const items = await query('SELECT * FROM inventory_items WHERE id = ?', [Number(b.item_id)]);
    if (items.length === 0) return res.status(404).json({ message: 'Item not found' });
    const item = items[0];
    const branchId = Number(b.branch_id || req.scope?.branchId || req.user?.branch_id || 2);
    const assetTag = b.asset_tag?.trim() || (await generateAssetTag());
    const barcodeValue = b.barcode_value?.trim() || assetTag;

    const result = await query(
      `INSERT INTO inventory_assets
       (asset_tag, barcode_value, item_id, branch_id, store_id, serial_number, model_no, purchase_date, purchase_value,
        salvage_value, useful_life_months, depreciation_method, depreciation_rate, warranty_expiry, amc_expiry, amc_vendor_id,
        location_building, location_room, department_name, custodian_staff_id, status, condition_grade, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        assetTag,
        barcodeValue,
        Number(b.item_id),
        branchId,
        b.store_id ? Number(b.store_id) : (item.default_store_id || null),
        b.serial_number || null,
        b.model_no || item.model_no || null,
        b.purchase_date || todayStr(),
        b.purchase_value !== undefined && b.purchase_value !== '' ? Number(b.purchase_value) : (Number(item.unit_cost) || 0),
        b.salvage_value !== undefined && b.salvage_value !== '' ? Number(b.salvage_value) : (Number(item.salvage_value) || 0),
        b.useful_life_months ? Number(b.useful_life_months) : (Number(item.useful_life_months) || 60),
        b.depreciation_method || (item.depreciation_method && item.depreciation_method !== 'none' ? item.depreciation_method : 'straight_line'),
        b.depreciation_rate !== undefined && b.depreciation_rate !== '' ? Number(b.depreciation_rate) : (Number(item.depreciation_rate) || 15),
        b.warranty_expiry || null,
        b.amc_expiry || null,
        b.amc_vendor_id ? Number(b.amc_vendor_id) : null,
        b.location_building || null,
        b.location_room || null,
        b.department_name || null,
        b.custodian_staff_id ? Number(b.custodian_staff_id) : null,
        b.custodian_staff_id ? 'assigned' : (b.status || 'available'),
        b.condition_grade || 'new',
        b.notes || null,
      ]
    );
    await auditLog('asset', result.insertId, 'create', null, { asset_tag: assetTag, ...b }, req.user?.id, req);
    res.status(201).json({ success: true, id: result.insertId, asset_tag: assetTag });
  } catch (e) { next(e); }
};

export const updateAsset = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Asset not found' });
    const b = req.body;
    const allowed = [
      'serial_number', 'model_no', 'purchase_date', 'depreciation_method', 'warranty_expiry', 'amc_expiry',
      'location_building', 'location_room', 'department_name', 'status', 'condition_grade', 'notes', 'barcode_value',
    ];
    const numAllowed = ['store_id', 'purchase_value', 'salvage_value', 'useful_life_months', 'depreciation_rate', 'amc_vendor_id', 'custodian_staff_id'];
    const fields = [];
    const params = [];
    for (const k of allowed) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' ? null : b[k]); }
    }
    for (const k of numAllowed) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' || b[k] === null ? null : Number(b[k])); }
    }
    if (fields.length === 0) return res.json({ success: true });
    params.push(req.params.id);
    await query(`UPDATE inventory_assets SET ${fields.join(', ')} WHERE id = ?`, params);
    await auditLog('asset', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const transferAsset = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const rows = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Asset not found' }); }
    const a = rows[0];
    if (a.status === 'disposed') { conn.release(); return res.status(400).json({ message: 'Disposed assets cannot be transferred' }); }

    const toBranchId = b.to_branch_id ? Number(b.to_branch_id) : a.branch_id;
    const toStoreId = b.to_store_id !== undefined ? (b.to_store_id ? Number(b.to_store_id) : null) : a.store_id;
    const toCustodian = b.to_custodian_id !== undefined ? (b.to_custodian_id ? Number(b.to_custodian_id) : null) : a.custodian_staff_id;
    const fromLoc = [a.location_building, a.location_room, a.department_name].filter(Boolean).join(' / ') || null;
    const toLoc = [b.location_building, b.location_room, b.department_name].filter(Boolean).join(' / ') || b.to_location || null;

    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO inventory_asset_transfers
       (asset_id, from_branch_id, to_branch_id, from_store_id, to_store_id, from_location, to_location, from_custodian_id, to_custodian_id, transfer_date, reason, transferred_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        a.id, a.branch_id, toBranchId, a.store_id, toStoreId, fromLoc, toLoc,
        a.custodian_staff_id, toCustodian, b.transfer_date || todayStr(), b.reason || null, req.user?.id || null,
      ]
    );
    await conn.query(
      `UPDATE inventory_assets SET
         branch_id = ?, store_id = ?,
         location_building = COALESCE(?, location_building),
         location_room = COALESCE(?, location_room),
         department_name = COALESCE(?, department_name),
         custodian_staff_id = ?,
         status = CASE WHEN status = 'available' AND ? IS NOT NULL THEN 'assigned' ELSE status END
       WHERE id = ?`,
      [
        toBranchId, toStoreId,
        b.location_building || null, b.location_room || null, b.department_name || null,
        toCustodian, toCustodian, a.id,
      ]
    );
    await conn.commit();
    conn.release();
    await auditLog('asset', a.id, 'update', a, { transferred: true, ...b }, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const checkoutAsset = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const rows = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Asset not found' }); }
    const a = rows[0];
    if (['checked_out', 'disposed', 'maintenance'].includes(a.status)) {
      conn.release();
      return res.status(400).json({ message: `Asset cannot be checked out while in status '${a.status}'` });
    }
    if (!b.borrower_name?.trim()) {
      conn.release();
      return res.status(400).json({ message: 'Borrower name is required' });
    }
    await conn.beginTransaction();
    const [coRes] = await conn.query(
      `INSERT INTO inventory_asset_checkouts
       (asset_id, branch_id, borrower_type, borrower_id, borrower_name, checkout_date, expected_return_date, condition_out, purpose, status, checked_out_by, notes)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, ?, 'checked_out', ?, ?)`,
      [
        a.id, a.branch_id, b.borrower_type || 'staff', b.borrower_id ? Number(b.borrower_id) : null,
        b.borrower_name.trim(), b.expected_return_date || null, b.condition_out || a.condition_grade,
        b.purpose || null, req.user?.id || null, b.notes || null,
      ]
    );
    await conn.query(`UPDATE inventory_assets SET status = 'checked_out' WHERE id = ?`, [a.id]);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true, id: coRes.insertId });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const checkinAsset = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const rows = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Asset not found' }); }
    const a = rows[0];
    const openCo = await query(
      `SELECT * FROM inventory_asset_checkouts WHERE asset_id = ? AND status IN ('checked_out','overdue') ORDER BY id DESC LIMIT 1`,
      [a.id]
    );
    if (openCo.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'No active checkout found for this asset' });
    }
    await conn.beginTransaction();
    await conn.query(
      `UPDATE inventory_asset_checkouts SET status = 'returned', actual_return_date = NOW(), condition_in = ?, checked_in_by = ?, notes = COALESCE(?, notes) WHERE id = ?`,
      [b.condition_in || a.condition_grade, req.user?.id || null, b.notes || null, openCo[0].id]
    );
    const nextStatus = a.custodian_staff_id ? 'assigned' : 'available';
    await conn.query(
      `UPDATE inventory_assets SET status = ?, condition_grade = COALESCE(?, condition_grade) WHERE id = ?`,
      [nextStatus, b.condition_in || null, a.id]
    );
    await conn.commit();
    conn.release();
    res.json({ success: true, status: nextStatus });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getAssetCheckouts = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { status } = req.query;
    let sql = `
      SELECT co.*, a.asset_tag, a.serial_number, i.name AS item_name
      FROM inventory_asset_checkouts co
      JOIN inventory_assets a ON co.asset_id = a.id
      JOIN inventory_items i ON a.item_id = i.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND co.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND co.status = ?`; params.push(status); }
    sql += ` ORDER BY co.checkout_date DESC LIMIT 200`;
    const rows = await query(sql, params);
    res.json({ success: true, checkouts: rows });
  } catch (e) { next(e); }
};

export const logAssetMaintenance = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const rows = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Asset not found' }); }
    const a = rows[0];
    await conn.beginTransaction();
    const mStatus = b.status || 'completed';
    const [mRes] = await conn.query(
      `INSERT INTO inventory_asset_maintenance
       (asset_id, branch_id, maintenance_type, vendor_id, vendor_name, service_date, next_due_date, cost, invoice_no, description, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        a.id, a.branch_id, b.maintenance_type || 'repair',
        b.vendor_id ? Number(b.vendor_id) : null, b.vendor_name || null,
        b.service_date || todayStr(), b.next_due_date || null,
        Number(b.cost) || 0, b.invoice_no || null, b.description || null, mStatus, req.user?.id || null,
      ]
    );
    if (mStatus === 'in_progress' || mStatus === 'scheduled') {
      await conn.query(`UPDATE inventory_assets SET status = 'maintenance' WHERE id = ?`, [a.id]);
    } else if (mStatus === 'completed' && a.status === 'maintenance') {
      await conn.query(`UPDATE inventory_assets SET status = ? WHERE id = ?`, [a.custodian_staff_id ? 'assigned' : 'available', a.id]);
    }
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true, id: mRes.insertId });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getAssetMaintenanceLogs = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT m.*, a.asset_tag, i.name AS item_name, v.name AS linked_vendor_name
      FROM inventory_asset_maintenance m
      JOIN inventory_assets a ON m.asset_id = a.id
      JOIN inventory_items i ON a.item_id = i.id
      LEFT JOIN inventory_suppliers v ON m.vendor_id = v.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND m.branch_id = ?`; params.push(branchId); }
    if (req.query.asset_id) { sql += ` AND m.asset_id = ?`; params.push(req.query.asset_id); }
    sql += ` ORDER BY m.service_date DESC LIMIT 200`;
    const rows = await query(sql, params);
    res.json({ success: true, maintenance_logs: rows });
  } catch (e) { next(e); }
};

export const requestAssetDisposal = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const rows = await query('SELECT * FROM inventory_assets WHERE id = ?', [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Asset not found' }); }
    const a = rows[0];
    if (a.status === 'disposed') { conn.release(); return res.status(400).json({ message: 'Asset already disposed' }); }
    const dep = calculateDepreciation(a, b.disposal_date);
    const dispNo = await generateDailyCode('DSP', 'inventory_asset_disposals', 'disposal_number', conn);
    await conn.beginTransaction();
    const [dRes] = await conn.query(
      `INSERT INTO inventory_asset_disposals
       (disposal_number, asset_id, branch_id, disposal_type, disposal_date, book_value, salvage_realized, reason, requested_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval')`,
      [
        dispNo, a.id, a.branch_id, b.disposal_type || 'scrap', b.disposal_date || todayStr(),
        dep.current_book_value, Number(b.salvage_realized) || 0, b.reason || null, req.user?.id || null,
      ]
    );
    await conn.query(`UPDATE inventory_assets SET status = 'pending_disposal' WHERE id = ?`, [a.id]);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true, id: dRes.insertId, disposal_number: dispNo });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const approveAssetDisposal = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { decision, remarks } = req.body; // 'approved' | 'rejected'
    const rows = await query('SELECT * FROM inventory_asset_disposals WHERE id = ?', [req.params.disposalId]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Disposal request not found' }); }
    const d = rows[0];
    if (d.status !== 'pending_approval') {
      conn.release();
      return res.status(400).json({ message: `Disposal already ${d.status}` });
    }
    const nextStatus = decision === 'rejected' ? 'rejected' : 'approved';
    await conn.beginTransaction();
    await conn.query(
      `UPDATE inventory_asset_disposals SET status = ?, approved_by = ?, approved_at = NOW(), remarks = ? WHERE id = ?`,
      [nextStatus, req.user?.id || null, remarks || null, d.id]
    );
    if (nextStatus === 'approved') {
      await conn.query(`UPDATE inventory_assets SET status = 'disposed' WHERE id = ?`, [d.asset_id]);
    } else {
      const assetRows = await conn.query('SELECT custodian_staff_id FROM inventory_assets WHERE id = ?', [d.asset_id]);
      const fallback = assetRows[0][0]?.custodian_staff_id ? 'assigned' : 'available';
      await conn.query(`UPDATE inventory_assets SET status = ? WHERE id = ?`, [fallback, d.asset_id]);
    }
    await conn.commit();
    conn.release();
    await auditLog('asset_disposal', d.id, 'status_change', d, { status: nextStatus }, req.user?.id, req);
    res.json({ success: true, status: nextStatus });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getAssetDisposals = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT d.*, a.asset_tag, i.name AS item_name, u1.name AS requested_by_name, u2.name AS approved_by_name
      FROM inventory_asset_disposals d
      JOIN inventory_assets a ON d.asset_id = a.id
      JOIN inventory_items i ON a.item_id = i.id
      LEFT JOIN users u1 ON d.requested_by = u1.id
      LEFT JOIN users u2 ON d.approved_by = u2.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND d.branch_id = ?`; params.push(branchId); }
    sql += ` ORDER BY d.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, disposals: rows });
  } catch (e) { next(e); }
};

// ============ PHYSICAL STOCK VERIFICATION & AUDIT ============
export const getStockAudits = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { status } = req.query;
    let sql = `
      SELECT sa.*, b.name AS branch_name, s.name AS store_name,
             u1.name AS conducted_by_name, u2.name AS approved_by_name,
             (SELECT COUNT(*) FROM inventory_stock_audit_items sai WHERE sai.audit_id = sa.id) AS total_lines,
             (SELECT COUNT(*) FROM inventory_stock_audit_items sai WHERE sai.audit_id = sa.id AND sai.variance_type != 'match') AS variance_lines
      FROM inventory_stock_audits sa
      LEFT JOIN branches b ON sa.branch_id = b.id
      LEFT JOIN inventory_stores s ON sa.store_id = s.id
      LEFT JOIN users u1 ON sa.conducted_by = u1.id
      LEFT JOIN users u2 ON sa.approved_by = u2.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND sa.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND sa.status = ?`; params.push(status); }
    sql += ` ORDER BY sa.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, audits: rows });
  } catch (e) { next(e); }
};

export const getStockAuditById = async (req, res, next) => {
  try {
    const audits = await query(
      `SELECT sa.*, b.name AS branch_name, s.name AS store_name,
              u1.name AS conducted_by_name, u2.name AS approved_by_name
       FROM inventory_stock_audits sa
       LEFT JOIN branches b ON sa.branch_id = b.id
       LEFT JOIN inventory_stores s ON sa.store_id = s.id
       LEFT JOIN users u1 ON sa.conducted_by = u1.id
       LEFT JOIN users u2 ON sa.approved_by = u2.id
       WHERE sa.id = ?`,
      [req.params.id]
    );
    if (audits.length === 0) return res.status(404).json({ message: 'Stock audit not found' });
    const items = await query(
      `SELECT sai.*, i.item_code, i.name AS item_name, i.tracking_mode, u.symbol AS unit_symbol,
              a.asset_tag, a.location_room, a.status AS asset_status
       FROM inventory_stock_audit_items sai
       LEFT JOIN inventory_items i ON sai.item_id = i.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       LEFT JOIN inventory_assets a ON sai.asset_id = a.id
       WHERE sai.audit_id = ?
       ORDER BY i.name ASC, a.asset_tag ASC`,
      [req.params.id]
    );
    res.json({ success: true, audit: audits[0], items });
  } catch (e) { next(e); }
};

export const createStockAudit = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const branchId = Number(b.branch_id || req.scope?.branchId || req.user?.branch_id || 2);
    const storeId = b.store_id ? Number(b.store_id) : null;
    const auditType = b.audit_type || 'combined';
    const auditNumber = await generateDailyCode('AUD', 'inventory_stock_audits', 'audit_number', conn);

    await conn.beginTransaction();
    const [aRes] = await conn.query(
      `INSERT INTO inventory_stock_audits (audit_number, branch_id, store_id, audit_type, audit_date, conducted_by, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?)`,
      [auditNumber, branchId, storeId, auditType, b.audit_date || todayStr(), req.user?.id || null, b.notes || null]
    );
    const auditId = aRes.insertId;

    // Populate system consumables
    if (auditType === 'consumable' || auditType === 'combined') {
      const consumableRows = storeId
        ? await conn.query(
            `SELECT ss.item_id, SUM(ss.quantity) AS system_qty, i.unit_cost
             FROM inventory_store_stock ss
             JOIN inventory_items i ON ss.item_id = i.id
             WHERE ss.branch_id = ? AND ss.store_id = ? AND i.tracking_mode = 'CONSUMABLE'
             GROUP BY ss.item_id, i.unit_cost`,
            [branchId, storeId]
          )
        : await conn.query(
            `SELECT bs.item_id, bs.quantity AS system_qty, i.unit_cost
             FROM inventory_branch_stock bs
             JOIN inventory_items i ON bs.item_id = i.id
             WHERE bs.branch_id = ? AND i.tracking_mode = 'CONSUMABLE'`,
            [branchId]
          );
      for (const r of consumableRows[0]) {
        const sysQty = Number(r.system_qty) || 0;
        await conn.query(
          `INSERT INTO inventory_stock_audit_items (audit_id, item_id, system_qty, physical_qty, variance_qty, variance_type, unit_cost, variance_value)
           VALUES (?, ?, ?, ?, 0, 'match', ?, 0)`,
          [auditId, r.item_id, sysQty, sysQty, Number(r.unit_cost) || 0]
        );
      }
    }

    // Populate active fixed assets
    if (auditType === 'fixed_asset' || auditType === 'combined') {
      const assetRows = await conn.query(
        `SELECT id AS asset_id, item_id, purchase_value FROM inventory_assets
         WHERE branch_id = ? ${storeId ? 'AND store_id = ?' : ''} AND status != 'disposed'`,
        storeId ? [branchId, storeId] : [branchId]
      );
      for (const r of assetRows[0]) {
        await conn.query(
          `INSERT INTO inventory_stock_audit_items (audit_id, item_id, asset_id, system_qty, physical_qty, variance_qty, variance_type, unit_cost, variance_value)
           VALUES (?, ?, ?, 1, 1, 0, 'match', ?, 0)`,
          [auditId, r.item_id, r.asset_id, Number(r.purchase_value) || 0]
        );
      }
    }

    await conn.commit();
    conn.release();
    res.status(201).json({ success: true, id: auditId, audit_number: auditNumber });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const updateStockAuditCounts = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const audits = await query('SELECT * FROM inventory_stock_audits WHERE id = ?', [req.params.id]);
    if (audits.length === 0) { conn.release(); return res.status(404).json({ message: 'Stock audit not found' }); }
    if (!['in_progress', 'submitted'].includes(audits[0].status)) {
      conn.release();
      return res.status(400).json({ message: `Audit already ${audits[0].status}` });
    }
    const { items, submit } = req.body;
    if (!Array.isArray(items)) { conn.release(); return res.status(400).json({ message: 'items array required' }); }

    await conn.beginTransaction();
    let totalVarVal = 0;
    for (const line of items) {
      const existingLine = await conn.query('SELECT * FROM inventory_stock_audit_items WHERE id = ? AND audit_id = ?', [line.id, req.params.id]);
      if (existingLine[0].length === 0) continue;
      const cur = existingLine[0][0];
      const sysQty = Number(cur.system_qty) || 0;
      const physQty = line.physical_qty !== undefined && line.physical_qty !== '' ? Number(line.physical_qty) : sysQty;
      const varQty = physQty - sysQty;
      let varType = line.variance_type;
      if (!varType || varType === 'match' || varType === 'excess' || varType === 'missing') {
        varType = varQty === 0 ? 'match' : varQty > 0 ? 'excess' : 'missing';
      }
      const varVal = varQty * (Number(cur.unit_cost) || 0);
      totalVarVal += varVal;
      await conn.query(
        `UPDATE inventory_stock_audit_items SET physical_qty = ?, variance_qty = ?, variance_type = ?, variance_value = ?, remarks = ? WHERE id = ?`,
        [physQty, varQty, varType, varVal, line.remarks || null, cur.id]
      );
    }

    const [sumRows] = await conn.query(
      `SELECT COALESCE(SUM(variance_value), 0) AS tv FROM inventory_stock_audit_items WHERE audit_id = ?`,
      [req.params.id]
    );
    const nextStatus = submit ? 'submitted' : audits[0].status;
    await conn.query(
      `UPDATE inventory_stock_audits SET total_variance_value = ?, status = ? WHERE id = ?`,
      [Number(sumRows[0].tv) || totalVarVal, nextStatus, req.params.id]
    );
    await conn.commit();
    conn.release();
    res.json({ success: true, status: nextStatus, total_variance_value: Number(sumRows[0].tv) || totalVarVal });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const approveStockAudit = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { decision } = req.body; // 'approved' | 'rejected'
    const audits = await query('SELECT * FROM inventory_stock_audits WHERE id = ?', [req.params.id]);
    if (audits.length === 0) { conn.release(); return res.status(404).json({ message: 'Audit not found' }); }
    const audit = audits[0];
    if (!['in_progress', 'submitted'].includes(audit.status)) {
      conn.release();
      return res.status(400).json({ message: `Audit already ${audit.status}` });
    }
    const nextStatus = decision === 'rejected' ? 'rejected' : 'approved';

    await conn.beginTransaction();
    if (nextStatus === 'approved') {
      const [lines] = await conn.query(`SELECT * FROM inventory_stock_audit_items WHERE audit_id = ?`, [audit.id]);
      for (const line of lines) {
        const diff = Number(line.variance_qty) || 0;
        if (!line.asset_id && diff !== 0 && line.item_id) {
          await adjustStock({
            itemId: line.item_id,
            branchId: audit.branch_id,
            storeId: audit.store_id,
            delta: diff,
            movementType: line.variance_type === 'damaged' ? 'write_off' : 'adjustment',
            referenceType: 'audit',
            referenceId: audit.id,
            unitCost: Number(line.unit_cost) || 0,
            reason: `Stock Audit ${audit.audit_number} (${line.variance_type})`,
            notes: line.remarks || null,
            userId: req.user?.id,
          }, conn);
        } else if (line.asset_id && (line.variance_type === 'missing' || line.variance_type === 'damaged')) {
          await conn.query(
            `UPDATE inventory_assets SET condition_grade = ? WHERE id = ?`,
            [line.variance_type === 'damaged' ? 'damaged' : 'poor', line.asset_id]
          );
        }
      }
    }
    await conn.query(
      `UPDATE inventory_stock_audits SET status = ?, approved_by = ?, approved_at = NOW() WHERE id = ?`,
      [nextStatus, req.user?.id || null, audit.id]
    );
    await conn.commit();
    conn.release();
    await auditLog('stock_audit', audit.id, 'status_change', audit, { status: nextStatus }, req.user?.id, req);
    res.json({ success: true, status: nextStatus });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

// ============ INVENTORY LOOKUPS (STAFF, STUDENTS, STORES, ALERTS) ============
export const getInventoryLookups = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const [stores, staff, students, departments, classes] = await Promise.all([
      query(
        `SELECT id, branch_id, store_code, name, store_type FROM inventory_stores WHERE status = 'active' ${branchId ? 'AND branch_id = ?' : ''} ORDER BY (store_type='main') DESC, name ASC`,
        branchId ? [branchId] : []
      ),
      query(
        `SELECT id, emp_no, TRIM(CONCAT(first_name, ' ', COALESCE(last_name,''))) AS name, designation, department FROM staff_profiles WHERE status = 'active' ${branchId ? 'AND branch_id = ?' : ''} ORDER BY first_name ASC`,
        branchId ? [branchId] : []
      ),
      query(
        `SELECT s.id, s.admission_no, s.student_name AS name
         FROM students s
         LEFT JOIN student_enrollments se ON se.student_id = s.id AND se.enrollment_status = 'current'
         ${branchId ? 'WHERE se.branch_id = ?' : ''}
         GROUP BY s.id ORDER BY s.student_name ASC LIMIT 500`,
        branchId ? [branchId] : []
      ),
      query(`SELECT id, name FROM departments ORDER BY name ASC`).catch(() => []),
      query(`SELECT id, name FROM classes ${branchId ? 'WHERE branch_id = ?' : ''} ORDER BY name ASC`, branchId ? [branchId] : []).catch(() => []),
    ]);
    res.json({ success: true, stores, staff, students, departments, classes });
  } catch (e) { next(e); }
};

// ============ EXTENDED MIS REPORTS ============
export const getLowStockReorderReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const rows = await query(
      `SELECT i.id, i.item_code, i.name AS item_name, i.tracking_mode, c.name AS category_name,
              s.name AS supplier_name, bs.branch_id, b.name AS branch_name,
              COALESCE(bs.quantity, 0) AS current_qty, COALESCE(bs.available_qty, 0) AS available_qty,
              i.reorder_level, i.reorder_qty, i.safety_stock, i.unit_cost,
              GREATEST(0, COALESCE(i.reorder_qty, 0)) * COALESCE(i.unit_cost, 0) AS est_reorder_cost
       FROM inventory_items i
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN inventory_suppliers s ON i.supplier_id = s.id
       LEFT JOIN inventory_branch_stock bs ON bs.item_id = i.id ${branchId ? 'AND bs.branch_id = ?' : ''}
       LEFT JOIN branches b ON bs.branch_id = b.id
       WHERE i.status = 'active' AND i.reorder_level > 0 AND COALESCE(bs.quantity, 0) <= i.reorder_level
       ORDER BY COALESCE(bs.quantity, 0) ASC, i.name ASC`,
      branchId ? [branchId] : []
    );
    res.json({ success: true, items: rows });
  } catch (e) { next(e); }
};

export const getExpiringBatchesReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const days = Number(req.query.days) || 60;
    const rows = await query(
      `SELECT ss.*, i.item_code, i.name AS item_name, i.unit_cost, st.name AS store_name, b.name AS branch_name,
              DATEDIFF(ss.expiry_date, CURDATE()) AS days_left
       FROM inventory_store_stock ss
       JOIN inventory_items i ON ss.item_id = i.id
       LEFT JOIN inventory_stores st ON ss.store_id = st.id
       LEFT JOIN branches b ON ss.branch_id = b.id
       WHERE ss.quantity > 0 AND ss.expiry_date IS NOT NULL
         AND ss.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)
         ${branchId ? 'AND ss.branch_id = ?' : ''}
       ORDER BY ss.expiry_date ASC`,
      branchId ? [days, branchId] : [days]
    );
    res.json({ success: true, batches: rows });
  } catch (e) { next(e); }
};

export const getPoGrnPendingReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const rows = await query(
      `SELECT po.id AS po_id, po.po_number, po.order_date, po.expected_date, po.status AS po_status,
              s.name AS supplier_name, b.name AS branch_name,
              i.item_code, i.name AS item_name, poi.quantity AS ordered_qty,
              COALESCE(poi.received_qty, 0) AS received_qty,
              GREATEST(0, poi.quantity - COALESCE(poi.received_qty, 0)) AS pending_qty,
              poi.unit_price,
              GREATEST(0, poi.quantity - COALESCE(poi.received_qty, 0)) * poi.unit_price AS pending_value
       FROM inventory_purchase_order_items poi
       JOIN inventory_purchase_orders po ON poi.po_id = po.id
       JOIN inventory_items i ON poi.item_id = i.id
       LEFT JOIN inventory_suppliers s ON po.supplier_id = s.id
       LEFT JOIN branches b ON po.branch_id = b.id
       WHERE po.status IN ('approved','sent','partial_received')
         AND poi.quantity > COALESCE(poi.received_qty, 0)
         ${branchId ? 'AND po.branch_id = ?' : ''}
       ORDER BY po.expected_date IS NULL, po.expected_date ASC`,
      branchId ? [branchId] : []
    );
    res.json({ success: true, pending_lines: rows });
  } catch (e) { next(e); }
};

export const getFixedAssetsReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { department_name, location_room, custodian_staff_id, status } = req.query;
    let sql = `
      SELECT a.*, i.name AS item_name, i.item_code, c.name AS category_name,
             b.name AS branch_name, s.name AS store_name,
             TRIM(CONCAT(COALESCE(sp.first_name,''), ' ', COALESCE(sp.last_name,''))) AS custodian_name
      FROM inventory_assets a
      JOIN inventory_items i ON a.item_id = i.id
      LEFT JOIN inventory_categories c ON i.category_id = c.id
      LEFT JOIN branches b ON a.branch_id = b.id
      LEFT JOIN inventory_stores s ON a.store_id = s.id
      LEFT JOIN staff_profiles sp ON a.custodian_staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND a.branch_id = ?`; params.push(branchId); }
    if (department_name) { sql += ` AND a.department_name LIKE ?`; params.push(`%${department_name}%`); }
    if (location_room) { sql += ` AND (a.location_room LIKE ? OR a.location_building LIKE ?)`; params.push(`%${location_room}%`, `%${location_room}%`); }
    if (custodian_staff_id) { sql += ` AND a.custodian_staff_id = ?`; params.push(custodian_staff_id); }
    if (status) { sql += ` AND a.status = ?`; params.push(status); }
    sql += ` ORDER BY a.asset_tag ASC`;
    const rows = await query(sql, params);
    const assets = rows.map((r) => {
      const dep = calculateDepreciation(r);
      return { ...r, ...dep };
    });
    res.json({ success: true, assets });
  } catch (e) { next(e); }
};

export const getDepreciationReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const asOfDate = req.query.as_of_date || todayStr();
    const rows = await query(
      `SELECT a.*, i.name AS item_name, i.item_code, c.name AS category_name, b.name AS branch_name
       FROM inventory_assets a
       JOIN inventory_items i ON a.item_id = i.id
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN branches b ON a.branch_id = b.id
       WHERE a.status != 'disposed' ${branchId ? 'AND a.branch_id = ?' : ''}
       ORDER BY a.purchase_date ASC`,
      branchId ? [branchId] : []
    );
    let totalCost = 0, totalAccum = 0, totalBook = 0, totalAnnual = 0;
    const schedule = rows.map((a) => {
      const d = calculateDepreciation(a, asOfDate);
      totalCost += d.cost;
      totalAccum += d.accumulated_depreciation;
      totalBook += d.current_book_value;
      totalAnnual += d.annual_depreciation;
      return {
        id: a.id,
        asset_tag: a.asset_tag,
        item_name: a.item_name,
        category_name: a.category_name,
        branch_name: a.branch_name,
        purchase_date: a.purchase_date,
        depreciation_method: a.depreciation_method,
        depreciation_rate: a.depreciation_rate,
        useful_life_months: a.useful_life_months,
        ...d,
      };
    });
    res.json({
      success: true,
      as_of_date: asOfDate,
      summary: {
        asset_count: schedule.length,
        total_purchase_cost: Number(totalCost.toFixed(2)),
        total_accumulated_depreciation: Number(totalAccum.toFixed(2)),
        total_current_book_value: Number(totalBook.toFixed(2)),
        total_annual_depreciation: Number(totalAnnual.toFixed(2)),
      },
      schedule,
    });
  } catch (e) { next(e); }
};

export const getMaintenanceSpendReport = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const { from_date, to_date } = req.query;
    let sql = `
      SELECT m.*, a.asset_tag, a.location_room, i.name AS item_name, b.name AS branch_name
      FROM inventory_asset_maintenance m
      JOIN inventory_assets a ON m.asset_id = a.id
      JOIN inventory_items i ON a.item_id = i.id
      LEFT JOIN branches b ON m.branch_id = b.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND m.branch_id = ?`; params.push(branchId); }
    if (from_date) { sql += ` AND m.service_date >= ?`; params.push(from_date); }
    if (to_date) { sql += ` AND m.service_date <= ?`; params.push(to_date); }
    sql += ` ORDER BY m.service_date DESC`;
    const logs = await query(sql, params);
    const totalSpend = logs.reduce((s, r) => s + (Number(r.cost) || 0), 0);
    res.json({
      success: true,
      summary: { log_count: logs.length, total_spend: Number(totalSpend.toFixed(2)) },
      logs,
    });
  } catch (e) { next(e); }
};
