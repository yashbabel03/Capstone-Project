import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../../.env") });
dotenv.config();

const env = process.env.NODE_ENV ?? "development";
const accessSecret = process.env.JWT_ACCESS_SECRET ?? "dev-access";
const refreshSecret = process.env.JWT_REFRESH_SECRET ?? "dev-refresh";
const internalAiKey = process.env.INTERNAL_AI_KEY ?? "dev-internal";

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
  port: Number(process.env.API_PORT ?? 4000),
  mongoUri: process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/restaurantops",
  webOrigins: (process.env.WEB_ORIGIN ?? "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5175,http://localhost:5175").split(",").map((origin) => origin.trim()).filter(Boolean),
  accessSecret,
  refreshSecret,
  cookieSecure: process.env.COOKIE_SECURE === "true",
  aiUrl: process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8002",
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

export const ROLES = ["admin", "manager", "chef", "staff"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_RANK: Record<Role, number> = {
  staff: 1,
  chef: 2,
  manager: 3,
  admin: 4,
};
