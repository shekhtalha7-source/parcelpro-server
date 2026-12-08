import mongoose, { Schema, Document, Types } from "mongoose";

export interface ITrackingEvent extends Document {
  parcelId: Types.ObjectId;
  status: string;
  branchId?: Types.ObjectId;
  note: string;
  actorId?: string;   // hidden in the public view
  actorRole?: string; // hidden in the public view
  createdAt: Date;
}

const trackingEventSchema = new Schema<ITrackingEvent>(
  {
    parcelId: { type: Schema.Types.ObjectId, ref: "Parcel", required: true, index: true },
    status: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch" },
    note: { type: String, default: "" },
    actorId: { type: String },
    actorRole: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } } // events are never edited, so no updatedAt
);

const TrackingEvent =
  mongoose.models.TrackingEvent || mongoose.model<ITrackingEvent>("TrackingEvent", trackingEventSchema);
export default TrackingEvent;