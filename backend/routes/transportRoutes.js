import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import {
  ADMIN_ROLES,
  MANAGER_ROLES,
  WRITE_ROLES,
  TRIP_OPS_ROLES,
  READ_ROLES,
  STUDENT_ROLES,
  dashboard,
  listRecords,
  getRecord,
  createRecord,
  updateRecord,
  deleteRecord,
  collectFee,
  generateFeeFromAllocation,
  listCollections,
  listCollectionsForStudent,
  report,
  studentTransport,
  createNotification,
  checkExpiringDocumentsAlert,
  listNotifications,
  getTransportAudit,
  markStudentNotificationRead,
  getTransportSettings,
  saveTransportSettings,
  listRequests,
  createRequest,
  reviewRequest,
  getTripAttendance,
  markTripAttendance,
  recordGpsPing,
  getLiveGpsFleet,
} from '../controllers/transportController.js';

const router = Router();

// Extensible GPS/telemetry webhook endpoint: accepts authenticated driver/manager OR GPS hardware secret key
router.post('/gps/ping', async (req, res, next) => {
  const gpsSecret = process.env.GPS_WEBHOOK_SECRET;
  const headerKey = req.headers['x-gps-key'];
  if (gpsSecret && headerKey && headerKey === gpsSecret) {
    return recordGpsPing(req, res, next);
  }
  return verifyToken(req, res, (err) => {
    if (err) return next(err);
    return requireRoles(...TRIP_OPS_ROLES)(req, res, (err2) => {
      if (err2) return next(err2);
      return recordGpsPing(req, res, next);
    });
  });
});

router.use(verifyToken);

// Student & Parent read-only dossier + transport requests
router.get('/student/me', requireRoles(...READ_ROLES, ...STUDENT_ROLES), studentTransport);
router.get('/student/collections', requireRoles(...READ_ROLES, ...STUDENT_ROLES), listCollectionsForStudent);
router.patch('/student/notifications/:id/read', requireRoles(...READ_ROLES, ...STUDENT_ROLES), markStudentNotificationRead);
router.get('/requests', requireRoles(...READ_ROLES, ...STUDENT_ROLES), listRequests);
router.post('/requests', requireRoles(...MANAGER_ROLES, ...STUDENT_ROLES), createRequest);
router.post('/requests/:id/review', requireRoles(...MANAGER_ROLES), reviewRequest);

// Read access for ERP transport roles (Admin, Principal, Transport Manager, Driver, Attendant, Staff/Teacher)
router.use(requireRoles(...READ_ROLES));

router.get('/dashboard', dashboard);
router.get('/gps/live', getLiveGpsFleet);
router.get('/settings', getTransportSettings);
router.post('/settings', requireRoles(...MANAGER_ROLES), saveTransportSettings);
router.put('/settings', requireRoles(...MANAGER_ROLES), saveTransportSettings);

// Reports
router.get('/reports/fees', report('fees'));
router.get('/reports/allocations', report('allocations'));
router.get('/reports/roster', report('roster'));
router.get('/reports/occupancy', report('occupancy'));
router.get('/reports/maintenance', report('maintenance'));
router.get('/reports/trips', report('trips'));
router.get('/reports/expiries', report('expiries'));

// Collections & Fee generation
router.get('/collections', listCollections);
router.post('/collections', requireRoles(...MANAGER_ROLES), collectFee);
router.post('/fees/generate', requireRoles(...MANAGER_ROLES), generateFeeFromAllocation);

// Notifications & Expiry compliance scanner
router.get('/notifications', listNotifications);
router.post('/notifications', requireRoles(...MANAGER_ROLES), createNotification);
router.post('/notifications/check-expiries', requireRoles(...MANAGER_ROLES), checkExpiringDocumentsAlert);

// Audit trail
router.get('/audit-trail', requireRoles(...ADMIN_ROLES, 'transport_manager'), getTransportAudit);

// Daily Trip Attendance (Driver, Attendant, Transport Manager, Admin)
router.get('/trips/:id/attendance', getTripAttendance);
router.post('/trips/:id/attendance', requireRoles(...TRIP_OPS_ROLES), markTripAttendance);

// Trips can be started/updated by drivers/attendants too
router.get('/trips', listRecords('trips'));
router.get('/trips/:id', getRecord('trips'));
router.post('/trips', requireRoles(...TRIP_OPS_ROLES), createRecord('trips'));
router.put('/trips/:id', requireRoles(...TRIP_OPS_ROLES), updateRecord('trips'));
router.delete('/trips/:id', requireRoles(...MANAGER_ROLES), deleteRecord('trips'));

router.get('/trip-stops', listRecords('trip-stops'));
router.get('/trip-stops/:id', getRecord('trip-stops'));
router.post('/trip-stops', requireRoles(...TRIP_OPS_ROLES), createRecord('trip-stops'));
router.put('/trip-stops/:id', requireRoles(...TRIP_OPS_ROLES), updateRecord('trip-stops'));

// Master & Operational Resources (Transport Manager & Admin write)
const registerResource = (path, name, { deletable = true } = {}) => {
  router.get(`/${path}`, listRecords(name));
  router.get(`/${path}/:id`, getRecord(name));
  router.post(`/${path}`, requireRoles(...WRITE_ROLES), createRecord(name));
  router.put(`/${path}/:id`, requireRoles(...WRITE_ROLES), updateRecord(name));
  if (deletable) router.delete(`/${path}/:id`, requireRoles(...WRITE_ROLES), deleteRecord(name));
};

registerResource('settings', 'settings', { deletable: false });
registerResource('vehicle-types', 'vehicle-types');
registerResource('vehicles', 'vehicles');
registerResource('drivers', 'drivers');
registerResource('attendants', 'attendants');
registerResource('routes', 'routes');
registerResource('stops', 'stops');
registerResource('allocations', 'allocations');
registerResource('fees', 'fees', { deletable: false });
registerResource('documents', 'documents');
registerResource('maintenance', 'maintenance');

export default router;
