// Announcement ticker, advertisement slots, footer, FAQ and the information pages.
import { h, raw, $, S, api, toBlob, local, LOGO, icon } from './ui.js';
export const V = {}, A = {}; let go; export const init = g => go = g;

// ---- announcements ----
const KIND = { news: 'News', schedule: 'Schedule', delay: 'Delay', offer: 'Offer', advisory: 'Advisory', route: 'New route' };
const tkItem = (a, dup) => { const inner = h`<b>${KIND[a.kind] || 'News'}</b><span>${a.message}</span>`, extra = dup ? raw('aria-hidden="true" tabindex="-1"') : '';
  if (a.link?.startsWith('#/')) return h`<button class="tk k-${a.kind}" data-go="${a.link.slice(2)}" ${extra}>${inner}</button>`;
  if (a.link) return h`<a class="tk k-${a.kind}" href="${a.link}" target="_blank" rel="noopener" ${extra}>${inner}</a>`;
  return h`<span class="tk k-${a.kind}" ${extra}>${inner}</span>`; };
export const ticker = () => { const l = S.promo?.announcements || []; if (!l.length) return '';
  const dur = Math.max(22, Math.round(l.reduce((n, a) => n + a.message.length + 14, 0) * 0.22));
  return h`<div class="ticker ${S.tickPaused ? 'paused' : ''}" role="region" aria-label="Announcements"><div class="wrap"><span class="ticker-label">${icon('megaphone')}<span>Updates</span></span><div class="ticker-view"><div class="ticker-track" style="--dur:${dur}s"><div class="row" style="flex-wrap:nowrap;gap:0">${l.map(a => tkItem(a))}</div><div class="row dup" style="flex-wrap:nowrap;gap:0" aria-hidden="true">${l.map(a => tkItem(a, true))}</div></div></div><button class="icon-btn tick-btn" data-a="tickPause" aria-label="${S.tickPaused ? 'Play announcements' : 'Pause announcements'}" aria-pressed="${String(!!S.tickPaused)}">${icon(S.tickPaused ? 'play' : 'pause')}</button></div></div>`; };
A.tickPause = () => { S.tickPaused = !S.tickPaused; const t = $('.ticker'), b = $('.tick-btn'); t?.classList.toggle('paused', S.tickPaused); if (b) { b.innerHTML = icon(S.tickPaused ? 'play' : 'pause').html; b.setAttribute('aria-pressed', String(S.tickPaused)); b.setAttribute('aria-label', S.tickPaused ? 'Play announcements' : 'Pause announcements'); } };
export const offers = () => (S.promo?.announcements || []).filter(a => a.kind === 'offer');
export async function loadPromo() { try { S.promo = await api('GET', '/promo'); } catch { S.promo ||= { announcements: [], ads: [] }; } }

// ---- advertisements ----
// Sizes match the standard ad units. Every slot is one line in a page: slot('billboard', 'mobile_lg').
// To add Google AdSense later, render its <ins> tag in place of the placeholder in one(), and allow its script in the
// Content-Security-Policy in netlify.toml. Nothing else needs to change.
export const SIZES = { billboard: [970, 250, 'Billboard'], leaderboard_lg: [970, 90, 'Large leaderboard'], leaderboard: [728, 90, 'Leaderboard'], medium_rect: [300, 250, 'Medium rectangle'], large_rect: [336, 280, 'Large rectangle'], half_page: [300, 600, 'Half page'], mobile_banner: [320, 50, 'Mobile banner'], mobile_lg: [320, 100, 'Large mobile banner'] };
const pickAd = p => { const l = (S.promo?.ads || []).filter(a => a.placement === p && a.has_image); return l[Math.floor(Math.random() * l.length)]; };
const one = (p, cls) => { if (!p) return ''; const [w, ht, name] = SIZES[p], a = pickAd(p), box = raw(`style="max-width:${w}px;aspect-ratio:${w}/${ht}"`);
  if (a) { const img = local ? h`<img data-adimg="${a.id}" alt="${a.title}" width="${w}" height="${ht}" loading="lazy">` : h`<img src="/api/ad/${a.id}/image" alt="${a.title}" width="${w}" height="${ht}" loading="lazy">`;
    return a.url?.startsWith('#/') ? h`<a class="ad ${cls}" href="${a.url}" data-ad="${a.id}" data-adclick="${a.id}" ${box}>${img}<span class="ad-tag">Ad</span></a>`
      : a.url ? h`<a class="ad ${cls}" href="${a.url}" target="_blank" rel="noopener sponsored" data-ad="${a.id}" data-adclick="${a.id}" ${box}>${img}<span class="ad-tag">Ad</span></a>` : h`<div class="ad ${cls}" data-ad="${a.id}" ${box}>${img}<span class="ad-tag">Ad</span></div>`; }
  if (!S.cfg.ads?.show_placeholders) return '';
  return h`<div class="ad ad-ph ${cls} ${ht <= 60 ? 'tiny' : ''}" ${box}><b>Advertisement</b><span>${name}, ${w} × ${ht}</span><button class="link" data-go="advertise">Advertise with us</button></div>`; };
export const slot = (desk, mob, extra = '') => { const d = one(desk, mob ? 'ad-d' : ''), m = one(mob, 'ad-m'); return d || m ? h`<div class="ad-slot ${extra}">${d}${m}</div>` : ''; };
// Counts an impression for every ad actually shown (the desktop or the mobile one), once per page view.
export function trackAds() {
  const ids = [...document.querySelectorAll('[data-ad]')].filter(e => e.offsetParent !== null).map(e => e.dataset.ad);
  if (ids.length) api('POST', '/ads/seen', { ids }).catch(() => {});
  for (const i of document.querySelectorAll('[data-adimg]')) api('GET', `/ad/${i.dataset.adimg}/image`).then(r => { i.src = URL.createObjectURL(toBlob(r.file)); }).catch(() => i.closest('.ad')?.remove());
}
document.addEventListener('click', e => { const a = e.target.closest('[data-adclick]'); if (!a) return; api('POST', `/ads/${a.dataset.adclick}/click`).catch(() => {}); if (a.getAttribute('href')?.startsWith('#/')) { e.preventDefault(); go(a.getAttribute('href').slice(2)); } });

// ---- questions ----
export const faqs = () => { const c = S.cfg, p = c.payments, ways = [p.online_enabled && 'online with a card through the bank\'s secure page', p.transfer_enabled && 'by bank transfer, uploading the receipt'].filter(Boolean);
  return [
    ['How do I book a ferry or speedboat?', `Choose where you are leaving from, where you are going, the date and the number of passengers, then search. Pick a trip, choose your seats on the boat plan, enter each passenger's name and pay. Your ticket with a QR code is ready as soon as the payment is confirmed.`],
    ['Do I need an account to book?', 'No. You can book as a guest. Create an account if you want all your bookings in one place.'],
    ['How long are my seats held?', `Your seats are held for ${c.booking.hold_minutes} minutes while you check out. If the time runs out the seats are released and nothing is charged.`],
    ['How can I pay?', ways.length ? `You can pay ${ways.join(', or ')}. All fares are in MVR.` : 'Payment methods are shown at checkout. All fares are in MVR.'],
    ['Can I cancel my booking?', c.terms],
    ['What happens if my boat is delayed or cancelled?', 'The operator updates the trip and we email you straight away. Your booking page always shows the latest departure time. If the operator cancels, you are refunded in line with the cancellation terms.'],
    ['How do I find my booking again?', 'Use Find booking with your booking reference and the email or mobile number you booked with. We email you a code so only you can open it.'],
    ['I run boats. How do I sell seats on IslandGo?', 'Register your business as a boat operator. Once we approve it you can add your boats, routes, fares and schedules, and sell seats straight away.'],
  ]; };
export const faqList = (n = 99) => h`<div class="faq">${faqs().slice(0, n).map(([q, a], i) => h`<details ${i ? '' : raw('open')}><summary>${q}${icon('down')}</summary><div>${a}</div></details>`)}</div>`;

// ---- footer ----
const SOC = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube']];
export const footer = () => { const s = S.cfg.site, p = S.cfg.payments, year = (S.cfg.today || new Date().toISOString()).slice(0, 4), soc = SOC.filter(([k]) => /^https?:\/\//.test(s[k] || ''));
  const col = (title, items) => h`<div class="fcol"><h3>${title}</h3>${items.map(([g, l, ic]) => h`<button data-go="${g}">${icon(ic)}${l}</button>`)}</div>`;
  return h`<footer><div class="wrap"><div class="fgrid">
    <div class="fabout"><button class="brand" data-go="home">${LOGO}<span>${brandName()}</span></button><p>${s.about}</p>${soc.length > 0 && h`<div class="social">${soc.map(([k, l]) => h`<a href="${s[k]}" target="_blank" rel="noopener" aria-label="${s.name} on ${l}">${icon(k)}</a>`)}</div>`}</div>
    ${col('Company', [['about', 'About ' + s.name, 'info'], ['contact', 'Contact us', 'phone'], ['help', 'Help centre', 'help'], ['faq', 'Questions', 'chat']])}
    ${col('Policies', [['terms', 'Terms and conditions', 'doc'], ['privacy', 'Privacy policy', 'lock'], ['refunds', 'Cancellation and refunds', 'refund']])}
    ${col('Partners', [['partner', 'Boat operator registration', 'ship'], ['advertise', 'Advertise with us', 'megaphone'], ['find', 'Find booking', 'ticket']])}
    <div class="fcol fpay"><h3>We accept</h3><div class="paychips">${p.online_enabled && h`<span>${icon('card')}Visa</span><span>${icon('card')}Mastercard</span>`}${p.transfer_enabled && h`<span>${icon('building')}Bank transfer</span>`}<span>MVR</span></div><p class="small mute" style="margin-top:10px">All times are Maldives time.</p></div>
  </div><div class="fbottom"><span>© ${year} ${s.name}. All rights reserved.</span>${S.user && h`<button class="link" data-a="logout">Sign out</button>`}</div></div></footer>`; };
// "IslandGo" shows as Island + Go in the brand colours; any other name shows as typed.
export const brandName = () => { const n = S.cfg.site.name, m = /^(.*?)(Go)$/.exec(n); return m ? h`${m[1]}<em>${m[2]}</em>` : n; };

// ---- information pages ----
const paras = t => String(t || '').split(/\n\s*\n|\n/).filter(Boolean).map(x => h`<p>${x}</p>`);
const page = (ic, title, lead, body) => h`<div class="bar"><div class="wrap row" style="gap:14px;flex-wrap:nowrap"><span class="tint">${icon(ic)}</span><div><h1>${title}</h1>${lead && h`<p>${lead}</p>`}</div></div></div><div class="wrap page stack narrow">${body}</div>`;
const contactCards = () => { const s = S.cfg.site, wa = s.whatsapp.replace(/\D/g, '');
  return h`<div class="tiles">${s.support_phone && h`<a class="tile" href="tel:${s.support_phone.replace(/\s/g, '')}" style="text-decoration:none;color:inherit"><span class="tint">${icon('phone')}</span><div><h3>Call us</h3><p>${s.support_phone}</p></div></a>`}${s.support_email && h`<a class="tile" href="mailto:${s.support_email}" style="text-decoration:none;color:inherit"><span class="tint blue">${icon('mail')}</span><div><h3>Email</h3><p style="overflow-wrap:anywhere">${s.support_email}</p></div></a>`}${wa && h`<a class="tile" href="https://wa.me/${wa}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span class="tint amber">${icon('chat')}</span><div><h3>WhatsApp</h3><p>${s.whatsapp}</p></div></a>`}</div>`; };
V.about = async () => page('info', 'About ' + S.cfg.site.name, 'Ferries and speedboats across the Maldives, in one place.', h`<div class="card stack">${paras(S.cfg.site.about)}</div><div class="why">${why()}</div><h2>Contact</h2>${contactCards()}`);
V.contact = async () => page('phone', 'Contact us', 'Have your booking reference ready if you are asking about a trip.', h`${contactCards()}<div class="note small">For changes to a trip, such as a delay or a cancelled boat, your booking page always has the latest information. <button class="link" data-go="find" style="min-height:0;padding:0">Find your booking</button></div>`);
V.help = async () => page('help', 'Help centre', 'Answers about booking, payment, tickets and refunds.', h`<div class="card stack">${paras(S.cfg.site.help)}</div><div class="tiles"><button class="tile" data-go="find"><span class="tint">${icon('ticket')}</span><div><h3>Find a booking</h3><p>Open your tickets or cancel.</p></div></button><button class="tile" data-go="refunds"><span class="tint amber">${icon('refund')}</span><div><h3>Cancellations</h3><p>What you get back and when.</p></div></button><button class="tile" data-go="contact"><span class="tint blue">${icon('phone')}</span><div><h3>Contact us</h3><p>Phone, email and WhatsApp.</p></div></button></div><h2>Questions</h2>${faqList()}`);
V.faq = async () => page('chat', 'Frequently asked questions', 'Everything travellers ask us most.', faqList());
V.terms = async () => page('doc', 'Terms and conditions', '', h`<div class="card stack">${paras(S.cfg.site.terms_page)}<h3>Cancellation</h3><p>${S.cfg.terms}</p></div>`);
V.privacy = async () => page('lock', 'Privacy policy', '', h`<div class="card stack">${paras(S.cfg.site.privacy_page)}</div>`);
V.refunds = async () => page('refund', 'Cancellation and refund policy', '', h`<div class="card stack"><h3>Cancelling your booking</h3><p>${S.cfg.terms}</p><h3>How to cancel</h3><p>Open your booking with Find booking and choose Cancel booking. You see the amount you will get back before you confirm.</p><h3>If the operator cancels</h3><p>If the operator cancels a trip you are told by email and on your booking page, and the refund is added for our team to send.</p><h3>How refunds are paid</h3><p>Refunds go back the way you paid. Bank transfers can take a few working days to arrive.</p></div><button class="btn pri" data-go="find">${icon('ticket')}Find my booking</button>`);
V.advertise = async () => page('megaphone', 'Advertise with us', 'Reach travellers while they plan their trip.', h`<div class="card stack">${paras(S.cfg.site.advertise)}</div><h2>Ad sizes</h2><div class="scroll"><table><thead><tr><th>Format</th><th class="n">Size</th><th>Where it shows</th></tr></thead><tbody>${[['billboard', 'Home page'], ['leaderboard_lg', 'Below the booking search'], ['leaderboard', 'Between home page sections'], ['medium_rect', 'Home page'], ['large_rect', 'Home page'], ['half_page', 'Search results, desktop'], ['mobile_banner', 'Search results, mobile'], ['mobile_lg', 'Home page, mobile']].map(([k, w]) => h`<tr><td>${SIZES[k][2]}</td><td class="n nowrap">${SIZES[k][0]} × ${SIZES[k][1]}</td><td>${w}</td></tr>`)}</tbody></table></div>${S.cfg.site.support_email && h`<a class="btn go" href="mailto:${S.cfg.site.support_email}?subject=Advertising%20on%20${encodeURIComponent(S.cfg.site.name)}">${icon('mail')}Ask about advertising</a>`}`);
export const why = () => [['shield', '', 'Seats you can count on', 'Your seat is reserved the moment you pay. No seat is ever sold twice.'], ['ticket', 'amber', 'Ticket on your phone', 'Every passenger gets a QR ticket by email and on this site.'], ['bolt', 'blue', 'Live trip updates', 'Delays and changes reach you by email and on your booking page.'], ['card', 'indigo', 'Pay your way', 'Pay securely online or by bank transfer, always in MVR.']].map(([ic, c, t, p]) => h`<div class="tile"><span class="tint ${c}">${icon(ic)}</span><div><h3>${t}</h3><p>${p}</p></div></div>`);
