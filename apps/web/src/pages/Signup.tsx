import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ChefHat } from "lucide-react";

type SignupForm = {
  restaurantName: string;
  location: string;
  ownerName: string;
  adminName: string;
  adminEmail: string;
  password: string;
};

const initialForm: SignupForm = {
  restaurantName: "",
  location: "",
  ownerName: "",
  adminName: "",
  adminEmail: "",
  password: "",
};

export function Signup() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const update = (field: keyof SignupForm, value: string) => setForm((current) => ({ ...current, [field]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/access-requests", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = response.status === 429
          ? "Too many signup attempts. Please wait before trying again."
          : result.error || "Could not submit the request";
        throw new Error(message);
      }
      const { id, statusToken, adminEmail } = result.request as { id: string; statusToken: string; adminEmail: string };
      sessionStorage.setItem("restaurantops:last-access-request", id);
      sessionStorage.setItem(`restaurantops:access-request:${id}`, statusToken);
      sessionStorage.setItem(`restaurantops:access-email:${id}`, adminEmail);
      navigate(`/approval-pending?id=${encodeURIComponent(id)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit the request");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ width: 52, height: 52, borderRadius: 16, background: "var(--copper-gradient)", display: "grid", placeItems: "center", color: "#fff", margin: "0 auto 16px", boxShadow: "0 8px 24px rgba(224, 122, 56, 0.4)" }}><ChefHat size={30} /></div>
          <div className="brand-badge">RestaurantOps</div>
          <h1>Create an admin account</h1>
          <p className="muted" style={{ fontSize: 13.5, marginTop: 8 }}>Your request needs organization approval before you can sign in.</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
          <input className="input" placeholder="Restaurant name" value={form.restaurantName} onChange={(e) => update("restaurantName", e.target.value)} minLength={2} maxLength={120} required />
          <input className="input" placeholder="Restaurant location" value={form.location} onChange={(e) => update("location", e.target.value)} minLength={2} maxLength={160} required />
          <input className="input" placeholder="Owner/contact name (optional)" value={form.ownerName} onChange={(e) => update("ownerName", e.target.value)} maxLength={120} />
          <input className="input" placeholder="Your name" value={form.adminName} onChange={(e) => update("adminName", e.target.value)} minLength={2} maxLength={120} required />
          <input className="input" type="email" placeholder="Admin email" value={form.adminEmail} onChange={(e) => update("adminEmail", e.target.value)} required autoComplete="email" />
          <input className="input" type="password" placeholder="Choose a password (12+ characters)" value={form.password} onChange={(e) => update("password", e.target.value)} minLength={12} maxLength={128} required autoComplete="new-password" />
        </div>
        {error && <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: "var(--radius-sm)", background: "var(--rose-bg)", border: "1px solid var(--rose-border)", color: "var(--rose)", fontSize: 13 }} role="alert">{error}</div>}
        <button className="btn" disabled={loading} style={{ width: "100%", marginTop: 20, height: 48, fontSize: 15 }}>{loading ? "Submitting…" : "Submit for approval"} <ArrowRight size={16} /></button>
        <p className="muted" style={{ textAlign: "center", marginTop: 16, fontSize: 13 }}>Already approved? <Link to="/login" style={{ color: "var(--copper-light)" }}>Sign in</Link></p>
      </form>
    </div>
  );
}
