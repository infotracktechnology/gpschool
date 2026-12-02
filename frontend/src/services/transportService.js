import { api } from '../api/client';

const query = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  });
  const value = search.toString();
  return value ? `?${value}` : '';
};

const resource = (name) => ({
  list: (params) => api.get(`/transport/${name}${query(params)}`),
  get: (id) => api.get(`/transport/${name}/${id}`),
  create: (data) => api.post(`/transport/${name}`, data),
  update: (id, data) => api.put(`/transport/${name}/${id}`, data),
  remove: (id) => api.delete(`/transport/${name}/${id}`),
});

export const transportService = {
  getDashboard: (params) => api.get(`/transport/dashboard${query(params)}`),
  getSettings: (params) => api.get(`/transport/settings${query(params)}`),
  saveSettings: (data) => api.put('/transport/settings', data),
  getStudentTransport: () => api.get('/transport/student/me'),
  getStudentsList: (params) => api.get(`/students${query(params)}`),

  getReports: async (params) => {
    const suffix = query(params);
    const [roster, occupancy, expiries, maintenance, fees, trips] = await Promise.all([
      api.get(`/transport/reports/roster${suffix}`),
      api.get(`/transport/reports/occupancy${suffix}`),
      api.get(`/transport/reports/expiries${suffix}`),
      api.get(`/transport/reports/maintenance${suffix}`),
      api.get(`/transport/reports/fees${suffix}`),
      api.get(`/transport/reports/trips${suffix}`),
    ]);
    return {
      route_roster: roster.rows || [],
      vehicle_occupancy: occupancy.rows || [],
      expiring_documents: expiries.rows || [],
      maintenance_summary: maintenance.rows || [],
      fee_summary: fees.rows || [],
      trip_summary: trips.rows || [],
    };
  },

  getNotifications: (params) => api.get(`/transport/notifications${query(params)}`),
  sendNotification: (data) => api.post('/transport/notifications', data),
  checkExpiriesAlert: (data) => api.post('/transport/notifications/check-expiries', data),

  getVehicleTypes: (params) => resource('vehicle-types').list(params),
  createVehicleType: (data) => resource('vehicle-types').create(data),
  updateVehicleType: (id, data) => resource('vehicle-types').update(id, data),
  deleteVehicleType: (id) => resource('vehicle-types').remove(id),

  getVehicles: (params) => resource('vehicles').list(params),
  createVehicle: (data) => resource('vehicles').create(data),
  updateVehicle: (id, data) => resource('vehicles').update(id, data),
  deleteVehicle: (id) => resource('vehicles').remove(id),

  getDrivers: (params) => resource('drivers').list(params),
  getAttendants: (params) => resource('attendants').list(params),
  getPersonnel: async (params) => {
    const [drivers, attendants] = await Promise.all([
      api.get(`/transport/drivers${query(params)}`),
      api.get(`/transport/attendants${query(params)}`),
    ]);
    return [
      ...(drivers.drivers || []).map((row) => ({ ...row, full_name: row.name, role: 'driver' })),
      ...(attendants.attendants || []).map((row) => ({ ...row, full_name: row.name, role: 'attendant' })),
    ];
  },
  createPersonnel: (data) => {
    const payload = {
      name: data.full_name || data.name,
      phone: data.phone,
      badge_number: data.badge_number,
      assigned_vehicle_id: data.assigned_vehicle_id || null,
      address: data.address,
      emergency_contact: data.emergency_contact,
      status: data.status || 'active',
    };
    return data.role === 'attendant'
      ? api.post('/transport/attendants', payload)
      : api.post('/transport/drivers', {
          ...payload,
          license_number: data.license_number,
          license_expiry: data.license_expiry,
        });
  },
  updatePersonnel: (id, data) => {
    const payload = {
      name: data.full_name || data.name,
      phone: data.phone,
      badge_number: data.badge_number,
      assigned_vehicle_id: data.assigned_vehicle_id || null,
      address: data.address,
      emergency_contact: data.emergency_contact,
      status: data.status || 'active',
    };
    return data.role === 'attendant'
      ? api.put(`/transport/attendants/${id}`, payload)
      : api.put(`/transport/drivers/${id}`, {
          ...payload,
          license_number: data.license_number,
          license_expiry: data.license_expiry,
        });
  },
  deletePersonnel: (id, role) =>
    role === 'attendant' ? api.delete(`/transport/attendants/${id}`) : api.delete(`/transport/drivers/${id}`),

  getRoutes: (params) => resource('routes').list(params),
  createRoute: (data) => resource('routes').create(data),
  updateRoute: (id, data) => resource('routes').update(id, data),
  deleteRoute: (id) => resource('routes').remove(id),

  getStops: (params) => resource('stops').list(params),
  createStop: (data) => resource('stops').create(data),
  updateStop: (id, data) => resource('stops').update(id, data),
  deleteStop: (id) => resource('stops').remove(id),

  getAllocations: (params) => resource('allocations').list(params),
  createAllocation: (data) => resource('allocations').create(data),
  updateAllocation: (id, data) => resource('allocations').update(id, data),
  deleteAllocation: (id) => resource('allocations').remove(id),

  getRequests: (params) => api.get(`/transport/requests${query(params)}`),
  createRequest: (data) => api.post('/transport/requests', data),
  reviewRequest: (id, data) => api.post(`/transport/requests/${id}/review`, data),

  getFeeRecords: (params) => resource('fees').list(params),
  generateFee: (data) => api.post('/transport/fees/generate', data),
  getFees: (params) => api.get(`/transport/collections${query(params)}`),
  createFee: (data) => resource('fees').create(data),
  collectFee: (data) => api.post('/transport/collections', data),

  getTrips: (params) => resource('trips').list(params),
  createTrip: (data) => resource('trips').create(data),
  updateTrip: (id, data) => resource('trips').update(id, data),
  deleteTrip: (id) => resource('trips').remove(id),
  getTripAttendance: (tripId) => api.get(`/transport/trips/${tripId}/attendance`),
  markTripAttendance: (tripId, data) => api.post(`/transport/trips/${tripId}/attendance`, data),

  pingGps: (data) => api.post('/transport/gps/ping', data),
  getLiveGps: (params) => api.get(`/transport/gps/live${query(params)}`),

  getDocuments: (params) => resource('documents').list(params),
  createDocument: (data) => resource('documents').create(data),
  updateDocument: (id, data) => resource('documents').update(id, data),
  deleteDocument: (id) => resource('documents').remove(id),

  getMaintenance: (params) => resource('maintenance').list(params),
  createMaintenance: (data) => resource('maintenance').create(data),
  updateMaintenance: (id, data) => resource('maintenance').update(id, data),
  deleteMaintenance: (id) => resource('maintenance').remove(id),
};
