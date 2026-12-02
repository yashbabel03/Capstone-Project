import { useEffect, useState } from "react";
import { api, type RestaurantSummary } from "../lib/api";
import { useAuth } from "../lib/auth";

export function PlatformPage() {
  const { logout } = useAuth();
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [form, setForm] = useState({
    name: "",
    location: "",
    ownerName: "",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadRestaurants() {
    setRestaurants((await api.restaurants()).restaurants);
  }

  useEffect(() => {
    loadRestaurants().catch((e) => setError(e instanceof Error ? e.message : "Could not load restaurants"));
  }, []);

  return (
    <div className="page-wrap">
      <div className="row space" style={{ alignItems: "flex-start" }}>
        <div>
          <small className="mono muted">PLATFORM OWNER</small>
          <h2>Restaurant workspaces</h2>
          <p className="muted">Each location gets its own data and exactly one restaurant admin account.</p>
        </div>
        <button className="btn ghost" onClick={() => logout()}>Sign out</button>
      </div>

      <form
        className="card grid"
        onSubmit={async (e) => {
          e.preventDefault();
          setMessage("");
          setError("");
          try {
            const result = await api.createRestaurant(form);
            setMessage(`Workspace created for ${result.restaurant.name} · ${result.restaurant.location}. Admin login: ${result.admin.email}`);
            setForm({ name: "", location: "", ownerName: "", adminName: "", adminEmail: "", adminPassword: "" });
            await loadRestaurants();
          } catch (ex) {
            setError(ex instanceof Error ? ex.message : "Workspace creation failed");
          }
        }}
      >
        <strong>Create a restaurant after approving its access</strong>
        <div className="grid grid-3">
          <input className="input" placeholder="Restaurant name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <input className="input" placeholder="Location (e.g. Pune, Baner)" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} required />
          <input className="input" placeholder="Owner/contact name (optional)" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
        </div>
        <strong>First and only restaurant admin</strong>
        <div className="grid grid-3">
          <input className="input" placeholder="Admin name" value={form.adminName} onChange={(e) => setForm({ ...form, adminName: e.target.value })} required />
          <input className="input" type="email" placeholder="Admin email" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} required />
          <input className="input" type="password" minLength={12} placeholder="Initial password (12+ characters)" value={form.adminPassword} onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} required />
        </div>
        <button className="btn" type="submit">Create isolated workspace</button>
        {message && <p className="muted" role="status">{message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>

      <section className="card" style={{ marginTop: 18 }}>
        <h3>Registered restaurants</h3>
        {restaurants.length === 0 ? <p className="muted">No restaurant workspaces yet.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Restaurant</th><th>Location</th><th>Owner/contact</th><th>Restaurant admin</th></tr></thead>
              <tbody>
                {restaurants.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td><td>{r.location}</td><td>{r.ownerName || "—"}</td>
                    <td>{r.admin ? `${r.admin.name} · ${r.admin.email}` : "Admin not assigned"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
