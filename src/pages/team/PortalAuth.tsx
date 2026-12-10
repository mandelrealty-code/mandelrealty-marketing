import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ART, CAP, PORTAL_LOGO, RN } from "./portalArt";
import { PORTAL_AUTH_CSS } from "./portalAuth.css";

/** Sign-in, invite setup and password reset screens (design: mrg-team-portal-signin.html). */

type Api = <T>(op: string, opts?: { method?: "GET" | "POST"; body?: Record<string, unknown> }) => Promise<T>;
export type AuthResult = { bootstrap: unknown; must_change_password?: boolean };

export type PortalAuthProps = {
  mode: "signin" | "invite" | "reset";
  slug: string;
  token: string;
  firstName: string;
  defaultEmail: string;
  staffType: string;
  api: Api;
  onSignedIn: (r: AuthResult) => void;
};

const ICON: Record<string, string> = {
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  circ: '<circle cx="12" cy="12" r="8"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
};
function Ic({ n, c = "" }: { n: string; c?: string }) {
  return <svg className={`i ${c}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[n] }} />;
}

export function roleArt(staffType: string): string {
  switch (staffType) {
    case "onboarder": return "onboarder";
    case "designer": return "designer";
    case "va": return "backoffice";
    case "booker": return "booker";
    case "operations": return "operations";
    case "appointment_setter": return "setter";
    default: return "team";
  }
}

type View = "loading" | "welcome" | "pw" | "signin" | "forgot" | "sent" | "expired" | "used" | "invalid";

function Field(p: {
  id: string; label: string; value: string; onChange?: (v: string) => void; type?: string; ro?: boolean; lock?: boolean;
  ac?: string; err?: string | null; hint?: string; shown?: boolean; onEye?: () => void;
}) {
  return (
    <div className={`f ${p.err ? "bad" : ""}`}>
      <label htmlFor={p.id}>{p.label}</label>
      <div className="ib">
        {p.lock ? <Ic n="lock" c="lk" /> : null}
        <input
          id={p.id}
          type={p.type || "text"}
          value={p.value}
          readOnly={p.ro}
          autoComplete={p.ac}
          aria-invalid={p.err ? true : undefined}
          aria-describedby={p.err ? `${p.id}-e` : undefined}
          onChange={(e) => p.onChange?.(e.target.value)}
        />
        {p.onEye ? (
          <button type="button" className="eye" onClick={p.onEye} aria-label={`${p.shown ? "Hide" : "Show"} password`} aria-pressed={!!p.shown}>
            <Ic n={p.shown ? "eyeoff" : "eye"} />
            <span>{p.shown ? "Hide" : "Show"}</span>
          </button>
        ) : null}
      </div>
      {p.err ? <p className="fe" id={`${p.id}-e`}><Ic n="alert" />{p.err}</p> : null}
      {p.hint ? <p className="fh">{p.hint}</p> : null}
    </div>
  );
}

function Btn(p: { label: string; busy?: boolean; busyLabel?: string; onClick?: () => void; submit?: boolean; disabled?: boolean }) {
  return (
    <button className="btn" type={p.submit ? "submit" : "button"} onClick={p.onClick} disabled={p.busy || p.disabled} aria-busy={p.busy || undefined}>
      {p.busy ? (<><span className="spin" aria-hidden="true" />{p.busyLabel || "Working…"}</>) : p.label}
    </button>
  );
}

export default function PortalAuth(props: PortalAuthProps) {
  const { mode, slug, token, api } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    setRoot(el.shadowRoot ?? el.attachShadow({ mode: "open" }));
  }, []);

  const [view, setView] = useState<View>(mode === "signin" ? "signin" : "loading");
  const [first, setFirst] = useState(props.firstName);
  const [email, setEmail] = useState(props.defaultEmail);
  const [staffType, setStaffType] = useState(props.staffType);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show1, setShow1] = useState(false);
  const [show2, setShow2] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [emErr, setEmErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (mode === "signin") return;
    const op = mode === "invite" ? "invite_open" : "reset_open";
    api<{ email: string; first_name: string; staff_type: string }>(op, { method: "POST", body: { slug, token } })
      .then((r) => {
        setEmail(r.email);
        setFirst(r.first_name || props.firstName);
        setStaffType(r.staff_type || props.staffType);
        setView(mode === "invite" ? "welcome" : "pw");
      })
      .catch((e) => {
        const m = e instanceof Error ? e.message : "";
        setView(m === "expired" ? "expired" : m === "used" ? "used" : "invalid");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const r1 = pw.length >= 8;
  const r2 = pw.length > 0 && pw === pw2;
  const art = roleArt(staffType);
  const roleName = RN[art] || "Team";
  const article = /^[aeiou]/i.test(roleName) ? "an" : "a";
  const validEmail = /\S+@\S+\.\S+/.test(email);

  const submitPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!r1) { setErr("short"); return; }
    if (!r2) { setErr("match"); return; }
    setBusy(true);
    setErr(null);
    try {
      const data = await api<AuthResult>(mode === "invite" ? "invite_accept" : "reset_accept", {
        method: "POST",
        body: { slug, token, password: pw, confirm: pw2 },
      });
      setBusy(false);
      setDone(true);
      setTimeout(() => props.onSignedIn(data), 1100);
    } catch (e2) {
      setBusy(false);
      const m = e2 instanceof Error ? e2.message : "";
      if (m === "expired" || m === "used" || m === "invalid") setView(m === "invalid" ? "invalid" : (m as View));
      else setErr(m || "Could not save your password. Try again.");
    }
  };

  const submitSignin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validEmail) { setEmErr("Enter your email, like name@example.com."); return; }
    setEmErr(null);
    if (!pw) return;
    setBusy(true);
    setErr(null);
    try {
      const data = await api<AuthResult>("login", { method: "POST", body: { slug, email, password: pw } });
      props.onSignedIn(data);
    } catch {
      setBusy(false);
      setErr("wrong");
    }
  };

  const submitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validEmail) { setEmErr("Enter your email, like name@example.com."); return; }
    setEmErr(null);
    setBusy(true);
    await api("forgot_request", { method: "POST", body: { slug, email } }).catch(() => null);
    setBusy(false);
    setView("sent");
  };

  const go = (v: View) => { setView(v); setErr(null); setEmErr(null); setBusy(false); };
  const steps = (cur: number) => (
    <ol className="stp" aria-label={`Setup, step ${cur + 1} of 3`}>
      {["Welcome", "Password", "Done"].map((l, j) => (
        <li key={l} className={j < cur ? "ok" : j === cur ? "on" : ""} aria-current={j === cur ? "step" : undefined}><i /><span>{l}</span></li>
      ))}
    </ol>
  );
  const showSteps = mode === "invite";
  const pwForm = (
    <form onSubmit={submitPw} noValidate>
      <Field id="p1" label="New password" value={pw} onChange={setPw} type={show1 ? "text" : "password"} ac="new-password" shown={show1} onEye={() => setShow1(!show1)} />
      <Field
        id="p2" label="Confirm password" value={pw2} onChange={(v) => { setPw2(v); if (err === "match" && v === pw) setErr(null); }}
        type={show2 ? "text" : "password"} ac="new-password" shown={show2} onEye={() => setShow2(!show2)}
        err={err === "match" ? "These don’t match yet. Try typing the second one again." : err === "short" ? "Your password needs at least 8 characters." : err && err !== "wrong" ? err : null}
      />
      <ul className="rules" aria-live="polite">
        {[[r1, "At least 8 characters"], [r2, "Both passwords match"]].map(([ok, t]) => (
          <li key={String(t)} className={ok ? "ok" : ""}><Ic n={ok ? "check" : "circ"} /><span>{String(t)}</span><span className="sr">{ok ? "Done" : "Not yet"}</span></li>
        ))}
      </ul>
      <Btn submit label={mode === "invite" ? "Create password" : "Save new password"} busy={busy} busyLabel="Saving…" />
    </form>
  );

  let card: React.ReactNode = null;
  if (done) {
    card = (
      <div className="done" role="status">
        {showSteps ? steps(2) : null}
        <span className="dk"><Ic n="check" /></span><h1>You’re in</h1><p className="ctx">Opening your portal…</p>
      </div>
    );
  } else if (view === "loading") {
    card = <p className="ctx">Opening your link…</p>;
  } else if (view === "welcome") {
    card = (
      <>
        {steps(0)}
        <h1>Welcome, {first}</h1>
        <p className="ctx">You’re joining Mandel Realty Group as {article} {roleName}.</p>
        <Field id="em" label="Your email" value={email} ro lock hint="This is the email your invite was sent to." />
        <Btn label="Continue" onClick={() => setView("pw")} />
      </>
    );
  } else if (view === "pw") {
    card = (
      <>
        {showSteps ? steps(1) : null}
        <h1>{mode === "invite" ? "Choose your password" : "Choose a new password"}</h1>
        <p className="ctx">You’ll use it with {email} every time you sign in.</p>
        {pwForm}
      </>
    );
  } else if (view === "signin") {
    card = (
      <>
        <h1>Sign in</h1>
        <p className="ctx">Welcome back to the Mandel Realty Group team portal.</p>
        <form onSubmit={submitSignin} noValidate>
          <Field id="se" label="Email" value={email} onChange={setEmail} type="email" ac="email" err={emErr} />
          <Field id="sp" label="Password" value={pw} onChange={setPw} type={show1 ? "text" : "password"} ac="current-password" shown={show1} onEye={() => setShow1(!show1)} err={err === "wrong" ? "That password doesn’t match this email. Try again, or reset it below." : null} />
          <Btn submit label="Sign in" busy={busy} busyLabel="Signing in…" />
        </form>
        <p className="alt"><button className="ln" type="button" onClick={() => go("forgot")}>Forgot your password?</button></p>
      </>
    );
  } else if (view === "forgot") {
    card = (
      <>
        <h1>Reset your password</h1>
        <p className="ctx">Enter your work email and we’ll send you a link.</p>
        <form onSubmit={submitForgot} noValidate>
          <Field id="fe" label="Email" value={email} onChange={setEmail} type="email" ac="email" err={emErr} />
          <Btn submit label="Send reset link" busy={busy} busyLabel="Sending…" />
        </form>
        <p className="alt"><button className="ln" type="button" onClick={() => go("signin")}>Back to sign in</button></p>
      </>
    );
  } else if (view === "sent") {
    card = (
      <>
        <span className="dk soft"><Ic n="mail" /></span>
        <h1>Check your email</h1>
        <p className="ctx">If that email has an account, we sent a link to reset your password. It works for 1 hour.</p>
        <p className="ctx sm">Nothing arrived after a few minutes? Check spam, or ask Shane or Ryan.</p>
        <Btn label="Back to sign in" onClick={() => go("signin")} />
      </>
    );
  } else if (view === "expired" || view === "invalid") {
    card = (
      <>
        <span className="dk soft"><Ic n="link" /></span>
        <h1>{view === "expired" ? "This link has expired" : "This link isn’t working"}</h1>
        <p className="ctx">{mode === "reset" ? "Reset links work for 1 hour. You can ask for a new one." : "Invite links work for 7 days. Ask Shane or Ryan for a new invite and we’ll send it to your email."}</p>
        {mode === "reset" ? (
          <Btn label="Send me a new link" onClick={() => go("forgot")} />
        ) : (
          <a className="btn" href="mailto:host@mandelrealtygroup.com?subject=New%20portal%20invite">Ask for a new invite</a>
        )}
        <p className="alt sm">Or email host@mandelrealtygroup.com. Already set up? <button className="ln" type="button" onClick={() => go("signin")}>Sign in</button></p>
      </>
    );
  } else if (view === "used") {
    card = (
      <>
        <span className="dk soft"><Ic n="link" /></span>
        <h1>This link has already been used</h1>
        <p className="ctx">Your portal is set up. Sign in with your email and the password you chose.</p>
        <Btn label="Go to sign in" onClick={() => go("signin")} />
        <p className="alt sm"><button className="ln" type="button" onClick={() => go("forgot")}>Forgot your password?</button></p>
      </>
    );
  }

  const shownArt = view === "signin" || view === "forgot" || view === "sent" ? roleArt(props.staffType) : art;

  return (
    <div ref={hostRef}>
      {root
        ? createPortal(
            <div className="root">
              <style>{PORTAL_AUTH_CSS}</style>
              <div className="pg">
                <section className="art" aria-label={RN[shownArt]}>
                  <div className="aw"><svg viewBox="0 0 400 380" role="img" aria-label={`${RN[shownArt]} illustration`} xmlns="http://www.w3.org/2000/svg" dangerouslySetInnerHTML={{ __html: ART[shownArt] }} /></div>
                  <p className="cap">{CAP[shownArt]}</p>
                </section>
                <main className="side">
                  <div className="card">
                    <div className="brand"><img src={PORTAL_LOGO} alt="" width={36} height={36} /><b>Mandel Realty Group</b></div>
                    {card}
                  </div>
                  <p className="foot">Need help? Ask Shane or Ryan, or email host@mandelrealtygroup.com</p>
                </main>
              </div>
            </div>,
            root,
          )
        : null}
    </div>
  );
}
