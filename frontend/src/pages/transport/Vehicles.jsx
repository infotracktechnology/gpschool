import React, { useCallback } from 'react';
import { transportService } from '../../services/transportService';
import { StatusBadge } from '../inventory/_shared';
import { TransportResourcePage, asOptions, formatDateVal, rowsFrom } from './_shared';

export function Vehicles() {
  const loadExtras = useCallback(async (scope) => {
    const res = await transportService.getVehicleTypes(scope);
    return { vehicleTypes: rowsFrom(res, 'vehicle_types') };
  }, []);

  return (
    <TransportResourcePage
      title="Vehicles & Fleet Compliance"
      subtitle="Manage school buses/vans, seating capacity, 5-document expiry tracking (RC, Insurance, Fitness, Permit, PUC), and GPS status."
      resourceKey="vehicles"
      loadExtras={loadExtras}
      fields={[
        { name: 'registration_number', label: 'Registration number', required: true, placeholder: 'e.g. TN-30-AB-1234' },
        {
          name: 'vehicle_type_id',
          label: 'Vehicle type (Bus / Van)',
          required: true,
          options: (extras) => (extras.vehicleTypes || []).map((t) => ({ value: String(t.id), label: `${t.name} (${t.capacity} seats)` })),
        },
        { name: 'make', label: 'Make', placeholder: 'e.g. Tata / Ashok Leyland' },
        { name: 'model', label: 'Model', placeholder: 'e.g. Starbus Ultra' },
        { name: 'capacity', label: 'Seating capacity', type: 'number', min: 1, required: true },
        { name: 'fuel_type', label: 'Fuel type', options: asOptions(['diesel', 'petrol', 'cng', 'electric']) },
        { name: 'rc_expiry', label: 'RC Expiry Date', type: 'date' },
        { name: 'insurance_expiry', label: 'Insurance Expiry', type: 'date' },
        { name: 'fitness_expiry', label: 'Fitness Certificate (FC) Expiry', type: 'date' },
        { name: 'permit_expiry', label: 'Permit Expiry', type: 'date' },
        { name: 'puc_expiry', label: 'Pollution / PUC Expiry', type: 'date' },
        { name: 'status', label: 'Status', options: asOptions(['active', 'maintenance', 'inactive']) },
        { name: 'notes', label: 'Notes', multiline: true },
      ]}
      columns={[
        { key: 'registration_number', label: 'Reg. No', render: (r) => <span className="font-bold text-slate-900">{r.registration_number}</span> },
        { key: 'make_model', label: 'Make / Model' },
        { key: 'vehicle_type_name', label: 'Type' },
        {
          key: 'capacity',
          label: 'Occupancy',
          render: (r) => (
            <span className="text-xs font-semibold">
              {r.occupied_seats || 0}/{r.capacity || 0} <span className="text-slate-400">({r.vacant_seats ?? r.capacity ?? 0} free)</span>
            </span>
          ),
        },
        { key: 'rc_expiry', label: 'RC Exp', render: (r) => formatDateVal(r.rc_expiry) },
        { key: 'insurance_expiry', label: 'Ins Exp', render: (r) => formatDateVal(r.insurance_expiry) },
        { key: 'fitness_expiry', label: 'FC Exp', render: (r) => formatDateVal(r.fitness_expiry) },
        { key: 'puc_expiry', label: 'PUC Exp', render: (r) => formatDateVal(r.puc_expiry) },
        {
          key: 'latest_lat',
          label: 'Live GPS',
          render: (r) =>
            r.latest_lat && r.latest_lng
              ? <span className="text-xs font-mono text-emerald-700">{Number(r.latest_lat).toFixed(3)}, {Number(r.latest_lng).toFixed(3)} ({r.latest_speed || 0} km/h)</span>
              : <span className="text-xs text-slate-400">Offline</span>,
        },
        { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      load={transportService.getVehicles}
      create={transportService.createVehicle}
      update={transportService.updateVehicle}
      remove={transportService.deleteVehicle}
    />
  );
}
