import mongoose from 'mongoose';

// A claimed daily meal voucher (Breakfast ₱75 / Lunch ₱100 / Dinner ₱100).
// Vouchers are implicit: every LIMA student gets all three every meal day (5 AM–5 AM PH),
// so only CLAIMS are stored. A unique index guarantees one claim per meal per day.
const mealVoucherClaimSchema = new mongoose.Schema(
  {
    idNumber: { type: String, required: true, index: true },
    accountID: { type: Number, default: null },
    limaBatch: { type: String, default: null },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },
    // YYYY-MM-DD in Philippine Time (5 AM–5 AM meal day)
    mealDate: { type: String, required: true, index: true },
    mealType: { type: String, enum: ['breakfast', 'lunch', 'dinner'], required: true },
    amount: { type: Number, required: true },
    claimedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

mealVoucherClaimSchema.index({ idNumber: 1, mealDate: 1, mealType: 1 }, { unique: true });

export default mongoose.model('MealVoucherClaim', mealVoucherClaimSchema);
