import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, ChefHat, UserCircle2 } from "lucide-react";
import { useAuth } from "../lib/auth";
import { organizationDashboardUrl } from "../lib/urls";

const demos = [
  { role: "Admin", email: "wendy.h@example.net" },
  { role: "Manager", email: "walt.e@example.net" },
  { role: "Chef", email: "ivan.p@example.net" },
  { role: "Staff", email: "zoe.m@example.net" },
  { role: "Platform Owner", email: "owner@example.net" },
];

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") || "");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      const user = await login(email, password);
      if (user.platformOwner) {
        window.location.assign(organizationDashboardUrl());
      } else {
        nav("/");
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submitLogin}>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={{ width: 52, height: 52, borderRadius: 16, background: "var(--copper-gradient)", display: "grid", placeItems: "center", color: "#fff", margin: "0 auto 16px", boxShadow: "0 8px 24px rgba(224, 122, 56, 0.4)" }}><ChefHat size={30} /></div>
          <div className="brand-badge">Evidence-Grounded Ops</div>
          <h1>Sign in to RestaurantOps</h1>
          <p className="muted" style={{ fontSize: 13.5, marginTop: 8 }}>Sign in to your restaurant workspace.</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-sub)", marginBottom: 6 }}>Email</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@restaurant.com" required autoComplete="username" />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-sub)", marginBottom: 6 }}>Password</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required autoComplete="current-password" />
          </div>
        </div>
        {err && <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: "var(--radius-sm)", background: "var(--rose-bg)", border: "1px solid var(--rose-border)", color: "var(--rose)", fontSize: 13 }} role="alert">{err}</div>}
        <button className="btn" type="submit" disabled={loading} style={{ width: "100%", marginTop: 22, height: 48, fontSize: 15 }}>{loading ? "Signing in…" : "Sign in"} <ArrowRight size={16} /></button>
        <p className="muted" style={{ textAlign: "center", marginTop: 16, fontSize: 13 }}>New restaurant admin? <Link to="/signup" style={{ color: "var(--copper-light)" }}>Create an account</Link></p>
        <p className="muted" style={{ textAlign: "center", marginTop: 8, fontSize: 13 }}>Already requested access? <Link to="/approval-pending" style={{ color: "var(--copper-light)" }}>Check approval</Link></p>
        {import.meta.env.DEV && <>
          <div style={{ margin: "26px 0 14px", borderTop: "1px solid var(--border-subtle)", position: "relative" }}><span style={{ position: "absolute", top: "-10px", left: "50%", transform: "translateX(-50%)", background: "#191410", padding: "0 12px", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--text-muted)" }}>Demo accounts</span></div>
          <div className="demo">{demos.map((demo) => <button type="button" key={demo.email} onClick={() => { setEmail(demo.email); setPassword("Demo@1234!"); }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><div><strong style={{ display: "block", fontSize: 13.5, color: "var(--text-main)" }}>{demo.role}</strong><span className="mono muted" style={{ fontSize: 11.5 }}>{demo.email}</span></div><UserCircle2 size={18} color="var(--copper-light)" /></button>)}</div>
        </>}
      </form>
    </div>
  );
}
