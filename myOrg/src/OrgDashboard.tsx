import { useCallback, useEffect, useState } from "react";

type OrgUser = { id: string; name: string; email: string; platformOwner?: boolean };
type AccessRequest = {
  _id: string;
  restaurantName: string;
  location: string;
  ownerName: string;
  adminName: string;
  adminEmail: string;
  status: "pending" | "approving" | "approved" | "rejected";
  submittedAt: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const send = () => fetch(path, {
    credentials: "include",
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}), "x-restaurantops-scope": "organization" },
  });
  let response = await send();
  if (response.status === 401 && path !== "/api/auth/login" && path !== "/api/auth/refresh") {
    const refreshed = await fetch("/api/auth/refresh", { method: "POST", credentials: "include", headers: { "x-restaurantops-scope": "organization" } });
    if (refreshed.ok) response = await send();
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

export function OrgDashboard() {
  const [user, setUser] = useState<OrgUser | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadRequests = useCallback(async () => {
    const result = await api<{ requests: AccessRequest[] }>("/api/platform/access-requests");
    setRequests(result.requests);
  }, []);

  useEffect(() => {
    api<{ user: OrgUser }>("/api/auth/me")
      .then(async ({ user: current }) => {
        if (!current.platformOwner) throw new Error("This account cannot access the organization dashboard.");
        setUser(current);
        await loadRequests();
      })
      .catch(() => setUser(null));
  }, [loadRequests]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      loadRequests().catch((e) => setError(e instanceof Error ? e.message : "Could not refresh requests"));
    }, 10000);
    return () => window.clearInterval(timer);
  }, [user, loadRequests]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ user: OrgUser }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (!result.user.platformOwner) {
        await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
        throw new Error("Use the organization platform-owner account to sign in here.");
      }
      setUser(result.user);
      await loadRequests();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  async function decide(request: AccessRequest, action: "approve" | "reject") {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await api<{ restaurant?: { name: string; location: string }; admin?: { email: string } }>(
        `/api/platform/access-requests/${request._id}/${action}`,
        { method: "POST" },
      );
      if (action === "approve" && result.restaurant && result.admin) {
        setNotice(`Approved: ${result.restaurant.name} · ${result.restaurant.location}. ${result.admin.email} can now sign in with the password they chose.`);
      } else {
        setNotice(`Declined the request from ${request.adminEmail}.`);
      }
      await loadRequests();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update request");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    setRequests([]);
  }

  if (!user) {
    return (
      <main className="org-shell org-login-shell">
        <form className="org-card org-login" onSubmit={signIn}>
          <div className="org-mark">RO</div>
          <p className="org-eyebrow">RESTAURANTOPS · ORGANIZATION</p>
          <h1>Sign in</h1>
          <p className="org-muted">Sign in with the platform-owner account to review restaurant access.</p>
          {import.meta.env.DEV && <aside className="org-demo">
            <div><strong>Development demo account</strong><span>Email: <code>owner@example.net</code></span><span>Password: <code>Demo@1234!</code></span></div>
            <button type="button" className="org-secondary" onClick={() => { setEmail("owner@example.net"); setPassword("Demo@1234!"); }}>Use demo account</button>
          </aside>}
          {error && <div className="org-alert error">{error}</div>}
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
          <button className="org-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
      </main>
    );
  }

  const visible = filter === "pending" ? requests.filter((item) => item.status === "pending") : requests;
  const pendingCount = requests.filter((item) => item.status === "pending").length;

  return (
    <main className="org-shell">
      <header className="org-header">
        <div><p className="org-eyebrow">RESTAURANTOPS · ORGANIZATION</p><h1>Access requests</h1><p className="org-muted">Review requests for new restaurant workspaces and their first admin account.</p></div>
        <div className="org-user"><span>{user.name}</span><button className="org-secondary" onClick={signOut}>Sign out</button></div>
      </header>
      <section className="org-toolbar">
        <div className="org-tabs"><button className={filter === "pending" ? "active" : ""} onClick={() => setFilter("pending")}>Pending <b>{pendingCount}</b></button><button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All requests</button></div>
        <button className="org-secondary" onClick={() => loadRequests().catch((e) => setError(e.message))}>Refresh</button>
      </section>
      {notice && <div className="org-alert success">{notice}</div>}
      {error && <div className="org-alert error">{error}</div>}
      <section className="org-list">
        {visible.length === 0 ? <div className="org-empty">{filter === "pending" ? "No pending requests." : "No requests yet."}</div> : visible.map((item) => (
          <article className="org-request" key={item._id}>
            <div className="org-request-main">
              <div className="org-request-title"><h2>{item.restaurantName}</h2><span className={`org-status ${item.status}`}>{item.status}</span></div>
              <p className="org-location">{item.location}{item.ownerName ? ` · ${item.ownerName}` : ""}</p>
              <div className="org-admin"><strong>{item.adminName}</strong><span>{item.adminEmail}</span></div>
              <small className="org-muted">Submitted {new Date(item.submittedAt).toLocaleString()}</small>
            </div>
            {item.status === "pending" && <div className="org-actions"><button className="org-primary" disabled={busy} onClick={() => decide(item, "approve")}>Approve workspace</button><button className="org-secondary danger" disabled={busy} onClick={() => decide(item, "reject")}>Decline</button></div>}
          </article>
        ))}
      </section>
    </main>
  );
}
