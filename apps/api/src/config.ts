import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env.NODE_ENV ?? "development";
const rootEnvPath = path.resolve(here, "../../../.env");
dotenv.config({ path: rootEnvPath });
dotenv.config();

// Keep the local API and AI process on one shared key even if the shell has a
// stale INTERNAL_AI_KEY exported from an earlier run.
const localInternalAiKey = env !== "production" && fs.existsSync(rootEnvPath)
  ? dotenv.parse(fs.readFileSync(rootEnvPath, "utf8")).INTERNAL_AI_KEY
  : undefined;

const accessSecret = process.env.JWT_ACCESS_SECRET ?? "dev-access";
const refreshSecret = process.env.JWT_REFRESH_SECRET ?? "dev-refresh";
const internalAiKey = localInternalAiKey || process.env.INTERNAL_AI_KEY || "dev-internal";

if (env === "production") {
  const weak = [
    ["JWT_ACCESS_SECRET", accessSecret, "dev-access"],
    ["JWT_REFRESH_SECRET", refreshSecret, "dev-refresh"],
    ["INTERNAL_AI_KEY", internalAiKey, "dev-internal"],
  ].filter(([, value, developmentDefault]) => value === developmentDefault || value.length < 32);
  if (weak.length) {
    throw new Error(`Production requires unique secrets of at least 32 characters: ${weak.map(([name]) => name).join(", ")}`);
  }
  if (process.env.COOKIE_SECURE !== "true") {
    throw new Error("Production requires COOKIE_SECURE=true so authentication cookies are sent only over HTTPS.");
  }
}

export const config = {
  env,
  // Render supplies PORT; API_PORT remains the local/Compose override.
  port: Number(process.env.PORT || process.env.API_PORT || 4000),
  mongoUri: process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/restaurantops",
  webOrigins: (process.env.WEB_ORIGIN ?? "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5175,http://localhost:5175").split(",").map((origin) => origin.trim()).filter(Boolean),
  accessSecret,
  refreshSecret,
  cookieSecure: process.env.COOKIE_SECURE === "true",
  aiUrl: normalizeServiceUrl(process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8002"),
  internalAiKey,
  platformOwnerEmail: process.env.PLATFORM_OWNER_EMAIL ?? "",
  platformOwnerPassword: process.env.PLATFORM_OWNER_PASSWORD ?? "",
  uploadDir: resolveFromRoot(process.env.UPLOAD_DIR, "data/uploads"),
};

function resolveFromRoot(value: string | undefined, fallback: string) {
  const root = path.resolve(here, "../../..");
  if (!value) return path.join(root, fallback);
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

function normalizeServiceUrl(value: string) {
  return /^https?:\/\//i.test(value) ? value : `http://${value}`;
}

export const ROLES = ["admin", "manager", "chef", "staff"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_RANK: Record<Role, number> = {
  staff: 1,
  chef: 2,
  manager: 3,
  admin: 4,
};
