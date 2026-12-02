import React from 'react';
import { transportService } from '../../services/transportService';
import { TransportResourcePage } from './_shared';

const fields = [
  { name: 'default_pickup_time', label: 'Default morning pickup time', type: 'time' },
  { name: 'default_drop_time', label: 'Default afternoon drop time', type: 'time' },
  { name: 'grace_period_minutes', label: 'Late grace period (minutes)', type: 'number', min: 0 },
  { name: 'one_way_fee_percentage', label: 'One-way fee % of stop slab', type: 'number', min: 1, max: 100, placeholder: '60' },
  { name: 'expiry_alert_days', label: 'Document expiry alert window (days)', type: 'number', min: 1, max: 180, placeholder: '30' },
  { name: 'contact_phone', label: 'Transport helpline phone' },
  { name: 'policy_notes', label: 'Transport policy / notes', multiline: true },
];

export function TransportSettings() {
  return (
    <TransportResourcePage
      title="Transport Settings"
      subtitle="Configure campus transport operations, one-way slab pricing %, expiry thresholds, and helpline."
      resourceKey="settings"
      fields={fields}
      columns={[
        { key: 'contact_phone', label: 'Helpline' },
        { key: 'default_pickup_time', label: 'Default Pickup' },
        { key: 'default_drop_time', label: 'Default Drop' },
        { key: 'grace_period_minutes', label: 'Grace (min)' },
        { key: 'one_way_fee_percentage', label: 'One-Way %' },
        { key: 'expiry_alert_days', label: 'Alert Window (d)' },
        { key: 'policy_notes', label: 'Policy' },
      ]}
      load={transportService.getSettings}
      create={transportService.saveSettings}
      update={(_id, data) => transportService.saveSettings(data)}
      addLabel="Save campus transport settings"
    />
  );
}
