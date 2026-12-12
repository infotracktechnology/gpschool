import { api } from '../api/client';

const buildQuery = (params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
};

export const financeService = {
  // Banks
  getBanks: (params) => api.get(`/finance/banks${buildQuery(params)}`),
  createBank: (data) => api.post('/finance/banks', data),
  updateBank: (id, data) => api.put(`/finance/banks/${id}`, data),
  deleteBank: (id) => api.delete(`/finance/banks/${id}`),

  // Segments
  getSegments: (params) => api.get(`/finance/segments${buildQuery(params)}`),
  createSegment: (data) => api.post('/finance/segments', data),
  updateSegment: (id, data) => api.put(`/finance/segments/${id}`, data),
  deleteSegment: (id) => api.delete(`/finance/segments/${id}`),

  // Concessions
  getConcessions: (params) => api.get(`/finance/concessions${buildQuery(params)}`),
  createConcession: (data) => api.post('/finance/concessions', data),
  updateConcession: (id, data) => api.put(`/finance/concessions/${id}`, data),
  deleteConcession: (id) => api.delete(`/finance/concessions/${id}`),
  // Bill Types
  getBillTypes: (params) => api.get('/finance/bill-types', { params }),
  createBillType: (data) => api.post('/finance/bill-types', data),
  updateBillType: (id, data) => api.put(`/finance/bill-types/${id}`, data),
  deleteBillType: (id) => api.delete(`/finance/bill-types/${id}`),

  // For dropdowns (already exist if you have them)
  getBranches: () => api.get('/branches'),
};
