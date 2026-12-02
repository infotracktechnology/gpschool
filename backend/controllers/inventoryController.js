import { pool, query } from '../config/database.js';
import { sanitizeScopeId } from '../middleware/authMiddleware.js';
import {
  generateDailyCode,
  generateItemCode,
  generateSupplierCode,
  generateAssetTag,
  auditLog,
  resolveStoreId,
  adjustStock,
  resolveAllocationRecipientName,
} from './inventory/inventoryHelpers.js';

export * from './inventory/procurementAssetController.js';

/** Recompute available_qty = quantity - reserved_qty for a stock row */
const refreshAvailable = async (itemId, branchId, conn = pool) => {
  await conn.query(
    `UPDATE inventory_branch_stock SET available_qty = GREATEST(0, quantity - reserved_qty) WHERE item_id = ? AND branch_id = ?`,
    [itemId, branchId]
  );
};

// ============ CATEGORIES ============
export const getCategories = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT c.*, p.name AS parent_name
       FROM inventory_categories c
       LEFT JOIN inventory_categories p ON c.parent_category_id = p.id
       ORDER BY c.name ASC`
    );
    res.json({ success: true, categories: rows });
  } catch (e) { next(e); }
};

export const getCategoryById = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_categories WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Category not found' });
    res.json({ success: true, category: rows[0] });
  } catch (e) { next(e); }
};

export const createCategory = async (req, res, next) => {
  try {
    const { name, parent_category_id, description } = req.body;
    if (!name) return res.status(400).json({ message: 'Category name is required' });
    const result = await query(
      `INSERT INTO inventory_categories (name, parent_category_id, description) VALUES (?, ?, ?)`,
      [name.trim(), parent_category_id || null, description || null]
    );
    await auditLog('category', result.insertId, 'create', null, req.body, req.user?.id, req);
    res.status(201).json({ success: true, id: result.insertId });
  } catch (e) { next(e); }
};

export const updateCategory = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_categories WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Category not found' });
    const { name, parent_category_id, description } = req.body;
    await query(
      `UPDATE inventory_categories SET name = COALESCE(?, name), parent_category_id = ?, description = COALESCE(?, description) WHERE id = ?`,
      [name?.trim() || null, parent_category_id === undefined ? existing[0].parent_category_id : (parent_category_id || null), description || null, req.params.id]
    );
    await auditLog('category', req.params.id, 'update', existing[0], req.body, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const deleteCategory = async (req, res, next) => {
  try {
    const used = await query('SELECT COUNT(*) AS c FROM inventory_items WHERE category_id = ?', [req.params.id]);
    if (used[0].c > 0) return res.status(400).json({ message: 'Category has items assigned and cannot be deleted' });
    await query('DELETE FROM inventory_categories WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

// ============ UNITS ============
export const getUnits = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_units ORDER BY name ASC');
    res.json({ success: true, units: rows });
  } catch (e) { next(e); }
};

export const getUnitById = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_units WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Unit not found' });
    res.json({ success: true, unit: rows[0] });
  } catch (e) { next(e); }
};

export const createUnit = async (req, res, next) => {
  try {
    const { name, symbol, unit_type, conversion_factor } = req.body;
    if (!name) return res.status(400).json({ message: 'Unit name is required' });
    const result = await query(
      `INSERT INTO inventory_units (name, symbol, unit_type, conversion_factor) VALUES (?, ?, ?, ?)`,
      [name.trim(), symbol || null, unit_type || 'quantity', Number(conversion_factor) || 1]
    );
    res.status(201).json({ success: true, id: result.insertId });
  } catch (e) { next(e); }
};

export const updateUnit = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_units WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Unit not found' });
    const { name, symbol, unit_type, conversion_factor } = req.body;
    await query(
      `UPDATE inventory_units SET name = COALESCE(?, name), symbol = COALESCE(?, symbol), unit_type = COALESCE(?, unit_type), conversion_factor = COALESCE(?, conversion_factor) WHERE id = ?`,
      [name?.trim() || null, symbol, unit_type, conversion_factor !== undefined ? Number(conversion_factor) : null, req.params.id]
    );
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const deleteUnit = async (req, res, next) => {
  try {
    const used = await query('SELECT COUNT(*) AS c FROM inventory_items WHERE unit_id = ?', [req.params.id]);
    if (used[0].c > 0) return res.status(400).json({ message: 'Unit is used by items and cannot be deleted' });
    await query('DELETE FROM inventory_units WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

// ============ SUPPLIERS ============
export const getSuppliers = async (req, res, next) => {
  try {
    const { search, status } = req.query;
    let sql = `SELECT * FROM inventory_suppliers WHERE 1=1`;
    const params = [];
    if (search) {
      sql += ` AND (name LIKE ? OR supplier_code LIKE ? OR contact_person LIKE ? OR phone LIKE ? OR email LIKE ?)`;
      const s = `%${search}%`;
      params.push(s, s, s, s, s);
    }
    if (status) { sql += ` AND status = ?`; params.push(status); }
    sql += ` ORDER BY name ASC`;
    const rows = await query(sql, params);
    res.json({ success: true, suppliers: rows });
  } catch (e) { next(e); }
};

export const getSupplierById = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_suppliers WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Supplier not found' });
    res.json({ success: true, supplier: rows[0] });
  } catch (e) { next(e); }
};

export const createSupplier = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.name) return res.status(400).json({ message: 'Supplier name is required' });
    const supplierCode = b.supplier_code || (await generateSupplierCode());
    const catIds = Array.isArray(b.category_ids) ? JSON.stringify(b.category_ids) : (b.category_ids || null);
    const result = await query(
      `INSERT INTO inventory_suppliers
       (supplier_code, name, contact_person, phone, alt_phone, email, address_line1, address_line2, city, state, pincode, gstin, tax_id, pan,
        bank_name, bank_account_no, bank_ifsc, payment_terms_days, credit_limit, rating, status, notes, category_ids)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        supplierCode, b.name.trim(), b.contact_person || null, b.phone || null, b.alt_phone || null,
        b.email || null, b.address_line1 || null, b.address_line2 || null, b.city || null, b.state || null,
        b.pincode || null, b.gstin || null, b.tax_id || b.gstin || null, b.pan || null, b.bank_name || null, b.bank_account_no || null,
        b.bank_ifsc || null, b.payment_terms_days !== undefined ? Number(b.payment_terms_days) : 30,
        b.credit_limit !== undefined && b.credit_limit !== '' ? Number(b.credit_limit) : null,
        b.rating !== undefined && b.rating !== '' ? Number(b.rating) : null,
        b.status || 'active', b.notes || null, catIds,
      ]
    );
    await auditLog('supplier', result.insertId, 'create', null, { ...b, supplier_code: supplierCode }, req.user?.id, req);
    res.status(201).json({ success: true, id: result.insertId, supplier_code: supplierCode });
  } catch (e) { next(e); }
};

export const updateSupplier = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_suppliers WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Supplier not found' });
    const b = req.body;
    const fields = [];
    const params = [];
    const allowed = ['name','contact_person','phone','alt_phone','email','address_line1','address_line2','city','state','pincode','gstin','tax_id','pan','bank_name','bank_account_no','bank_ifsc','notes','status'];
    for (const k of allowed) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k]); }
    }
    if (b.category_ids !== undefined) {
      fields.push('category_ids = ?');
      params.push(Array.isArray(b.category_ids) ? JSON.stringify(b.category_ids) : (b.category_ids || null));
    }
    if (b.payment_terms_days !== undefined) { fields.push('payment_terms_days = ?'); params.push(Number(b.payment_terms_days)); }
    if (b.credit_limit !== undefined) { fields.push('credit_limit = ?'); params.push(b.credit_limit === '' ? null : Number(b.credit_limit)); }
    if (b.rating !== undefined) { fields.push('rating = ?'); params.push(b.rating === '' ? null : Number(b.rating)); }
    if (fields.length === 0) return res.json({ success: true });
    params.push(req.params.id);
    await query(`UPDATE inventory_suppliers SET ${fields.join(', ')} WHERE id = ?`, params);
    await auditLog('supplier', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const deleteSupplier = async (req, res, next) => {
  try {
    const usedItems = await query('SELECT COUNT(*) AS c FROM inventory_items WHERE supplier_id = ?', [req.params.id]);
    const usedPO = await query('SELECT COUNT(*) AS c FROM inventory_purchase_orders WHERE supplier_id = ?', [req.params.id]);
    if (usedItems[0].c > 0 || usedPO[0].c > 0) {
      return res.status(400).json({ message: 'Supplier has items or purchase orders and cannot be deleted' });
    }
    await query('DELETE FROM inventory_suppliers WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const getSupplierStockHistory = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT po.po_number, po.order_date, poi.quantity, poi.received_qty, i.name AS item_name
       FROM inventory_purchase_order_items poi
       JOIN inventory_purchase_orders po ON poi.po_id = po.id
       JOIN inventory_items i ON poi.item_id = i.id
       WHERE po.supplier_id = ?
       ORDER BY po.order_date DESC LIMIT 100`,
      [req.params.id]
    );
    res.json({ success: true, history: rows });
  } catch (e) { next(e); }
};

// ============ ITEMS ============
export const getItems = async (req, res, next) => {
  try {
    const { search, category_id, status, low_stock, tracking_mode } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT i.*,
             c.name AS category_name,
             u.name AS unit_name, u.symbol AS unit_symbol,
             s.name AS supplier_name,
             st.name AS default_store_name,
             COALESCE(bs.quantity, 0) AS stock_qty,
             COALESCE(bs.reserved_qty, 0) AS reserved_qty,
             COALESCE(bs.available_qty, 0) AS available_qty
      FROM inventory_items i
      LEFT JOIN inventory_categories c ON i.category_id = c.id
      LEFT JOIN inventory_units u ON i.unit_id = u.id
      LEFT JOIN inventory_suppliers s ON i.supplier_id = s.id
      LEFT JOIN inventory_stores st ON i.default_store_id = st.id
      LEFT JOIN inventory_branch_stock bs ON bs.item_id = i.id ${branch_id ? 'AND bs.branch_id = ?' : ''}
      WHERE 1=1`;
    const params = [];
    if (branch_id) params.push(branch_id);
    if (search) {
      sql += ` AND (i.name LIKE ? OR i.item_code LIKE ? OR i.barcode LIKE ? OR i.brand LIKE ?)`;
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }
    if (category_id) { sql += ` AND i.category_id = ?`; params.push(category_id); }
    if (tracking_mode) { sql += ` AND i.tracking_mode = ?`; params.push(tracking_mode); }
    if (status) { sql += ` AND i.status = ?`; params.push(status); }
    if (low_stock === 'true') { sql += ` AND COALESCE(bs.quantity,0) <= i.reorder_level`; }
    sql += ` ORDER BY i.name ASC`;
    const rows = await query(sql, params);
    res.json({ success: true, items: rows });
  } catch (e) { next(e); }
};

export const getItemById = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT i.*,
              c.name AS category_name, u.name AS unit_name, u.symbol AS unit_symbol,
              s.name AS supplier_name, s.supplier_code
       FROM inventory_items i
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       LEFT JOIN inventory_suppliers s ON i.supplier_id = s.id
       WHERE i.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Item not found' });
    const stock = await query('SELECT * FROM inventory_branch_stock WHERE item_id = ?', [req.params.id]);
    const movements = await query(
      `SELECT m.*, b.name AS branch_name, u.name AS user_name
       FROM inventory_stock_movements m
       LEFT JOIN branches b ON m.branch_id = b.id
       LEFT JOIN users u ON m.created_by = u.id
       WHERE m.item_id = ? ORDER BY m.created_at DESC LIMIT 50`,
      [req.params.id]
    );
    res.json({ success: true, item: rows[0], stock, movements });
  } catch (e) { next(e); }
};

export const createItem = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.name) return res.status(400).json({ message: 'Item name is required' });
    const itemCode = b.item_code || (await generateItemCode());
    const result = await query(
      `INSERT INTO inventory_items
       (item_code, name, category_id, unit_id, supplier_id, tracking_mode, default_store_id, description, brand, model_no, barcode, hscode,
        reorder_level, reorder_qty, safety_stock, unit_cost, selling_price, min_selling_price,
        tax_rate, tax_code, hsn_code, image_url, is_perishable, shelf_life_days, useful_life_months, depreciation_method, depreciation_rate, salvage_value, warranty_months, amc_applicable,
        storage_conditions, weight_kg, dimensions_length, dimensions_width, dimensions_height, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemCode, b.name.trim(), b.category_id || null, b.unit_id || null, b.supplier_id || null,
        b.tracking_mode === 'FIXED_ASSET' ? 'FIXED_ASSET' : 'CONSUMABLE',
        b.default_store_id ? Number(b.default_store_id) : null,
        b.description || null, b.brand || null, b.model_no || null, b.barcode || null, b.hscode || null,
        Number(b.reorder_level) || 0, Number(b.reorder_qty) || 0, Number(b.safety_stock) || 0,
        Number(b.unit_cost) || 0, b.selling_price !== undefined && b.selling_price !== '' ? Number(b.selling_price) : null,
        b.min_selling_price !== undefined && b.min_selling_price !== '' ? Number(b.min_selling_price) : null,
        Number(b.tax_rate) || 0, b.tax_code || null, b.hsn_code || null, b.image_url || null,
        b.is_perishable ? 1 : 0, b.shelf_life_days ? Number(b.shelf_life_days) : null,
        b.useful_life_months ? Number(b.useful_life_months) : null,
        b.depreciation_method || 'none',
        b.depreciation_rate !== undefined && b.depreciation_rate !== '' ? Number(b.depreciation_rate) : null,
        Number(b.salvage_value) || 0,
        b.warranty_months ? Number(b.warranty_months) : null,
        b.amc_applicable ? 1 : 0,
        b.storage_conditions || null, b.weight_kg ? Number(b.weight_kg) : null,
        b.dimensions_length ? Number(b.dimensions_length) : null,
        b.dimensions_width ? Number(b.dimensions_width) : null,
        b.dimensions_height ? Number(b.dimensions_height) : null,
        b.status || 'active',
      ]
    );
    await auditLog('item', result.insertId, 'create', null, { ...b, item_code: itemCode }, req.user?.id, req);
    res.status(201).json({ success: true, id: result.insertId, item_code: itemCode });
  } catch (e) { next(e); }
};

export const updateItem = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_items WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Item not found' });
    const b = req.body;
    const fields = [];
    const params = [];
    const strFields = ['name','category_id','unit_id','supplier_id','tracking_mode','default_store_id','depreciation_method','description','brand','model_no','barcode','hscode','tax_code','hsn_code','image_url','storage_conditions','status'];
    for (const k of strFields) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' ? null : b[k]); }
    }
    const numFields = ['reorder_level','reorder_qty','safety_stock','unit_cost','selling_price','min_selling_price','tax_rate','shelf_life_days','useful_life_months','depreciation_rate','salvage_value','warranty_months','weight_kg','dimensions_length','dimensions_width','dimensions_height'];
    for (const k of numFields) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' ? null : Number(b[k])); }
    }
    if (b.is_perishable !== undefined) { fields.push('is_perishable = ?'); params.push(b.is_perishable ? 1 : 0); }
    if (b.amc_applicable !== undefined) { fields.push('amc_applicable = ?'); params.push(b.amc_applicable ? 1 : 0); }
    if (fields.length === 0) return res.json({ success: true });
    params.push(req.params.id);
    await query(`UPDATE inventory_items SET ${fields.join(', ')} WHERE id = ?`, params);
    await auditLog('item', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const deleteItem = async (req, res, next) => {
  try {
    const usedPO = await query('SELECT COUNT(*) AS c FROM inventory_purchase_order_items WHERE item_id = ?', [req.params.id]);
    const usedStock = await query('SELECT COUNT(*) AS c FROM inventory_branch_stock WHERE item_id = ? AND quantity > 0', [req.params.id]);
    if (usedPO[0].c > 0 || usedStock[0].c > 0) {
      return res.status(400).json({ message: 'Item has stock or purchase history. Set status to discontinued instead.' });
    }
    await query('DELETE FROM inventory_items WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const getItemStockHistory = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT m.*, b.name AS branch_name
       FROM inventory_stock_movements m
       LEFT JOIN branches b ON m.branch_id = b.id
       WHERE m.item_id = ? ORDER BY m.created_at DESC LIMIT 100`,
      [req.params.id]
    );
    res.json({ success: true, movements: rows });
  } catch (e) { next(e); }
};

// ============ BRANCH STOCK ============
export const getBranchStock = async (req, res, next) => {
  try {
    const { branch_id } = req.query;
    const rows = await query(
      `SELECT bs.*, i.name AS item_name, i.item_code, i.reorder_level, c.name AS category_name, u.symbol AS unit_symbol
       FROM inventory_branch_stock bs
       JOIN inventory_items i ON bs.item_id = i.id
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       ${branch_id ? 'WHERE bs.branch_id = ?' : ''}
       ORDER BY i.name ASC`,
      branch_id ? [branch_id] : []
    );
    res.json({ success: true, stock: rows });
  } catch (e) { next(e); }
};

export const getBranchStockSummary = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT bs.branch_id, b.name AS branch_name,
              COUNT(DISTINCT bs.item_id) AS item_count,
              SUM(bs.quantity) AS total_qty,
              SUM(bs.quantity * i.unit_cost) AS total_value
       FROM inventory_branch_stock bs
       JOIN inventory_items i ON bs.item_id = i.id
       LEFT JOIN branches b ON bs.branch_id = b.id
       GROUP BY bs.branch_id, b.name`
    );
    res.json({ success: true, summary: rows });
  } catch (e) { next(e); }
};

// ============ PURCHASE ORDERS ============
export const getPOs = async (req, res, next) => {
  try {
    const { status, supplier_id, search } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT po.*, s.name AS supplier_name, s.supplier_code, b.name AS branch_name,
             st.name AS store_name, pr.pr_number,
             (SELECT COUNT(*) FROM inventory_purchase_order_items WHERE po_id = po.id) AS item_count
      FROM inventory_purchase_orders po
      JOIN inventory_suppliers s ON po.supplier_id = s.id
      LEFT JOIN branches b ON po.branch_id = b.id
      LEFT JOIN inventory_stores st ON po.store_id = st.id
      LEFT JOIN inventory_purchase_requisitions pr ON po.pr_id = pr.id
      WHERE 1=1`;
    const params = [];
    if (status) { sql += ` AND po.status = ?`; params.push(status); }
    if (branch_id) { sql += ` AND po.branch_id = ?`; params.push(branch_id); }
    if (supplier_id) { sql += ` AND po.supplier_id = ?`; params.push(supplier_id); }
    if (search) { sql += ` AND (po.po_number LIKE ? OR s.name LIKE ? OR pr.pr_number LIKE ?)`; const s = `%${search}%`; params.push(s, s, s); }
    sql += ` ORDER BY po.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, purchase_orders: rows });
  } catch (e) { next(e); }
};

export const getPOById = async (req, res, next) => {
  try {
    const po = await query(
      `SELECT po.*, s.name AS supplier_name, s.supplier_code, s.contact_person, s.phone, s.email, s.address_line1, s.city, s.state, s.pincode, s.gstin,
              b.name AS branch_name, st.name AS store_name, pr.pr_number
       FROM inventory_purchase_orders po
       JOIN inventory_suppliers s ON po.supplier_id = s.id
       LEFT JOIN branches b ON po.branch_id = b.id
       LEFT JOIN inventory_stores st ON po.store_id = st.id
       LEFT JOIN inventory_purchase_requisitions pr ON po.pr_id = pr.id
       WHERE po.id = ?`,
      [req.params.id]
    );
    if (po.length === 0) return res.status(404).json({ message: 'PO not found' });
    const items = await query(
      `SELECT poi.*, i.name AS item_name, i.item_code, i.tracking_mode, u.symbol AS unit_symbol
       FROM inventory_purchase_order_items poi
       JOIN inventory_items i ON poi.item_id = i.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE poi.po_id = ?`,
      [req.params.id]
    );
    const grns = await query(
      `SELECT * FROM inventory_goods_receipt WHERE po_id = ? ORDER BY created_at DESC`,
      [req.params.id]
    );
    res.json({ success: true, purchase_order: po[0], items, grns });
  } catch (e) { next(e); }
};

export const createPO = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.supplier_id || !b.branch_id || !b.order_date) {
      conn.release();
      return res.status(400).json({ message: 'Supplier, branch and order date are required' });
    }
    if (!Array.isArray(b.items) || b.items.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'At least one item is required' });
    }

    const poNumber = await generateDailyCode('PO', 'inventory_purchase_orders', 'po_number');

    await conn.beginTransaction();

    let subtotal = 0, taxAmount = 0;
    const lineItems = b.items.map((it) => {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.unit_price) || 0;
      const taxRate = Number(it.tax_rate) || 0;
      const lineTotal = qty * price;
      const lineTax = lineTotal * taxRate / 100;
      subtotal += lineTotal;
      taxAmount += lineTax;
      return { ...it, qty, price, taxRate, lineTotal, lineTax };
    });
    const totalAmount = subtotal + taxAmount;
    const validInitStatuses = ['draft', 'approved', 'sent'];
    const initStatus = validInitStatuses.includes(b.status) ? b.status : 'draft';

    const [poRes] = await conn.query(
      `INSERT INTO inventory_purchase_orders
       (po_number, pr_id, branch_id, store_id, supplier_id, order_date, expected_date, status, subtotal, tax_amount, total_amount,
        payment_terms, shipping_address, billing_address, remarks, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        poNumber, b.pr_id ? Number(b.pr_id) : null, Number(b.branch_id),
        b.store_id ? Number(b.store_id) : null, Number(b.supplier_id), b.order_date,
        b.expected_date || null, initStatus, subtotal, taxAmount, totalAmount,
        b.payment_terms || null, b.shipping_address || null, b.billing_address || null,
        b.remarks || null, req.user?.id || null,
      ]
    );
    const poId = poRes.insertId;

    for (const it of lineItems) {
      await conn.query(
        `INSERT INTO inventory_purchase_order_items (po_id, item_id, quantity, unit_price, tax_rate, tax_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [poId, Number(it.item_id), it.qty, it.price, it.taxRate, it.lineTax, it.lineTotal]
      );
    }

    await conn.commit();
    conn.release();
    await auditLog('purchase_order', poId, 'create', null, { po_number: poNumber, items: lineItems }, req.user?.id, req);
    res.status(201).json({ success: true, id: poId, po_number: poNumber });
  } catch (e) {
    await conn.rollback();
    conn.release();
    next(e);
  }
};

export const updatePO = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) { conn.release(); return res.status(404).json({ message: 'PO not found' }); }
    if (existing[0].status === 'received' || existing[0].status === 'cancelled') {
      conn.release();
      return res.status(400).json({ message: `Cannot edit PO in ${existing[0].status} status` });
    }
    const b = req.body;
    await conn.beginTransaction();

    const fields = [];
    const params = [];
    if (b.order_date) { fields.push('order_date = ?'); params.push(b.order_date); }
    if (b.expected_date !== undefined) { fields.push('expected_date = ?'); params.push(b.expected_date || null); }
    if (b.payment_terms !== undefined) { fields.push('payment_terms = ?'); params.push(b.payment_terms); }
    if (b.shipping_address !== undefined) { fields.push('shipping_address = ?'); params.push(b.shipping_address); }
    if (b.billing_address !== undefined) { fields.push('billing_address = ?'); params.push(b.billing_address); }
    if (b.remarks !== undefined) { fields.push('remarks = ?'); params.push(b.remarks); }
    if (fields.length > 0) {
      params.push(req.params.id);
      await conn.query(`UPDATE inventory_purchase_orders SET ${fields.join(', ')} WHERE id = ?`, params);
    }

    if (Array.isArray(b.items)) {
      await conn.query('DELETE FROM inventory_purchase_order_items WHERE po_id = ?', [req.params.id]);
      let subtotal = 0, taxAmount = 0;
      for (const it of b.items) {
        const qty = Number(it.quantity) || 0;
        const price = Number(it.unit_price) || 0;
        const taxRate = Number(it.tax_rate) || 0;
        const lineTotal = qty * price;
        const lineTax = lineTotal * taxRate / 100;
        subtotal += lineTotal;
        taxAmount += lineTax;
        await conn.query(
          `INSERT INTO inventory_purchase_order_items (po_id, item_id, quantity, unit_price, tax_rate, tax_amount, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [req.params.id, Number(it.item_id), qty, price, taxRate, lineTax, lineTotal]
        );
      }
      await conn.query(
        `UPDATE inventory_purchase_orders SET subtotal = ?, tax_amount = ?, total_amount = ? WHERE id = ?`,
        [subtotal, taxAmount, subtotal + taxAmount, req.params.id]
      );
    }

    await conn.commit();
    conn.release();
    await auditLog('purchase_order', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) {
    await conn.rollback();
    conn.release();
    next(e);
  }
};

export const updatePOStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const valid = ['draft', 'approved', 'sent', 'partial_received', 'received', 'closed', 'cancelled'];
    if (!valid.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    await query('UPDATE inventory_purchase_orders SET status = ? WHERE id = ?', [status, req.params.id]);
    await auditLog('purchase_order', req.params.id, 'status_change', existing[0], { status }, req.user?.id, req);
    res.json({ success: true, status });
  } catch (e) { next(e); }
};

export const approvePO = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    if (existing[0].status !== 'draft') return res.status(400).json({ message: 'Only draft POs can be approved' });
    await query(
      `UPDATE inventory_purchase_orders SET status = 'approved', approved_by = ?, approved_date = NOW() WHERE id = ?`,
      [req.user?.id || null, req.params.id]
    );
    await auditLog('purchase_order', req.params.id, 'status_change', existing[0], { status: 'approved' }, req.user?.id, req);
    res.json({ success: true, status: 'approved' });
  } catch (e) { next(e); }
};

export const sendPO = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    if (!['draft', 'approved'].includes(existing[0].status)) {
      return res.status(400).json({ message: 'Only draft or approved POs can be sent' });
    }
    await query(`UPDATE inventory_purchase_orders SET status = 'sent' WHERE id = ?`, [req.params.id]);
    await auditLog('purchase_order', req.params.id, 'status_change', existing[0], { status: 'sent' }, req.user?.id, req);
    res.json({ success: true, status: 'sent' });
  } catch (e) { next(e); }
};

export const closePO = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    if (!['partial_received', 'received'].includes(existing[0].status)) {
      return res.status(400).json({ message: 'Only received or partially received POs can be closed' });
    }
    await query(`UPDATE inventory_purchase_orders SET status = 'closed' WHERE id = ?`, [req.params.id]);
    await auditLog('purchase_order', req.params.id, 'status_change', existing[0], { status: 'closed' }, req.user?.id, req);
    res.json({ success: true, status: 'closed' });
  } catch (e) { next(e); }
};

export const cancelPO = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    if (['received', 'closed'].includes(existing[0].status)) return res.status(400).json({ message: 'Cannot cancel a received or closed PO' });
    await query(`UPDATE inventory_purchase_orders SET status = 'cancelled' WHERE id = ?`, [req.params.id]);
    await auditLog('purchase_order', req.params.id, 'status_change', existing[0], { status: 'cancelled' }, req.user?.id, req);
    res.json({ success: true, status: 'cancelled' });
  } catch (e) { next(e); }
};

export const deletePO = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'PO not found' });
    if (existing[0].status !== 'draft') return res.status(400).json({ message: 'Only draft POs can be deleted' });
    const grns = await query('SELECT COUNT(*) AS c FROM inventory_goods_receipt WHERE po_id = ?', [req.params.id]);
    if (grns[0].c > 0) return res.status(400).json({ message: 'PO has goods receipts and cannot be deleted' });
    await query('DELETE FROM inventory_purchase_order_items WHERE po_id = ?', [req.params.id]);
    await query('DELETE FROM inventory_purchase_orders WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
};

// ============ GOODS RECEIPT ============
const processAcceptedGRN = async (conn, grnRow, userId) => {
  const [grnItems] = await conn.query(
    `SELECT gri.*, i.tracking_mode, i.unit_cost AS item_unit_cost, i.salvage_value, i.useful_life_months,
            i.depreciation_method, i.depreciation_rate, i.warranty_months, i.default_store_id, i.model_no
     FROM inventory_goods_receipt_items gri
     JOIN inventory_items i ON gri.item_id = i.id
     WHERE gri.grn_id = ?`,
    [grnRow.id]
  );

  const createdAssets = [];
  const targetStoreId = await resolveStoreId(grnRow.branch_id, grnRow.store_id, conn);

  for (const gi of grnItems) {
    const accepted = Number(gi.quantity_accepted) || 0;
    if (accepted <= 0) continue;

    const unitCost = Number(gi.unit_price) || Number(gi.item_unit_cost) || 0;
    await adjustStock({
      itemId: gi.item_id,
      branchId: grnRow.branch_id,
      storeId: targetStoreId || gi.default_store_id || null,
      delta: accepted,
      movementType: 'in',
      referenceType: 'grn',
      referenceId: grnRow.id,
      batchNo: gi.batch_no,
      expiryDate: gi.expiry_date,
      unitCost,
      reason: `GRN ${grnRow.grn_number}`,
      userId,
    }, conn);

    // Auto-generate Fixed Asset registry records if item tracking_mode === 'FIXED_ASSET'
    if (gi.tracking_mode === 'FIXED_ASSET') {
      const count = Math.max(1, Math.floor(accepted));
      const serials = (gi.serial_numbers || '')
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      let warrantyExpiry = null;
      if (gi.warranty_months && Number(gi.warranty_months) > 0) {
        const d = new Date(grnRow.receipt_date || Date.now());
        d.setMonth(d.getMonth() + Number(gi.warranty_months));
        warrantyExpiry = d.toISOString().slice(0, 10);
      }

      for (let idx = 0; idx < count; idx++) {
        const assetTag = await generateAssetTag(conn);
        const [aRes] = await conn.query(
          `INSERT INTO inventory_assets
           (asset_tag, barcode_value, item_id, branch_id, store_id, grn_id, serial_number, model_no, purchase_date, purchase_value,
            salvage_value, useful_life_months, depreciation_method, depreciation_rate, warranty_expiry, status, condition_grade, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', 'new', ?)`,
          [
            assetTag,
            assetTag,
            gi.item_id,
            grnRow.branch_id,
            targetStoreId || gi.default_store_id || null,
            grnRow.id,
            serials[idx] || null,
            gi.model_no || null,
            grnRow.receipt_date || new Date().toISOString().slice(0, 10),
            unitCost,
            Number(gi.salvage_value) || 0,
            Number(gi.useful_life_months) || 60,
            gi.depreciation_method && gi.depreciation_method !== 'none' ? gi.depreciation_method : 'straight_line',
            Number(gi.depreciation_rate) || 15,
            warrantyExpiry,
            `Auto-capitalized via ${grnRow.grn_number}`,
          ]
        );
        createdAssets.push({ id: aRes.insertId, asset_tag: assetTag, item_id: gi.item_id });
      }
    }

    if (gi.po_item_id) {
      await conn.query(
        `UPDATE inventory_purchase_order_items SET received_qty = received_qty + ? WHERE id = ?`,
        [accepted, gi.po_item_id]
      );
    }
  }

  if (grnRow.po_id) {
    const [poItems] = await conn.query(
      `SELECT quantity, received_qty FROM inventory_purchase_order_items WHERE po_id = ?`,
      [grnRow.po_id]
    );
    const allReceived = poItems.length > 0 && poItems.every((p) => Number(p.received_qty) >= Number(p.quantity));
    const anyReceived = poItems.some((p) => Number(p.received_qty) > 0);
    const newPoStatus = allReceived ? 'received' : (anyReceived ? 'partial_received' : 'sent');
    await conn.query('UPDATE inventory_purchase_orders SET status = ? WHERE id = ?', [newPoStatus, grnRow.po_id]);
  }

  return createdAssets;
};

export const getGRNs = async (req, res, next) => {
  try {
    const { status, po_id, search } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT gr.*, po.po_number, s.name AS supplier_name, b.name AS branch_name, st.name AS store_name,
             (SELECT COUNT(*) FROM inventory_goods_receipt_items WHERE grn_id = gr.id) AS item_count
      FROM inventory_goods_receipt gr
      LEFT JOIN inventory_purchase_orders po ON gr.po_id = po.id
      LEFT JOIN inventory_suppliers s ON po.supplier_id = s.id
      LEFT JOIN branches b ON gr.branch_id = b.id
      LEFT JOIN inventory_stores st ON gr.store_id = st.id
      WHERE 1=1`;
    const params = [];
    if (status) { sql += ` AND gr.status = ?`; params.push(status); }
    if (branch_id) { sql += ` AND gr.branch_id = ?`; params.push(branch_id); }
    if (po_id) { sql += ` AND gr.po_id = ?`; params.push(po_id); }
    if (search) { sql += ` AND (gr.grn_number LIKE ? OR po.po_number LIKE ? OR s.name LIKE ?)`; const q = `%${search}%`; params.push(q, q, q); }
    sql += ` ORDER BY gr.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, grns: rows, goods_receipts: rows });
  } catch (e) { next(e); }
};

export const getGRNById = async (req, res, next) => {
  try {
    const grn = await query(
      `SELECT gr.*, po.po_number, s.name AS supplier_name, b.name AS branch_name, st.name AS store_name,
              COALESCE((SELECT SUM(gri.quantity_accepted * gri.unit_price) FROM inventory_goods_receipt_items gri WHERE gri.grn_id = gr.id), 0) AS total_value
       FROM inventory_goods_receipt gr
       LEFT JOIN inventory_purchase_orders po ON gr.po_id = po.id
       LEFT JOIN inventory_suppliers s ON po.supplier_id = s.id
       LEFT JOIN branches b ON gr.branch_id = b.id
       LEFT JOIN inventory_stores st ON gr.store_id = st.id
       WHERE gr.id = ?`,
      [req.params.id]
    );
    if (grn.length === 0) return res.status(404).json({ message: 'GRN not found' });
    const items = await query(
      `SELECT gri.*, i.name AS item_name, i.item_code, i.tracking_mode, u.symbol AS unit_symbol
       FROM inventory_goods_receipt_items gri
       JOIN inventory_items i ON gri.item_id = i.id
       LEFT JOIN inventory_units u ON i.unit_id = u.id
       WHERE gri.grn_id = ?`,
      [req.params.id]
    );
    const assets = await query(
      `SELECT id, asset_tag, serial_number, item_id, purchase_value, status FROM inventory_assets WHERE grn_id = ?`,
      [req.params.id]
    );
    res.json({ success: true, grn: grn[0], goods_receipt: grn[0], items, assets });
  } catch (e) { next(e); }
};

export const createGRN = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const poId = b.po_id || b.purchase_order_id || null;
    let branchId = b.branch_id ? Number(b.branch_id) : null;
    let storeId = b.store_id ? Number(b.store_id) : null;

    if (poId && (!branchId || !storeId)) {
      const poRows = await query('SELECT branch_id, store_id FROM inventory_purchase_orders WHERE id = ?', [Number(poId)]);
      if (poRows.length > 0) {
        if (!branchId) branchId = poRows[0].branch_id;
        if (!storeId) storeId = poRows[0].store_id;
      }
    }
    if (!branchId) branchId = req.scope?.branchId || req.user?.branch_id || 2;
    const receiptDate = b.receipt_date || new Date().toISOString().slice(0, 10);

    if (!Array.isArray(b.items) || b.items.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'At least one item is required' });
    }

    const grnNumber = await generateDailyCode('GRN', 'inventory_goods_receipt', 'grn_number', conn);
    const resolvedStore = await resolveStoreId(branchId, storeId, conn);

    await conn.beginTransaction();

    const [grnRes] = await conn.query(
      `INSERT INTO inventory_goods_receipt
       (grn_number, po_id, branch_id, store_id, receipt_date, received_by, received_by_name, invoice_number, invoice_date, delivery_challan_number, delivery_challan_date, status, remarks, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [
        grnNumber, poId ? Number(poId) : null, branchId, resolvedStore, receiptDate,
        req.user?.id || null, b.received_by_name || req.user?.name || null,
        b.invoice_number || null, b.invoice_date || null,
        b.delivery_challan_number || null, b.delivery_challan_date || null,
        b.remarks || null, b.notes || null,
      ]
    );
    const grnId = grnRes.insertId;

    for (const it of b.items) {
      const qtyRec = Number(it.quantity_received) || 0;
      let qtyAcc = it.quantity_accepted !== undefined ? Number(it.quantity_accepted) : null;
      let qtyRej = Number(it.quantity_rejected) || 0;
      let qtyDmg = Number(it.quantity_damaged) || 0;
      if (qtyAcc === null) {
        if (it.quality_status === 'rejected') { qtyAcc = 0; qtyRej = qtyRej || qtyRec; }
        else if (it.quality_status === 'damaged') { qtyAcc = 0; qtyDmg = qtyDmg || qtyRec; }
        else { qtyAcc = Math.max(0, qtyRec - qtyRej - qtyDmg); }
      }
      await conn.query(
        `INSERT INTO inventory_goods_receipt_items
         (grn_id, po_item_id, item_id, quantity_received, quantity_accepted, quantity_rejected, quantity_damaged, unit_price, tax_rate, batch_no, expiry_date, serial_numbers, notes, inspection_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          grnId, it.po_item_id || null, Number(it.item_id),
          qtyRec, qtyAcc, qtyRej, qtyDmg,
          Number(it.unit_price) || 0, Number(it.tax_rate) || 0,
          it.batch_no || it.batch_number || null, it.expiry_date || null,
          it.serial_numbers || it.serial_number || null,
          it.notes || null, it.inspection_notes || null,
        ]
      );
    }

    let createdAssets = [];
    let finalStatus = 'pending';
    if (b.auto_accept === true) {
      await conn.query(`UPDATE inventory_goods_receipt SET status = 'accepted' WHERE id = ?`, [grnId]);
      createdAssets = await processAcceptedGRN(conn, { id: grnId, grn_number: grnNumber, po_id: poId ? Number(poId) : null, branch_id: branchId, store_id: resolvedStore, receipt_date: receiptDate }, req.user?.id);
      finalStatus = 'accepted';
    }

    await conn.commit();
    conn.release();
    await auditLog('goods_receipt', grnId, 'create', null, { grn_number: grnNumber, status: finalStatus }, req.user?.id, req);
    res.status(201).json({ success: true, id: grnId, grn_number: grnNumber, status: finalStatus, created_assets: createdAssets });
  } catch (e) {
    await conn.rollback();
    conn.release();
    next(e);
  }
};

export const inspectGRN = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { status, items } = req.body;
    const grn = await query('SELECT * FROM inventory_goods_receipt WHERE id = ?', [req.params.id]);
    if (grn.length === 0) { conn.release(); return res.status(404).json({ message: 'GRN not found' }); }
    if (grn[0].status !== 'pending' && grn[0].status !== 'inspected') {
      conn.release();
      return res.status(400).json({ message: `GRN already ${grn[0].status}` });
    }

    await conn.beginTransaction();

    if (Array.isArray(items)) {
      for (const it of items) {
        await conn.query(
          `UPDATE inventory_goods_receipt_items SET
             quantity_accepted = COALESCE(?, quantity_accepted),
             quantity_rejected = COALESCE(?, quantity_rejected),
             quantity_damaged = COALESCE(?, quantity_damaged),
             batch_no = COALESCE(?, batch_no),
             expiry_date = COALESCE(?, expiry_date),
             serial_numbers = COALESCE(?, serial_numbers),
             inspection_notes = COALESCE(?, inspection_notes)
           WHERE id = ? AND grn_id = ?`,
          [
            it.quantity_accepted !== undefined ? Number(it.quantity_accepted) : null,
            it.quantity_rejected !== undefined ? Number(it.quantity_rejected) : null,
            it.quantity_damaged !== undefined ? Number(it.quantity_damaged) : null,
            it.batch_no || null,
            it.expiry_date || null,
            it.serial_numbers || null,
            it.inspection_notes || null,
            it.id,
            req.params.id,
          ]
        );
      }
    }

    const newStatus = status === 'rejected' ? 'rejected' : 'accepted';
    await conn.query('UPDATE inventory_goods_receipt SET status = ? WHERE id = ?', [newStatus, req.params.id]);

    let createdAssets = [];
    if (newStatus === 'accepted') {
      createdAssets = await processAcceptedGRN(conn, grn[0], req.user?.id);
    }

    await conn.commit();
    conn.release();
    await auditLog('goods_receipt', req.params.id, 'status_change', grn[0], { status: newStatus }, req.user?.id, req);
    res.json({ success: true, status: newStatus, created_assets: createdAssets });
  } catch (e) {
    await conn.rollback();
    conn.release();
    next(e);
  }
};

// ============ STOCK MOVEMENTS ============
export const getMovements = async (req, res, next) => {
  try {
    const { item_id, store_id, movement_type, reference_type, from_date, to_date, search } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT m.*, i.name AS item_name, i.item_code, b.name AS branch_name,
             st.name AS store_name, st2.name AS to_store_name,
             u.name AS user_name, u.name AS created_by_name, u.username
       FROM inventory_stock_movements m
       JOIN inventory_items i ON m.item_id = i.id
       LEFT JOIN branches b ON m.branch_id = b.id
       LEFT JOIN inventory_stores st ON m.store_id = st.id
       LEFT JOIN inventory_stores st2 ON m.to_store_id = st2.id
       LEFT JOIN users u ON m.created_by = u.id
       WHERE 1=1`;
    const params = [];
    if (item_id) { sql += ` AND m.item_id = ?`; params.push(item_id); }
    if (branch_id) { sql += ` AND m.branch_id = ?`; params.push(branch_id); }
    if (store_id) { sql += ` AND m.store_id = ?`; params.push(store_id); }
    if (movement_type) { sql += ` AND m.movement_type = ?`; params.push(movement_type); }
    if (reference_type) { sql += ` AND m.reference_type = ?`; params.push(reference_type); }
    if (from_date) { sql += ` AND DATE(m.created_at) >= ?`; params.push(from_date); }
    if (to_date) { sql += ` AND DATE(m.created_at) <= ?`; params.push(to_date); }
    if (search) { sql += ` AND (i.name LIKE ? OR i.item_code LIKE ? OR m.reason LIKE ? OR m.batch_no LIKE ?)`; const q = `%${search}%`; params.push(q, q, q, q); }
    sql += ` ORDER BY m.created_at DESC LIMIT 500`;
    const rows = await query(sql, params);
    res.json({ success: true, movements: rows });
  } catch (e) { next(e); }
};

export const getMovementById = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_stock_movements WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Movement not found' });
    res.json({ success: true, movement: rows[0] });
  } catch (e) { next(e); }
};

export const createOpeningStock = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and quantity are required' });
    }
    await conn.beginTransaction();
    await adjustStock({
      itemId: Number(b.item_id),
      branchId: Number(b.branch_id),
      storeId: b.store_id ? Number(b.store_id) : null,
      delta: Number(b.quantity),
      movementType: 'opening',
      referenceType: 'opening',
      batchNo: b.batch_no || b.batch_number || null,
      expiryDate: b.expiry_date || null,
      unitCost: Number(b.unit_cost) || 0,
      reason: b.reason || 'Opening Stock Balance',
      notes: b.notes || null,
      userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createStockIn = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and quantity are required' });
    }
    await conn.beginTransaction();
    await adjustStock({
      itemId: Number(b.item_id), branchId: Number(b.branch_id),
      storeId: b.store_id ? Number(b.store_id) : null,
      delta: Number(b.quantity), movementType: 'in', referenceType: 'manual',
      batchNo: b.batch_no || b.batch_number || null, expiryDate: b.expiry_date || null,
      unitCost: Number(b.unit_cost) || 0,
      reason: b.reason || null, notes: b.notes || null, userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createStockOut = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and quantity are required' });
    }
    const qty = Number(b.quantity);
    const stock = await conn.query(
      'SELECT available_qty FROM inventory_branch_stock WHERE item_id = ? AND branch_id = ?',
      [Number(b.item_id), Number(b.branch_id)]
    );
    const available = stock[0].length > 0 ? Number(stock[0][0].available_qty) : 0;
    if (qty > available) {
      conn.release();
      return res.status(400).json({ message: `Insufficient stock. Available: ${available}` });
    }
    await conn.beginTransaction();
    await adjustStock({
      itemId: Number(b.item_id), branchId: Number(b.branch_id),
      storeId: b.store_id ? Number(b.store_id) : null,
      delta: -qty, movementType: 'out', referenceType: 'manual',
      batchNo: b.batch_no || b.batch_number || null,
      unitCost: Number(b.unit_cost) || 0,
      reason: b.reason || null, notes: b.notes || null, userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createStockReturn = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and quantity are required' });
    }
    await conn.beginTransaction();
    await adjustStock({
      itemId: Number(b.item_id), branchId: Number(b.branch_id),
      storeId: b.store_id ? Number(b.store_id) : null,
      delta: Number(b.quantity), movementType: 'return_in', referenceType: 'manual',
      batchNo: b.batch_no || b.batch_number || null,
      reason: b.reason || 'Returned to store', notes: b.notes || null, userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createWriteOff = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and quantity are required' });
    }
    const qty = Number(b.quantity);
    await conn.beginTransaction();
    await adjustStock({
      itemId: Number(b.item_id), branchId: Number(b.branch_id),
      storeId: b.store_id ? Number(b.store_id) : null,
      delta: -qty, movementType: 'write_off', referenceType: 'manual',
      batchNo: b.batch_no || b.batch_number || null,
      reason: b.reason || 'Write-off / Obsolete', notes: b.notes || null, userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createAdjustment = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const newQtyRaw = b.new_quantity !== undefined ? b.new_quantity : b.quantity;
    if (!b.item_id || !b.branch_id || newQtyRaw === undefined) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch and new quantity are required' });
    }
    const itemId = Number(b.item_id);
    const branchId = Number(b.branch_id);
    const newQty = Number(newQtyRaw);
    const stock = await conn.query(
      'SELECT quantity FROM inventory_branch_stock WHERE item_id = ? AND branch_id = ?',
      [itemId, branchId]
    );
    const current = stock[0].length > 0 ? Number(stock[0][0].quantity) : 0;
    const diff = b.movement_type === 'increase' ? Math.abs(newQty)
      : b.movement_type === 'decrease' ? -Math.abs(newQty)
      : (newQty - current);
    if (diff === 0) {
      conn.release();
      return res.json({ success: true, message: 'No change in quantity' });
    }
    await conn.beginTransaction();
    await adjustStock({
      itemId, branchId, storeId: b.store_id ? Number(b.store_id) : null,
      delta: diff, movementType: 'adjustment', referenceType: 'manual',
      reason: b.reason || null, notes: b.notes || null, userId: req.user?.id,
    }, conn);
    await conn.commit();
    conn.release();
    res.json({ success: true, adjustment: diff });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const createBranchTransfer = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const transferItems = Array.isArray(b.items) && b.items.length > 0
      ? b.items
      : [{ item_id: b.item_id, quantity: b.quantity, unit_cost: b.unit_cost, batch_number: b.batch_number }];
    if (!b.from_branch_id || !b.to_branch_id || transferItems.some((l) => !l.item_id || !l.quantity)) {
      conn.release();
      return res.status(400).json({ message: 'From branch, to branch, items and quantities are required' });
    }
    const fromBranch = Number(b.from_branch_id);
    const toBranch = Number(b.to_branch_id);
    const fromStoreId = b.from_store_id ? Number(b.from_store_id) : null;
    const toStoreId = b.to_store_id ? Number(b.to_store_id) : null;
    if (fromBranch === toBranch && (!fromStoreId || !toStoreId || fromStoreId === toStoreId)) {
      conn.release();
      return res.status(400).json({ message: 'Source and destination branch/store must be different' });
    }

    await conn.beginTransaction();
    for (const line of transferItems) {
      const qty = Number(line.quantity);
      const itemId = Number(line.item_id);
      const stock = await conn.query(
        'SELECT available_qty FROM inventory_branch_stock WHERE item_id = ? AND branch_id = ?',
        [itemId, fromBranch]
      );
      const available = stock[0].length > 0 ? Number(stock[0][0].available_qty) : 0;
      if (qty > available) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ message: `Insufficient stock at source. Available: ${available}` });
      }
      await adjustStock({
        itemId, branchId: fromBranch, storeId: fromStoreId, toStoreId, delta: -qty,
        movementType: 'transfer_out', referenceType: 'transfer',
        batchNo: line.batch_number || null, unitCost: Number(line.unit_cost) || 0,
        reason: b.reason || null, notes: b.notes || null, userId: req.user?.id,
      }, conn);
      await adjustStock({
        itemId, branchId: toBranch, storeId: toStoreId, toStoreId: fromStoreId, delta: qty,
        movementType: 'transfer_in', referenceType: 'transfer',
        batchNo: line.batch_number || null, unitCost: Number(line.unit_cost) || 0,
        reason: b.reason || null, notes: b.notes || null, userId: req.user?.id,
      }, conn);
    }
    await conn.commit();
    conn.release();
    res.status(201).json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

// ============ ALLOCATIONS (ISSUE / RETURN TO DEPT, CLASS, STAFF, STUDENT) ============
export const getAllocations = async (req, res, next) => {
  try {
    const { item_id, store_id, allocated_to_type, allocation_type, allocated_to_id, status, search } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    const typeFilter = allocated_to_type || allocation_type;
    let sql = `
      SELECT a.*, a.allocated_to_type AS allocation_type, a.allocated_to_id AS allocation_id,
             a.allocated_date AS allocation_date,
             COALESCE(a.recipient_name, a.purpose) AS allocation_name,
             (a.quantity * a.unit_cost) AS total_value,
             i.name AS item_name, i.item_code, i.tracking_mode,
             b.name AS branch_name, st.name AS store_name, u.name AS allocated_by_name
       FROM inventory_allocations a
       JOIN inventory_items i ON a.item_id = i.id
       LEFT JOIN branches b ON a.branch_id = b.id
       LEFT JOIN inventory_stores st ON a.store_id = st.id
       LEFT JOIN users u ON a.allocated_by = u.id
       WHERE 1=1`;
    const params = [];
    if (item_id) { sql += ` AND a.item_id = ?`; params.push(item_id); }
    if (branch_id) { sql += ` AND a.branch_id = ?`; params.push(branch_id); }
    if (store_id) { sql += ` AND a.store_id = ?`; params.push(store_id); }
    if (typeFilter) { sql += ` AND a.allocated_to_type = ?`; params.push(typeFilter); }
    if (allocated_to_id) { sql += ` AND a.allocated_to_id = ?`; params.push(allocated_to_id); }
    if (status) { sql += ` AND a.status = ?`; params.push(status); }
    if (search) { sql += ` AND (i.name LIKE ? OR a.allocation_no LIKE ? OR a.recipient_name LIKE ?)`; const q = `%${search}%`; params.push(q, q, q); }
    sql += ` ORDER BY a.allocated_date DESC, a.id DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, allocations: rows });
  } catch (e) { next(e); }
};

export const getAllocationById = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT a.*, a.allocated_to_type AS allocation_type, a.allocated_to_id AS allocation_id,
              a.allocated_date AS allocation_date,
              COALESCE(a.recipient_name, a.purpose) AS allocation_name,
              (a.quantity * a.unit_cost) AS total_value,
              i.name AS item_name, i.item_code, b.name AS branch_name, st.name AS store_name, u.name AS allocated_by_name
       FROM inventory_allocations a
       JOIN inventory_items i ON a.item_id = i.id
       LEFT JOIN branches b ON a.branch_id = b.id
       LEFT JOIN inventory_stores st ON a.store_id = st.id
       LEFT JOIN users u ON a.allocated_by = u.id
       WHERE a.id = ?`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Allocation not found' });
    res.json({ success: true, allocation: rows[0] });
  } catch (e) { next(e); }
};

export const createAllocation = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    const targetType = b.allocated_to_type || b.allocation_type;
    const targetId = b.allocated_to_id ?? b.allocation_id ?? 0;
    const allocDate = b.allocated_date || b.allocation_date || new Date().toISOString().slice(0, 10);

    if (!b.item_id || !b.branch_id || !targetType || !b.quantity) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch, target type and quantity are required' });
    }
    const validTypes = ['department', 'class', 'section', 'staff', 'student', 'event'];
    if (!validTypes.includes(targetType)) {
      conn.release();
      return res.status(400).json({ message: 'Invalid allocation target type' });
    }
    const qty = Number(b.quantity);
    const itemId = Number(b.item_id);
    const branchId = Number(b.branch_id);
    const storeId = await resolveStoreId(branchId, b.store_id, conn);

    const stock = await conn.query(
      'SELECT available_qty FROM inventory_branch_stock WHERE item_id = ? AND branch_id = ?',
      [itemId, branchId]
    );
    const available = stock[0].length > 0 ? Number(stock[0][0].available_qty) : 0;
    if (qty > available) {
      conn.release();
      return res.status(400).json({ message: `Insufficient available stock. Available: ${available}` });
    }

    const allocNo = await generateDailyCode('ALC', 'inventory_allocations', 'allocation_no', conn);
    const recipientName = await resolveAllocationRecipientName(targetType, targetId, b.recipient_name || b.purpose);

    await conn.beginTransaction();

    // Reserve stock at branch & store level
    await conn.query(
      `UPDATE inventory_branch_stock SET reserved_qty = reserved_qty + ?, available_qty = GREATEST(0, available_qty - ?)
       WHERE item_id = ? AND branch_id = ?`,
      [qty, qty, itemId, branchId]
    );
    if (storeId) {
      await conn.query(
        `UPDATE inventory_store_stock SET reserved_qty = reserved_qty + ?, available_qty = GREATEST(0, available_qty - ?)
         WHERE item_id = ? AND store_id = ? LIMIT 1`,
        [qty, qty, itemId, storeId]
      );
    }

    const [res2] = await conn.query(
      `INSERT INTO inventory_allocations
       (allocation_no, item_id, branch_id, store_id, allocated_to_type, allocated_to_id, recipient_name, purpose,
        quantity, unit_cost, batch_number, expiry_date, allocated_date, expected_return_date, allocated_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        allocNo, itemId, branchId, storeId, targetType, Number(targetId) || 0,
        recipientName, b.purpose || null, qty, Number(b.unit_cost) || 0,
        b.batch_number || null, b.expiry_date || null, allocDate, b.expected_return_date || null,
        req.user?.id || null,
      ]
    );

    await conn.commit();
    conn.release();
    await auditLog('allocation', res2.insertId, 'create', null, { ...b, allocation_no: allocNo }, req.user?.id, req);
    res.status(201).json({ success: true, id: res2.insertId, allocation_no: allocNo });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const returnAllocation = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const alloc = await query('SELECT * FROM inventory_allocations WHERE id = ?', [req.params.id]);
    if (alloc.length === 0) { conn.release(); return res.status(404).json({ message: 'Allocation not found' }); }
    if (alloc[0].status === 'returned') { conn.release(); return res.status(400).json({ message: 'Already returned' }); }

    await conn.beginTransaction();
    const qty = Number(alloc[0].quantity);
    await conn.query(
      `UPDATE inventory_branch_stock SET reserved_qty = GREATEST(0, reserved_qty - ?), available_qty = available_qty + ?
       WHERE item_id = ? AND branch_id = ?`,
      [qty, qty, alloc[0].item_id, alloc[0].branch_id]
    );
    if (alloc[0].store_id) {
      await conn.query(
        `UPDATE inventory_store_stock SET reserved_qty = GREATEST(0, reserved_qty - ?), available_qty = available_qty + ?
         WHERE item_id = ? AND store_id = ? LIMIT 1`,
        [qty, qty, alloc[0].item_id, alloc[0].store_id]
      );
    }
    await conn.query(
      `UPDATE inventory_allocations SET status = 'returned', return_date = ?, return_notes = ? WHERE id = ?`,
      [new Date().toISOString().slice(0, 10), req.body?.return_notes || null, req.params.id]
    );
    await conn.commit();
    conn.release();
    await auditLog('allocation', req.params.id, 'status_change', alloc[0], { status: 'returned' }, req.user?.id, req);
    res.json({ success: true, status: 'returned' });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const updateAllocationStatus = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { status } = req.body;
    const alloc = await query('SELECT * FROM inventory_allocations WHERE id = ?', [req.params.id]);
    if (alloc.length === 0) { conn.release(); return res.status(404).json({ message: 'Allocation not found' }); }
    const a = alloc[0];
    if (a.status !== 'active') { conn.release(); return res.status(400).json({ message: `Allocation is already ${a.status}` }); }

    const qty = Number(a.quantity);
    await conn.beginTransaction();
    if (status === 'completed' || status === 'issued') {
      // Release reservation AND post immutable ledger issue-out entry
      await conn.query(
        `UPDATE inventory_branch_stock SET reserved_qty = GREATEST(0, reserved_qty - ?) WHERE item_id = ? AND branch_id = ?`,
        [qty, a.item_id, a.branch_id]
      );
      if (a.store_id) {
        await conn.query(
          `UPDATE inventory_store_stock SET reserved_qty = GREATEST(0, reserved_qty - ?) WHERE item_id = ? AND store_id = ? LIMIT 1`,
          [qty, a.item_id, a.store_id]
        );
      }
      await adjustStock({
        itemId: a.item_id,
        branchId: a.branch_id,
        storeId: a.store_id,
        delta: -qty,
        movementType: 'out',
        referenceType: 'allocation',
        referenceId: a.id,
        batchNo: a.batch_number,
        unitCost: Number(a.unit_cost) || 0,
        reason: `Issued (${a.allocated_to_type}: ${a.recipient_name || a.allocation_no})`,
        userId: req.user?.id,
      }, conn);
    }
    await conn.query(`UPDATE inventory_allocations SET status = 'returned', return_date = ? WHERE id = ?`, [new Date().toISOString().slice(0, 10), a.id]);
    await conn.commit();
    conn.release();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const deleteAllocation = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const alloc = await query('SELECT * FROM inventory_allocations WHERE id = ?', [req.params.id]);
    if (alloc.length === 0) { conn.release(); return res.status(404).json({ message: 'Allocation not found' }); }
    if (alloc[0].status === 'active') {
      await conn.beginTransaction();
      const qty = Number(alloc[0].quantity);
      await conn.query(
        `UPDATE inventory_branch_stock SET reserved_qty = GREATEST(0, reserved_qty - ?), available_qty = available_qty + ?
         WHERE item_id = ? AND branch_id = ?`,
        [qty, qty, alloc[0].item_id, alloc[0].branch_id]
      );
      if (alloc[0].store_id) {
        await conn.query(
          `UPDATE inventory_store_stock SET reserved_qty = GREATEST(0, reserved_qty - ?), available_qty = available_qty + ?
           WHERE item_id = ? AND store_id = ? LIMIT 1`,
          [qty, qty, alloc[0].item_id, alloc[0].store_id]
        );
      }
      await conn.commit();
    }
    conn.release();
    await query('DELETE FROM inventory_allocations WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { conn.release(); next(e); }
};

// ============ DAMAGED ITEMS ============
export const getDamaged = async (req, res, next) => {
  try {
    const { item_id, damage_type, action_taken } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT d.*, i.name AS item_name, i.item_code, b.name AS branch_name,
             u1.name AS reported_by_name, u2.name AS inspected_by_name
       FROM inventory_damaged_items d
       JOIN inventory_items i ON d.item_id = i.id
       LEFT JOIN branches b ON d.branch_id = b.id
       LEFT JOIN users u1 ON d.reported_by = u1.id
       LEFT JOIN users u2 ON d.inspected_by = u2.id
       WHERE 1=1`;
    const params = [];
    if (item_id) { sql += ` AND d.item_id = ?`; params.push(item_id); }
    if (branch_id) { sql += ` AND d.branch_id = ?`; params.push(branch_id); }
    if (damage_type) { sql += ` AND d.damage_type = ?`; params.push(damage_type); }
    if (action_taken) { sql += ` AND d.action_taken = ?`; params.push(action_taken); }
    sql += ` ORDER BY d.reported_date DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, damaged_items: rows });
  } catch (e) { next(e); }
};

export const getDamagedById = async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM inventory_damaged_items WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Record not found' });
    res.json({ success: true, damaged: rows[0] });
  } catch (e) { next(e); }
};

export const reportDamage = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.item_id || !b.branch_id || !b.quantity || !b.damage_type) {
      conn.release();
      return res.status(400).json({ message: 'Item, branch, quantity and damage type are required' });
    }
    const qty = Number(b.quantity);
    const itemId = Number(b.item_id);
    const branchId = Number(b.branch_id);

    const stock = await conn.query(
      'SELECT quantity FROM inventory_branch_stock WHERE item_id = ? AND branch_id = ?',
      [itemId, branchId]
    );
    const available = stock[0].length > 0 ? Number(stock[0][0].quantity) : 0;
    if (qty > available) {
      conn.release();
      return res.status(400).json({ message: `Insufficient stock. Available: ${available}` });
    }

    await conn.beginTransaction();
    await adjustStock({
      itemId, branchId, delta: -qty, movementType: 'damaged', referenceType: 'damaged',
      reason: b.damage_reason || null, notes: b.notes || null, userId: req.user?.id,
    }, conn);

    const [res2] = await conn.query(
      `INSERT INTO inventory_damaged_items
       (item_id, branch_id, quantity, damage_type, damage_reason, reported_by, reported_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [itemId, branchId, qty, b.damage_type, b.damage_reason || null, req.user?.id || null,
       b.reported_date || new Date().toISOString().slice(0, 10)]
    );

    await conn.commit();
    conn.release();
    await auditLog('damaged_item', res2.insertId, 'create', null, b, req.user?.id, req);
    res.status(201).json({ success: true, id: res2.insertId });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const inspectDamage = async (req, res, next) => {
  try {
    const b = req.body;
    const existing = await query('SELECT * FROM inventory_damaged_items WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Record not found' });
    const validActions = ['write_off', 'repair', 'return_to_supplier'];
    if (b.action_taken && !validActions.includes(b.action_taken)) {
      return res.status(400).json({ message: 'Invalid action' });
    }
    await query(
      `UPDATE inventory_damaged_items SET
         inspected_by = ?, inspection_date = ?, action_taken = ?, write_off_value = ?
       WHERE id = ?`,
      [req.user?.id || null, new Date().toISOString().slice(0, 10),
       b.action_taken || null, b.write_off_value !== undefined ? Number(b.write_off_value) : 0, req.params.id]
    );
    await auditLog('damaged_item', req.params.id, 'update', existing[0], b, req.user?.id, req);
    res.json({ success: true });
  } catch (e) { next(e); }
};

// ============ DASHBOARD ============
export const getInventoryDashboard = async (req, res, next) => {
  try {
    const branchId = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);

    const kpiParams = branchId ? [branchId] : [];
    const [kpis] = await query(
      `SELECT
        (SELECT COUNT(*) FROM inventory_items WHERE status = 'active') AS total_items,
        (SELECT COUNT(*) FROM inventory_items i
          JOIN inventory_branch_stock bs ON bs.item_id = i.id ${branchId ? 'AND bs.branch_id = ?' : ''}
          WHERE i.status = 'active' AND bs.quantity <= i.reorder_level) AS low_stock_count,
        (SELECT COUNT(*) FROM inventory_purchase_orders WHERE status IN ('draft','approved','sent','partial_received')) AS pending_pos,
        (SELECT COUNT(*) FROM inventory_purchase_requisitions WHERE status = 'pending_approval') AS pending_prs,
        (SELECT COUNT(*) FROM inventory_goods_receipt WHERE status = 'pending') AS pending_grns,
        (SELECT COUNT(*) FROM inventory_damaged_items) AS damaged_count,
        (SELECT COUNT(*) FROM inventory_allocations WHERE status = 'active') AS active_allocations,
        (SELECT COUNT(*) FROM inventory_assets WHERE status != 'disposed') AS total_assets,
        (SELECT COUNT(*) FROM inventory_stock_audits WHERE status IN ('in_progress','submitted')) AS open_audits`,
      kpiParams
    );

    const lowStock = await query(
      `SELECT i.id, i.name, i.item_code, bs.quantity, i.reorder_level, c.name AS category_name
       FROM inventory_items i
       JOIN inventory_branch_stock bs ON bs.item_id = i.id
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       WHERE i.status = 'active' AND bs.quantity <= i.reorder_level
       ${branchId ? 'AND bs.branch_id = ?' : ''}
       ORDER BY bs.quantity ASC LIMIT 20`,
      branchId ? [branchId] : []
    );

    const expiringBatches = await query(
      `SELECT ss.id, ss.item_id, i.name AS item_name, i.item_code, ss.batch_no, ss.expiry_date, ss.quantity,
              st.name AS store_name, DATEDIFF(ss.expiry_date, CURDATE()) AS days_left
       FROM inventory_store_stock ss
       JOIN inventory_items i ON ss.item_id = i.id
       LEFT JOIN inventory_stores st ON ss.store_id = st.id
       WHERE ss.quantity > 0 AND ss.expiry_date IS NOT NULL
         AND ss.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 45 DAY)
         ${branchId ? 'AND ss.branch_id = ?' : ''}
       ORDER BY ss.expiry_date ASC LIMIT 20`,
      branchId ? [branchId] : []
    );

    const warrantyAmcAlerts = await query(
      `SELECT a.id, a.asset_tag, i.name AS item_name, a.location_room, a.warranty_expiry, a.amc_expiry
       FROM inventory_assets a
       JOIN inventory_items i ON a.item_id = i.id
       WHERE a.status != 'disposed'
         AND ((a.warranty_expiry IS NOT NULL AND a.warranty_expiry <= DATE_ADD(CURDATE(), INTERVAL 45 DAY))
           OR (a.amc_expiry IS NOT NULL AND a.amc_expiry <= DATE_ADD(CURDATE(), INTERVAL 45 DAY)))
         ${branchId ? 'AND a.branch_id = ?' : ''}
       ORDER BY LEAST(COALESCE(a.warranty_expiry,'9999-12-31'), COALESCE(a.amc_expiry,'9999-12-31')) ASC LIMIT 20`,
      branchId ? [branchId] : []
    );

    const storeValuation = await query(
      `SELECT s.id, s.store_code, s.name AS store_name, s.store_type, b.name AS branch_name,
              COALESCE(SUM(ss.quantity), 0) AS total_qty,
              COALESCE(SUM(ss.quantity * i.unit_cost), 0) AS total_value,
              (SELECT COUNT(*) FROM inventory_assets a WHERE a.store_id = s.id AND a.status != 'disposed') AS asset_count
       FROM inventory_stores s
       LEFT JOIN branches b ON s.branch_id = b.id
       LEFT JOIN inventory_store_stock ss ON ss.store_id = s.id
       LEFT JOIN inventory_items i ON ss.item_id = i.id
       WHERE s.status = 'active' ${branchId ? 'AND s.branch_id = ?' : ''}
       GROUP BY s.id ORDER BY total_value DESC`,
      branchId ? [branchId] : []
    );

    const stockByBranch = await query(
      `SELECT bs.branch_id, b.name AS branch_name,
              COUNT(DISTINCT bs.item_id) AS item_count,
              SUM(bs.quantity) AS total_qty,
              SUM(bs.quantity * i.unit_cost) AS total_value
       FROM inventory_branch_stock bs
       JOIN inventory_items i ON bs.item_id = i.id
       LEFT JOIN branches b ON bs.branch_id = b.id
       ${branchId ? 'WHERE bs.branch_id = ?' : ''}
       GROUP BY bs.branch_id, b.name`,
      branchId ? [branchId] : []
    );

    const stockByCategory = await query(
      `SELECT c.name AS category_name, COUNT(DISTINCT i.id) AS item_count,
              SUM(bs.quantity) AS total_qty
       FROM inventory_items i
       LEFT JOIN inventory_categories c ON i.category_id = c.id
       LEFT JOIN inventory_branch_stock bs ON bs.item_id = i.id ${branchId ? 'AND bs.branch_id = ?' : ''}
       WHERE i.status = 'active'
       GROUP BY c.name ORDER BY total_qty DESC LIMIT 10`,
      branchId ? [branchId] : []
    );

    const recentMovements = await query(
      `SELECT m.*, i.name AS item_name, b.name AS branch_name, st.name AS store_name
       FROM inventory_stock_movements m
       JOIN inventory_items i ON m.item_id = i.id
       LEFT JOIN branches b ON m.branch_id = b.id
       LEFT JOIN inventory_stores st ON m.store_id = st.id
       ${branchId ? 'WHERE m.branch_id = ?' : ''}
       ORDER BY m.created_at DESC LIMIT 15`,
      branchId ? [branchId] : []
    );

    const pendingPOs = await query(
      `SELECT po.*, s.name AS supplier_name, b.name AS branch_name
       FROM inventory_purchase_orders po
       JOIN inventory_suppliers s ON po.supplier_id = s.id
       LEFT JOIN branches b ON po.branch_id = b.id
       WHERE po.status IN ('draft','approved','sent','partial_received')
       ${branchId ? 'AND po.branch_id = ?' : ''}
       ORDER BY po.created_at DESC LIMIT 10`,
      branchId ? [branchId] : []
    );

    res.json({
      success: true,
      kpis: kpis[0],
      low_stock: lowStock,
      expiring_batches: expiringBatches,
      warranty_amc_alerts: warrantyAmcAlerts,
      store_valuation: storeValuation,
      stock_by_branch: stockByBranch,
      stock_by_category: stockByCategory,
      recent_movements: recentMovements,
      pending_pos: pendingPOs,
    });
  } catch (e) { next(e); }
};

// ============ REPORTS ============
export const getStockReport = async (req, res, next) => {
  try {
    const { category_id, store_id, search } = req.query;
    const branch_id = req.scope?.branchId ?? sanitizeScopeId(req.query.branch_id);
    let sql = `
      SELECT i.id, i.item_code, i.name AS item_name, i.name, i.tracking_mode, i.barcode, c.name AS category_name,
             u.name AS unit_name, u.symbol AS unit_symbol,
             s.name AS supplier_name,
             MAX(b.name) AS branch_name,
             COALESCE(SUM(bs.quantity), 0) AS quantity,
             COALESCE(SUM(bs.quantity), 0) AS total_qty,
             COALESCE(SUM(bs.reserved_qty), 0) AS reserved_qty,
             COALESCE(SUM(bs.available_qty), 0) AS available_qty,
             i.unit_cost, i.selling_price, i.reorder_level, i.status,
             COALESCE(SUM(bs.quantity), 0) * i.unit_cost AS stock_value
      FROM inventory_items i
      LEFT JOIN inventory_categories c ON i.category_id = c.id
      LEFT JOIN inventory_units u ON i.unit_id = u.id
      LEFT JOIN inventory_suppliers s ON i.supplier_id = s.id
      ${store_id
        ? `LEFT JOIN inventory_store_stock bs ON bs.item_id = i.id AND bs.store_id = ? ${branch_id ? 'AND bs.branch_id = ?' : ''}`
        : `LEFT JOIN inventory_branch_stock bs ON bs.item_id = i.id ${branch_id ? 'AND bs.branch_id = ?' : ''}`}
      LEFT JOIN branches b ON bs.branch_id = b.id
      WHERE 1=1`;
    const params = [];
    if (store_id) params.push(store_id);
    if (branch_id) params.push(branch_id);
    if (category_id) { sql += ` AND i.category_id = ?`; params.push(category_id); }
    if (search) { sql += ` AND (i.name LIKE ? OR i.item_code LIKE ?)`; const q = `%${search}%`; params.push(q, q); }
    sql += ` GROUP BY i.id ORDER BY i.name ASC`;
    const rows = await query(sql, params);
    const summary = rows.reduce((acc, r) => ({
      total_items: acc.total_items + 1,
      total_quantity: acc.total_quantity + (Number(r.quantity) || 0),
      total_reserved: acc.total_reserved + (Number(r.reserved_qty) || 0),
      total_value: acc.total_value + (Number(r.stock_value) || 0),
    }), { total_items: 0, total_quantity: 0, total_reserved: 0, total_value: 0 });
    res.json({ success: true, items: rows, summary });
  } catch (e) { next(e); }
};

export const getMovementReport = async (req, res, next) => {
  try {
    const { from_date, to_date, movement_type, branch_id, item_id } = req.query;
    let sql = `
      SELECT m.*, i.name AS item_name, i.item_code, b.name AS branch_name, u.name AS user_name
       FROM inventory_stock_movements m
       JOIN inventory_items i ON m.item_id = i.id
       LEFT JOIN branches b ON m.branch_id = b.id
       LEFT JOIN users u ON m.created_by = u.id
       WHERE 1=1`;
    const params = [];
    if (from_date) { sql += ` AND DATE(m.created_at) >= ?`; params.push(from_date); }
    if (to_date) { sql += ` AND DATE(m.created_at) <= ?`; params.push(to_date); }
    if (movement_type) { sql += ` AND m.movement_type = ?`; params.push(movement_type); }
    if (branch_id) { sql += ` AND m.branch_id = ?`; params.push(branch_id); }
    if (item_id) { sql += ` AND m.item_id = ?`; params.push(item_id); }
    sql += ` ORDER BY m.created_at DESC LIMIT 1000`;
    const rows = await query(sql, params);

    const summary = await query(
      `SELECT movement_type, SUM(quantity) AS total_qty, COUNT(*) AS txn_count
       FROM inventory_stock_movements m
       WHERE 1=1
       ${from_date ? 'AND DATE(m.created_at) >= ?' : ''}
       ${to_date ? 'AND DATE(m.created_at) <= ?' : ''}
       ${branch_id ? 'AND m.branch_id = ?' : ''}
       GROUP BY movement_type`,
      [
        ...(from_date ? [from_date] : []),
        ...(to_date ? [to_date] : []),
        ...(branch_id ? [branch_id] : []),
      ]
    );

    res.json({ success: true, movements: rows, summary });
  } catch (e) { next(e); }
};

export const getSupplierReport = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT s.id, s.supplier_code, s.name, s.rating, s.status,
              COUNT(DISTINCT po.id) AS po_count,
              SUM(po.total_amount) AS total_po_value,
              COUNT(DISTINCT CASE WHEN po.status = 'received' THEN po.id END) AS completed_pos,
              COUNT(DISTINCT CASE WHEN gr.status = 'accepted' THEN gr.id END) AS accepted_grns,
              COUNT(DISTINCT CASE WHEN gr.status = 'rejected' THEN gr.id END) AS rejected_grns,
              COUNT(DISTINCT i.id) AS item_count
       FROM inventory_suppliers s
       LEFT JOIN inventory_purchase_orders po ON s.id = po.supplier_id
       LEFT JOIN inventory_goods_receipt gr ON po.id = gr.po_id
       LEFT JOIN inventory_items i ON s.id = i.supplier_id
       GROUP BY s.id
       ORDER BY total_po_value DESC`
    );
    res.json({ success: true, suppliers: rows });
  } catch (e) { next(e); }
};

export const getAllocationReport = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT a.allocated_to_type, a.status,
              COUNT(*) AS allocation_count,
              SUM(a.quantity) AS total_qty,
              SUM(a.quantity * a.unit_cost) AS total_value
       FROM inventory_allocations a
       GROUP BY a.allocated_to_type, a.status`
    );
    const byTarget = await query(
      `SELECT a.allocated_to_type, a.allocated_to_id, i.name AS item_name,
              SUM(a.quantity) AS total_qty, COUNT(*) AS alloc_count
       FROM inventory_allocations a
       JOIN inventory_items i ON a.item_id = i.id
       WHERE a.status = 'active'
       GROUP BY a.allocated_to_type, a.allocated_to_id, i.name
       ORDER BY total_qty DESC LIMIT 50`
    );
    res.json({ success: true, summary: rows, by_target: byTarget });
  } catch (e) { next(e); }
};

export const getDamageReport = async (req, res, next) => {
  try {
    const { from_date, to_date } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (from_date) { where += ' AND d.reported_date >= ?'; params.push(from_date); }
    if (to_date) { where += ' AND d.reported_date <= ?'; params.push(to_date); }

    const summary = await query(
      `SELECT d.damage_type, d.action_taken,
              COUNT(*) AS count, SUM(d.quantity) AS total_qty, SUM(d.write_off_value) AS total_value
       FROM inventory_damaged_items d ${where}
       GROUP BY d.damage_type, d.action_taken`,
      params
    );
    const byItem = await query(
      `SELECT i.name AS item_name, i.item_code,
              COUNT(*) AS damage_count, SUM(d.quantity) AS total_qty, SUM(d.write_off_value) AS total_value
       FROM inventory_damaged_items d
       JOIN inventory_items i ON d.item_id = i.id
       ${where}
       GROUP BY i.id ORDER BY total_value DESC LIMIT 20`,
      params
    );
    res.json({ success: true, summary, by_item: byItem });
  } catch (e) { next(e); }
};

// ============ AUDIT TRAIL ============
export const getAuditTrail = async (req, res, next) => {
  try {
    const { entity_type, action, changed_by, from_date, to_date, page = 1, limit = 50 } = req.query;
    let sql = `
      SELECT a.*, u.name AS user_name, u.username
       FROM inventory_audit_trail a
       LEFT JOIN users u ON a.changed_by = u.id
       WHERE 1=1`;
    const params = [];
    if (entity_type) { sql += ` AND a.entity_type = ?`; params.push(entity_type); }
    if (action) { sql += ` AND a.action = ?`; params.push(action); }
    if (changed_by) { sql += ` AND a.changed_by = ?`; params.push(changed_by); }
    if (from_date) { sql += ` AND DATE(a.changed_at) >= ?`; params.push(from_date); }
    if (to_date) { sql += ` AND DATE(a.changed_at) <= ?`; params.push(to_date); }
    sql += ` ORDER BY a.changed_at DESC`;

    const pageNum = Math.max(1, Number(page));
    const pageSize = Math.min(200, Math.max(1, Number(limit)));
    const offset = (pageNum - 1) * pageSize;
    sql += ` LIMIT ? OFFSET ?`;
    params.push(pageSize, offset);

    const rows = await query(sql, params);

    const countSql = `SELECT COUNT(*) AS total FROM inventory_audit_trail a WHERE 1=1`;
    let countParams = [];
    let countWhere = '';
    if (entity_type) { countWhere += ' AND a.entity_type = ?'; countParams.push(entity_type); }
    if (action) { countWhere += ' AND a.action = ?'; countParams.push(action); }
    if (changed_by) { countWhere += ' AND a.changed_by = ?'; countParams.push(changed_by); }
    if (from_date) { countWhere += ' AND DATE(a.changed_at) >= ?'; countParams.push(from_date); }
    if (to_date) { countWhere += ' AND DATE(a.changed_at) <= ?'; countParams.push(to_date); }
    const [countRows] = await pool.query(countSql + countWhere, countParams);

    res.json({ success: true, audit: rows, total: countRows[0].total, page: pageNum, limit: pageSize });
  } catch (e) { next(e); }
};
