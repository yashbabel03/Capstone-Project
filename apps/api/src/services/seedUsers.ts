import bcrypt from "bcryptjs";
import { AuditLog } from "../models/AuditLog.js";
import { Incident } from "../models/Incident.js";
import { KnowledgeDoc } from "../models/Document.js";
import { QueryLog } from "../models/QueryLog.js";
import { Restaurant } from "../models/Restaurant.js";
import { Sensor } from "../models/Sensor.js";
import { User } from "../models/User.js";
import { config } from "../config.js";

const LOCATIONS = [
  { slug: "restaurantops-pune-east", name: "RestaurantOps Demo Kitchen", location: "Pune East", ownerName: "Demo Owner" },
  { slug: "restaurantops-pune-west", name: "RestaurantOps Demo Kitchen", location: "Pune West", ownerName: "Demo Owner" },
];

const DEMO_USERS = [
  { name: "Asha Patel", email: "wendy.h@example.net", role: "admin" as const, department: "office", location: 0 },
  { name: "Marcus Chen", email: "walt.e@example.net", role: "manager" as const, department: "kitchen", location: 0 },
  { name: "Lila Romero", email: "ivan.p@example.net", role: "chef" as const, department: "kitchen", location: 0 },
  { name: "Jordan Blake", email: "zoe.m@example.net", role: "staff" as const, department: "kitchen", location: 0 },
  { name: "Samira Shah", email: "west.admin@example.net", role: "admin" as const, department: "office", location: 1 },
];

async function ensureRestaurant(data: (typeof LOCATIONS)[number]) {
  return Restaurant.findOneAndUpdate(
    { slug: data.slug },
    { $setOnInsert: { ...data, active: true } },
    { upsert: true, new: true },
  );
}

async function migrateLegacyWorkspace(defaultRestaurantId: string) {
  const unassignedAdmins = await User.countDocuments({ role: "admin", platformOwner: { $ne: true }, restaurantId: null });
  if (unassignedAdmins > 1) {
    throw new Error(
      `Found ${unassignedAdmins} unassigned restaurant admins. Assign/demote extras before migration; each restaurant can have exactly one admin.`,
    );
  }

  const tenant = { restaurantId: defaultRestaurantId };
  await User.updateMany({ platformOwner: { $ne: true }, restaurantId: null }, { $set: tenant });
  await KnowledgeDoc.updateMany({ restaurantId: null }, { $set: tenant });
  await Incident.updateMany({ restaurantId: null }, { $set: tenant });
  await QueryLog.updateMany({ restaurantId: null }, { $set: tenant });
  await AuditLog.updateMany({ restaurantId: null }, { $set: tenant });
  await Sensor.updateMany({ restaurantId: null }, { $set: tenant });

  // Older versions had globally unique codes/IDs. They must be scoped by restaurant now.
  for (const [collection, index] of [
    [KnowledgeDoc.collection, "code_1"],
    [Sensor.collection, "sensorId_1"],
  ] as const) {
    try {
      await collection.dropIndex(index);
    } catch {
      // The index is absent on a fresh database.
    }
  }
}

async function ensurePlatformOwner() {
  const email = (config.platformOwnerEmail || (config.env === "production" ? "" : "owner@example.net")).toLowerCase();
  const password = config.platformOwnerPassword || (config.env === "production" ? "" : "Demo@1234!");
  if (!email || !password) {
    if (config.env === "production") {
      const currentOwner = await User.exists({ platformOwner: true, active: true });
      if (!currentOwner) throw new Error("Set PLATFORM_OWNER_EMAIL and PLATFORM_OWNER_PASSWORD to create the initial platform owner.");
    }
    return;
  }
  if (config.env === "production" && (!config.platformOwnerEmail || !config.platformOwnerPassword)) {
    throw new Error("Production platform-owner credentials must be supplied through environment variables.");
  }

  const existing = await User.findOne({ email });
  if (existing) {
    if (!existing.platformOwner || existing.restaurantId) {
      throw new Error(`PLATFORM_OWNER_EMAIL ${email} is already used by a restaurant account.`);
    }
    return;
  }
  await User.create({
    name: "Platform Owner",
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "admin",
    department: "platform",
    active: true,
    platformOwner: true,
    restaurantId: null,
  });
}

export async function seedDemoData() {
  const existingRestaurantCount = await Restaurant.countDocuments();
  const legacyUserCount = await User.countDocuments({ platformOwner: { $ne: true } });
  let locations = LOCATIONS;

  if (config.env === "production") {
    locations = existingRestaurantCount === 0 && legacyUserCount > 0 ? [LOCATIONS[0]!] : [];
  }

  const restaurants = [];
  for (const location of locations) restaurants.push(await ensureRestaurant(location));

  const defaultRestaurant = restaurants.find((r) => r.slug === LOCATIONS[0]!.slug)
    ?? await Restaurant.findOne({ slug: LOCATIONS[0]!.slug });
  if (defaultRestaurant) {
    const [unassignedUsers, unassignedDocs, unassignedIncidents, unassignedQueries, unassignedAudits, unassignedSensors] = await Promise.all([
      User.countDocuments({ platformOwner: { $ne: true }, restaurantId: null }),
      KnowledgeDoc.countDocuments({ restaurantId: null }),
      Incident.countDocuments({ restaurantId: null }),
      QueryLog.countDocuments({ restaurantId: null }),
      AuditLog.countDocuments({ restaurantId: null }),
      Sensor.countDocuments({ restaurantId: null }),
    ]);
    const hasUnassignedData = [unassignedUsers, unassignedDocs, unassignedIncidents, unassignedQueries, unassignedAudits, unassignedSensors]
      .some((count) => count > 0);
    if (hasUnassignedData) {
      const linkedElsewhere = await User.countDocuments({
        platformOwner: { $ne: true },
        restaurantId: { $nin: [null, defaultRestaurant._id] },
      });
      if (linkedElsewhere > 0) {
        throw new Error("Unassigned legacy data exists alongside multiple restaurant workspaces. Map it to a restaurant before starting.");
      }
      await migrateLegacyWorkspace(String(defaultRestaurant._id));
    }
  } else if (existingRestaurantCount === 0 && legacyUserCount > 0) {
    throw new Error("Existing single-restaurant data could not be assigned to the default workspace.");
  }

  if (existingRestaurantCount === 0 && legacyUserCount > 0) {
    console.log("[Migration] Existing single-workspace data assigned to the default restaurant.");
  }

  const demoEnabled = config.env !== "production";
  const demoPasswordHash = demoEnabled ? await bcrypt.hash("Demo@1234!", 12) : "";
  if (demoEnabled) {
    const bySlug = new Map(restaurants.map((r) => [r.slug, r]));
    for (const user of DEMO_USERS) {
      const restaurant = bySlug.get(LOCATIONS[user.location]!.slug);
      if (!restaurant) continue;
      const existing = await User.findOne({ email: user.email });
      if (!existing) {
        await User.create({
          name: user.name,
          email: user.email,
          passwordHash: demoPasswordHash,
          role: user.role,
          department: user.department,
          active: true,
          platformOwner: false,
          restaurantId: restaurant._id,
        });
      }
    }
  }

  await ensurePlatformOwner();

  if (restaurants.length > 0) {
    // The same sensor identifiers can exist independently in separate restaurant workspaces.
    for (const restaurant of restaurants) {
      await Sensor.findOneAndUpdate(
        { restaurantId: restaurant._id, sensorId: "WALK-IN-FZ-01" },
        {
          $setOnInsert: {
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
        },
        { upsert: true, new: true },
      );
      await Sensor.findOneAndUpdate(
        { restaurantId: restaurant._id, sensorId: "WALK-IN-CL-01" },
        {
          $setOnInsert: {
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
        },
        { upsert: true, new: true },
      );
    }
  }

  console.log(demoEnabled ? "[Seed] Demo restaurant workspaces are ready." : "[Seed] Production workspace bootstrap complete.");
}
