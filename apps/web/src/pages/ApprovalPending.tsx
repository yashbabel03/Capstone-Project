import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChefHat, CircleCheck, Clock3 } from "lucide-react";

type RequestStatus = "pending" | "approving" | "approved" | "rejected";

export function ApprovalPending() {
  const [params] = useSearchParams();
  const requestId = params.get("id") || sessionStorage.getItem("restaurantops:last-access-request") || "";
  const token = requestId ? sessionStorage.getItem(`restaurantops:access-request:${requestId}`) || "" : "";
  const [status, setStatus] = useState<RequestStatus | "checking" | "unavailable">("checking");
  const [email, setEmail] = useState(requestId ? sessionStorage.getItem(`restaurantops:access-email:${requestId}`) || "" : "");
  const [restaurant, setRestaurant] = useState<{ name: string; location: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!requestId || !token) {
      setStatus("unavailable");
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function checkStatus() {
      try {
        const response = await fetch(`/api/access-requests/${encodeURIComponent(requestId)}/status`, {
          credentials: "include",
          headers: { "x-request-token": token },
        });
        const result = await response.json().catch(() => ({}));
        if (response.status === 429) {
          if (!active) return;
          setError("Status checks are temporarily rate-limited. Retrying shortly.");
          timer = setTimeout(checkStatus, 30_000);
          return;
        }
        if (!response.ok) throw new Error(result.error || "Could not check request status");
        if (!active) return;
        setStatus(result.status as RequestStatus);
        setEmail(result.adminEmail || "");
        setRestaurant(result.restaurant || null);
        setError("");
        if (result.status === "pending" || result.status === "approving") timer = setTimeout(checkStatus, 15_000);
      } catch (e) {
        if (!active) return;
        setStatus("unavailable");
        setError(e instanceof Error ? e.message : "Could not check request status");
      }
    }
    void checkStatus();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [requestId, token]);

  const isApproved = status === "approved";
  const isRejected = status === "rejected";
  return (
    <div className="login">
      <section className="login-card" style={{ textAlign: "center" }}>
        <div style={{ width: 52, height: 52, borderRadius: 16, background: "var(--copper-gradient)", display: "grid", placeItems: "center", color: "#fff", margin: "0 auto 16px", boxShadow: "0 8px 24px rgba(224, 122, 56, 0.4)" }}><ChefHat size={30} /></div>
        <div className="brand-badge">RestaurantOps</div>
        {isApproved ? <CircleCheck size={38} color="var(--emerald)" style={{ marginTop: 20 }} /> : isRejected ? <h1 style={{ marginTop: 20 }}>Request declined</h1> : <Clock3 size={38} color="var(--amber)" style={{ marginTop: 20 }} />}
        {isApproved ? <h1>You're approved</h1> : !isRejected && <h1>{status === "unavailable" ? "Status unavailable" : "Approval pending"}</h1>}
        {isApproved ? (
          <p className="muted" style={{ marginTop: 10 }}>Your admin account for {restaurant ? `${restaurant.name} · ${restaurant.location}` : "your restaurant"} is active. Sign in with <strong>{email}</strong> and the password you chose.</p>
        ) : isRejected ? (
          <p className="muted" style={{ marginTop: 10 }}>The organization declined this access request. Contact the organization if you need more information.</p>
        ) : status === "unavailable" ? (
          <p className="muted" style={{ marginTop: 10 }}>{error || "This status link is unavailable. Use the same browser session where you submitted your request."}</p>
        ) : (
          <p className="muted" style={{ marginTop: 10 }}>The organization is reviewing your restaurant details. This page checks for updates automatically.</p>
        )}
        {isApproved ? <Link className="btn" to={`/login?email=${encodeURIComponent(email)}`} style={{ display: "inline-flex", justifyContent: "center", alignItems: "center", width: "100%", marginTop: 22, height: 48 }}>Go to sign in</Link> : <Link to="/login" className="muted" style={{ display: "inline-block", marginTop: 22, fontSize: 13 }}>Back to sign in</Link>}
      </section>
    </div>
  );
}
