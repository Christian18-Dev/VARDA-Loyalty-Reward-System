import User from '../models/User.js';
import AvailHistory from '../models/AvailHistory.js';
import MealRegistration from '../models/MealRegistration.js';

export const computeMealWindowUTC = (inputDate) => {
  const now = inputDate instanceof Date ? inputDate : new Date(inputDate);
  if (Number.isNaN(now.getTime())) {
    throw new Error('Invalid date');
  }

  // Convert to PH time (UTC+8)
  const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
  const philNow = new Date(utcTime + (8 * 3600000));

  const windowStartPH = new Date(philNow);
  windowStartPH.setHours(5, 0, 0, 0);
  if (philNow.getHours() < 5) {
    windowStartPH.setDate(windowStartPH.getDate() - 1);
  }

  const windowStartUTC = new Date(windowStartPH.getTime() - (8 * 3600000));
  const windowEndUTC = new Date(windowStartUTC.getTime() + (24 * 3600000));

  return { windowStartUTC, windowEndUTC, windowStartPH };
};

/**
 * Get active LIMA students and their dinner claim status for a target date
 */
export async function getBulkAutoclaimPreview({ targetDate, activeDays = 7, batch = null }) {
  const parsedTargetDate = targetDate ? new Date(targetDate) : new Date();
  if (Number.isNaN(parsedTargetDate.getTime())) {
    throw new Error('Invalid target date');
  }

  const { windowStartUTC, windowEndUTC, windowStartPH } = computeMealWindowUTC(parsedTargetDate);
  const lookbackStart = new Date(parsedTargetDate.getTime() - (activeDays * 24 * 60 * 60 * 1000));

  // Find student idNumbers from AvailHistory or MealRegistration within lookback window
  const activeIdsFromAvail = await AvailHistory.distinct('idNumber', {
    availedAt: { $gte: lookbackStart, $lte: parsedTargetDate }
  });

  const activeIdsFromReg = await MealRegistration.distinct('idNumber', {
    registrationDate: { $gte: lookbackStart, $lte: parsedTargetDate }
  });

  const uniqueActiveIds = [...new Set([...activeIdsFromAvail, ...activeIdsFromReg])];

  // Fetch student records from User collection
  const userQuery = {
    idNumber: { $in: uniqueActiveIds },
    university: 'lima'
  };

  if (batch && ['B29', 'B31', 'B32', 'B33'].includes(batch)) {
    userQuery.limaBatch = batch;
  }

  const activeStudents = await User.find(userQuery)
    .select('idNumber firstName lastName accountID limaBatch university')
    .sort({ limaBatch: 1, lastName: 1, firstName: 1 })
    .lean();

  // Find existing dinner AvailHistory entries in this target meal window
  const existingDinnerAvails = await AvailHistory.find({
    mealType: 'dinner',
    registrationDate: { $gte: windowStartUTC, $lt: windowEndUTC }
  }).select('idNumber').lean();

  const existingAvailMap = new Set(existingDinnerAvails.map(a => a.idNumber));

  // Find existing MealRegistration records in this target window
  const existingRegs = await MealRegistration.find({
    registrationDate: { $gte: windowStartUTC, $lt: windowEndUTC },
    status: 'active'
  }).lean();

  const existingRegMap = new Map(existingRegs.map(r => [r.idNumber, r]));

  // Batch counts breakdown
  const batchBreakdown = {
    B29: { total: 0, availed: 0, pending: 0 },
    B31: { total: 0, availed: 0, pending: 0 },
    B32: { total: 0, availed: 0, pending: 0 },
    B33: { total: 0, availed: 0, pending: 0 },
    other: { total: 0, availed: 0, pending: 0 }
  };

  const studentStatuses = activeStudents.map(student => {
    const isAvailed = existingAvailMap.has(student.idNumber);
    const existingReg = existingRegMap.get(student.idNumber);

    const bKey = ['B29', 'B31', 'B32', 'B33'].includes(student.limaBatch) ? student.limaBatch : 'other';
    batchBreakdown[bKey].total++;
    if (isAvailed) {
      batchBreakdown[bKey].availed++;
    } else {
      batchBreakdown[bKey].pending++;
    }

    return {
      idNumber: student.idNumber,
      accountID: student.accountID || null,
      firstName: student.firstName,
      lastName: student.lastName,
      limaBatch: student.limaBatch || null,
      alreadyAvailed: isAvailed,
      hasRegistration: Boolean(existingReg),
      registrationId: existingReg?._id || null
    };
  });

  // Target date formatted in YYYY-MM-DD
  const formattedDate = parsedTargetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

  return {
    targetDate: formattedDate,
    targetDateISO: parsedTargetDate.toISOString(),
    windowStartUTC,
    windowEndUTC,
    totalActive: activeStudents.length,
    alreadyAvailedCount: studentStatuses.filter(s => s.alreadyAvailed).length,
    pendingAvailCount: studentStatuses.filter(s => !s.alreadyAvailed).length,
    batchBreakdown,
    students: studentStatuses
  };
}

/**
 * Autoclaim dinner for active students
 */
export async function executeBulkAutoclaimDinner({
  targetDate,
  activeDays = 7,
  batch = null,
  availedBy = { idNumber: 'AUTOCLAIM', name: 'Christmas Party Auto-Claim' },
  dryRun = false
}) {
  const preview = await getBulkAutoclaimPreview({ targetDate, activeDays, batch });
  const pending = preview.students.filter(s => !s.alreadyAvailed);

  if (dryRun) {
    return {
      dryRun: true,
      targetDate: preview.targetDate,
      totalActive: preview.totalActive,
      alreadyAvailedCount: preview.alreadyAvailedCount,
      pendingAvailCount: preview.pendingAvailCount,
      eligibleToClaim: pending.length
    };
  }

  // Construct dinner timestamp on the target date (18:00 PH time = 6:00 PM)
  const [year, month, day] = preview.targetDate.split('-').map(Number);
  // Construct UTC date corresponding to targetDate at 18:00 PH time (+8:00)
  // 18:00 PH = 10:00 UTC
  const dinnerTimeUTC = new Date(Date.UTC(year, month - 1, day, 10, 0, 0));

  const results = {
    success: true,
    targetDate: preview.targetDate,
    totalActive: preview.totalActive,
    alreadyAvailedCount: preview.alreadyAvailedCount,
    newlyAvailedCount: 0,
    failedCount: 0,
    errors: [],
    availedStudents: []
  };

  // Re-fetch users to have fresh data
  const pendingIdNumbers = pending.map(p => p.idNumber);
  const students = await User.find({ idNumber: { $in: pendingIdNumbers } }).lean();
  const studentMap = new Map(students.map(s => [s.idNumber, s]));

  // Also re-query active registrations in window
  const existingRegs = await MealRegistration.find({
    idNumber: { $in: pendingIdNumbers },
    registrationDate: { $gte: preview.windowStartUTC, $lt: preview.windowEndUTC },
    status: 'active'
  });
  const regMap = new Map(existingRegs.map(r => [r.idNumber, r]));

  for (const item of pending) {
    const student = studentMap.get(item.idNumber);
    if (!student) continue;

    try {
      let registration = regMap.get(item.idNumber);

      if (!registration) {
        registration = await MealRegistration.create({
          idNumber: student.idNumber,
          firstName: student.firstName,
          lastName: student.lastName,
          university: student.university || 'lima',
          meals: {
            breakfast: false,
            lunch: false,
            dinner: true
          },
          mealsAvailed: {
            breakfast: false,
            lunch: false,
            dinner: true
          },
          registrationDate: dinnerTimeUTC
        });
      } else {
        registration.meals = {
          ...registration.meals,
          dinner: true
        };
        registration.mealsAvailed = {
          ...registration.mealsAvailed,
          dinner: true
        };
        await registration.save();
      }

      // Check if AvailHistory entry was added meanwhile to prevent race conditions
      const existingHistory = await AvailHistory.findOne({
        registrationId: registration._id,
        mealType: 'dinner'
      }).select('_id').lean();

      if (!existingHistory) {
        const historyEntry = await AvailHistory.create({
          registrationId: registration._id,
          idNumber: student.idNumber,
          accountID: student.accountID || null,
          limaBatch: student.limaBatch || null,
          firstName: student.firstName,
          lastName: student.lastName,
          mealType: 'dinner',
          availedBy: {
            idNumber: student.idNumber,
            name: `${student.firstName} ${student.lastName}`.trim().replace(/\s+/g, ' ')
          },
          availedAt: dinnerTimeUTC,
          registrationDate: registration.registrationDate || dinnerTimeUTC
        });

        results.newlyAvailedCount++;
        results.availedStudents.push({
          idNumber: student.idNumber,
          name: `${student.firstName} ${student.lastName}`,
          batch: student.limaBatch || '-'
        });
      } else {
        results.alreadyAvailedCount++;
      }
    } catch (err) {
      console.error(`Error autoclaiming dinner for ${student.idNumber}:`, err.message);
      results.failedCount++;
      results.errors.push({ idNumber: student.idNumber, error: err.message });
    }
  }

  return results;
}
