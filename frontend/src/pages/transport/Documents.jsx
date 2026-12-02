import React, { useCallback, useState } from 'react';
import { BellRing } from 'lucide-react';
import { transportService } from '../../services/transportService';
import { StatusBadge, btnSecondary } from '../inventory/_shared';
import { TransportResourcePage, asOptions, formatDateVal, rowsFrom } from './_shared';
import { useAuth } from '../../context/AuthContext';

export function Documents() {
  const { selectedBranch, selectedAcademicYear } = useAuth();
  const [scanMsg, setScanMsg] = useState('');

  const loadExtras = useCallback(async (scope) => {
    const [vRes, dRes] = await Promise.all([
      transportService.getVehicles(scope),
      transportService.getDrivers(scope),
    ]);
    return {
      vehicles: rowsFrom(vRes, 'vehicles'),
      drivers: rowsFrom(dRes, 'drivers'),
    };
  }, []);

  const handleScanExpiries = async () => {
    try {
      const res = await transportService.checkExpiriesAlert({
        branch_id: selectedBranch?.id !== 'all' ? selectedBranch?.id : undefined,
        academic_year_id: selectedAcademicYear?.id,
        days: 30,
      });
      setScanMsg(`Scanned compliance expiries (30d window): ${res.expiring_count} document(s) expiring or expired.`);
    } catch (err) {
      setScanMsg(err?.data?.message || err?.message || 'Expiry scan failed.');
    }
  };

  return (
    <div className="space-y-3">
      <div className="max-w-7xl mx-auto px-5 md:px-6 pt-4 flex items-center justify-between gap-3 flex-wrap">
        {scanMsg ? <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl">{scanMsg}</p> : <div />}
        <button type="button" onClick={handleScanExpiries} className={btnSecondary}>
          <BellRing className="w-4 h-4 text-amber-600" />
          Scan & Trigger 30-Day Expiry Alert
        </button>
      </div>
      <TransportResourcePage
        title="Documents & Compliance Registry"
        subtitle="Track RC, Insurance, Fitness Certificate, Route Permit, PUC & Driver Licenses with expiry tracking."
        resourceKey="documents"
        loadExtras={loadExtras}
        fields={[
          {
            name: 'vehicle_id',
            label: 'Vehicle (Optional if Driver doc)',
            options: (extras) => (extras.vehicles || []).map((v) => ({ value: String(v.id), label: `${v.registration_number} (${v.make || 'Bus'})` })),
          },
          {
            name: 'driver_id',
            label: 'Driver (Optional if Vehicle doc)',
            options: (extras) => (extras.drivers || []).map((d) => ({ value: String(d.id), label: `${d.name} (${d.license_number || 'No Lic'})` })),
          },
          { name: 'document_type', label: 'Document type', options: asOptions(['rc', 'insurance', 'fitness', 'permit', 'pollution_puc', 'driving_license', 'other']), required: true },
          { name: 'document_number', label: 'Document / Policy number', required: true },
          { name: 'issue_date', label: 'Issue date', type: 'date' },
          { name: 'expiry_date', label: 'Expiry date', type: 'date', required: true },
          { name: 'file_url', label: 'Document link / URL' },
          { name: 'notes', label: 'Notes', multiline: true },
        ]}
        columns={[
          { key: 'vehicle_registration', label: 'Asset', render: (r) => r.vehicle_registration || r.driver_name || '—' },
          { key: 'document_type', label: 'Document', render: (r) => <span className="uppercase font-semibold text-xs">{String(r.document_type).replace('_', ' ')}</span> },
          { key: 'document_number', label: 'Number' },
          { key: 'issue_date', label: 'Issued', render: (r) => formatDateVal(r.issue_date || r.issued_on) },
          { key: 'expiry_date', label: 'Expires', render: (r) => formatDateVal(r.expiry_date || r.expires_on) },
          {
            key: 'status',
            label: 'Compliance',
            render: (r) => (
              <StatusBadge
                status={r.status === 'expired' ? 'cancelled' : r.status === 'expiring_soon' ? 'pending' : 'active'}
                label={String(r.status || 'valid').replace('_', ' ')}
              />
            ),
          },
        ]}
        load={transportService.getDocuments}
        create={transportService.createDocument}
        update={transportService.updateDocument}
        remove={transportService.deleteDocument}
      />
    </div>
  );
}
