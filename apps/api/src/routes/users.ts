import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.js";
import { requireAuth, requireRestaurant, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { writeAudit } from "../middleware/audit.js";

export const usersRouter = Router();
usersRouter.use(requireAuth, requireRestaurant);

usersRouter.get("/directory", requireRole("manager"), async (req: AuthedRequest, res, next) => {
  try {
    const users = await User.find({ restaurantId: req.tenantId, active: true }).select("name email role department").sort({ name: 1 });
    res.json({ users });
  } catch (e) {
    next(e);
  }
});

usersRouter.use(requireRole("admin"));

usersRouter.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const users = await User.find({ restaurantId: req.tenantId }).select("-passwordHash").sort({ name: 1 });
    res.json({ users });
  } catch (e) {
    next(e);
  }
});

usersRouter.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(8),
        role: z.enum(["manager", "chef", "staff"]),
        department: z.string().default("kitchen"),
      })
      .parse(req.body);
    const passwordHash = await bcrypt.hash(body.password, 12);
    const user = await User.create({ ...body, email: body.email.toLowerCase(), passwordHash, restaurantId: req.tenantId });
    await writeAudit(req, "user.create", "user", { email: user.email, role: user.role });
    res.status(201).json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (e) {
    next(e);
  }
});

usersRouter.patch("/:id/status", async (req: AuthedRequest, res, next) => {
  try {
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    if (req.params.id === req.user!.id && !active) {
      return res.status(409).json({ error: "You cannot deactivate your own account." });
    }
    const user = await User.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!user) return res.status(404).json({ error: "User not found." });
    if (user.role === "admin") return res.status(409).json({ error: "The restaurant admin account cannot be deactivated here." });
    user.active = active;
    await user.save();
    await writeAudit(req, active ? "user.activate" : "user.deactivate", "user", { id: user.id, email: user.email });
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active } });
  } catch (e) {
    next(e);
  }
});
