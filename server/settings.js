// Defaults for everything the Super Admin can change from the dashboard.
export const DEFAULTS = {
  site: { name: 'Kandu', headline: 'Where are you going?', intro: 'Speedboats and ferries across the Maldives, with your seat reserved.', notice: '', support_phone: '+960 000 0000', support_email: 'support@example.com', about: 'Compare scheduled boats, pick your seats and travel with a ticket on your phone.' },
  payments: { online_enabled: true, transfer_enabled: true, bank_name: 'Bank of Maldives', account_name: 'DEMO ACCOUNT, do not pay', account_number: '0000 0000 0000 0', instructions: 'Transfer the exact total and write your booking reference in the remarks.' },
  fees: { per_passenger: 1000, percent: 0, commission_pct: 10 },
  booking: { hold_minutes: 10, pay_minutes: 10, transfer_minutes: 30, verify_hours: 6, cutoff_minutes: 15, max_pax: 9, horizon_days: 45, boat_approval: true },
  cancel: { full_hours: 24, part_hours: 6, part_pct: 50, delay_refund_min: 120 },
  templates: {
    ticket: { subject: 'Your ticket {{ref}}: {{route}}', body: 'Hello {{name}},\n\nYour booking {{ref}} is confirmed and paid ({{total}}).\n\n{{trips}}\n\nYour tickets are attached. You can also open them here:\n{{link}}\n\nPlease be at the jetty by the reporting time.' },
    transfer_received: { subject: 'We have your transfer details: {{ref}}', body: 'Hello {{name}},\n\nWe received your bank transfer details for booking {{ref}} ({{total}}). Your seats are held until {{deadline}} while we check the payment.\n\n{{link}}' },
    transfer_rejected: { subject: 'Your transfer could not be confirmed: {{ref}}', body: 'Hello {{name}},\n\nWe could not match your bank transfer for booking {{ref}}, so the seats have been released.\n\nReason: {{reason}}\n\nIf you did pay, reply with proof of payment.' },
    payment_review: { subject: 'Your payment is being reviewed: {{ref}}', body: 'Hello {{name}},\n\nThe seats for booking {{ref}} were released before we could confirm your payment. Our team is checking it and will either confirm your trip or refund you.' },
    delay: { subject: 'Delay: {{route}} on {{date}}', body: 'Hello {{name}},\n\nYour boat on booking {{ref}} is running late. New departure: {{departs}}.\n\nReason: {{reason}}\n\n{{link}}' },
    change: { subject: 'Your trip has changed: {{ref}}', body: 'Hello {{name}},\n\nThe operator changed your trip {{route}} on {{date}}.\n\nDeparture: {{departs}}\nBoarding point: {{boarding}}\nSeats: {{seats}}\n\nYour updated ticket is here:\n{{link}}' },
    trip_cancelled: { subject: 'Trip cancelled: {{route}} on {{date}}', body: 'Hello {{name}},\n\nThe operator cancelled your trip on booking {{ref}}.\n\nReason: {{reason}}\n\nRefund due: {{refund}}. We will contact you when it has been sent.' },
    booking_cancelled: { subject: 'Booking cancelled: {{ref}}', body: 'Hello {{name}},\n\nYour booking {{ref}} is cancelled. Refund due: {{refund}}.' },
    refund_paid: { subject: 'Refund sent: {{ref}}', body: 'Hello {{name}},\n\nWe have sent your refund of {{refund}} for booking {{ref}}.' },
    lookup_code: { subject: 'Your code is {{code}}', body: 'Use the code {{code}} to open booking {{ref}}. It works for 10 minutes. If you did not ask for it, ignore this email.' },
    reset_code: { subject: 'Reset your password', body: 'Use the code {{code}} to set a new password. It works for 10 minutes. If you did not ask for it, ignore this email.' },
    operator_status: { subject: 'Your operator account: {{status}}', body: 'Hello {{name}},\n\nYour operator account for {{business}} is now {{status}}.\n\n{{reason}}' },
  },
};
export async function loadSettings(db) {
  const rows = await db.find('settings'); const out = structuredClone(DEFAULTS);
  for (const r of rows) if (out[r.key]) out[r.key] = r.key === 'templates' ? { ...out.templates, ...r.value } : { ...out[r.key], ...r.value };
  return out;
}
export async function saveSetting(t, key, value) {
  if (await t.one('settings', { key })) await t.update('settings', { key }, { value }); else await t.insert('settings', { key, value });
}
