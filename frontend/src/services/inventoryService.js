import { api } from '../api/client';

const qs = (params = {}) => {
  const clean = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') clean[k] = v;
  });
  const s = new URLSearchParams(clean).toString();
  return s ? `?${s}` : '';
};

export const inventoryService = {
  // Dashboard & Lookups
  getDashboard: (branch_id) => api.get(`/inventory/dashboard${qs({ branch_id })}`),
  getLookups: (branch_id) => api.get(`/inventory/lookups${qs({ branch_id })}`),
  getAuditTrail: (params = {}) => api.get(`/inventory/audit-trail${qs(params)}`),

  // MIS Reports
  getStockReport: (params = {}) => api.get(`/inventory/reports/stock${qs(params)}`),
  getMovementReport: (params = {}) => api.get(`/inventory/reports/movement${qs(params)}`),
  getSupplierReport: () => api.get('/inventory/reports/supplier'),
  getAllocationReport: () => api.get('/inventory/reports/allocation'),
  getDamageReport: (params = {}) => api.get(`/inventory/reports/damage${qs(params)}`),
  getLowStockReport: (params = {}) => api.get(`/inventory/reports/low-stock${qs(params)}`),
  getExpiringBatchesReport: (params = {}) => api.get(`/inventory/reports/expiring-batches${qs(params)}`),
  getPoGrnPendingReport: (params = {}) => api.get(`/inventory/reports/po-grn-pending${qs(params)}`),
  getFixedAssetsReport: (params = {}) => api.get(`/inventory/reports/fixed-assets${qs(params)}`),
  getDepreciationReport: (params = {}) => api.get(`/inventory/reports/depreciation${qs(params)}`),
  getMaintenanceSpendReport: (params = {}) => api.get(`/inventory/reports/maintenance-spend${qs(params)}`),
  // Unified alias used by InventoryReports.jsx
  getReport: (type, params = {}) => api.get(`/inventory/reports/${type}${qs(params)}`),

  // Stores / Warehouses
  getStores: (params = {}) => api.get(`/inventory/stores${qs(params)}`),
  getStore: (id) => api.get(`/inventory/stores/${id}`),
  createStore: (data) => api.post('/inventory/stores', data),
  updateStore: (id, data) => api.put(`/inventory/stores/${id}`, data),
  deleteStore: (id) => api.delete(`/inventory/stores/${id}`),
  getStoreStock: (params = {}) => api.get(`/inventory/store-stock${qs(params)}`),

  // Categories
  getCategories: () => api.get('/inventory/categories'),
  createCategory: (data) => api.post('/inventory/categories', data),
  updateCategory: (id, data) => api.put(`/inventory/categories/${id}`, data),
  deleteCategory: (id) => api.delete(`/inventory/categories/${id}`),

  // Units
  getUnits: () => api.get('/inventory/units'),
  createUnit: (data) => api.post('/inventory/units', data),
  updateUnit: (id, data) => api.put(`/inventory/units/${id}`, data),
  deleteUnit: (id) => api.delete(`/inventory/units/${id}`),

  // Suppliers
  getSuppliers: (params = {}) => api.get(`/inventory/suppliers${qs(params)}`),
  getSupplier: (id) => api.get(`/inventory/suppliers/${id}`),
  createSupplier: (data) => api.post('/inventory/suppliers', data),
  updateSupplier: (id, data) => api.put(`/inventory/suppliers/${id}`, data),
  deleteSupplier: (id) => api.delete(`/inventory/suppliers/${id}`),

  // Items
  getItems: (params = {}) => api.get(`/inventory/items${qs(params)}`),
  getItem: (id) => api.get(`/inventory/items/${id}`),
  createItem: (data) => api.post('/inventory/items', data),
  updateItem: (id, data) => api.put(`/inventory/items/${id}`, data),
  deleteItem: (id) => api.delete(`/inventory/items/${id}`),

  // Stock & Ledger Movements
  getStock: (params = {}) => api.get(`/inventory/stock${qs(params)}`),
  getStockSummary: () => api.get('/inventory/stock/summary'),
  getMovements: (params = {}) => api.get(`/inventory/movements${qs(params)}`),
  getStockMovements: (params = {}) => api.get(`/inventory/movements${qs(params)}`),
  stockOpening: (data) => api.post('/inventory/movements/opening', data),
  stockIn: (data) => api.post('/inventory/movements/in', data),
  stockOut: (data) => api.post('/inventory/movements/out', data),
  stockReturn: (data) => api.post('/inventory/movements/return', data),
  stockWriteOff: (data) => api.post('/inventory/movements/write-off', data),
  adjustStock: (data) => api.post('/inventory/movements/adjust', data),
  stockAdjust: (data) => api.post('/inventory/movements/adjust', data),
  transferStock: (data) => api.post('/inventory/movements/transfer', data),
  createStockTransfer: (data) => api.post('/inventory/movements/transfer', data),

  // Purchase Requisitions (PR)
  getPRs: (params = {}) => api.get(`/inventory/purchase-requisitions${qs(params)}`),
  getPR: (id) => api.get(`/inventory/purchase-requisitions/${id}`),
  createPR: (data) => api.post('/inventory/purchase-requisitions', data),
  submitPR: (id) => api.post(`/inventory/purchase-requisitions/${id}/submit`),
  approvePR: (id) => api.post(`/inventory/purchase-requisitions/${id}/approve`),
  rejectPR: (id, reason) => api.post(`/inventory/purchase-requisitions/${id}/reject`, { reason }),
  convertPRToPO: (id, data) => api.post(`/inventory/purchase-requisitions/${id}/convert-to-po`, data),

  // Purchase Orders
  getPOs: (params = {}) => api.get(`/inventory/purchase-orders${qs(params)}`),
  getPO: (id) => api.get(`/inventory/purchase-orders/${id}`),
  createPO: (data) => api.post('/inventory/purchase-orders', data),
  updatePO: (id, data) => api.put(`/inventory/purchase-orders/${id}`, data),
  updatePOStatus: (id, status) => api.patch(`/inventory/purchase-orders/${id}/status`, { status }),
  approvePO: (id) => api.post(`/inventory/purchase-orders/${id}/approve`),
  sendPO: (id) => api.post(`/inventory/purchase-orders/${id}/send`),
  closePO: (id) => api.post(`/inventory/purchase-orders/${id}/close`),
  cancelPO: (id) => api.post(`/inventory/purchase-orders/${id}/cancel`),
  deletePO: (id) => api.delete(`/inventory/purchase-orders/${id}`),

  // Goods Receipt
  getGRNs: (params = {}) => api.get(`/inventory/goods-receipt${qs(params)}`),
  getGRN: (id) => api.get(`/inventory/goods-receipt/${id}`),
  createGRN: (data) => api.post('/inventory/goods-receipt', data),
  inspectGRN: (id, data) => api.post(`/inventory/goods-receipt/${id}/inspect`, data),
  confirmGRN: (id) => api.post(`/inventory/goods-receipt/${id}/inspect`, { status: 'accepted' }),
  cancelGRN: (id) => api.post(`/inventory/goods-receipt/${id}/inspect`, { status: 'rejected' }),

  // Allocations
  getAllocations: (params = {}) => api.get(`/inventory/allocations${qs(params)}`),
  getAllocation: (id) => api.get(`/inventory/allocations/${id}`),
  createAllocation: (data) => api.post('/inventory/allocations', data),
  returnAllocation: (id, return_notes) => api.post(`/inventory/allocations/${id}/return`, { return_notes }),
  updateAllocationStatus: (id, status) => api.patch(`/inventory/allocations/${id}/status`, { status }),
  deleteAllocation: (id) => api.delete(`/inventory/allocations/${id}`),

  // Damaged
  getDamaged: (params = {}) => api.get(`/inventory/damaged${qs(params)}`),
  getDamagedItems: (params = {}) => api.get(`/inventory/damaged${qs(params)}`),
  getDamagedItem: (id) => api.get(`/inventory/damaged/${id}`),
  reportDamage: (data) => api.post('/inventory/damaged', data),
  inspectDamage: (id, data) => api.post(`/inventory/damaged/${id}/inspect`, data),

  // Fixed Assets & Lifecycle
  getAssets: (params = {}) => api.get(`/inventory/assets${qs(params)}`),
  getAsset: (id) => api.get(`/inventory/assets/${id}`),
  createAsset: (data) => api.post('/inventory/assets', data),
  updateAsset: (id, data) => api.put(`/inventory/assets/${id}`, data),
  transferAsset: (id, data) => api.post(`/inventory/assets/${id}/transfer`, data),
  checkoutAsset: (id, data) => api.post(`/inventory/assets/${id}/checkout`, data),
  checkinAsset: (id, data) => api.post(`/inventory/assets/${id}/checkin`, data),
  getAssetCheckouts: (params = {}) => api.get(`/inventory/assets/checkouts${qs(params)}`),
  logAssetMaintenance: (id, data) => api.post(`/inventory/assets/${id}/maintenance`, data),
  getAssetMaintenance: (params = {}) => api.get(`/inventory/assets/maintenance${qs(params)}`),
  requestAssetDisposal: (id, data) => api.post(`/inventory/assets/${id}/dispose`, data),
  approveAssetDisposal: (disposalId, data) => api.post(`/inventory/assets/disposals/${disposalId}/decide`, data),
  getAssetDisposals: (params = {}) => api.get(`/inventory/assets/disposals${qs(params)}`),

  // Physical Stock Verification & Audit
  getStockAudits: (params = {}) => api.get(`/inventory/stock-audits${qs(params)}`),
  getStockAudit: (id) => api.get(`/inventory/stock-audits/${id}`),
  createStockAudit: (data) => api.post('/inventory/stock-audits', data),
  updateStockAuditCounts: (id, data) => api.put(`/inventory/stock-audits/${id}/counts`, data),
  decideStockAudit: (id, decision) => api.post(`/inventory/stock-audits/${id}/decide`, { decision }),
};
