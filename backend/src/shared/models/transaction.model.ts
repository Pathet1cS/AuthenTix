import mongoose, { Schema, Document } from 'mongoose';

export interface ITransaction extends Document {
  txHash: string;
  type: 'mint' | 'transfer' | 'resell' | 'redeem';
  tokenId: string;
  fromWallet: string;
  toWallet: string;
  price: number;
  timestamp: Date;
  status: 'SUCCESS' | 'PENDING_MINT' | 'FAILED';
  paymentTxHash?: string;
  /** Set on purchase rows (claims and unconfirmed mints); older rows have none. */
  eventId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const transactionSchema = new Schema<ITransaction>(
  {
    txHash: {
      type: String,
      required: true,
      unique: true,
    },
    type: {
      type: String,
      enum: ['mint', 'transfer', 'resell', 'redeem'],
      required: true,
    },
    tokenId: {
      type: String,
      required: true,
    },
    fromWallet: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    toWallet: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    price: {
      type: Number,
      default: 0,
    },
    timestamp: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['SUCCESS', 'PENDING_MINT', 'FAILED'],
      default: 'SUCCESS',
      required: true,
    },
    paymentTxHash: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
    },
  },
  { timestamps: true },
);

transactionSchema.index({ tokenId: 1, status: 1, timestamp: 1 });
transactionSchema.index({ eventId: 1, toWallet: 1, status: 1 }, { sparse: true });

export const Transaction = mongoose.model<ITransaction>('Transaction', transactionSchema);
