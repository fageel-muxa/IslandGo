// Reads a bank transfer slip with Claude and checks it against what the app expects.
// Claude only reads the slip. The comparison (account name, amount, date) is done here in code.

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_transfer_slip', 'successful', 'to_account_name', 'to_account_number', 'amount', 'currency', 'date'],
  properties: {
    is_transfer_slip: { type: 'boolean', description: 'True only if the image is a bank transfer receipt or confirmation screen.' },
    successful: { type: 'boolean', description: 'True if the slip shows the transfer as completed or successful.' },
    to_account_name: { type: 'string', description: 'Name of the account the money was sent TO (beneficiary), exactly as printed. Empty if not shown.' },
    to_account_number: { type: 'string', description: 'Beneficiary account number as printed, digits only. Empty if not shown.' },
    amount: { type: 'number', description: 'Amount transferred, as a number. 0 if not shown.' },
    currency: { type: 'string', description: 'Currency code such as MVR or USD. Empty if not shown.' },
    date: { type: 'string', description: 'Date of the transfer as YYYY-MM-DD. Empty if not shown.' },
  },
};
const PROMPT = 'This is a bank transfer slip uploaded by a customer in the Maldives (banks such as BML or MIB). Read it and fill in the fields. Copy names and numbers exactly as printed; do not guess. The beneficiary is the account receiving the money, not the sender.';

// The Netlify function has about 10 seconds, so the call is cut off at 8.5 seconds and the slip goes to a person instead.
export function slipReader(apiKey, model = 'claude-opus-5-5') {
  let client; // the SDK is loaded on first use, so sites without a key never load it
  return async ({ mime, data }) => {
    if (!client) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); client = new Anthropic({ apiKey, timeout: 8500, maxRetries: 0 }); }
    const media = mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } : { type: 'image', source: { type: 'base64', media_type: mime, data } };
    const r = await client.beta.messages.create({
      model, max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [media, { type: 'text', text: PROMPT }] }],
    });
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') throw new Error('slip not read: ' + r.stop_reason);
    const text = r.content.find(b => b.type === 'text')?.text;
    return JSON.parse(text);
  };
}

const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(PVT|PRIVATE|LTD|LIMITED|CO|COMPANY)\b/g, ' ').replace(/\s+/g, ' ').trim();
const digits = s => String(s || '').replace(/\D/g, '');
// expect: { account_name, account_number, amount (laari), date (YYYY-MM-DD) }
export function compareSlip(read, expect) {
  const name = norm(read.to_account_name), want = norm(expect.account_name), num = digits(read.to_account_number), wantNum = digits(expect.account_number);
  const checks = {
    slip: !!read.is_transfer_slip && !!read.successful,
    name: !!name && !!want && (name === want || name.includes(want) || want.includes(name) || (num.length >= 6 && wantNum.endsWith(num.slice(-6)))),
    amount: (!read.currency || /MVR|RF|RUFIYAA/i.test(read.currency)) && Math.round(Number(read.amount) * 100) === expect.amount,
    date: read.date === expect.date,
  };
  return { ok: Object.values(checks).every(Boolean), checks, read: { name: read.to_account_name, number: read.to_account_number, amount: read.amount, currency: read.currency, date: read.date } };
}
// Runs the reader and never throws: a slip that can't be checked goes to a person instead.
export async function checkSlip(env, file, expect) {
  if (!env.readSlip) return { ok: false, skipped: true, reason: 'Automatic checking is not switched on.' };
  try { return compareSlip(await env.readSlip(file, expect), expect); }
  catch (e) { console.error('slip', e.message); return { ok: false, skipped: true, reason: 'The slip could not be read automatically.' }; }
}
