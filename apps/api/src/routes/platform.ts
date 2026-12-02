import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { Restaurant } from "../models/Restaurant.js";
import { Sensor } from "../models/Sensor.js";
import { User } from "../models/User.js";
import { RestaurantAccessRequest } from "../models/RestaurantAccessRequest.js";
import { AppError } from "../utils/errors.js";
import { requireAuth, requirePlatformOwner, type AuthedRequest } from "../middleware/auth.js";
import { writeAudit } from "../middleware/audit.js";

export const platformRouter = Router();
platformRouter.use(requireAuth, requirePlatformOwner);

platformRouter.get("/access-requests", async (_req, res, next) => {
  try {
    const requests = await RestaurantAccessRequest.find()
      .select("-passwordHash")
      .sort({ submittedAt: -1 })
      .limit(200)
      .lean();
    res.json({ requests });
  } catch (e) {
    next(e);
  }
});

platformRouter.post("/access-requests/:id/approve", async (req: AuthedRequest, res, next) => {
  let restaurantId: string | undefined;
  let adminId: string | undefined;
  let requestId: string | undefined;
  try {
    const accessRequest = await RestaurantAccessRequest.findOneAndUpdate(
      { _id: req.params.id, status: "pending" },
      { $set: { status: "approving" } },
      { new: true },
    ).select("+passwordHash");
    if (!accessRequest) throw new AppError(409, "This request is no longer pending", "NOT_PENDING");
    requestId = accessRequest.id;

    if (await User.exists({ email: accessRequest.adminEmail })) {
      throw new AppError(409, "This email already has an account", "DUPLICATE_EMAIL");
    }

    const restaurant = await Restaurant.create({
      slug: randomUUID(),
      name: accessRequest.restaurantName,
      location: accessRequest.location,
      ownerName: accessRequest.ownerName,
      active: true,
    });
    restaurantId = restaurant.id;
    const admin = await User.create({
      name: accessRequest.adminName,
      email: accessRequest.adminEmail,
      passwordHash: accessRequest.passwordHash,
      role: "admin",
      department: "office",
      active: true,
      platformOwner: false,
      restaurantId: restaurant._id,
    });
    adminId = admin.id;
    await Sensor.create([
      { restaurantId: restaurant._id, sensorId: "WALK-IN-FZ-01", name: "Walk-in freezer", location: "Kitchen rear, left of prep", unit: "°C", value: -20, minSafe: -24, maxSafe: -18, status: "ok" },
      { restaurantId: restaurant._id, sensorId: "WALK-IN-CL-01", name: "Walk-in cooler", location: "Kitchen rear, right of prep", unit: "°C", value: 2.4, minSafe: 0, maxSafe: 4, status: "ok" },
    ]);

    const approved = await RestaurantAccessRequest.findOneAndUpdate(
      { _id: accessRequest._id, status: "approving" },
      { $set: { status: "approved", restaurantId: restaurant._id, reviewedBy: req.user!.id, reviewedAt: new Date() }, $unset: { passwordHash: 1 } },
      { new: true },
    ).select("-passwordHash");
    if (!approved) throw new AppError(409, "Could not finalize approval", "APPROVAL_FAILED");

    await writeAudit(
      { tenantId: restaurant.id, user: { id: req.user!.id, email: req.user!.email } } as AuthedRequest,
      "restaurant.access_request_approved",
      "restaurant",
      { name: restaurant.name, location: restaurant.location, adminEmail: admin.email },
    );
    res.json({ request: approved, restaurant: { id: restaurant.id, name: restaurant.name, location: restaurant.location }, admin: { name: admin.name, email: admin.email } });
  } catch (e) {
    if (restaurantId) await Sensor.deleteMany({ restaurantId });
    if (adminId) await User.deleteOne({ _id: adminId });
    if (restaurantId) await Restaurant.deleteOne({ _id: restaurantId });
    if (requestId) await RestaurantAccessRequest.updateOne({ _id: requestId, status: "approving" }, { $set: { status: "pending" }, $unset: { reviewedBy: 1, reviewedAt: 1 } });
    next(e);
  }
});

platformRouter.post("/access-requests/:id/reject", async (req: AuthedRequest, res, next) => {
  try {
    const rejected = await RestaurantAccessRequest.findOneAndUpdate(
      { _id: req.params.id, status: "pending" },
      { $set: { status: "rejected", reviewedBy: req.user!.id, reviewedAt: new Date() }, $unset: { passwordHash: 1 } },
      { new: true },
    ).select("-passwordHash");
    if (!rejected) throw new AppError(409, "This request is no longer pending", "NOT_PENDING");
    res.json({ request: rejected });
  } catch (e) {
    next(e);
  }
});

platformRouter.get("/restaurants", async (_req, res, next) => {
  try {
    const restaurants = await Restaurant.find().sort({ createdAt: -1 }).lean();
    const admins = await User.find({ restaurantId: { $in: restaurants.map((r) => r._id) }, role: "admin" })
      .select("restaurantId name email")
      .lean();
    const byRestaurant = new Map(admins.map((admin) => [String(admin.restaurantId), admin]));
    res.json({
      restaurants: restaurants.map((restaurant) => ({
        id: String(restaurant._id),
        name: restaurant.name,
        location: restaurant.location,
        ownerName: restaurant.ownerName,
        active: restaurant.active,
        admin: byRestaurant.get(String(restaurant._id))
          ? {
              name: byRestaurant.get(String(restaurant._id))!.name,
              email: byRestaurant.get(String(restaurant._id))!.email,
            }
          : null,
      })),
    });
  } catch (e) {
    next(e);
  }
});

platformRouter.post("/restaurants", async (req: AuthedRequest, res, next) => {
  let restaurantId: string | undefined;
  let adminId: string | undefined;
  try {
    const body = z
      .object({
        name: z.string().trim().min(2).max(120),
        location: z.string().trim().min(2).max(160),
        ownerName: z.string().trim().max(120).default(""),
        adminName: z.string().trim().min(2).max(120),
        adminEmail: z.string().email().transform((email) => email.toLowerCase()),
        adminPassword: z.string().min(12).max(128),
      })
      .parse(req.body);

    const restaurant = await Restaurant.create({
      slug: randomUUID(),
      name: body.name,
      location: body.location,
      ownerName: body.ownerName,
      active: true,
    });
    restaurantId = restaurant.id;

    const passwordHash = await bcrypt.hash(body.adminPassword, 12);
    const admin = await User.create({
      name: body.adminName,
      email: body.adminEmail,
      passwordHash,
      role: "admin",
      department: "office",
      active: true,
      platformOwner: false,
      restaurantId: restaurant._id,
    });
    adminId = admin.id;
    await Sensor.create([
      {
        restaurantId: restaurant._id,
        sensorId: "WALK-IN-FZ-01",
        name: "Walk-in freezer",
        location: "Kitchen rear, left of prep",
        unit: "°C",
        value: -20,
        minSafe: -24,
        maxSafe: -18,
        status: "ok",
      },
      {
        restaurantId: restaurant._id,
        sensorId: "WALK-IN-CL-01",
        name: "Walk-in cooler",
        location: "Kitchen rear, right of prep",
        unit: "°C",
        value: 2.4,
        minSafe: 0,
        maxSafe: 4,
        status: "ok",
      },
    ]);
    await writeAudit(
      {
        tenantId: restaurant.id,
        user: { id: req.user!.id, email: req.user!.email },
      } as AuthedRequest,
      "restaurant.workspace_created",
      "restaurant",
      { name: restaurant.name, location: restaurant.location, adminEmail: admin.email },
    );

    res.status(201).json({
      restaurant: { id: restaurant.id, name: restaurant.name, location: restaurant.location },
      admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
    });
  } catch (e) {
    if (restaurantId) await Sensor.deleteMany({ restaurantId });
    if (adminId) await User.deleteOne({ _id: adminId });
    if (restaurantId) await Restaurant.deleteOne({ _id: restaurantId });
    next(e);
  }
});
