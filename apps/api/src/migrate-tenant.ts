import mongoose from "mongoose";
import { connectDb } from "./db.js";
import { Restaurant } from "./models/Restaurant.js";
import { config } from "./config.js";

async function main() {
  await connectDb(false);
  const restaurant = await Restaurant.findOne({ slug: "restaurantops-pune-east" });
  if (!restaurant) throw new Error("Default restaurant workspace was not created.");

  const form = new FormData();
  form.set("restaurant_id", String(restaurant._id));
  const response = await fetch(`${config.aiUrl}/migrate-restaurant`, {
    method: "POST",
    headers: { "x-internal-key": config.internalAiKey },
    body: form,
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`AI index migration failed (${response.status}): ${body}`);
  console.log("Restaurant workspace migration complete.");
  console.log(body);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
