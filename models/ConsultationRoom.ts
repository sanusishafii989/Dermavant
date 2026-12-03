import mongoose, { Schema, type Model } from "mongoose";

const ConsultationMessageSchema = new Schema(
  {
    role: { type: String, enum: ["doctor", "patient"], required: true },
    content: { type: String, required: true, maxlength: 4000 },
  },
  { timestamps: { createdAt: "created_at", updatedAt: false } }
);

const ConsultationSignalSchema = new Schema(
  {
    role: { type: String, enum: ["doctor", "patient"], required: true },
    toRole: { type: String, enum: ["doctor", "patient"], required: true },
    type: { type: String, enum: ["offer", "answer", "ice", "ice_batch", "hangup"], required: true },
    callId: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: "created_at", updatedAt: false } }
);

const ConsultationRoomSchema = new Schema(
  {
    appointment_id: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
      unique: true,
      index: true,
    },
    currentCallId: { type: String, default: null },
    callStatus: {
      type: String,
      enum: ["idle", "ringing", "connected", "ended"],
      default: "idle",
    },
    callerRole: { type: String, default: null },
    ringStartedAt: { type: Date, default: null },
    notifiedCallId: { type: String, default: null },
    messages: { type: [ConsultationMessageSchema], default: [] },
    signals: { type: [ConsultationSignalSchema], default: [] },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } }
);

export type IConsultationRoom = mongoose.InferSchemaType<typeof ConsultationRoomSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ConsultationRoom: Model<IConsultationRoom> =
  mongoose.models.ConsultationRoom ??
  mongoose.model<IConsultationRoom>("ConsultationRoom", ConsultationRoomSchema);
