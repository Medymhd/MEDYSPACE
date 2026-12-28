import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { APP_NAME } from "brand";
import {
  analyzeOnboarding,
  previewOnboardingProspects,
  signIn,
  signUp,
  type OnboardingAnalysis,
  type OnboardingEmail,
  type OnboardingProspectPreview,
} from "./api";

type Theme = "light" | "dark";

interface Props {
  theme: Theme;
  initialMode?: "start" | "signin" | "signup";
  onToggleTheme: () => void;
  onSignedIn: (notice?: string) => Promise<void> | void;
  onPreview: () => void;
}

interface UploadItem {
  id: string;
  name: string;
  size: number;
  kind: "image" | "pdf";
  mimeType: string;
  base64: string;
  previewUrl: string;
}

const MAX_FILES = 3;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const ANALYZE_STEPS = [
  { title: "Reading your business", detail: "Website, posters and PDFs are read for facts only." },
  { title: "Shaping your ideal client", detail: "We turn your offer into segments and buying signals." },
  { title: "Drafting tailored outreach", detail: "Two example emails grounded in what you actually sell." },
];

function uid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `f_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return (parts.map((p) => p[0]).join("") || "M").toUpperCase();
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readUpload(file: File): Promise<UploadItem> {
  return new Promise((resolve, reject) => {
    const mimeType = (file.type || "").toLowerCase();
    const isPdf = mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
    const isImage = /^image\/(png|jpe?g|webp|avif)$/i.test(mimeType) || /\.(png|jpe?g|webp|avif)$/i.test(file.name);
    if (!isPdf && !isImage) {
      reject(new Error("Use a JPG, PNG, WebP or AVIF poster, or a PDF."));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error(`${file.name} is larger than 6MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () => {
      const previewUrl = String(reader.result ?? "");
      const base64 = previewUrl.replace(/^data:[^;]+;base64,/i, "");
      if (!base64) {
        reject(new Error(`Could not read ${file.name}.`));
        return;
      }
      resolve({
        id: uid(),
        name: file.name,
        size: file.size,
        kind: isPdf ? "pdf" : "image",
        mimeType: isPdf ? "application/pdf" : mimeType || "image/png",
        base64,
        previewUrl: isPdf ? "" : previewUrl,
      });
    };
    reader.readAsDataURL(file);
  });
}

function ThemeButton({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const dark = theme === "dark";
  return (
    <button className="ob-theme" type="button" onClick={onToggle} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        )}
      </svg>
      <span>{dark ? "Light" : "Dark"}</span>
    </button>
  );
}

function Brand() {
  return (
    <div className="ob-brand">
      <img src="/brand-mark.svg" alt="" width={34} height={34} />
      <div>
        <b>{APP_NAME}</b>
        <span>Desk</span>
      </div>
    </div>
  );
}

export default function Onboarding({ theme, initialMode = "start", onToggleTheme, onSignedIn, onPreview }: Props) {
  const [mode, setMode] = useState<"start" | "analyzing" | "result" | "signin" | "signup">(initialMode);
  const [website, setWebsite] = useState("");
  const [description, setDescription] = useState("");
  const [showDescription, setShowDescription] = useState(false);
  const [files, setFiles] = useState<UploadItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<OnboardingAnalysis | null>(null);
  const [emailIndex, setEmailIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const [prospectPreview, setProspectPreview] = useState<{ items: OnboardingProspectPreview[]; inventorySize?: number; note?: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  const [signupBusiness, setSignupBusiness] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupWebsite, setSignupWebsite] = useState("");
  const [signupBusy, setSignupBusy] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);

  const [signinEmail, setSigninEmail] = useState("");
  const [signinPassword, setSigninPassword] = useState("");
  const [signinBusy, setSigninBusy] = useState(false);
  const [signinError, setSigninError] = useState<string | null>(null);

  const fileInput = useRef<HTMLInputElement | null>(null);

  async function addFiles(incoming: FileList | File[]) {
    const list = Array.from(incoming);
    if (!list.length) return;
    setError(null);
    const remaining = MAX_FILES - files.length;
    if (remaining <= 0) {
      setError(`You can upload up to ${MAX_FILES} files. Remove one first.`);
      return;
    }
    const added: UploadItem[] = [];
    let firstError = "";
    for (const file of list.slice(0, remaining)) {
      try {
        added.push(await readUpload(file));
      } catch (e) {
        firstError = firstError || String((e as Error)?.message ?? e);
      }
    }
    if (list.length > remaining) firstError = firstError || `Only ${MAX_FILES} files are allowed; the rest were skipped.`;
    if (added.length) setFiles((prev) => [...prev, ...added].slice(0, MAX_FILES));
    if (firstError) setError(firstError);
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files;
    if (selected?.length) void addFiles(selected);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer?.files?.length) void addFiles(event.dataTransfer.files);
  }

  function removeFile(id: string) {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }

  async function onAnalyze(event: FormEvent) {
    event.preventDefault();
    if (!website.trim() && !description.trim() && files.length === 0) {
      setError("Add your website, upload a poster or PDF, or describe your business to continue.");
      return;
    }
    setError(null);
    setMode("analyzing");
    window.scrollTo({ top: 0, behavior: "smooth" });
    const result = await analyzeOnboarding({
      ...(website.trim() ? { website: website.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(files.length ? { files: files.map((f) => ({ filename: f.name, mimeType: f.mimeType, base64: f.base64 })) } : {}),
    });
    if (!result.ok) {
      if (result.error === "website_blocked" || result.error === "website_unreadable") {
        setError(
          result.hint ||
            "We could not read that website automatically because it has a security check. Add one sentence about what you sell or upload a screenshot/PDF and we'll continue.",
        );
        if (result.detectedName && !signupBusiness.trim()) setSignupBusiness(result.detectedName);
        setShowDescription(true);
        setMode("start");
        window.setTimeout(() => document.getElementById("ob-description")?.focus(), 80);
        return;
      }
      setMode("start");
      const map: Record<string, string> = {
        no_readable_sources: "We could not read enough from those sources. Add a short description of what you sell.",
        invalid_url: "Enter a valid public website address, like yourbusiness.co.ke.",
        website_unreadable: "That website could not be read. Check the address or upload a poster/PDF instead.",
        too_many_requests: "Too many attempts — please wait a few minutes and try again.",
        network_error: "Network error — check your connection and try again.",
      };
      setError(result.hint || map[result.error] || "Something went wrong while reading your business. Please try again.");
      return;
    }
    setAnalysis(result.analysis);
    setEmailIndex(0);
    setProspectPreview(null);
    setPreviewBusy(true);
    void previewOnboardingProspects(result.analysis, 3).then((preview) => {
      setPreviewBusy(false);
      if (preview.available && preview.items.length) {
        setProspectPreview({ items: preview.items, ...(preview.inventorySize != null ? { inventorySize: preview.inventorySize } : {}), ...(preview.note ? { note: preview.note } : {}) });
      }
    });
    setSignupBusiness(result.analysis.profile.companyName && result.analysis.profile.companyName !== "Your business" ? result.analysis.profile.companyName : "");
    setMode("result");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function signupErrorMessage(result: { error: string; hint?: string }): string {
    if (result.hint) return result.hint;
    const messages: Record<string, string> = {
      account_exists: "An account already exists for that email. Sign in instead.",
      invalid_email: "Enter a valid email address.",
      too_many_attempts: "Too many attempts — please wait a few minutes and try again.",
      network_error: "Network error — check your connection and try again.",
      api_not_configured: "Account creation is not configured on this build.",
    };
    if (/password/i.test(result.error)) {
      const text = result.error.replace(/^password\s+/i, "Password ");
      return `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;
    }
    return messages[result.error] || "Could not create the workspace. Please try again.";
  }

  async function onSignup(event: FormEvent) {
    event.preventDefault();
    if (!analysis) return;
    if (!signupBusiness.trim()) {
      setSignupError("Add your business name so we can set up the workspace.");
      return;
    }
    if (!signupEmail.trim() || !signupPassword) {
      setSignupError("Enter your email and a password to create the workspace.");
      return;
    }
    setSignupBusy(true);
    setSignupError(null);
    const result = await signUp({
      email: signupEmail.trim(),
      password: signupPassword,
      ...(signupName.trim() ? { displayName: signupName.trim() } : {}),
      workspaceName: signupBusiness.trim(),
      ...(analysis.profile.website ? { website: analysis.profile.website } : {}),
      ...(analysis.profile.description ? { description: analysis.profile.description } : {}),
      profile: { ...analysis.profile, companyName: signupBusiness.trim() },
      icp: analysis.icp,
    });
    setSignupBusy(false);
    if (!result.ok) {
      setSignupError(signupErrorMessage(result));
      return;
    }
    const prospects = result.starterProspects ? ` We added ${result.starterProspects} starter prospects matched to your ideal clients.` : "";
    await onSignedIn(`Workspace ready for ${signupBusiness.trim()}.${prospects}`);
  }

  async function onCreateAccount(event: FormEvent) {
    event.preventDefault();
    if (!signupBusiness.trim()) {
      setSignupError("Add your business name so we can set up the workspace.");
      return;
    }
    if (!signupEmail.trim() || !signupPassword) {
      setSignupError("Enter your email and a password to create the workspace.");
      return;
    }
    setSignupBusy(true);
    setSignupError(null);
    const website = signupWebsite.trim();
    const result = await signUp({
      email: signupEmail.trim(),
      password: signupPassword,
      ...(signupName.trim() ? { displayName: signupName.trim() } : {}),
      workspaceName: signupBusiness.trim(),
      ...(website ? { website } : {}),
      profile: {
        companyName: signupBusiness.trim(),
        ...(website ? { website } : {}),
      },
    });
    setSignupBusy(false);
    if (!result.ok) {
      setSignupError(signupErrorMessage(result));
      return;
    }
    const prospects = result.starterProspects ? ` We added ${result.starterProspects} starter prospects matched to your business.` : "";
    await onSignedIn(`Workspace ready for ${signupBusiness.trim()}.${prospects}`);
  }

  async function onSignIn(event: FormEvent) {
    event.preventDefault();
    if (!signinEmail.trim() || !signinPassword) {
      setSigninError("Enter your email and password.");
      return;
    }
    setSigninBusy(true);
    setSigninError(null);
    const ok = await signIn(signinEmail.trim(), signinPassword);
    setSigninBusy(false);
    if (!ok) {
      setSigninError("Sign-in failed. Check your email and password, then try again.");
      return;
    }
    await onSignedIn("Signed in. Showing live Desk data.");
  }

  function resetToStart() {
    setMode("start");
    setError(null);
    setAnalysis(null);
    setSignupError(null);
    setSigninError(null);
    setCopied(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function copyEmail(email: OnboardingEmail) {
    try {
      await navigator.clipboard.writeText(`${email.subject}\n\n${email.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const nav = (
    <header className="ob-nav">
      <Brand />
      <div className="ob-nav-actions">
        <ThemeButton theme={theme} onToggle={onToggleTheme} />
        {mode === "signup" ? (
          <button
            className="ob-text-btn"
            type="button"
            onClick={() => {
              setMode("signin");
              setSignupError(null);
              setSigninError(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Sign in
          </button>
        ) : mode === "signin" ? (
          <button
            className="ob-text-btn"
            type="button"
            onClick={() => {
              setMode("signup");
              setSigninError(null);
              setSignupError(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Create account
          </button>
        ) : (
          <button
            className="ob-text-btn"
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
              setSigninError(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Sign in
          </button>
        )}
      </div>
    </header>
  );

  if (mode === "signup") {
    return (
      <div className="ob-page">
        {nav}
        <main className="ob-auth-wrap">
          <form className="ob-auth-card" onSubmit={onCreateAccount}>
            <span className="ob-eyebrow">Create your workspace</span>
            <h1 className="ob-serif">Start with your business basics.</h1>
            <p className="ob-sub">Create your account now. You can add a website, poster or PDF inside your workspace to finish your profile and find starter prospects.</p>
            {signupError && <div className="ob-error" role="alert">{signupError}</div>}
            {signupError && /already exists|sign in/i.test(signupError) && (
              <button
                className="ob-link-btn"
                type="button"
                onClick={() => {
                  setSigninEmail(signupEmail.trim());
                  setSigninError(null);
                  setSignupError(null);
                  setMode("signin");
                }}
              >
                Sign in with {signupEmail.trim() || "this email"}
              </button>
            )}
            <label className="ob-field">
              <span>Business name</span>
              <input value={signupBusiness} onChange={(e) => setSignupBusiness(e.target.value)} placeholder="e.g. Tidy Touch" autoComplete="organization" required />
            </label>
            <label className="ob-field">
              <span>Your name</span>
              <input value={signupName} onChange={(e) => setSignupName(e.target.value)} placeholder="e.g. Jane Wanjiku" autoComplete="name" />
            </label>
            <label className="ob-field">
              <span>Work email</span>
              <input type="email" value={signupEmail} onChange={(e) => setSignupEmail(e.target.value)} placeholder="you@yourbusiness.co.ke" autoComplete="email" required />
            </label>
            <label className="ob-field">
              <span>Password</span>
              <input type="password" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} required />
            </label>
            <label className="ob-field">
              <span>Website (optional)</span>
              <input value={signupWebsite} onChange={(e) => setSignupWebsite(e.target.value)} placeholder="yourbusiness.co.ke" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </label>
            <button className="ob-primary ob-primary--wide" type="submit" disabled={signupBusy}>
              {signupBusy ? "Creating workspace…" : "Create account"}
              {!signupBusy && <span aria-hidden="true">→</span>}
            </button>
            <button className="ob-link-btn" type="button" onClick={() => { setMode("signin"); setSignupError(null); setSigninError(null); }}>
              Already have an account? Sign in
            </button>
            <button className="ob-ghost ob-ghost--wide" type="button" onClick={onPreview}>
              Preview demo data instead
            </button>
          </form>
        </main>
        <footer className="ob-footer">
          <span>MEDYSPACE Desk</span>
          <span>No card required. You approve every email before anything sends.</span>
        </footer>
      </div>
    );
  }

  if (mode === "signin") {
    return (
      <div className="ob-page">
        {nav}
        <main className="ob-auth-wrap">
          <form className="ob-auth-card" onSubmit={onSignIn}>
            <span className="ob-eyebrow">Welcome back</span>
            <h1 className="ob-serif">Sign in to your desk.</h1>
            <p className="ob-sub">Use your account email and password to load live leads, drafts and approvals.</p>
            {signinError && <div className="ob-error" role="alert">{signinError}</div>}
            <label className="ob-field">
              <span>Email</span>
              <input type="email" autoComplete="username" value={signinEmail} onChange={(e) => setSigninEmail(e.target.value)} placeholder="you@yourbusiness.co.ke" required />
            </label>
            <label className="ob-field">
              <span>Password</span>
              <input type="password" autoComplete="current-password" value={signinPassword} onChange={(e) => setSigninPassword(e.target.value)} placeholder="Your password" required />
            </label>
            <button className="ob-primary ob-primary--wide" type="submit" disabled={signinBusy}>
              {signinBusy ? "Signing in…" : "Sign in"}
              {!signinBusy && <span aria-hidden="true">→</span>}
            </button>
            <button className="ob-link-btn" type="button" onClick={() => { setMode("signup"); setSigninError(null); setSignupError(null); }}>
              New here? Create an account
            </button>
            <button className="ob-link-btn" type="button" onClick={() => { resetToStart(); }}>
              ← Back to getting started
            </button>
            <button className="ob-ghost ob-ghost--wide" type="button" onClick={onPreview}>
              Preview demo data instead
            </button>
          </form>
        </main>
        <footer className="ob-footer">
          <span>MEDYSPACE Desk</span>
          <span>You approve every email before anything sends.</span>
        </footer>
      </div>
    );
  }

  if (mode === "analyzing") {
    return (
      <div className="ob-page">
        {nav}
        <main className="ob-analyzing" aria-live="polite" aria-busy="true">
          <div className="ob-orbit" aria-hidden="true">
            <span className="ob-orbit-ring" />
            <span className="ob-orbit-ring ob-orbit-ring--2" />
            <span className="ob-orbit-core">{initials(website.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0] || files[0]?.name || "Business")}</span>
          </div>
          <span className="ob-eyebrow">Building your desk</span>
          <h1 className="ob-serif">Learning your business.</h1>
          <p className="ob-sub ob-sub--center">We are reading what you shared and turning it into a clear client profile and tailored outreach.</p>
          <div className="ob-progress-list">
            {ANALYZE_STEPS.map((step, index) => (
              <div className="ob-progress-step" key={step.title} style={{ animationDelay: `${index * 0.5}s` }}>
                <span className="ob-progress-dot" aria-hidden="true">{index + 1}</span>
                <div>
                  <b>{step.title}</b>
                  <span>{step.detail}</span>
                </div>
              </div>
            ))}
          </div>
          <p className="ob-fineprint">Nothing is sent yet. You will review everything first.</p>
        </main>
      </div>
    );
  }

  if (mode === "result" && analysis) {
    const { profile, icp, sampleEmails, sources, warnings } = analysis;
    const activeEmail = sampleEmails[Math.min(emailIndex, Math.max(0, sampleEmails.length - 1))];
    const sourceKinds = Array.from(new Set(sources.map((s) => s.kind)));
    return (
      <div className="ob-page">
        {nav}
        <main className="ob-result">
          <div className="ob-result-head">
            <div>
              <span className="ob-eyebrow">Business analysis ready</span>
              <h1 className="ob-serif">We&apos;ve got <em>{profile.companyName && profile.companyName !== "Your business" ? profile.companyName : "your business"}</em>.</h1>
              <p className="ob-sub">{profile.description || icp.summary}</p>
            </div>
            <div className="ob-result-actions">
              <div className="ob-source-pills">
                {sourceKinds.map((kind) => (
                  <span className="ob-source-pill" key={kind}>
                    {kind === "website" ? "Website read" : kind === "pdf" ? "PDF read" : kind === "image" ? "Poster read" : "Description"}
                  </span>
                ))}
              </div>
              <button className="ob-text-btn" type="button" onClick={resetToStart}>Start over</button>
            </div>
          </div>

          {warnings.length > 0 && (
            <div className="ob-note" role="status">
              {warnings[0]}
            </div>
          )}

          <div className="ob-result-grid">
            <div className="ob-result-main">
              <section className="ob-card">
                <div className="ob-card-head">
                  <span className="ob-eyebrow">Business snapshot</span>
                  <a className="ob-card-link" href={profile.website || "#"} target={profile.website ? "_blank" : undefined} rel="noreferrer">
                    {profile.website ? profile.website.replace(/^https?:\/\/(www\.)?/, "") : "No website yet"}
                  </a>
                </div>
                <p className="ob-copy">{profile.description || "Add a short business description in Brand after creating your workspace."}</p>
                <div className="ob-chip-sections">
                  {profile.whatWeSell.length > 0 && (
                    <div>
                      <span className="ob-mini-label">What you sell</span>
                      <div className="ob-chip-row">
                        {profile.whatWeSell.slice(0, 8).map((item) => <span className="ob-chip" key={item}>{item}</span>)}
                      </div>
                    </div>
                  )}
                  {profile.targetCustomers.length > 0 && (
                    <div>
                      <span className="ob-mini-label">Who you help</span>
                      <div className="ob-chip-row">
                        {profile.targetCustomers.slice(0, 6).map((item) => <span className="ob-chip ob-chip--soft" key={item}>{item}</span>)}
                      </div>
                    </div>
                  )}
                  {profile.valueProps.length > 0 && (
                    <div>
                      <span className="ob-mini-label">Strengths</span>
                      <div className="ob-chip-row">
                        {profile.valueProps.slice(0, 6).map((item) => <span className="ob-chip ob-chip--soft" key={item}>{item}</span>)}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {(previewBusy || (prospectPreview && prospectPreview.items.length > 0)) && (
                <section className="ob-card">
                  <div className="ob-card-head">
                    <span className="ob-eyebrow">Live prospect preview</span>
                    <span className="small muted">{previewBusy ? "Matching screened listings…" : `${prospectPreview?.inventorySize ?? ""} public listings screened`}</span>
                  </div>
                  <h2 className="ob-card-title">A first look at who we would approach for you.</h2>
                  {previewBusy && <p className="ob-copy ob-copy--small">Ranking public business listings against your profile…</p>}
                  {!previewBusy && prospectPreview && (
                    <>
                      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                        {prospectPreview.items.map((item) => (
                          <div key={`${item.name}-${item.area ?? ""}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(127,127,127,0.2)" }}>
                            <div style={{ minWidth: 0 }}>
                              <b style={{ display: "block" }}>{item.name}</b>
                              <span className="small muted">{[item.categoryGroup, item.area].filter(Boolean).join(" · ") || "Public listing"}</span>
                              <div className="small muted" style={{ marginTop: 3 }}>{item.why}</div>
                            </div>
                            <span className="ob-chip ob-chip--tiny" title="Public-proxy opportunity score">{item.opportunity}/100</span>
                          </div>
                        ))}
                      </div>
                      <p className="ob-email-why">Anonymised public listings matched to your profile. Create the workspace to unlock contact routes, full screening and drafts.</p>
                    </>
                  )}
                </section>
              )}

              <section className="ob-card">
                <span className="ob-eyebrow">Your ideal clients</span>
                <h2 className="ob-card-title">{icp.summary || `Where ${profile.companyName} fits best.`}</h2>
                <div className="ob-segments">
                  {icp.segments.map((segment, index) => (
                    <article className="ob-segment" key={`${segment.name}_${index}`}>
                      <div className="ob-segment-head">
                        <span className="ob-segment-no">{String(index + 1).padStart(2, "0")}</span>
                        <h3>{segment.name}</h3>
                      </div>
                      {segment.description && <p className="ob-copy ob-copy--small">{segment.description}</p>}
                      {(segment.criteria.length > 0 || segment.searchTerms.length > 0) && (
                        <div className="ob-chip-row">
                          {segment.criteria.slice(0, 4).map((item) => <span className="ob-chip ob-chip--tiny" key={item}>{item}</span>)}
                          {segment.searchTerms.slice(0, 5).map((item) => <span className="ob-chip ob-chip--tiny ob-chip--search" key={item}>⌕ {item}</span>)}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
                <div className="ob-icp-meta">
                  {icp.roles.length > 0 && <span><b>Decision-makers:</b> {icp.roles.slice(0, 4).join(", ")}</span>}
                  {icp.geographies.length > 0 && <span><b>Where:</b> {icp.geographies.slice(0, 3).join(" · ")}</span>}
                  {icp.signals.length > 0 && <span><b>Buying signals:</b> {icp.signals.slice(0, 3).join(" · ")}</span>}
                </div>
              </section>
            </div>

            <aside className="ob-result-side">
              {activeEmail && (
                <section className="ob-card ob-email-card">
                  <div className="ob-card-head">
                    <span className="ob-eyebrow">Sample tailored email</span>
                    {sampleEmails.length > 1 && (
                      <div className="ob-email-tabs" role="tablist" aria-label="Sample emails">
                        {sampleEmails.map((_, index) => (
                          <button
                            key={index}
                            type="button"
                            role="tab"
                            aria-selected={emailIndex === index}
                            className={emailIndex === index ? "on" : ""}
                            onClick={() => setEmailIndex(index)}
                          >
                            Email {index + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="ob-email-meta">
                    <span>to: <b>[prospect contact]</b></span>
                    <span>from: <b>{profile.companyName}</b></span>
                  </div>
                  <div className="ob-email-subject">{activeEmail.subject}</div>
                  <pre className="ob-email-body">{activeEmail.body}</pre>
                  {activeEmail.why && <p className="ob-email-why">{activeEmail.why}</p>}
                  <div className="ob-email-foot">
                    <span>Example only — real emails are personalised per prospect and wait for your approval.</span>
                    <button className="ob-mini-btn" type="button" onClick={() => void copyEmail(activeEmail)}>
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </section>
              )}

              <section className="ob-card ob-signup-card">
                <span className="ob-eyebrow">Create your workspace</span>
                <h2 className="ob-card-title">Start finding clients.</h2>
                <p className="ob-copy ob-copy--small">
                  Save this profile and playbook to <b>{profile.companyName}</b>. You&apos;ll review every draft before it sends.
                </p>
                {signupError && <div className="ob-error" role="alert">{signupError}</div>}
                {signupError && /already exists|sign in/i.test(signupError) && (
                  <button
                    className="ob-link-btn"
                    type="button"
                    onClick={() => {
                      setSigninEmail(signupEmail.trim());
                      setSigninError(null);
                      setSignupError(null);
                      setMode("signin");
                    }}
                  >
                    Sign in with {signupEmail.trim() || "this email"}
                  </button>
                )}
                <form className="ob-signup-form" onSubmit={onSignup}>
                  <label className="ob-field">
                    <span>Business name</span>
                    <input value={signupBusiness} onChange={(e) => setSignupBusiness(e.target.value)} placeholder="e.g. Westlands Dental Clinic" autoComplete="organization" required />
                  </label>
                  <label className="ob-field">
                    <span>Your name</span>
                    <input value={signupName} onChange={(e) => setSignupName(e.target.value)} placeholder="e.g. Jane Wanjiku" autoComplete="name" />
                  </label>
                  <label className="ob-field">
                    <span>Work email</span>
                    <input type="email" value={signupEmail} onChange={(e) => setSignupEmail(e.target.value)} placeholder="you@yourbusiness.co.ke" autoComplete="email" required />
                  </label>
                  <label className="ob-field">
                    <span>Password</span>
                    <input type="password" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} required />
                  </label>
                  <button className="ob-primary ob-primary--wide" type="submit" disabled={signupBusy}>
                    {signupBusy ? "Creating workspace…" : "Create workspace & find prospects"}
                    {!signupBusy && <span aria-hidden="true">→</span>}
                  </button>
                </form>
                <div className="ob-signup-links">
                  <button className="ob-link-btn" type="button" onClick={() => { setMode("signin"); setSigninError(null); }}>Already have an account? Sign in</button>
                  <button className="ob-link-btn" type="button" onClick={onPreview}>Preview demo first</button>
                </div>
              </section>
            </aside>
          </div>
        </main>
        <footer className="ob-footer">
          <span>MEDYSPACE Desk</span>
          <span>Built on your real business material. Nothing invented, nothing sent without you.</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="ob-page">
      {nav}
      <main className="ob-hero-wrap">
        <section className="ob-hero">
          <div className="ob-hero-copy">
            <span className="ob-eyebrow ob-eyebrow--accent">Find clients · Tailor the email</span>
            <h1 className="ob-serif">
              Your next clients, found.<br />
              <em>Emails written like your business.</em>
            </h1>
            <p className="ob-lede">
              Share your website, a poster or a PDF. We learn what you sell, find fitting businesses and draft tailored outreach you review before anything sends.
            </p>

            <form className="ob-start-card" onSubmit={onAnalyze}>
              <label className="ob-field ob-field--website">
                <span>Your website</span>
                <div className="ob-url-row">
                  <span className="ob-url-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7" />
                      <path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7" />
                    </svg>
                  </span>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="Paste your website, e.g. yourbusiness.co.ke"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                  <button className="ob-primary" type="submit">
                    Analyze my business <span aria-hidden="true">→</span>
                  </button>
                </div>
              </label>

              <div className="ob-divider"><span>or upload a poster, flyer or PDF</span></div>

              <label
                className={`ob-dropzone${dragActive ? " is-dragging" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
              >
                <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/avif,application/pdf" multiple onChange={onFileInput} />
                <span className="ob-drop-icon" aria-hidden="true">↑</span>
                <span className="ob-drop-main">Drop posters or PDFs here, or <u>browse</u></span>
                <span className="ob-drop-sub">JPG, PNG, WebP, AVIF or PDF · up to {MAX_FILES} files · max 6MB each</span>
              </label>

              {files.length > 0 && (
                <div className="ob-files">
                  {files.map((file) => (
                    <div className="ob-file" key={file.id}>
                      <div className="ob-file-thumb">
                        {file.kind === "image" && file.previewUrl ? <img src={file.previewUrl} alt="" /> : <span>PDF</span>}
                      </div>
                      <div className="ob-file-info">
                        <b>{file.name}</b>
                        <span>{sizeLabel(file.size)}</span>
                      </div>
                      <button className="ob-file-remove" type="button" aria-label={`Remove ${file.name}`} onClick={() => removeFile(file.id)}>×</button>
                    </div>
                  ))}
                </div>
              )}

              <div className="ob-description-toggle">
                <button
                  className="ob-link-btn"
                  type="button"
                  onClick={() => setShowDescription((v) => !v)}
                >
                  {showDescription ? "Hide description" : "I don't have a website or files"}
                </button>
              </div>
              {showDescription && (
                <label className="ob-field">
                  <span>Describe your business</span>
                  <textarea
                    id="ob-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What do you sell, who buys it, and where do you work?"
                  />
                </label>
              )}

              {error && <div className="ob-error" role="alert">{error}</div>}
              <div className="ob-trust-row">
                <span>✓ No card required</span>
                <span>✓ You approve every email</span>
                <span>✓ Nothing sends without you</span>
              </div>
            </form>

            <p className="ob-hero-foot">
              Already have a workspace?{" "}
              <button className="ob-link-btn ob-link-btn--inline" type="button" onClick={() => { setMode("signin"); setSigninError(null); }}>Sign in</button>
              {" "}· <button className="ob-link-btn ob-link-btn--inline" type="button" onClick={() => { setMode("signup"); setSignupError(null); }}>Create an account</button>
              {" "}· <button className="ob-link-btn ob-link-btn--inline" type="button" onClick={onPreview}>Preview the demo desk</button>
            </p>
          </div>

          <aside className="ob-hero-visual" aria-label="How a tailored draft looks">
            <div className="ob-visual-back" aria-hidden="true" />
            <div className="ob-visual-card">
              <div className="ob-visual-top">
                <span className="ob-visual-pill">Tailored draft</span>
                <span className="ob-visual-status">Waiting for your approval</span>
              </div>
              <div className="ob-visual-subject">A quick idea for [prospect business]</div>
              <div className="ob-visual-lines" aria-hidden="true">
                <span style={{ width: "92%" }} />
                <span style={{ width: "76%" }} />
                <span style={{ width: "84%" }} />
                <span style={{ width: "58%" }} />
              </div>
              <div className="ob-visual-quote">
                “I noticed [specific detail about the prospect]. Here is one idea grounded in your actual offer.”
              </div>
              <div className="ob-visual-tags">
                <span>Grounded in your website</span>
                <span>One clear ask</span>
              </div>
              <div className="ob-visual-preview">
                <div className="ob-visual-avatar">N</div>
                <div>
                  <b>Reach</b>
                  <span>Researching fit · drafting</span>
                </div>
                <span className="ob-visual-dot" aria-hidden="true" />
              </div>
            </div>
            <div className="ob-visual-float">
              <span className="ob-visual-float-k">ICP</span>
              <b>Local clinics &amp; studios</b>
              <span>3 segments · 8 buying signals</span>
            </div>
          </aside>
        </section>

        <section className="ob-steps" aria-label="How it works">
          <div className="ob-step-card">
            <span className="ob-step-no">01</span>
            <h3>Share your business</h3>
            <p>Paste your website or upload a poster, flyer or PDF. We read only the material you give us.</p>
          </div>
          <div className="ob-step-card">
            <span className="ob-step-no">02</span>
            <h3>See who fits</h3>
            <p>Your offer becomes a clear ideal-client profile: segments, buying signals and a shortlist worth contacting.</p>
          </div>
          <div className="ob-step-card">
            <span className="ob-step-no">03</span>
            <h3>Review tailored emails</h3>
            <p>Every draft is grounded in your offer and one prospect. You approve before anything sends.</p>
          </div>
        </section>

        <section className="ob-band">
          <div>
            <span className="ob-eyebrow">Built for how you actually win work</span>
            <h2 className="ob-serif">A small team behind your outbound, with you in control.</h2>
          </div>
          <div className="ob-band-items">
            <div><b>Reach</b><span>Finds fitting businesses and prepares the first touch.</span></div>
            <div><b>Tailored drafts</b><span>Written from your offer, the prospect and real evidence — never generic templates.</span></div>
            <div><b>Human approval</b><span>Nothing sends without your sign-off. Opt-outs and suppression are respected.</span></div>
          </div>
        </section>
      </main>
      <footer className="ob-footer">
        <span>MEDYSPACE Desk</span>
        <span>Leads · Tailored outreach · Concepts · Closing</span>
      </footer>
    </div>
  );
}
