export function organizationDashboardUrl() {
  // Separate Vercel projects use the configured organization site URL. The
  // /organization fallback remains for the existing combined local setup.
  if (import.meta.env.VITE_ORG_DASHBOARD_URL) return import.meta.env.VITE_ORG_DASHBOARD_URL;
  if (import.meta.env.DEV && window.location.port === "5173") return "http://127.0.0.1:5175";
  return "/organization/";
}
