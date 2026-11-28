import cron from 'node-cron';
import Voucher from '../models/Voucher.js';
import User from '../models/User.js';
import AvailHistory from '../models/AvailHistory.js';

/**
 * Pure UTC math to get current Philippine Time date and window boundaries.
 * Works identically on any server OS timezone (UTC on Render or UTC+8 locally).
 */
export const getTodayBreakfastVoucherWindow = (referenceDate = new Date()) => {
  const now = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const phShifted = new Date(now.getTime() + 8 * 3600000);

  // Active 5:00 AM - 5:00 AM PH meal day
  const windowDayPH = new Date(
    Date.UTC(
      phShifted.getUTCFullYear(),
      phShifted.getUTCMonth(),
      phShifted.getUTCDate() - (phShifted.getUTCHours() < 5 ? 1 : 0)
    )
  );

  const year = windowDayPH.getUTCFullYear();
  const month = windowDayPH.getUTCMonth(); // 0-indexed
  const day = windowDayPH.getUTCDate();

  const mealDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // 5:00 AM PH = previous day 21:00 UTC
  const windowStartUTC = new Date(Date.UTC(year, month, day - 1, 21, 0, 0, 0));
  // Next day 5:00 AM PH = same day 21:00 UTC
  const windowEndUTC = new Date(Date.UTC(year, month, day, 21, 0, 0, 0));
  // 10:00 AM PH (Breakfast ends) = same day 02:00 UTC
  const breakfastCutoffUTC = new Date(Date.UTC(year, month, day, 2, 0, 0, 0));
  // 12:00 PM PH (Noon — Voucher expires) = same day 04:00 UTC
  const voucherExpiryUTC = new Date(Date.UTC(year, month, day, 4, 0, 0, 0));

  return {
    now,
    mealDate,
    windowStartUTC,
    windowEndUTC,
    breakfastCutoffUTC,
    voucherExpiryUTC,
    isAfterBreakfastCutoff: now >= breakfastCutoffUTC,
    isBeforeVoucherExpiry: now < voucherExpiryUTC,
    isClaimWindowOpen: now >= breakfastCutoffUTC && now < voucherExpiryUTC
  };
};

/**
 * Late breakfast voucher generation is disabled now that meal availment has no time lock.
 * Only expires any leftover 'unclaimed' vouchers whose expiresAt has passed so historical
 * records remain accurate.
 */
export const syncTodayBreakfastVouchers = async () => {
  const { now, mealDate, isAfterBreakfastCutoff } = getTodayBreakfastVoucherWindow();

  await Voucher.updateMany(
    {
      status: 'unclaimed',
      expiresAt: { $lte: now }
    },
    {
      $set: { status: 'expired' }
    }
  );

  return { mealDate, generatedCount: 0, isAfterBreakfastCutoff };
};

/**
 * Automated cron jobs for Unclaimed Breakfast Vouchers are disabled.
 */
export const initBreakfastVoucherCron = () => {
  console.log('🎟️ Breakfast Voucher cron jobs are disabled (meal availment time lock removed)');
};

