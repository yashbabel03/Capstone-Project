import mongoose, { Schema } from "mongoose";

export interface SensorReading {
  restaurantId: mongoose.Types.ObjectId;
  sensorId: string;
  name: string;
  location: string;
  unit: string;
  value: number;
  minSafe: number;
  maxSafe: number;
  status: "ok" | "warn" | "alarm";
  updatedAt: Date;
}

const schema = new Schema<SensorReading>(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    sensorId: { type: String, required: true },
    name: String,
    location: String,
    unit: { type: String, default: "°C" },
    value: Number,
    minSafe: Number,
    maxSafe: Number,
    status: { type: String, enum: ["ok", "warn", "alarm"], default: "ok" },
  },
  { timestamps: true },
);

schema.index({ restaurantId: 1, sensorId: 1 }, { unique: true });

export const Sensor = mongoose.model("Sensor", schema);
