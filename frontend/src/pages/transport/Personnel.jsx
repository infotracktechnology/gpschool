import React, { useCallback } from 'react';
import { transportService } from '../../services/transportService';
import { StatusBadge } from '../inventory/_shared';
import { TransportResourcePage, asOptions, formatDateVal, rowsFrom } from './_shared';

export function Personnel() {
  const loadExtras = useCallback(async (scope) => {
    const res = await transportService.getVehicles(scope);
    return { vehicles: rowsFrom(res, 'vehicles') };
  }, []);

  return (
    <TransportResourcePage
      title="Drivers & Bus Attendants"
      subtitle="Maintain driver and bus helper/attendant contacts, badge IDs, licenses, expiry dates, and assigned vehicles."
      resourceKey="personnel"
      loadExtras={loadExtras}
      fields={[
        { name: 'full_name', label: 'Full name', required: true },
        { name: 'role', label: 'Role', options: asOptions(['driver', 'attendant']), required: true },
        { name: 'phone', label: 'Phone number', required: true },
        { name: 'badge_number', label: 'Badge / Staff ID', placeholder: 'e.g. DRV-014' },
        {
          name: 'assigned_vehicle_id',
          label: 'Assigned Vehicle',
          options: (extras) => (extras.vehicles || []).map((v) => ({ value: String(v.id), label: `${v.registration_number} (${v.make || 'Bus'})` })),
        },
        {
          name: 'license_number',
          label: 'Driving licence number',
          showWhen: (v) => !v.role || v.role === 'driver',
          requiredWhen: (v) => v.role === 'driver',
        },
        {
          name: 'license_expiry',
          label: 'Licence expiry date',
          type: 'date',
          showWhen: (v) => !v.role || v.role === 'driver',
        },
        { name: 'emergency_contact', label: 'Emergency contact' },
        { name: 'status', label: 'Status', options: asOptions(['active', 'inactive']) },
      ]}
      columns={[
        { key: 'full_name', label: 'Name', render: (r) => <span className="font-semibold text-slate-900">{r.full_name}</span> },
        { key: 'role', label: 'Role', render: (r) => <span className="capitalize font-semibold">{r.role}</span> },
        { key: 'badge_number', label: 'Badge ID' },
        { key: 'phone', label: 'Phone' },
        { key: 'vehicle_registration', label: 'Assigned Vehicle' },
        { key: 'license_number', label: 'Licence No' },
        { key: 'license_expiry', label: 'Licence Expiry', render: (r) => formatDateVal(r.license_expiry) },
        { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      load={transportService.getPersonnel}
      create={transportService.createPersonnel}
      update={(id, data, row) => transportService.updatePersonnel(id, { ...data, role: data.role || row?.role })}
      remove={(id, row) => transportService.deletePersonnel(id, row?.role)}
    />
  );
}
