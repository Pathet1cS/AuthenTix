import mongoose, { Schema, Document } from 'mongoose';

export interface ISyncState extends Document {
  lastProcessedBlock: number;
  // Admin resync request (TASK-BE-14); the listener replays from here, then clears it.
  resyncFromBlock: number | null;
  updatedAt: Date;
}

const syncStateSchema = new Schema<ISyncState>(
  {
    lastProcessedBlock: {
      type: Number,
      required: true,
      default: 0,
    },
    resyncFromBlock: {
      type: Number,
      default: null,
    },
  },
  { timestamps: true },
);

export const SyncState = mongoose.model<ISyncState>('SyncState', syncStateSchema);
