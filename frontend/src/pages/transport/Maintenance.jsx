import React, { useCallback } from 'react';
import { transportService } from '../../services/transportService';
import { StatusBadge } from '../inventory/_shared';
import { TransportResourcePage, asOptions, formatDateVal, rowsFrom } from './_shared';

export function Maintenance() {
  const loadExtras = useCallback(async (scope) => {
    const res = await transportService.getVehicles(scope);
    return { vehicles: rowsFrom(res, 'vehicles') };
  }, []);

  return (
    <TransportResourcePage
      title="Fuel & Maintenance Service Logs"
      subtitle="Track vehicle servicing, repairs, fuel refills, odometer readings, costs, and next due dates."
      resourceKey="maintenance"
      loadExtras={loadExtras}
      fields={[
        {
          name: 'vehicle_id',
          label: 'Vehicle',
          required: true,
          options: (extras) => (extras.vehicles || []).map((v) => ({ value: String(v.id), label: `${v.registration_number} (${v.make || 'Bus'})` })),
        },
        { name: 'log_category', label: 'Log category', options: asOptions(['maintenance', 'fuel']), required: true },
        { name: 'maintenance_type', label: 'Service / Fuel type', required: true, placeholder: 'e.g. Periodic Service, Brake Pad, Diesel Refill' },
        { name: 'service_date', label: 'Date', type: 'date', required: true },
        { name: 'odometer_reading', label: 'Odometer reading (km)', type: 'number', min: 0 },
        { name: 'fuel_liters', label: 'Fuel quantity (Liters)', type: 'number', min: 0, step: '0.01', showWhen: (v) => v.log_category === 'fuel' },
        { name: 'cost', label: 'Cost (₹)', type: 'number', min: 0, step: '0.01', required: true },
        { name: 'vendor', label: 'Vendor / Fuel station' },
        { name: 'next_service_date', label: 'Next service due date', type: 'date', showWhen: (v) => v.log_category !== 'fuel' },
        { name: 'status', label: 'Status', options: asOptions(['completed', 'scheduled', 'in_progress', 'cancelled']) },
        { name: 'description', label: 'Work / Fuel notes', multiline: true },
      ]}
      columns={[
        { key: 'vehicle_registration', label: 'Vehicle', render: (r) => <span className="font-bold text-slate-900">{r.vehicle_registration}</span> },
        { key: 'log_category', label: 'Category', render: (r) => <span className="uppercase text-xs font-bold">{r.log_category || 'maintenance'}</span> },
        { key: 'maintenance_type', label: 'Details' },
        { key: 'service_date', label: 'Date', render: (r) => formatDateVal(r.service_date) },
        { key: 'odometer_reading', label: 'Odometer', render: (r) => (r.odometer_reading ? `${r.odometer_reading} km` : '—') },
        { key: 'fuel_liters', label: 'Fuel (L)', render: (r) => (r.fuel_liters ? `${r.fuel_liters} L` : '—') },
        { key: 'cost', label: 'Cost', render: (r) => <span className="font-mono font-bold">₹{Number(r.cost || 0).toLocaleString('en-IN')}</span> },
        { key: 'next_service_date', label: 'Next Due', render: (r) => formatDateVal(r.next_service_date) },
        { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      load={transportService.getMaintenance}
      create={transportService.createMaintenance}
      update={transportService.updateMaintenance}
      remove={transportService.deleteMaintenance}
    />
  );
}
