// Defaults for everything the Super Admin can change from the dashboard.
export const DEFAULTS = {
  site: { name: 'IslandGo', headline: 'Where are you going?', intro: 'Book speedboats and ferries across the Maldives. Compare trips, choose your seat and travel with a ticket on your phone.', notice: '', support_phone: '+960 000 0000', support_email: 'support@example.com', whatsapp: '', about: 'IslandGo brings scheduled speedboats and ferries across the Maldives together in one place. Compare trips, pick your seats and travel with a QR ticket on your phone.', help: 'Most answers are in the questions below. If you still need help, call or email us with your booking reference and we will get back to you.', terms_page: 'These terms apply to every booking made on IslandGo. The boat operator runs the trip and IslandGo sells the seat on their behalf. Be at the boarding point by the reporting time on your ticket and carry a valid ID. Operators may delay or cancel a trip for weather or safety. If that happens we tell you by email and on your booking page.', privacy_page: 'We collect the names, phone number and email address needed to issue tickets and contact you about your trip. Operators see the passenger list for their own trips only. We do not sell your details. Card details are handled by the bank and never stored by IslandGo. Ask us at any time to see or delete your details.', advertise: 'Reach travellers across the Maldives at the moment they plan a trip. Banner spaces are available on the home page and in search results, on desktop and mobile. Contact us for rates and dates.', facebook: '', instagram: '', tiktok: '', x: '', youtube: '' },
  ads: { show_placeholders: true },
  payments: { online_enabled: true, transfer_enabled: true, bank_name: 'Bank of Maldives', account_name: 'DEMO ACCOUNT, do not pay', account_number: '0000 0000 0000 0', instructions: 'Transfer the exact total to the operator account below on the same day, and write your booking reference in the remarks.' },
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
    charter_request: { subject: 'Charter request {{ref}}: {{boat}}', body: 'New charter request {{ref}} for {{boat}}.\n\n{{route}} on {{date}}, {{pax}} passengers.\nCustomer: {{name}}, {{phone}}\n\nSend a price from your dashboard:\n{{link}}' },
    charter_quote: { subject: 'Your charter price: {{ref}}', body: 'Hello {{name}},\n\nThe operator has priced your charter {{ref}} at {{price}}.\n{{note}}\n\nTo confirm, transfer the money to the operator and upload the slip here:\n{{link}}' },
    operator_status: { subject: 'Your operator account: {{status}}', body: 'Hello {{name}},\n\nYour operator account for {{business}} is now {{status}}.\n\n{{reason}}' },
  },
};
export async function loadSettings(db) {
  const rows = await db.find('settings'); const out = structuredClone(DEFAULTS);
  for (const r of rows) if (out[r.key]) out[r.key] = r.key === 'templates' ? { ...out.templates, ...r.value } : { ...out[r.key], ...r.value };
  if (out.site.name === 'Kandu') out.site.name = 'IslandGo'; // the old placeholder name, if it was ever saved
  return out;
}
export async function saveSetting(t, key, value) {
  if (await t.one('settings', { key })) await t.update('settings', { key }, { value }); else await t.insert('settings', { key, value });
}
