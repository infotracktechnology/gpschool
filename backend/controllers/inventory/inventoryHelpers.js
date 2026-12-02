import { pool, query } from '../../config/database.js';

/** Generate sequential daily document code: PREFIX-YYYYMMDD-XXXX */
export const generateDailyCode = async (prefixName, table, column, conn = pool) => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `${prefixName}-${dateStr}-`;
  const [latest] = await conn.query(
    `SELECT \`${column}\` AS code FROM \`${table}\`
     WHERE \`${column}\` LIKE ?
     ORDER BY id DESC LIMIT 1`,
    [`${prefix}%`]
  );
  let seq = 1;
  if (latest && latest.length > 0 && latest[0].code) {
    const parts = latest[0].code.split('-');
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastSeq)) seq = lastSeq + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
};

export const generateItemCode = async () => {
  const [latest] = await pool.query(
    `SELECT item_code FROM inventory_items WHERE item_code IS NOT NULL ORDER BY id DESC LIMIT 1`
  );
  let seq = 1;
  if (latest.length > 0 && latest[0].item_code) {
    const m = latest[0].item_code.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  return `ITM-${String(seq).padStart(5, '0')}`;
};

export const generateSupplierCode = async () => {
  const [latest] = await pool.query(
    `SELECT supplier_code FROM inventory_suppliers WHERE supplier_code IS NOT NULL ORDER BY id DESC LIMIT 1`
  );
  let seq = 1;
  if (latest.length > 0 && latest[0].supplier_code) {
    const m = latest[0].supplier_code.match(/(\d+)$/);
    if (m) seq = parseInt(m[1], 10) + 1;
  }
  return `SUP-${String(seq).padStart(4, '0')}`;
};

export const generateAssetTag = async (conn = pool) => {
  return generateDailyCode('AST', 'inventory_assets', 'asset_tag', conn);
};

export const auditLog = async (entityType, entityId, action, oldValues, newValues, userId, req) => {
  try {
    await query(
      `INSERT INTO inventory_audit_trail (entity_type, entity_id, action, old_values, new_values, changed_by, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        entityType,
        entityId,
        action,
        oldValues ? JSON.stringify(oldValues) : null,
        newValues ? JSON.stringify(newValues) : null,
        userId || null,
        req?.ip || null,
      ]
    );
  } catch (e) {
    console.error('[Audit] Failed to log:', e.message);
  }
};

/** Resolve store_id for a branch, defaulting to its active 'main' store if omitted */
export const resolveStoreId = async (branchId, storeId = null, conn = pool) => {
  if (storeId) return Number(storeId);
  const [rows] = await conn.query(
    `SELECT id FROM inventory_stores WHERE branch_id = ? AND status = 'active' ORDER BY (store_type = 'main') DESC, id ASC LIMIT 1`,
    [Number(branchId)]
  );
  return rows.length > 0 ? rows[0].id : null;
};

/**
 * Append-only ledger & stock update.
 * Updates branch stock + store/batch stock and ALWAYS inserts an immutable movement record.
 */
export const adjustStock = async (
  {
    itemId,
    branchId,
    storeId = null,
    toStoreId = null,
    delta,
    movementType,
    referenceType = null,
    referenceId = null,
    batchNo = null,
    expiryDate = null,
    unitCost = 0,
    reason = null,
    notes = null,
    userId = null,
  },
  conn = pool
) => {
  const numDelta = Number(delta) || 0;
  const resolvedStoreId = await resolveStoreId(branchId, storeId, conn);
  const cleanBatch = batchNo ? String(batchNo).trim() : '';

  // 1. Update branch-level aggregate stock safely
  await conn.query(
    `INSERT INTO inventory_branch_stock (item_id, branch_id, quantity, reserved_qty, available_qty)
     VALUES (?, ?, GREATEST(0, ?), 0, GREATEST(0, ?))
     ON DUPLICATE KEY UPDATE
       available_qty = GREATEST(0, GREATEST(0, quantity + ?) - reserved_qty),
       quantity = GREATEST(0, quantity + ?)`,
    [itemId, branchId, numDelta, numDelta, numDelta, numDelta]
  );

  // 2. Update store & batch-level stock when a store exists
  if (resolvedStoreId) {
    await conn.query(
      `INSERT INTO inventory_store_stock (item_id, branch_id, store_id, batch_no, expiry_date, quantity, reserved_qty, available_qty)
       VALUES (?, ?, ?, ?, ?, GREATEST(0, ?), 0, GREATEST(0, ?))
       ON DUPLICATE KEY UPDATE
         expiry_date = COALESCE(VALUES(expiry_date), expiry_date),
         available_qty = GREATEST(0, GREATEST(0, quantity + ?) - reserved_qty),
         quantity = GREATEST(0, quantity + ?)`,
      [itemId, branchId, resolvedStoreId, cleanBatch, expiryDate || null, numDelta, numDelta, numDelta, numDelta]
    );
  }

  // 3. Always append an immutable Stock Movement Ledger entry
  await conn.query(
    `INSERT INTO inventory_stock_movements
     (item_id, branch_id, store_id, to_store_id, movement_type, quantity, unit_cost, reference_type, reference_id, batch_no, expiry_date, reason, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      branchId,
      resolvedStoreId,
      toStoreId ? Number(toStoreId) : null,
      movementType,
      Math.abs(numDelta),
      Number(unitCost) || 0,
      referenceType,
      referenceId,
      batchNo || null,
      expiryDate || null,
      reason,
      notes,
      userId,
    ]
  );
};

/** Straight-Line & Written-Down Value (WDV) Depreciation Calculator */
export const calculateDepreciation = (asset, asOfDateStr = null) => {
  const cost = Number(asset.purchase_value) || 0;
  const salvage = Number(asset.salvage_value) || 0;
  const lifeMonths = Number(asset.useful_life_months) || 60;
  const method = asset.depreciation_method || 'none';
  const annualRate = Number(asset.depreciation_rate) || 0;

  if (!asset.purchase_date || method === 'none' || cost <= 0) {
    return {
      cost,
      salvage_value: salvage,
      months_elapsed: 0,
      accumulated_depreciation: 0,
      annual_depreciation: 0,
      current_book_value: cost,
    };
  }

  const start = new Date(asset.purchase_date);
  const asOf = asOfDateStr ? new Date(asOfDateStr) : new Date();
  const diffMonths = Math.max(
    0,
    (asOf.getFullYear() - start.getFullYear()) * 12 + (asOf.getMonth() - start.getMonth()) + (asOf.getDate() >= start.getDate() ? 0 : -1)
  );
  const cappedMonths = Math.min(diffMonths, lifeMonths);

  let accumulated = 0;
  let annualDep = 0;
  const depreciableBase = Math.max(0, cost - salvage);

  if (method === 'straight_line') {
    const monthlyDep = lifeMonths > 0 ? depreciableBase / lifeMonths : 0;
    accumulated = Math.min(depreciableBase, monthlyDep * cappedMonths);
    annualDep = lifeMonths > 0 ? (depreciableBase / (lifeMonths / 12)) : 0;
  } else if (method === 'wdv') {
    const rate = annualRate > 0 ? annualRate / 100 : (lifeMonths > 0 ? Math.min(0.6, 2 / (lifeMonths / 12)) : 0.15);
    const yearsElapsed = cappedMonths / 12;
    const rawBook = cost * Math.pow(1 - rate, yearsElapsed);
    const book = Math.max(salvage, rawBook);
    accumulated = Math.max(0, cost - book);
    annualDep = book * rate;
  }

  const currentBookValue = Math.max(salvage, cost - accumulated);
  return {
    cost: Number(cost.toFixed(2)),
    salvage_value: Number(salvage.toFixed(2)),
    months_elapsed: diffMonths,
    accumulated_depreciation: Number(accumulated.toFixed(2)),
    annual_depreciation: Number(annualDep.toFixed(2)),
    current_book_value: Number(currentBookValue.toFixed(2)),
  };
};

export const resolveAllocationRecipientName = async (type, targetId, explicitName = null) => {
  if (explicitName && explicitName.trim()) return explicitName.trim();
  if (!targetId) return null;
  const id = Number(targetId);
  if (type === 'department') {
    const rows = await query('SELECT name FROM departments WHERE id = ?', [id]).catch(() => []);
    return rows[0]?.name || `Department #${id}`;
  }
  if (type === 'class') {
    const rows = await query('SELECT name FROM classes WHERE id = ?', [id]).catch(() => []);
    return rows[0]?.name || `Class #${id}`;
  }
  if (type === 'section') {
    const rows = await query('SELECT name FROM sections WHERE id = ?', [id]).catch(() => []);
    return rows[0]?.name || `Section #${id}`;
  }
  if (type === 'staff') {
    const rows = await query(
      `SELECT TRIM(CONCAT(first_name, ' ', COALESCE(last_name, ''))) AS full_name, emp_no FROM staff_profiles WHERE id = ?`,
      [id]
    ).catch(() => []);
    return rows[0] ? `${rows[0].full_name} (${rows[0].emp_no})` : `Staff #${id}`;
  }
  if (type === 'student') {
    const rows = await query(
      `SELECT student_name, admission_no FROM students WHERE id = ?`,
      [id]
    ).catch(() => []);
    return rows[0] ? `${rows[0].student_name} (${rows[0].admission_no})` : `Student #${id}`;
  }
  return null;
};
