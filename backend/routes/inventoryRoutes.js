import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import {
  // Lookups & Stores
  getInventoryLookups,
  getStores, getStoreById, createStore, updateStore, deleteStore, getStoreStock,
  // Categories
  getCategories, getCategoryById, createCategory, updateCategory, deleteCategory,
  // Units
  getUnits, getUnitById, createUnit, updateUnit, deleteUnit,
  // Suppliers
  getSuppliers, getSupplierById, createSupplier, updateSupplier, deleteSupplier, getSupplierStockHistory,
  // Items
  getItems, getItemById, createItem, updateItem, deleteItem, getItemStockHistory,
  // Branch stock
  getBranchStock, getBranchStockSummary,
  // Purchase Requisitions
  getPRs, getPRById, createPR, submitPR, approvePR, rejectPR, convertPRToPO,
  // Purchase Orders
  getPOs, getPOById, createPO, updatePO, updatePOStatus, approvePO, closePO, deletePO, sendPO, cancelPO,
  // Goods Receipt
  getGRNs, getGRNById, createGRN, inspectGRN,
  // Stock Movements
  getMovements, getMovementById, createOpeningStock, createStockIn, createStockOut, createAdjustment, createBranchTransfer, createStockReturn, createWriteOff,
  // Allocations
  getAllocations, getAllocationById, createAllocation, returnAllocation, updateAllocationStatus, deleteAllocation,
  // Damaged Items
  getDamaged, getDamagedById, reportDamage, inspectDamage,
  // Fixed Assets & Lifecycle
  getAssets, getAssetById, createAsset, updateAsset, transferAsset, checkoutAsset, checkinAsset, getAssetCheckouts,
  logAssetMaintenance, getAssetMaintenanceLogs, requestAssetDisposal, approveAssetDisposal, getAssetDisposals,
  // Physical Stock Verification & Audit
  getStockAudits, getStockAuditById, createStockAudit, updateStockAuditCounts, approveStockAudit,
  // Dashboard & Reports
  getInventoryDashboard, getStockReport, getMovementReport, getSupplierReport, getAllocationReport, getDamageReport,
  getLowStockReorderReport, getExpiringBatchesReport, getPoGrnPendingReport, getFixedAssetsReport, getDepreciationReport, getMaintenanceSpendReport,
  // Audit Trail
  getAuditTrail,
} from '../controllers/inventoryController.js';

const router = Router();

// Read access across Admin/Principal, Store Manager, Procurement Officer, Dept Heads/Custodians, Staff, and Read-Only Auditor
const INVENTORY_READ_ROLES = [
  'super_admin', 'admin', 'principal',
  'store_manager', 'procurement_officer', 'department_head', 'auditor',
  'coordinator', 'teacher', 'staff',
];

// Approval authority (PR approve/reject, PO approve, Asset Disposal approve, Stock Audit adjustment commit)
const ADMIN_APPROVE_ROLES = ['super_admin', 'admin', 'principal'];

// Operational store & procurement write roles
const STORE_PROCUREMENT_ROLES = ['super_admin', 'admin', 'principal', 'store_manager', 'procurement_officer'];

// PR submission allowed for Dept Heads / Coordinators / Teachers / Staff / Store & Procurement
const PR_REQUEST_ROLES = [
  'super_admin', 'admin', 'principal',
  'store_manager', 'procurement_officer', 'department_head', 'coordinator', 'teacher', 'staff',
];

// Stock Audit session & count entry (Auditor can conduct counts, but cannot approve stock adjustments)
const AUDIT_CONDUCT_ROLES = ['super_admin', 'admin', 'principal', 'store_manager', 'auditor'];

router.use(verifyToken, requireRoles(...INVENTORY_READ_ROLES));

// ============ Lookups & Stores ============
router.get('/lookups', getInventoryLookups);
router.get('/stores', getStores);
router.get('/stores/:id', getStoreById);
router.post('/stores', requireRoles(...STORE_PROCUREMENT_ROLES), createStore);
router.put('/stores/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateStore);
router.delete('/stores/:id', requireRoles(...ADMIN_APPROVE_ROLES), deleteStore);
router.get('/store-stock', getStoreStock);

// ============ Categories ============
router.get('/categories', getCategories);
router.get('/categories/:id', getCategoryById);
router.post('/categories', requireRoles(...STORE_PROCUREMENT_ROLES), createCategory);
router.put('/categories/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateCategory);
router.delete('/categories/:id', requireRoles(...ADMIN_APPROVE_ROLES), deleteCategory);

// ============ Units ============
router.get('/units', getUnits);
router.get('/units/:id', getUnitById);
router.post('/units', requireRoles(...STORE_PROCUREMENT_ROLES), createUnit);
router.put('/units/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateUnit);
router.delete('/units/:id', requireRoles(...ADMIN_APPROVE_ROLES), deleteUnit);

// ============ Suppliers ============
router.get('/suppliers', getSuppliers);
router.get('/suppliers/:id', getSupplierById);
router.get('/suppliers/:id/stock-history', getSupplierStockHistory);
router.post('/suppliers', requireRoles(...STORE_PROCUREMENT_ROLES), createSupplier);
router.put('/suppliers/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateSupplier);
router.delete('/suppliers/:id', requireRoles(...ADMIN_APPROVE_ROLES), deleteSupplier);

// ============ Items ============
router.get('/items', getItems);
router.get('/items/:id', getItemById);
router.get('/items/:id/stock-history', getItemStockHistory);
router.post('/items', requireRoles(...STORE_PROCUREMENT_ROLES), createItem);
router.put('/items/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateItem);
router.delete('/items/:id', requireRoles(...ADMIN_APPROVE_ROLES), deleteItem);

// ============ Branch Stock ============
router.get('/stock', getBranchStock);
router.get('/stock/summary', getBranchStockSummary);

// ============ Purchase Requisitions (PR) ============
router.get('/purchase-requisitions', getPRs);
router.get('/purchase-requisitions/:id', getPRById);
router.post('/purchase-requisitions', requireRoles(...PR_REQUEST_ROLES), createPR);
router.post('/purchase-requisitions/:id/submit', requireRoles(...PR_REQUEST_ROLES), submitPR);
router.post('/purchase-requisitions/:id/approve', requireRoles(...ADMIN_APPROVE_ROLES), approvePR);
router.post('/purchase-requisitions/:id/reject', requireRoles(...ADMIN_APPROVE_ROLES), rejectPR);
router.post('/purchase-requisitions/:id/convert-to-po', requireRoles(...STORE_PROCUREMENT_ROLES), convertPRToPO);

// ============ Purchase Orders ============
router.get('/purchase-orders', getPOs);
router.get('/purchase-orders/:id', getPOById);
router.post('/purchase-orders', requireRoles(...STORE_PROCUREMENT_ROLES), createPO);
router.put('/purchase-orders/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updatePO);
router.patch('/purchase-orders/:id/status', requireRoles(...STORE_PROCUREMENT_ROLES), updatePOStatus);
router.post('/purchase-orders/:id/approve', requireRoles(...ADMIN_APPROVE_ROLES), approvePO);
router.post('/purchase-orders/:id/send', requireRoles(...STORE_PROCUREMENT_ROLES), sendPO);
router.post('/purchase-orders/:id/close', requireRoles(...STORE_PROCUREMENT_ROLES), closePO);
router.post('/purchase-orders/:id/cancel', requireRoles(...STORE_PROCUREMENT_ROLES), cancelPO);
router.delete('/purchase-orders/:id', requireRoles(...ADMIN_APPROVE_ROLES), deletePO);

// ============ Goods Receipt ============
router.get('/goods-receipt', getGRNs);
router.get('/goods-receipt/:id', getGRNById);
router.post('/goods-receipt', requireRoles(...STORE_PROCUREMENT_ROLES), createGRN);
router.post('/goods-receipt/:id/inspect', requireRoles(...STORE_PROCUREMENT_ROLES), inspectGRN);

// ============ Stock Movements ============
router.get('/movements', getMovements);
router.get('/movements/:id', getMovementById);
router.post('/movements/opening', requireRoles(...STORE_PROCUREMENT_ROLES), createOpeningStock);
router.post('/movements/in', requireRoles(...STORE_PROCUREMENT_ROLES), createStockIn);
router.post('/movements/out', requireRoles(...STORE_PROCUREMENT_ROLES), createStockOut);
router.post('/movements/return', requireRoles(...STORE_PROCUREMENT_ROLES), createStockReturn);
router.post('/movements/write-off', requireRoles(...ADMIN_APPROVE_ROLES, 'store_manager'), createWriteOff);
router.post('/movements/adjust', requireRoles(...ADMIN_APPROVE_ROLES), createAdjustment);
router.post('/movements/transfer', requireRoles(...STORE_PROCUREMENT_ROLES), createBranchTransfer);

// ============ Allocations ============
router.get('/allocations', getAllocations);
router.get('/allocations/:id', getAllocationById);
router.post('/allocations', requireRoles(...STORE_PROCUREMENT_ROLES), createAllocation);
router.post('/allocations/:id/return', requireRoles(...STORE_PROCUREMENT_ROLES), returnAllocation);
router.patch('/allocations/:id/status', requireRoles(...STORE_PROCUREMENT_ROLES), updateAllocationStatus);
router.delete('/allocations/:id', requireRoles(...STORE_PROCUREMENT_ROLES), deleteAllocation);

// ============ Damaged Items ============
router.get('/damaged', getDamaged);
router.get('/damaged/:id', getDamagedById);
router.post('/damaged', requireRoles(...STORE_PROCUREMENT_ROLES), reportDamage);
router.post('/damaged/:id/inspect', requireRoles(...ADMIN_APPROVE_ROLES, 'store_manager'), inspectDamage);

// ============ Fixed Assets & Lifecycle ============
router.get('/assets', getAssets);
router.get('/assets/checkouts', getAssetCheckouts);
router.get('/assets/maintenance', getAssetMaintenanceLogs);
router.get('/assets/disposals', getAssetDisposals);
router.get('/assets/:id', getAssetById);
router.post('/assets', requireRoles(...STORE_PROCUREMENT_ROLES), createAsset);
router.put('/assets/:id', requireRoles(...STORE_PROCUREMENT_ROLES), updateAsset);
router.post('/assets/:id/transfer', requireRoles(...STORE_PROCUREMENT_ROLES, 'department_head'), transferAsset);
router.post('/assets/:id/checkout', requireRoles(...STORE_PROCUREMENT_ROLES, 'department_head'), checkoutAsset);
router.post('/assets/:id/checkin', requireRoles(...STORE_PROCUREMENT_ROLES, 'department_head'), checkinAsset);
router.post('/assets/:id/maintenance', requireRoles(...STORE_PROCUREMENT_ROLES, 'department_head'), logAssetMaintenance);
router.post('/assets/:id/dispose', requireRoles(...STORE_PROCUREMENT_ROLES), requestAssetDisposal);
router.post('/assets/disposals/:disposalId/decide', requireRoles(...ADMIN_APPROVE_ROLES), approveAssetDisposal);

// ============ Physical Stock Verification & Audit ============
router.get('/stock-audits', getStockAudits);
router.get('/stock-audits/:id', getStockAuditById);
router.post('/stock-audits', requireRoles(...AUDIT_CONDUCT_ROLES), createStockAudit);
router.put('/stock-audits/:id/counts', requireRoles(...AUDIT_CONDUCT_ROLES), updateStockAuditCounts);
router.post('/stock-audits/:id/decide', requireRoles(...ADMIN_APPROVE_ROLES), approveStockAudit);

// ============ Dashboard & Reports ============
router.get('/dashboard', getInventoryDashboard);
router.get('/reports/stock', getStockReport);
router.get('/reports/movement', getMovementReport);
router.get('/reports/supplier', getSupplierReport);
router.get('/reports/allocation', getAllocationReport);
router.get('/reports/damage', getDamageReport);
router.get('/reports/low-stock', getLowStockReorderReport);
router.get('/reports/expiring-batches', getExpiringBatchesReport);
router.get('/reports/po-grn-pending', getPoGrnPendingReport);
router.get('/reports/fixed-assets', getFixedAssetsReport);
router.get('/reports/depreciation', getDepreciationReport);
router.get('/reports/maintenance-spend', getMaintenanceSpendReport);

// ============ Audit Trail ============
router.get('/audit-trail', getAuditTrail);

export default router;
