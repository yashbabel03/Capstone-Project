import mongoose, { Schema } from "mongoose";
import type { Role } from "../config.js";

export interface UserDoc {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  department: string;
  active: boolean;
  restaurantId: mongoose.Types.ObjectId | null;
  platformOwner: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<UserDoc>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, enum: ["admin", "manager", "chef", "staff"] },
    department: { type: String, default: "kitchen" },
    active: { type: Boolean, default: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", default: null },
    platformOwner: { type: Boolean, default: false },
  },
  { timestamps: true },
);

schema.index({ restaurantId: 1, role: 1, name: 1 });
schema.index(
  { restaurantId: 1, role: 1 },
  { unique: true, partialFilterExpression: { role: "admin", restaurantId: { $type: "objectId" } } },
);
schema.index({ platformOwner: 1 }, { unique: true, partialFilterExpression: { platformOwner: true } });

schema.pre("validate", function () {
  if (this.platformOwner && this.restaurantId) {
    this.invalidate("restaurantId", "Platform owner accounts cannot belong to a restaurant");
  } else if (!this.platformOwner && !this.restaurantId) {
    this.invalidate("restaurantId", "Restaurant users must belong to exactly one restaurant");
  }
});

export const User = mongoose.model("User", schema);
