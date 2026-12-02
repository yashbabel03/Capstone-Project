import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config, ROLE_RANK, type Role } from "../config.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import { User } from "../models/User.js";
import { Restaurant } from "../models/Restaurant.js";

export interface AuthedRequest extends Request {
  tenantId?: string;
  user?: {
    id: string;
    email: string;
    role: Role;
    name: string;
    department: string;
    restaurantId: string | null;
    restaurantName?: string;
    restaurantLocation?: string;
    platformOwner: boolean;
  };
}

export function requireRestaurant(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (!req.user?.restaurantId) return next(new ForbiddenError("This account is not assigned to a restaurant"));
  req.tenantId = req.user.restaurantId;
  next();
}

export function requirePlatformOwner(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (!req.user?.platformOwner) return next(new ForbiddenError("Platform owner access required"));
  next();
}

interface AccessPayload {
  sub: string;
  email: string;
  role: Role;
  typ: "access";
}

export function signAccess(user: { id: string; email: string; role: Role }) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, typ: "access" },
    config.accessSecret,
    { expiresIn: "20m" },
  );
}

export function signRefresh(user: { id: string }) {
  return jwt.sign({ sub: user.id, typ: "refresh" }, config.refreshSecret, { expiresIn: "7d" });
}

export function setAuthCookies(req: Request, res: Response, access: string, refresh: string) {
  const base = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
  };
  const names = authCookieNames(req);
  res.cookie(names.access, access, { ...base, maxAge: 20 * 60 * 1000, path: "/" });
  res.cookie(names.refresh, refresh, { ...base, maxAge: 7 * 24 * 60 * 60 * 1000, path: "/" });
}

export function isOrganizationAuthRequest(req: Request) {
  return req.header("x-restaurantops-scope") === "organization";
}

function authCookieNames(req: Request) {
  return isOrganizationAuthRequest(req)
    ? { access: "orgAccessToken", refresh: "orgRefreshToken" }
    : { access: "accessToken", refresh: "refreshToken" };
}

export function clearAuthCookies(req: Request, res: Response) {
  const names = authCookieNames(req);
  res.clearCookie(names.access, { path: "/" });
  res.clearCookie(names.refresh, { path: "/" });
}

export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[authCookieNames(req).access] as string | undefined;
    if (!token) throw new UnauthorizedError();
    const payload = jwt.verify(token, config.accessSecret) as AccessPayload;
    if (payload.typ !== "access") throw new UnauthorizedError();
    const user = await User.findById(payload.sub);
    if (!user || !user.active) throw new UnauthorizedError("Account disabled");
    const restaurant = user.restaurantId ? await Restaurant.findOne({ _id: user.restaurantId, active: true }) : null;
    if (!user.platformOwner && !restaurant) throw new UnauthorizedError("Restaurant workspace unavailable");
    if (user.platformOwner && user.restaurantId) throw new UnauthorizedError("Platform owner accounts cannot belong to a restaurant");
    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      department: user.department,
      restaurantId: user.restaurantId ? String(user.restaurantId) : null,
      restaurantName: restaurant?.name,
      restaurantLocation: restaurant?.location,
      platformOwner: user.platformOwner,
    };
    if (restaurant) req.tenantId = restaurant.id;
    next();
  } catch (err) {
    next(err instanceof UnauthorizedError ? err : new UnauthorizedError("Invalid session"));
  }
}

export function requireRole(...roles: Role[]) {
  const min = Math.min(...roles.map((r) => ROLE_RANK[r]));
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new UnauthorizedError());
    if (req.user.platformOwner || ROLE_RANK[req.user.role] < min) return next(new ForbiddenError());
    next();
  };
}
