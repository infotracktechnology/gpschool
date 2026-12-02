import React, { useCallback } from 'react';
import { transportService } from '../../services/transportService';
import { StatusBadge } from '../inventory/_shared';
import { TransportResourcePage, asOptions, formatDateVal, rowsFrom } from './_shared';

export function TransportNotifications() {
  const loadExtras = useCallback(async (scope) => {
    const [rRes, vRes, sRes] = await Promise.all([
      transportService.getRoutes(scope),
      transportService.getVehicles(scope),
      transportService.getStudentsList(scope).catch(() => ({ students: [] })),
    ]);
    return {
      routes: rowsFrom(rRes, 'routes'),
      vehicles: rowsFrom(vRes, 'vehicles'),
      students: sRes?.students || sRes?.data || [],
    };
  }, []);

  return (
    <TransportResourcePage
      title="Transport Parent Notifications"
      subtitle="Send trip start, delay, boarding, or compliance alerts to all transport families, a route, vehicle, or individual student."
      resourceKey="notifications"
      loadExtras={loadExtras}
      fields={[
        { name: 'title', label: 'Notification title', required: true, placeholder: 'e.g. Route RT-01 Delayed by 15 mins' },
        { name: 'notification_type', label: 'Alert type', options: asOptions(['general', 'trip_started', 'delay', 'boarding', 'drop', 'fee', 'document_expiry']), required: true },
        { name: 'audience', label: 'Audience', options: asOptions(['all', 'route', 'vehicle', 'selected']), required: true },
        {
          name: 'audience_id',
          label: 'Target Route / Vehicle / Student',
          showWhen: (v) => v.audience && v.audience !== 'all',
          requiredWhen: (v) => v.audience && v.audience !== 'all',
          options: (extras, values) => {
            if (values.audience === 'route') return (extras.routes || []).map((r) => ({ value: String(r.id), label: `${r.name} (${r.route_code})` }));
            if (values.audience === 'vehicle') return (extras.vehicles || []).map((veh) => ({ value: String(veh.id), label: veh.registration_number }));
            return (extras.students || []).map((s) => ({ value: String(s.id), label: `${s.student_name} (${s.admission_no})` }));
          },
        },
        { name: 'message', label: 'Message body', multiline: true, required: true },
      ]}
      columns={[
        { key: 'sent_at', label: 'Sent On', render: (r) => formatDateVal(r.sent_at || r.created_at) },
        { key: 'title', label: 'Title', render: (r) => <span className="font-bold text-slate-900">{r.title}</span> },
        { key: 'audience', label: 'Audience', render: (r) => <span className="capitalize">{r.audience}</span> },
        { key: 'notification_type', label: 'Type', render: (r) => <span className="capitalize">{String(r.notification_type).replace('_', ' ')}</span> },
        { key: 'recipient_count', label: 'Recipients' },
        { key: 'delivery_status', label: 'Delivery', render: (r) => <StatusBadge status={r.delivery_status === 'sent' ? 'active' : 'sent'} label={r.delivery_status || 'logged'} /> },
        { key: 'message', label: 'Message' },
      ]}
      load={transportService.getNotifications}
      create={transportService.sendNotification}
      addLabel="Compose & Dispatch Transport Alert"
      emptyMessage="No transport notifications sent yet."
    />
  );
}
