import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User } from "../models/User.js";
import { Restaurant } from "../models/Restaurant.js";
import { config } from "../config.js";
import {
  clearAuthCookies,
  isOrganizationAuthRequest,
  requireAuth,
  setAuthCookies,
  signAccess,
  signRefresh,
  type AuthedRequest,
} from "../middleware/auth.js";
import { UnauthorizedError } from "../utils/errors.js";
import { writeAudit } from "../middleware/audit.js";

export const authRouter = Router();

authRouter.post("/login", async (req, res, next) => {
  try {
    const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await User.findOne({ email: body.email.toLowerCase() });
    if (!user || !user.active) throw new UnauthorizedError("Invalid credentials");
    const restaurant = user.restaurantId ? await Restaurant.findOne({ _id: user.restaurantId, active: true }) : null;
    if (!user.platformOwner && !restaurant) throw new UnauthorizedError("Restaurant workspace unavailable");
    if (user.platformOwner && user.restaurantId) throw new UnauthorizedError("Invalid platform owner account");
    const ok = await bcrypt.compare(body.password, user.passwordHash);
    if (!ok) throw new UnauthorizedError("Invalid credentials");
    const access = signAccess({ id: user.id, email: user.email, role: user.role });
    const refresh = signRefresh({ id: user.id });
    setAuthCookies(req, res, access, refresh);
    if (restaurant) {
      await writeAudit(
        { tenantId: restaurant.id, user: { id: user.id, email: user.email } } as AuthedRequest,
        "auth.login",
        "user",
        { role: user.role },
      );
    }
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        platformOwner: user.platformOwner,
        restaurant: restaurant ? { id: restaurant.id, name: restaurant.name, location: restaurant.location } : null,
      },
    });
  } catch (e) {
    next(e);
  }
});

authRouter.post("/refresh", async (req, res, next) => {
  try {
    const tokenName = isOrganizationAuthRequest(req) ? "orgRefreshToken" : "refreshToken";
    const token = req.cookies?.[tokenName] as string | undefined;
    if (!token) throw new UnauthorizedError();
    const payload = jwt.verify(token, config.refreshSecret) as { sub: string; typ: string };
    if (payload.typ !== "refresh") throw new UnauthorizedError();
    const user = await User.findById(payload.sub);
    if (!user || !user.active) throw new UnauthorizedError();
    const restaurant = user.restaurantId ? await Restaurant.findOne({ _id: user.restaurantId, active: true }) : null;
    if (!user.platformOwner && !restaurant) throw new UnauthorizedError();
    if (user.platformOwner && user.restaurantId) throw new UnauthorizedError();
    const access = signAccess({ id: user.id, email: user.email, role: user.role });
    const refresh = signRefresh({ id: user.id });
    setAuthCookies(req, res, access, refresh);
    res.json({ ok: true });
  } catch (e) {
    next(new UnauthorizedError("Session expired"));
  }
});

authRouter.post("/logout", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    clearAuthCookies(req, res);
    if (req.tenantId) await writeAudit(req, "auth.logout", "user");
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

authRouter.get("/me", requireAuth, async (req: AuthedRequest, res) => {
  const { restaurantId, restaurantName, restaurantLocation, ...user } = req.user!;
  res.json({
    user: {
      ...user,
      restaurantId,
      platformOwner: req.user!.platformOwner,
      restaurant: restaurantId ? { id: restaurantId, name: restaurantName, location: restaurantLocation } : null,
    },
  });
});
