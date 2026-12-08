import { useState, type ReactNode } from "react";
import { APP_NAME } from "brand";

type Screen = "pipeline" | "inbox" | "campaigns" | "approvals" | "settings";

const NAV: Array<{ id: Screen; label: string; hint: string }> = [
  { id: "pipeline", label: "Pipeline", hint: "Leads and stages" },
  { id: "inbox", label: "Inbox", hint: "Replies and handoffs" },
  { id: "campaigns", label: "Campaigns", hint: "Sequences" },
  { id: "approvals", label: "Approvals", hint: "Drafts waiting" },
  { id: "settings", label: "Settings", hint: "Persona and channels" },
];

const LEADS = [
  { name: "Leo's Salon, Barber & Spa", category: "Salon", area: "Westlands", source: "Instagram", stage: "New", tone: "info" as const },
  { name: "Beauty With Jackie Kenya", category: "Salon & spa", area: "Westlands", source: "Instagram", stage: "Replied", tone: "good" as const },
  { name: "Keren Hammam & Spa", category: "Spa", area: "Kilimani", source: "Directory", stage: "New", tone: "info" as const },
  { name: "Prini Kids Spa & Barber", category: "Kids salon", area: "Lavington", source: "Directory", stage: "New", tone: "info" as const },
  { name: "Aurora Spa", category: "Spa", area: "Riverside", source: "Directory", stage: "Call booked", tone: "good" as const },
  { name: "Ace Dental Care", category: "Dental", area: "Chiromo", source: "Directory", stage: "New", tone: "info" as const },
];

const THREADS = [
  { name: "Beauty With Jackie", channel: "Instagram", preview: "Yes, send the concept. WhatsApp is best.", stage: "Replied", tone: "good" as const },
  { name: "Leo's Salon", channel: "WhatsApp", preview: "Who is this? We already have Instagram.", stage: "Needs reply", tone: "warn" as const },
  { name: "Divas Beauty Spot", channel: "Email", preview: "Interesting — can you send pricing?", stage: "Interested", tone: "good" as const },
  { name: "Prini Kids Spa", channel: "WhatsApp", preview: "Not now, maybe next quarter.", stage: "Not now", tone: "neutral" as const },
];

const SEQUENCE = [
  { day: "Day 0", channel: "Email", title: "Specific observation + free concept" },
  { day: "Day 3", channel: "Email", title: "Short check-in" },
  { day: "Day 7", channel: "WhatsApp", title: "New reason: booking and Google presence" },
  { day: "Day 14", channel: "Email", title: "Close the loop, leave the door open" },
];

function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "info" }) {
  return <span className={`fd-pill fd-pill--${tone}`}>{children}</span>;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("pipeline");

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" />
          <div className="col" style={{ gap: 0 }}>
            <b>{APP_NAME}</b>
            <span className="small muted">Front Desk</span>
          </div>
        </div>

        {NAV.map((item) => (
          <button
            key={item.id}
            className={`nav-item${screen === item.id ? " active" : ""}`}
            onClick={() => setScreen(item.id)}
            title={item.hint}
          >
            <span>{item.label}</span>
          </button>
        ))}

        <div className="foot small muted">
          <div>Scaffold · v0.1.0</div>
          <div>Preview data</div>
        </div>
      </aside>

      <main className="content">
        <div className="content-inner">
          <div className="fd-topline">
            <span className="kicker">MEDYSPACE Front Desk</span>
            <span className="small muted">Scaffold · preview data · API wiring next</span>
          </div>

          {screen === "pipeline" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Pipeline</span>
                  <h2>Who we are talking to.</h2>
                </div>
                <div className="actions">
                  <button className="primary" type="button">Import leads</button>
                </div>
              </div>

              <div className="fd-grid">
                <div className="card stat"><span className="label">Leads</span><span className="value">41</span></div>
                <div className="card stat"><span className="label">Replies</span><span className="value">12</span></div>
                <div className="card stat"><span className="label">Meetings</span><span className="value">3</span></div>
                <div className="card stat"><span className="label">Needs you</span><span className="value">5</span></div>
              </div>

              <div className="card col">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="kicker">Priority leads</span>
                  <span className="small muted">From growth/prospects.csv</span>
                </div>
                <div className="fd-table-wrap">
                  <table className="fd-table">
                    <thead>
                      <tr><th>Business</th><th>Category</th><th>Area</th><th>Source</th><th>Stage</th></tr>
                    </thead>
                    <tbody>
                      {LEADS.map((lead) => (
                        <tr key={lead.name}>
                          <td><b>{lead.name}</b></td>
                          <td className="muted">{lead.category}</td>
                          <td className="muted">{lead.area}</td>
                          <td className="muted">{lead.source}</td>
                          <td><Pill tone={lead.tone}>{lead.stage}</Pill></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {screen === "inbox" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Inbox</span>
                  <h2>Replies, in one place.</h2>
                </div>
              </div>

              <div className="fd-split">
                <div className="card col">
                  <span className="kicker">Threads</span>
                  {THREADS.map((thread) => (
                    <div className="fd-thread" key={thread.name}>
                      <div className="row" style={{ justifyContent: "space-between" }}>
                        <b>{thread.name}</b>
                        <Pill tone={thread.tone}>{thread.stage}</Pill>
                      </div>
                      <span className="small muted">{thread.channel} · “{thread.preview}”</span>
                    </div>
                  ))}
                </div>

                <div className="card col">
                  <span className="kicker">Draft reply</span>
                  <p className="small">
                    Hi Jackie — thanks for the reply. I’ll send the one-page concept on WhatsApp today.
                    If it is useful, we can walk through the booking flow on a short call.
                  </p>
                  <div className="row">
                    <button className="primary" type="button">Approve and send</button>
                    <button className="ghost" type="button">Edit</button>
                  </div>
                  <span className="fd-note">Preview only — sending is wired in the next milestone.</span>
                </div>
              </div>
            </section>
          )}

          {screen === "campaigns" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Campaigns</span>
                  <h2>One sequence, many conversations.</h2>
                </div>
              </div>

              <div className="card col">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="col" style={{ gap: 2 }}>
                    <b>Salon presence — Westlands</b>
                    <span className="small muted">23 leads · email first · WhatsApp after reply</span>
                  </div>
                  <Pill tone="good">Running</Pill>
                </div>

                <div className="fd-sequence">
                  {SEQUENCE.map((step) => (
                    <div className="fd-step" key={step.day}>
                      <span className="fd-step__day">{step.day}</span>
                      <div className="col" style={{ gap: 2 }}>
                        <b>{step.title}</b>
                        <span className="small muted">{step.channel}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {screen === "approvals" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Approvals</span>
                  <h2>Nothing sends without a person.</h2>
                </div>
              </div>

              <div className="fd-grid fd-grid--2">
                {[
                  { to: "Leo’s Salon", subject: "A single page for four locations", body: "Your Instagram lists Sarit, Victoria Plaza, Garden City and Two Rivers. One page could show all four with booking." },
                  { to: "Keren Hammam & Spa", subject: "The hammam experience, online", body: "You offer hammam rituals, massage and facials in Kilimani. A simple page could explain the ritual and take bookings." },
                ].map((draft) => (
                  <div className="card col" key={draft.to}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <b>{draft.to}</b>
                      <Pill tone="warn">Awaiting approval</Pill>
                    </div>
                    <span className="small muted">Subject: {draft.subject}</span>
                    <p className="small">{draft.body}</p>
                    <div className="row">
                      <button className="primary" type="button">Approve</button>
                      <button className="ghost" type="button">Edit</button>
                    </div>
                  </div>
                ))}
              </div>
              <span className="fd-note">Preview only — the approval queue is wired in the next milestone.</span>
            </section>
          )}

          {screen === "settings" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Settings</span>
                  <h2>The voice and the channels.</h2>
                </div>
              </div>

              <div className="fd-split">
                <div className="card col">
                  <span className="kicker">Persona</span>
                  <b>MEDYSPACE voice</b>
                  <span className="small muted">Direct, warm, specific. Sound human, never pretend to be human.</span>
                  <ul className="fd-rules">
                    <li>One specific detail per message</li>
                    <li>One ask per message</li>
                    <li>No “I hope this finds you well”</li>
                    <li>No invented claims or urgency</li>
                    <li>Escalate pricing and complaints to a human</li>
                  </ul>
                </div>

                <div className="card col">
                  <span className="kicker">Channels</span>
                  {[
                    ["Email (Gmail)", "Not connected"],
                    ["Calendar", "Not connected"],
                    ["WhatsApp Business", "Not connected"],
                    ["LinkedIn", "Manual"],
                  ].map(([name, status]) => (
                    <div className="row" key={name} style={{ justifyContent: "space-between" }}>
                      <span className="small">{name}</span>
                      <Pill tone={status === "Manual" ? "neutral" : "warn"}>{status}</Pill>
                    </div>
                  ))}
                  <button className="primary" type="button">Connect workspace</button>
                  <span className="fd-note">Preview only — integrations land after the API milestone.</span>
                </div>
              </div>
            </section>
          )}

          <footer className="fd-footer small muted">
            {APP_NAME} Front Desk · scaffold · no live sending
          </footer>
        </div>
      </main>
    </div>
  );
}
