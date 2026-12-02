import mongoose, { Schema } from "mongoose";

export type AccessRequestStatus = "pending" | "approving" | "approved" | "rejected";

export interface RestaurantAccessRequestDoc {
  restaurantName: string;
  location: string;
  ownerName: string;
  adminName: string;
  adminEmail: string;
  passwordHash: string;
  statusTokenHash: string;
  statusTokenExpiresAt: Date;
  status: AccessRequestStatus;
  restaurantId: mongoose.Types.ObjectId | null;
  reviewedBy: mongoose.Types.ObjectId | null;
  submittedAt: Date;
  reviewedAt: Date | null;
}

const schema = new Schema<RestaurantAccessRequestDoc>(
  {
    restaurantName: { type: String, required: true, trim: true },
    location: { type: String, required: true, trim: true },
    ownerName: { type: String, default: "", trim: true },
    adminName: { type: String, required: true, trim: true },
    adminEmail: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    statusTokenHash: { type: String, required: true, select: false },
    statusTokenExpiresAt: { type: Date, required: true },
    status: { type: String, enum: ["pending", "approving", "approved", "rejected"], default: "pending" },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", default: null },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    submittedAt: { type: Date, default: Date.now },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

schema.index({ status: 1, submittedAt: -1 });
schema.index({ adminEmail: 1, status: 1 });

export const RestaurantAccessRequest = mongoose.model<RestaurantAccessRequestDoc>("RestaurantAccessRequest", schema);
