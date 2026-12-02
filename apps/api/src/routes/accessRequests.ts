import { Router } from "express";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.js";
import { Restaurant } from "../models/Restaurant.js";
import { RestaurantAccessRequest } from "../models/RestaurantAccessRequest.js";

export const accessRequestsRouter = Router();

accessRequestsRouter.post("/", async (req, res, next) => {
  try {
    const body = z.object({
      restaurantName: z.string().trim().min(2).max(120),
      location: z.string().trim().min(2).max(160),
      ownerName: z.string().trim().max(120).default(""),
      adminName: z.string().trim().min(2).max(120),
      adminEmail: z.string().trim().email().transform((email) => email.toLowerCase()),
      password: z.string().min(12).max(128),
    }).parse(req.body);

    if (await User.exists({ email: body.adminEmail })) {
      return res.status(409).json({ error: "This email already has an account. Sign in instead." });
    }
    if (await RestaurantAccessRequest.exists({ adminEmail: body.adminEmail, status: { $in: ["pending", "approving"] } })) {
      return res.status(409).json({ error: "There is already a pending request for this email." });
    }

    const statusToken = randomBytes(32).toString("hex");
    const request = await RestaurantAccessRequest.create({
      restaurantName: body.restaurantName,
      location: body.location,
      ownerName: body.ownerName,
      adminName: body.adminName,
      adminEmail: body.adminEmail,
      passwordHash: await bcrypt.hash(body.password, 12),
      statusTokenHash: createHash("sha256").update(statusToken).digest("hex"),
      statusTokenExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      status: "pending",
    });
    res.status(201).json({ request: { id: request.id, status: request.status, statusToken, adminEmail: request.adminEmail } });
  } catch (e) {
    next(e);
  }
});

accessRequestsRouter.get("/:id/status", async (req, res, next) => {
  try {
    const statusToken = req.header("x-request-token") || "";
    const request = await RestaurantAccessRequest.findById(req.params.id).select("+statusTokenHash");
    if (!request || !request.statusTokenHash || request.statusTokenExpiresAt.getTime() < Date.now()) {
      return res.status(404).json({ error: "Request status link is invalid or expired." });
    }
    const suppliedHash = createHash("sha256").update(statusToken).digest("hex");
    const savedHash = Buffer.from(request.statusTokenHash, "hex");
    const givenHash = Buffer.from(suppliedHash, "hex");
    if (savedHash.length !== givenHash.length || !timingSafeEqual(savedHash, givenHash)) {
      return res.status(404).json({ error: "Request status link is invalid or expired." });
    }
    const restaurant = request.restaurantId ? await Restaurant.findById(request.restaurantId).select("name location").lean() : null;
    res.json({ status: request.status, adminEmail: request.adminEmail, restaurant });
  } catch (e) {
    next(e);
  }
});
