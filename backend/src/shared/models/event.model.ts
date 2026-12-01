import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IEvent extends Document {
  organizerId: Types.ObjectId;
  name: string;
  description: string;
  location: string;
  eventDate: Date;
  ticketPrice: number;
  maxResalePrice: number;
  saleDeadline: Date;
  totalCapacity: number;
  remainingQuota: number;
  posterCID: string;
  metadataCID: string;
  onChainEventId?: number;
  onChainTxHash?: string;
  status: 'draft' | 'active' | 'soldout' | 'ended' | 'cancelled';
  createdAt: Date;
  updatedAt: Date;
}

const eventSchema = new Schema<IEvent>(
  {
    organizerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    eventDate: {
      type: Date,
      required: true,
    },
    ticketPrice: {
      type: Number,
      required: true,
    },
    maxResalePrice: {
      type: Number,
      required: true,
    },
    saleDeadline: {
      type: Date,
      required: true,
    },
    totalCapacity: {
      type: Number,
      required: true,
      min: 1,
    },
    remainingQuota: {
      type: Number,
      required: true,
      min: 0,
    },
    posterCID: {
      type: String,
      default: '',
    },
    metadataCID: {
      type: String,
      default: '',
    },
    onChainEventId: {
      type: Number,
      sparse: true,
      unique: true,
    },
    onChainTxHash: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['draft', 'active', 'soldout', 'ended', 'cancelled'],
      default: 'draft',
    },
  },
  { timestamps: true },
);

eventSchema.index({ status: 1, eventDate: 1 });

export const Event = mongoose.model<IEvent>('Event', eventSchema);
