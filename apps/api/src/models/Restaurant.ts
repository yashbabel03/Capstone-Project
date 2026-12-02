import mongoose, { Schema } from "mongoose";

export interface RestaurantDoc {
  slug: string;
  name: string;
  location: string;
  ownerName: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<RestaurantDoc>(
  {
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    location: { type: String, required: true, trim: true },
    ownerName: { type: String, default: "", trim: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// Name is deliberately not unique: two locations can share a brand/name.
schema.index({ name: 1, location: 1 });

export const Restaurant = mongoose.model("Restaurant", schema);
