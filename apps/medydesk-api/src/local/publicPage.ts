/**
 * Public booking page rendered by the API at /book/:token.
 *
 * One self-contained page (no external scripts, fonts or trackers) with the
 * workspace's services, hours and FAQ. The booking form posts to the
 * workspace-scoped endpoint, which saves the booking and creates/links a
 * Desk lead so the owner sees it in Front Desk and Leads.
 */
import { DAY_KEYS, DAY_LABELS, formatDayHours, publicConfig, type LocalConfig } from "./booking.js";
import { whatsappNumber } from "../workspaceState.js";

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function contactLinks(config: LocalConfig): string {
  const parts: string[] = [];
  const wa = whatsappNumber(config.whatsapp || config.phone);
  if (wa) parts.push(`<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp</a>`);
  if (config.phone) parts.push(`<a class="btn btn-ghost" href="tel:${esc(config.phone.replace(/[^\d+]/g, ""))}">Call ${esc(config.phone)}</a>`);
  if (config.email) parts.push(`<a class="btn btn-ghost" href="mailto:${esc(config.email)}">Email</a>`);
  return parts.join("");
}

export function buildBookingPageHtml(config: LocalConfig, token: string): string {
  const pub = publicConfig(config) as unknown as LocalConfig & { today: string };
  const business = config.displayName.trim() || "Book an appointment";
  const services = config.services.filter((s) => s.active);
  const answers = config.faq.filter((f) => f.a.trim());
  const wa = whatsappNumber(config.whatsapp || config.phone);
  const address = config.address
    ? `<a href="${esc(config.mapUrl || `https://maps.google.com/?q=${encodeURIComponent(config.address)}`)}" target="_blank" rel="noreferrer">${esc(config.address)}</a>`
    : "";
  const serviceCards = services.map((s) => `
      <article class="service-card">
        <div class="service-head">
          <h3>${esc(s.name)}</h3>
          <span class="pill">${s.kind === "meeting" ? "Meeting" : durationLabel(s.durationMinutes)}</span>
        </div>
        ${s.description ? `<p>${esc(s.description)}</p>` : ""}
        ${s.price ? `<div class="price">${esc(s.price)}${s.depositPct ? ` · ${s.depositPct}% deposit` : ""}</div>` : ""}
        <button type="button" class="btn btn-ghost service-pick" data-service="${esc(s.id)}">Book ${esc(s.name)}</button>
      </article>`).join("");
  const hoursRows = DAY_KEYS.map((day) => `
        <div class="hours-row${config.hours[day].closed ? " closed" : ""}">
          <span>${DAY_LABELS[day]}</span><span>${esc(formatDayHours(config.hours[day]))}</span>
        </div>`).join("");
  const faqItems = answers.map((f) => `
        <details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("");
  const serviceOptions = services.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}${s.price ? ` — ${esc(s.price)}` : ""}</option>`).join("");
  const payload = safeJson({ config: pub, token });

  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(business)} — Book online</title>
<meta name="description" content="${esc(config.tagline || config.about || `Book with ${business} online.`)}">
<meta name="theme-color" content="#101828">
<style>
:root{--bg:#f7f4ee;--surface:#fffdf9;--ink:#141a24;--muted:#5d6675;--line:rgba(20,26,36,.13);--cobalt:#1f4fd8;--copper:#b4632d;--radius:22px;--display:"Iowan Old Style","Palatino Linotype",Georgia,serif}
html[data-theme="dark"]{--bg:#0b1018;--surface:#111824;--ink:#f2f5fb;--muted:#9aa6b8;--line:rgba(255,255,255,.12);--cobalt:#7ea2ff;--copper:#e0a074}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:inherit}button,input,select,textarea{font:inherit;color:inherit}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
header.site{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0}
.brand{font-family:var(--display);font-size:22px;letter-spacing:-.02em;font-weight:600;text-decoration:none}
.nav-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:10px 16px;border-radius:999px;border:1px solid transparent;font-weight:600;font-size:14px;text-decoration:none;cursor:pointer;background:transparent}
.btn-primary{background:var(--ink);color:var(--bg)}html[data-theme="dark"] .btn-primary{background:var(--cobalt);color:#08101f}
.btn-ghost{border-color:var(--line);background:var(--surface)}
.btn:disabled{opacity:.55;cursor:not-allowed}
.hero{padding:clamp(48px,8vw,104px) 0 42px;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:36px;align-items:end}
.kicker{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:var(--copper)}
h1{font-family:var(--display);font-weight:500;font-size:clamp(42px,7vw,86px);line-height:.95;letter-spacing:-.045em;margin:16px 0 18px}
.lede{font-size:clamp(17px,2vw,21px);color:var(--muted);max-width:38ch;margin:0 0 24px}
.hero-aside{display:grid;gap:10px;padding:22px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface)}
.hero-aside b{font-family:var(--display);font-size:20px;font-weight:500}
.muted{color:var(--muted)}.small{font-size:13px}
section{padding:44px 0;border-top:1px solid var(--line)}
.section-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:20px}
h2{font-family:var(--display);font-weight:500;font-size:clamp(28px,4vw,45px);letter-spacing:-.035em;line-height:1;margin:0}
.services{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}
.service-card{padding:20px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);display:flex;flex-direction:column;gap:8px}
.service-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.service-card h3{font-family:var(--display);font-weight:500;font-size:23px;letter-spacing:-.02em;margin:0;line-height:1.08}
.service-card p{margin:0;color:var(--muted);font-size:14px;flex:1}
.pill{font-size:11px;font-weight:600;padding:4px 8px;border:1px solid var(--line);border-radius:999px;white-space:nowrap}
.price{font-size:14px;font-weight:600;color:var(--copper)}
.book-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.85fr);gap:28px;align-items:start}
.form-card{padding:24px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);display:grid;gap:12px}
label.field{display:grid;gap:5px;font-size:12px;color:var(--muted)}
.field input,.field select,.field textarea{width:100%;padding:11px 12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
.field textarea{min-height:84px;resize:vertical}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.slots{display:flex;flex-wrap:wrap;gap:8px;min-height:38px;align-items:center}
.slot{padding:7px 12px;border-radius:999px;border:1px solid var(--line);background:var(--bg);cursor:pointer;font-size:13px;font-weight:600}
.slot.on{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.hint{font-size:12px;color:var(--muted)}
.status{padding:12px;border-radius:12px;font-size:14px;display:none}.status.show{display:block}
.status.err{background:rgba(200,60,40,.12);border:1px solid rgba(200,60,40,.3)}
.status.ok{background:rgba(30,140,90,.12);border:1px solid rgba(30,140,90,.32)}
.hours{display:grid;gap:0;border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;background:var(--surface)}
.hours-row{display:flex;justify-content:space-between;padding:11px 15px;border-top:1px solid var(--line);font-size:14px}.hours-row:first-child{border-top:0}.hours-row.closed{color:var(--muted)}
details{border-top:1px solid var(--line);padding:14px 0}details:first-of-type{border-top:0}
summary{cursor:pointer;font-weight:600}details p{color:var(--muted);margin:8px 0 0}
footer{padding:30px 0 46px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
.thanks{padding:24px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);display:grid;gap:10px}
@media(max-width:820px){.hero,.book-grid{grid-template-columns:1fr}.hero{padding-top:36px}.two{grid-template-columns:1fr}}
</style>
</head>
<body>
<header class="site"><div class="wrap nav">
  <a class="brand" href="#">${esc(business)}</a>
  <div class="nav-actions">
    ${wa ? `<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
    <a class="btn btn-primary" href="#book">Book now</a>
    <button class="btn btn-ghost" type="button" id="theme-toggle" aria-label="Toggle light and dark theme">Dark</button>
  </div>
</div></header>
<main class="wrap">
  <section class="hero" style="border-top:0">
    <div>
      <span class="kicker">${esc(config.category || "Book online")}</span>
      <h1>${esc(config.tagline || `Book with ${business}.`)}</h1>
      <p class="lede">${esc(config.about || "Choose a service, pick a time that works for you and we will confirm your appointment.")}</p>
      <div class="nav-actions">
        <a class="btn btn-primary" href="#book">Choose a time</a>
        ${wa ? `<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noreferrer">Chat on WhatsApp</a>` : ""}
      </div>
    </div>
    <aside class="hero-aside">
      <span class="kicker">Visit / contact</span>
      <b>${esc(config.address || config.displayName || "Local business")}</b>
      ${address ? `<span class="small muted">${address}</span>` : ""}
      <span class="small muted">${[config.phone, config.email].filter(Boolean).map(esc).join(" · ")}</span>
      <span class="small">Online booking · confirmation reference immediately</span>
    </aside>
  </section>

  <section id="services">
    <div class="section-head"><h2>Services</h2><span class="small muted">${services.length} option${services.length === 1 ? "" : "s"}</span></div>
    <div class="services">${serviceCards || `<p class="muted">Ask us about available services.</p>`}</div>
  </section>

  <section id="book">
    <div class="section-head"><h2>Book a time</h2><span class="small muted">Times are East Africa Time (Nairobi)</span></div>
    <div class="book-grid">
      <form class="form-card" id="booking-form" novalidate>
        <div class="two">
          <label class="field"><span>Service</span><select name="serviceId" id="serviceId" required>${serviceOptions}</select></label>
          <label class="field"><span>Date</span><input type="date" name="date" id="date" required></label>
        </div>
        <div class="field"><span>Available times</span><div class="slots" id="slots"><span class="hint">Choose a service and date to see times.</span></div></div>
        <input type="hidden" name="time" id="time">
        <div class="two">
          <label class="field"><span>Your name</span><input name="name" id="name" autocomplete="name" placeholder="Full name" required></label>
          <label class="field"><span>Phone / WhatsApp</span><input name="phone" id="phone" autocomplete="tel" placeholder="+254..."></label>
        </div>
        <label class="field"><span>Email (optional)</span><input name="email" id="email" type="email" autocomplete="email" placeholder="you@example.com"></label>
        <label class="field"><span>Notes for the team (optional)</span><textarea name="notes" id="notes" placeholder="Anything they should know before your visit."></textarea></label>
        <div id="status" class="status" role="status" aria-live="polite"></div>
        <button class="btn btn-primary" type="submit" id="submit-btn">Request appointment</button>
        <span class="hint">Your request is saved for this business only. Nothing is shared with anyone else.</span>
      </form>
      <div style="display:grid;gap:16px">
        <div class="hours">${hoursRows}</div>
        <div class="small muted">${contactLinks(config)}</div>
      </div>
    </div>
  </section>

  ${answers.length ? `<section id="faq"><div class="section-head"><h2>Questions</h2></div>${faqItems}</section>` : ""}
</main>
<footer><div class="wrap" style="display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:0">
  <span>${esc(business)}${config.phone ? ` · ${esc(config.phone)}` : ""}</span>
  <span>${config.reviewLink ? `<a href="${esc(config.reviewLink)}" target="_blank" rel="noreferrer">Leave a review</a> · ` : ""}Booked online</span>
</div></footer>
<script id="booking-bootstrap" type="application/json">${payload}</script>
<script>
(function(){
  var boot = JSON.parse(document.getElementById('booking-bootstrap').textContent || '{}');
  var cfg = boot.config || {};
  var token = boot.token || '';
  var basePath = '/book/' + encodeURIComponent(token);
  var $ = function(id){ return document.getElementById(id); };
  var dateInput = $('date'), serviceInput = $('serviceId'), slotsEl = $('slots'), timeInput = $('time');
  var statusEl = $('status'), form = $('booking-form'), submitBtn = $('submit-btn');
  var themeBtn = $('theme-toggle');
  try { var saved = localStorage.getItem('medyspace-book-theme'); if (saved === 'dark') { document.documentElement.setAttribute('data-theme','dark'); themeBtn.textContent = 'Light'; } } catch(e){}
  themeBtn.addEventListener('click', function(){
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    themeBtn.textContent = next === 'dark' ? 'Light' : 'Dark';
    try { localStorage.setItem('medyspace-book-theme', next); } catch(e){}
  });
  var today = cfg.today || new Date().toISOString().slice(0,10);
  dateInput.min = today;
  var maxD = new Date(today + 'T00:00:00Z'); maxD.setUTCDate(maxD.getUTCDate() + (Number(cfg.maxDaysAhead) || 45));
  dateInput.max = maxD.toISOString().slice(0,10);
  if (!dateInput.value) dateInput.value = today;
  function setStatus(msg, kind){ statusEl.textContent = msg || ''; statusEl.className = 'status' + (msg ? ' show ' + (kind || '') : ''); }
  function clearSlots(msg){ slotsEl.innerHTML = ''; var s = document.createElement('span'); s.className = 'hint'; s.textContent = msg; slotsEl.appendChild(s); timeInput.value = ''; }
  function loadSlots(){
    timeInput.value = '';
    if (!serviceInput.value || !dateInput.value) { clearSlots('Choose a service and date.'); return; }
    clearSlots('Checking times...');
    fetch(basePath + '/slots?date=' + encodeURIComponent(dateInput.value) + '&serviceId=' + encodeURIComponent(serviceInput.value), { headers: { accept: 'application/json' } })
      .then(function(r){ return r.json(); })
      .then(function(data){
        if (!data || !data.slots || !data.slots.length) {
          var why = data && data.reason === 'closed' ? 'Closed on this day - try another date.' : data && data.reason === 'outside_window' ? 'That date is outside the booking window.' : 'No times left on this date - try another day.';
          clearSlots(why); return;
        }
        slotsEl.innerHTML = '';
        data.slots.forEach(function(t){
          var b = document.createElement('button'); b.type = 'button'; b.className = 'slot'; b.textContent = t;
          b.addEventListener('click', function(){
            Array.prototype.forEach.call(slotsEl.querySelectorAll('.slot'), function(x){ x.classList.remove('on'); });
            b.classList.add('on'); timeInput.value = t;
          });
          slotsEl.appendChild(b);
        });
      })
      .catch(function(){ clearSlots('Could not load times. Check your connection and try again.'); });
  }
  serviceInput.addEventListener('change', loadSlots);
  dateInput.addEventListener('change', loadSlots);
  Array.prototype.forEach.call(document.querySelectorAll('.service-pick'), function(btn){
    btn.addEventListener('click', function(){
      var id = btn.getAttribute('data-service'); if (id) serviceInput.value = id;
      $('book').scrollIntoView({ behavior: 'smooth' });
      loadSlots();
    });
  });
  form.addEventListener('submit', function(e){
    e.preventDefault();
    setStatus('');
    var payload = {
      serviceId: serviceInput.value,
      date: dateInput.value,
      time: timeInput.value,
      name: $('name').value.trim(),
      phone: $('phone').value.trim(),
      email: $('email').value.trim(),
      notes: $('notes').value.trim()
    };
    try {
      var incoming = new URLSearchParams(window.location.search);
      payload.source = incoming.get('utm_source') || incoming.get('source') || '';
      payload.utm_source = incoming.get('utm_source') || '';
      payload.utm_medium = incoming.get('utm_medium') || '';
      payload.utm_campaign = incoming.get('utm_campaign') || '';
      payload.utm_content = incoming.get('utm_content') || '';
      payload.referrer = document.referrer || '';
    } catch (e) {}
    if (!payload.serviceId || !payload.date) { setStatus('Choose a service and a date.', 'err'); return; }
    if (!payload.time) { setStatus('Pick one of the available times.', 'err'); return; }
    if (!payload.name) { setStatus('Enter your name so the team knows who is coming.', 'err'); return; }
    if (!payload.phone && !payload.email) { setStatus('Add a phone number or email so the team can confirm.', 'err'); return; }
    submitBtn.disabled = true; submitBtn.textContent = 'Sending request...';
    fetch(basePath + '/book', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) })
      .then(function(r){ return r.json().then(function(j){ return { ok: r.ok, body: j }; }); })
      .then(function(res){
        if (!res.ok || !res.body || !res.body.ok) {
          submitBtn.disabled = false; submitBtn.textContent = 'Request appointment';
          setStatus((res.body && res.body.message) || 'That time is no longer available. Pick another slot and try again.', 'err');
          loadSlots(); return;
        }
        var b = res.body.booking || {};
        form.innerHTML = '<div class="thanks"><span class="kicker">Request received</span><h2 style="font-size:32px">You are booked in.</h2>' +
          '<p class="muted">Reference <b>' + String(b.ref || '') + '</b> · ' + String(b.serviceName || '') + ' on ' + String(b.date || '') + ' at ' + String(b.time || '') + '.</p>' +
          '<p class="small muted">The team sees your request in Desk. If you need to change anything, contact them with your reference.</p>' +
          '<div class="nav-actions"><a class="btn btn-primary" href="' + basePath + '/ics/' + encodeURIComponent(String(b.id || '')) + '">Add to calendar</a>' +
          '<a class="btn btn-ghost" href="' + basePath + '">Book another</a></div></div>';
        setStatus('');
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      })
      .catch(function(){
        submitBtn.disabled = false; submitBtn.textContent = 'Request appointment';
        setStatus('Network error - your request was not sent. Please try again.', 'err');
      });
  });
  if (serviceInput && serviceInput.value) loadSlots();
})();
</script>
</body>
</html>`;
}

export function bookingPageHeaders() {
  return {
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  } as const;
}
