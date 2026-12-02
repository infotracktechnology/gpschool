import 'dotenv/config';
import { pool } from '../config/database.js';

async function columnExists(table, col) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [col]);
  return rows.length > 0;
}

async function addColIfMissing(table, col, defSql) {
  if (!(await columnExists(table, col))) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN ${col} ${defSql}`);
  }
}

async function run() {
  console.log('Starting Inventory, Procurement & Fixed Asset schema upgrade...');

  // 1. Extend users.role enum with inventory/procurement/audit roles
  await pool.query(`
    ALTER TABLE users MODIFY COLUMN role ENUM(
      'super_admin','admin','principal','teacher','staff','student','parent','coordinator',
      'transport_manager','driver','attendant',
      'hostel_warden','mess_manager','security_gatekeeper',
      'store_manager','procurement_officer','department_head','auditor'
    ) NOT NULL DEFAULT 'staff'
  `);

  // 2. Inventory Stores / Warehouses
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_stores (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      store_code VARCHAR(30) NOT NULL UNIQUE,
      name VARCHAR(150) NOT NULL,
      store_type ENUM('main','science_lab','it_store','uniform_book','sports','maintenance','other') NOT NULL DEFAULT 'main',
      location VARCHAR(255) NULL,
      incharge_staff_id INT NULL,
      description TEXT NULL,
      status ENUM('active','inactive') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_store_branch (branch_id),
      INDEX idx_store_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // Seed default Main Store per branch if missing
  const [branches] = await pool.query(`SELECT id, name FROM branches`);
  for (const br of branches) {
    const [existingStore] = await pool.query(
      `SELECT id FROM inventory_stores WHERE branch_id = ? AND store_type = 'main' LIMIT 1`,
      [br.id]
    );
    if (existingStore.length === 0) {
      await pool.query(
        `INSERT INTO inventory_stores (branch_id, store_code, name, store_type, location, status)
         VALUES (?, ?, ?, 'main', 'Main Campus Block', 'active')`,
        [br.id, `STR-${br.id}-MAIN`, `${br.name} Main Store`]
      );
    }
  }

  // 3. Upgrade inventory_items (CONSUMABLE vs FIXED_ASSET)
  await addColIfMissing('inventory_items', 'tracking_mode', `ENUM('CONSUMABLE','FIXED_ASSET') NOT NULL DEFAULT 'CONSUMABLE' AFTER supplier_id`);
  await addColIfMissing('inventory_items', 'default_store_id', `INT NULL AFTER tracking_mode`);
  await addColIfMissing('inventory_items', 'useful_life_months', `INT NULL AFTER shelf_life_days`);
  await addColIfMissing('inventory_items', 'depreciation_method', `ENUM('none','straight_line','wdv') NOT NULL DEFAULT 'none' AFTER useful_life_months`);
  await addColIfMissing('inventory_items', 'depreciation_rate', `DECIMAL(5,2) NULL AFTER depreciation_method`);
  await addColIfMissing('inventory_items', 'salvage_value', `DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER depreciation_rate`);
  await addColIfMissing('inventory_items', 'warranty_months', `INT NULL AFTER salvage_value`);
  await addColIfMissing('inventory_items', 'amc_applicable', `TINYINT(1) NOT NULL DEFAULT 0 AFTER warranty_months`);

  // 4. Upgrade inventory_suppliers (category mapping & tax_id)
  await addColIfMissing('inventory_suppliers', 'category_ids', `TEXT NULL AFTER notes`);
  await addColIfMissing('inventory_suppliers', 'tax_id', `VARCHAR(50) NULL AFTER gstin`);

  // 5. Store & Batch-level Stock Table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_store_stock (
      id INT AUTO_INCREMENT PRIMARY KEY,
      item_id INT NOT NULL,
      branch_id INT NOT NULL,
      store_id INT NOT NULL,
      batch_no VARCHAR(60) NOT NULL DEFAULT '',
      expiry_date DATE NULL,
      quantity DECIMAL(12,2) NOT NULL DEFAULT 0,
      reserved_qty DECIMAL(12,2) NOT NULL DEFAULT 0,
      available_qty DECIMAL(12,2) NOT NULL DEFAULT 0,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_store_item_batch (item_id, store_id, batch_no),
      INDEX idx_ss_branch (branch_id),
      INDEX idx_ss_store (store_id),
      INDEX idx_ss_expiry (expiry_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 6. Upgrade inventory_stock_movements (append-only ledger)
  await pool.query(`
    ALTER TABLE inventory_stock_movements MODIFY COLUMN movement_type ENUM(
      'opening','in','out','transfer_in','transfer_out','damaged','adjustment','write_off','return_in'
    ) NOT NULL
  `);
  await pool.query(`
    ALTER TABLE inventory_stock_movements MODIFY COLUMN reference_type ENUM(
      'po','grn','pr','allocation','transfer','manual','damaged','audit','opening','asset'
    ) NULL
  `);
  await addColIfMissing('inventory_stock_movements', 'store_id', `INT NULL AFTER branch_id`);
  await addColIfMissing('inventory_stock_movements', 'to_store_id', `INT NULL AFTER store_id`);
  await addColIfMissing('inventory_stock_movements', 'unit_cost', `DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER quantity`);

  // 7. Upgrade inventory_allocations (add staff/student/event & store_id)
  await pool.query(`
    ALTER TABLE inventory_allocations MODIFY COLUMN allocated_to_type ENUM(
      'department','class','section','staff','student','event'
    ) NOT NULL
  `);
  await addColIfMissing('inventory_allocations', 'allocation_no', `VARCHAR(50) NULL AFTER id`);
  await addColIfMissing('inventory_allocations', 'store_id', `INT NULL AFTER branch_id`);
  await addColIfMissing('inventory_allocations', 'recipient_name', `VARCHAR(150) NULL AFTER allocated_to_id`);
  await addColIfMissing('inventory_allocations', 'purpose', `VARCHAR(255) NULL AFTER recipient_name`);
  await addColIfMissing('inventory_allocations', 'batch_number', `VARCHAR(60) NULL AFTER unit_cost`);
  await addColIfMissing('inventory_allocations', 'expiry_date', `DATE NULL AFTER batch_number`);
  await addColIfMissing('inventory_allocations', 'expected_return_date', `DATE NULL AFTER allocated_date`);
  await addColIfMissing('inventory_allocations', 'return_notes', `TEXT NULL AFTER return_date`);

  // 8. Purchase Requisitions (PR)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_purchase_requisitions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      pr_number VARCHAR(50) NOT NULL UNIQUE,
      branch_id INT NOT NULL,
      store_id INT NULL,
      department_name VARCHAR(120) NULL,
      requested_by INT NULL,
      request_date DATE NOT NULL,
      required_by_date DATE NULL,
      priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
      status ENUM('draft','pending_approval','approved','rejected','converted_to_po','cancelled') NOT NULL DEFAULT 'pending_approval',
      justification TEXT NULL,
      approved_by INT NULL,
      approved_at DATETIME NULL,
      rejection_reason TEXT NULL,
      converted_po_id INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_pr_branch (branch_id),
      INDEX idx_pr_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_pr_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      pr_id INT NOT NULL,
      item_id INT NOT NULL,
      quantity DECIMAL(12,2) NOT NULL,
      estimated_unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      notes TEXT NULL,
      INDEX idx_pri_pr (pr_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 9. Upgrade inventory_purchase_orders
  await pool.query(`
    ALTER TABLE inventory_purchase_orders MODIFY COLUMN status ENUM(
      'draft','approved','sent','partial_received','received','closed','cancelled'
    ) NOT NULL DEFAULT 'draft'
  `);
  await addColIfMissing('inventory_purchase_orders', 'pr_id', `INT NULL AFTER po_number`);
  await addColIfMissing('inventory_purchase_orders', 'store_id', `INT NULL AFTER branch_id`);

  // 10. Upgrade inventory_goods_receipt & items
  await addColIfMissing('inventory_goods_receipt', 'store_id', `INT NULL AFTER branch_id`);
  await addColIfMissing('inventory_goods_receipt', 'received_by_name', `VARCHAR(120) NULL AFTER received_by`);
  await addColIfMissing('inventory_goods_receipt', 'invoice_number', `VARCHAR(80) NULL AFTER received_by_name`);
  await addColIfMissing('inventory_goods_receipt', 'invoice_date', `DATE NULL AFTER invoice_number`);
  await addColIfMissing('inventory_goods_receipt', 'delivery_challan_number', `VARCHAR(80) NULL AFTER invoice_date`);
  await addColIfMissing('inventory_goods_receipt', 'delivery_challan_date', `DATE NULL AFTER delivery_challan_number`);
  await addColIfMissing('inventory_goods_receipt', 'notes', `TEXT NULL AFTER remarks`);

  await addColIfMissing('inventory_goods_receipt_items', 'quantity_damaged', `DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER quantity_rejected`);
  await addColIfMissing('inventory_goods_receipt_items', 'unit_price', `DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER quantity_damaged`);
  await addColIfMissing('inventory_goods_receipt_items', 'tax_rate', `DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER unit_price`);
  await addColIfMissing('inventory_goods_receipt_items', 'serial_numbers', `TEXT NULL AFTER expiry_date`);
  await addColIfMissing('inventory_goods_receipt_items', 'inspection_notes', `TEXT NULL AFTER notes`);

  // 11. Fixed Asset Registry & Lifecycle Tables
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_assets (
      id INT AUTO_INCREMENT PRIMARY KEY,
      asset_tag VARCHAR(60) NOT NULL UNIQUE,
      barcode_value VARCHAR(120) NULL,
      item_id INT NOT NULL,
      branch_id INT NOT NULL,
      store_id INT NULL,
      grn_id INT NULL,
      serial_number VARCHAR(120) NULL,
      model_no VARCHAR(120) NULL,
      purchase_date DATE NULL,
      purchase_value DECIMAL(14,2) NOT NULL DEFAULT 0,
      salvage_value DECIMAL(12,2) NOT NULL DEFAULT 0,
      useful_life_months INT NOT NULL DEFAULT 60,
      depreciation_method ENUM('none','straight_line','wdv') NOT NULL DEFAULT 'straight_line',
      depreciation_rate DECIMAL(5,2) NOT NULL DEFAULT 15.00,
      warranty_expiry DATE NULL,
      amc_expiry DATE NULL,
      amc_vendor_id INT NULL,
      location_building VARCHAR(120) NULL,
      location_room VARCHAR(120) NULL,
      department_name VARCHAR(120) NULL,
      custodian_staff_id INT NULL,
      status ENUM('available','assigned','checked_out','maintenance','pending_disposal','disposed') NOT NULL DEFAULT 'available',
      condition_grade ENUM('new','good','fair','poor','damaged') NOT NULL DEFAULT 'new',
      notes TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ast_branch (branch_id),
      INDEX idx_ast_item (item_id),
      INDEX idx_ast_custodian (custodian_staff_id),
      INDEX idx_ast_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_asset_transfers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      asset_id INT NOT NULL,
      from_branch_id INT NULL,
      to_branch_id INT NULL,
      from_store_id INT NULL,
      to_store_id INT NULL,
      from_location VARCHAR(255) NULL,
      to_location VARCHAR(255) NULL,
      from_custodian_id INT NULL,
      to_custodian_id INT NULL,
      transfer_date DATE NOT NULL,
      reason VARCHAR(255) NULL,
      transferred_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_at_asset (asset_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_asset_checkouts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      asset_id INT NOT NULL,
      branch_id INT NOT NULL,
      borrower_type ENUM('staff','student','department') NOT NULL DEFAULT 'staff',
      borrower_id INT NULL,
      borrower_name VARCHAR(150) NOT NULL,
      checkout_date DATETIME NOT NULL,
      expected_return_date DATE NULL,
      actual_return_date DATETIME NULL,
      condition_out VARCHAR(100) NULL,
      condition_in VARCHAR(100) NULL,
      purpose VARCHAR(255) NULL,
      status ENUM('checked_out','returned','overdue') NOT NULL DEFAULT 'checked_out',
      checked_out_by INT NULL,
      checked_in_by INT NULL,
      notes TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_aco_asset (asset_id),
      INDEX idx_aco_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_asset_maintenance (
      id INT AUTO_INCREMENT PRIMARY KEY,
      asset_id INT NOT NULL,
      branch_id INT NOT NULL,
      maintenance_type ENUM('preventive','repair','amc_service','calibration') NOT NULL DEFAULT 'repair',
      vendor_id INT NULL,
      vendor_name VARCHAR(150) NULL,
      service_date DATE NOT NULL,
      next_due_date DATE NULL,
      cost DECIMAL(12,2) NOT NULL DEFAULT 0,
      invoice_no VARCHAR(80) NULL,
      description TEXT NULL,
      status ENUM('scheduled','in_progress','completed') NOT NULL DEFAULT 'completed',
      created_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_am_asset (asset_id),
      INDEX idx_am_date (service_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_asset_disposals (
      id INT AUTO_INCREMENT PRIMARY KEY,
      disposal_number VARCHAR(50) NOT NULL UNIQUE,
      asset_id INT NOT NULL,
      branch_id INT NOT NULL,
      disposal_type ENUM('scrap','sale','write_off','donation') NOT NULL DEFAULT 'scrap',
      disposal_date DATE NOT NULL,
      book_value DECIMAL(14,2) NOT NULL DEFAULT 0,
      salvage_realized DECIMAL(14,2) NOT NULL DEFAULT 0,
      reason TEXT NULL,
      requested_by INT NULL,
      status ENUM('pending_approval','approved','rejected','completed') NOT NULL DEFAULT 'pending_approval',
      approved_by INT NULL,
      approved_at DATETIME NULL,
      remarks TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ad_asset (asset_id),
      INDEX idx_ad_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 12. Physical Stock Verification & Audit
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_stock_audits (
      id INT AUTO_INCREMENT PRIMARY KEY,
      audit_number VARCHAR(50) NOT NULL UNIQUE,
      branch_id INT NOT NULL,
      store_id INT NULL,
      audit_type ENUM('consumable','fixed_asset','combined') NOT NULL DEFAULT 'combined',
      audit_date DATE NOT NULL,
      conducted_by INT NULL,
      status ENUM('in_progress','submitted','approved','rejected') NOT NULL DEFAULT 'in_progress',
      notes TEXT NULL,
      total_variance_value DECIMAL(14,2) NOT NULL DEFAULT 0,
      approved_by INT NULL,
      approved_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_sa_branch (branch_id),
      INDEX idx_sa_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_stock_audit_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      audit_id INT NOT NULL,
      item_id INT NULL,
      asset_id INT NULL,
      system_qty DECIMAL(12,2) NOT NULL DEFAULT 0,
      physical_qty DECIMAL(12,2) NULL,
      variance_qty DECIMAL(12,2) NOT NULL DEFAULT 0,
      variance_type ENUM('match','excess','missing','damaged') NOT NULL DEFAULT 'match',
      unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
      variance_value DECIMAL(14,2) NOT NULL DEFAULT 0,
      remarks TEXT NULL,
      INDEX idx_sai_audit (audit_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  console.log('Inventory schema upgrade complete.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
