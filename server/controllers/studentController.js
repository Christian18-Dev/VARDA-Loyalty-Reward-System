import Code from '../models/Code.js';
import Reward from '../models/Reward.js';
import Feedback from '../models/Feedback.js';
import ClaimedReward from '../models/ClaimedReward.js';
import User from '../models/User.js';
import MealRegistration from '../models/MealRegistration.js';
import AvailHistory from '../models/AvailHistory.js';
import MealVoucherClaim from '../models/MealVoucherClaim.js';
import { getTodayBreakfastVoucherWindow } from '../utils/breakfastVoucherService.js';
import bcrypt from 'bcryptjs';

export const setLimaBatch = async (req, res) => {
  try {
    const { limaBatch } = req.body;

    if (req.user?.university !== 'lima') {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (limaBatch !== 'B29' && limaBatch !== 'B31' && limaBatch !== 'B32' && limaBatch !== 'B33') {
      return res.status(400).json({ message: 'Invalid batch selection' });
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.limaBatch) {
      return res.status(409).json({ message: 'Batch already set' });
    }

    user.limaBatch = limaBatch;
    await user.save();

    const { password: _, ...userWithoutPassword } = user.toObject();
    return res.status(200).json(userWithoutPassword);
  } catch (error) {
    console.error('Error in setLimaBatch:', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

export const claimCode = async (req, res) => {
  try {
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ message: 'Code is required' });
    }

    const foundCode = await Code.findOne({ code });

    if (!foundCode) {
      return res.status(400).json({ message: 'Invalid code' });
    }

    if (foundCode.status === 'inactive') {
      return res.status(400).json({ message: 'Code already used' });
    }

    // Award 1 point per code redemption
    const pointsToAward = 1;
    req.user.points += pointsToAward;
    await req.user.save();

    // Mark code as inactive and store redemption info
    foundCode.status = 'inactive';
    foundCode.redeemedBy = req.user.idNumber;
    foundCode.redeemedAt = new Date();
    await foundCode.save();

    res.status(200).json({ 
      message: 'Code claimed successfully',
      pointsAwarded: pointsToAward,
      newPoints: req.user.points
    });
  } catch (error) {
    console.error('Error in claimCode:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const claimReward = async (req, res) => {
  try {
    const reward = await Reward.findById(req.params.id);

    if (!reward) {
      return res.status(404).json({ message: 'Reward not found' });
    }

    if (reward.cost <= 0) {
      return res.status(400).json({ message: 'Invalid reward cost' });
    }

    if (req.user.points < reward.cost) {
      return res.status(400).json({ message: 'Not enough points' });
    }

    // Deduct points and increment pointsUsed
    req.user.points -= reward.cost;
    req.user.pointsUsed += reward.cost;
    await req.user.save();

    // Record the claim with new model structure
    await ClaimedReward.create({
      idNumber: req.user.idNumber,
      reward: reward._id, // Reference to the reward
      rewardName: reward.name, // Store reward name
      pointsUsed: reward.cost,
      claimedAt: new Date(),
      status: 'claimed'
    });

    res.json({ 
      message: 'Reward claimed successfully!',
      newPoints: req.user.points 
    });
  } catch (error) {
    console.error('Error claiming reward:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getPoints = async (req, res) => {
  try {
    // Find the user to get their current points
    const user = await User.findOne({ idNumber: req.user.idNumber });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({ 
      points: user.points,
      pointsUsed: user.pointsUsed || 0
    });
  } catch (error) {
    console.error('Error getting points:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const submitFeedback = async (req, res) => {
  const { code, rating } = req.body;

  console.log('Received feedback:', { code, rating });

  if (!code || !rating || rating < 1 || rating > 5) {
    return res.status(400).json({ message: 'Invalid feedback data' });
  }

  try {
    const foundCode = await Code.findOne({ code });

    if (!foundCode) {
      console.log('Code not found:', code);
      return res.status(400).json({ message: 'Invalid or expired code' });
    }

    // ✅ Check if feedback already exists for this code
    const existingFeedback = await Feedback.findOne({ code });
    if (existingFeedback) {
      return res.status(400).json({ message: 'Feedback already submitted for this code' });
    }

    // ✅ Proceed even if code is inactive (claimed already)
    const feedback = new Feedback({
      code,
      rating,
      idNumber: req.user.idNumber,
      date: new Date(),
    });

    await feedback.save();

    res.json({ message: 'Feedback submitted successfully' });
  } catch (error) {
    console.error('Error in submitFeedback:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    // Get user with password field included
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Hash the new password
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    
    await user.save();

    res.status(200).json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const deleteAccount = async (req, res) => {
  try {
    const { password } = req.body;
    
    // Get user with password field included
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    // Verify password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Incorrect password' });
    }

    // Get user ID before deletion for cleanup
    const userId = user._id;
    const idNumber = user.idNumber;

    // Delete all user data
    await Promise.all([
      // Delete user's feedback
      Feedback.deleteMany({ user: userId }),
      
      // Delete user's claimed rewards
      ClaimedReward.deleteMany({ user: userId }),
      
      // Delete user's account
      User.findByIdAndDelete(userId)
    ]);

    res.status(200).json({ 
      success: true,
      message: 'Account and all associated data have been successfully deleted.'
    });
  } catch (error) {
    console.error('Error deleting account:', error);
    res.status(500).json({ 
      success: false,
      message: 'Failed to delete account. Please try again.'
    });
  }
};

export const getClaimedRewards = async (req, res) => {
  try {
    const claimedRewards = await ClaimedReward.find({ 
      idNumber: req.user.idNumber 
    })
    .sort({ claimedAt: -1 }); // Sort by most recent first

    // Get all unique reward IDs
    const rewardIds = [...new Set(claimedRewards.map(cr => cr.reward).filter(Boolean))];

    // Fetch all rewards in one query
    const Reward = (await import('../models/Reward.js')).default;
    const rewards = await Reward.find({ _id: { $in: rewardIds } });

    // Create a map for quick lookup
    const rewardMap = new Map();
    rewards.forEach(reward => {
      rewardMap.set(reward._id.toString(), reward);
    });

    // Process the data
    const processedRewards = claimedRewards.map(claimedReward => {
      const reward = claimedReward.toObject();
      
      // Try to find the actual reward data
      let rewardData = null;
      if (reward.reward) {
        const rewardId = reward.reward.toString();
        rewardData = rewardMap.get(rewardId);
      }
      
      if (rewardData) {
        return {
          ...reward,
          reward: {
            name: rewardData.name || reward.rewardName,
            description: rewardData.description,
            imageUrl: rewardData.imageUrl,
            cost: rewardData.cost
          }
        };
      }
      
      // Fallback for missing reward data
      return {
        ...reward,
        reward: {
          name: reward.rewardName || 'Unknown Reward',
          description: 'Reward details not available',
          imageUrl: null,
          cost: reward.pointsUsed
        }
      };
    });

    res.json({
      success: true,
      data: processedRewards
    });
  } catch (error) {
    console.error('Error fetching claimed rewards:', error);
    res.status(500).json({ 
      success: false,
      message: 'Failed to fetch claimed rewards' 
    });
  }
};

export const verifyRewardClaim = async (req, res) => {
  try {
    const { verificationCode } = req.body;

    if (!verificationCode) {
      return res.status(400).json({ message: 'Verification code is required' });
    }

    const expectedCode = process.env.REWARD_VERIFICATION_CODE || '0102';

    if (verificationCode !== expectedCode) {
      return res.status(400).json({ message: 'Invalid verification code' });
    }

    res.json({ 
      success: true,
      message: 'Verification successful' 
    });
  } catch (error) {
    console.error('Error verifying reward claim:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Meal Registration Functions
export const registerMeals = async (req, res) => {
  try {
    const { meals } = req.body;
    const user = req.user;

    // Validate that at least one meal is selected
    if (!meals || (!meals.breakfast && !meals.lunch && !meals.dinner)) {
      return res.status(400).json({ 
        message: 'Please select at least one meal (Breakfast, Lunch, or Dinner)' 
      });
    }

    // Check if user is from LIMA
    if (user.university !== 'lima') {
      return res.status(403).json({ 
        message: 'Meal registration is only available for LIMA students' 
      });
    }

    // Use proper timezone handling with Asia/Manila timezone
    const now = new Date();
    
    // Get current time in Asia/Manila (UTC+8) for window calculations
    const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
    const philNow = new Date(utcTime + (8 * 3600000));

    // Compute the start of the current 5 AM–5 AM window in PH time
    const windowStart = new Date(philNow);
    windowStart.setHours(5, 0, 0, 0); // 5:00 AM
    
    // If current PH time is before 5 AM, use previous day's 5 AM as window start
    if (philNow.getHours() < 5) {
      windowStart.setDate(windowStart.getDate() - 1);
    }
    
    // Convert window boundaries back to UTC for database queries
    const windowStartUTC = new Date(windowStart.getTime() - (8 * 3600000));
    const windowEndUTC = new Date(windowStartUTC.getTime() + (24 * 3600000));

    // Check if there's an active registration in the current 5 AM–5 AM PH window
    const existingRegistration = await MealRegistration.findOne({
      idNumber: user.idNumber,
      registrationDate: {
        $gte: windowStartUTC,
        $lt: windowEndUTC
      },
      status: 'active'
    });

    if (existingRegistration) {
      const previousMealsAvailed = {
        breakfast: existingRegistration.mealsAvailed?.breakfast || false,
        lunch: existingRegistration.mealsAvailed?.lunch || false,
        dinner: existingRegistration.mealsAvailed?.dinner || false
      };

      // Check that at least one new meal is being availed
      const selectedMeals = ['breakfast', 'lunch', 'dinner'].filter((mealType) => !!(meals?.[mealType]));
      const mealsToValidate = selectedMeals.filter((mealType) => !previousMealsAvailed[mealType]);

      if (mealsToValidate.length === 0) {
        return res.status(400).json({
          message: 'No new meals selected to avail.'
        });
      }

      // Update existing registration
      existingRegistration.meals = {
        breakfast: meals.breakfast || false,
        lunch: meals.lunch || false,
        dinner: meals.dinner || false
      };

      existingRegistration.mealsAvailed = {
        breakfast: previousMealsAvailed.breakfast || !!(meals.breakfast),
        lunch: previousMealsAvailed.lunch || !!(meals.lunch),
        dinner: previousMealsAvailed.dinner || !!(meals.dinner)
      };

      await existingRegistration.save();

      const userWithAccountId = await User.findOne({ idNumber: existingRegistration.idNumber })
        .select('accountID')
        .lean();

      const mealTypes = ['breakfast', 'lunch', 'dinner'];
      const historyCreates = mealTypes
        .filter((mealType) => !!(meals?.[mealType]) && !previousMealsAvailed[mealType])
        .map((mealType) => AvailHistory.create({
          registrationId: existingRegistration._id,
          idNumber: existingRegistration.idNumber,
          accountID: userWithAccountId?.accountID || null,
          firstName: existingRegistration.firstName,
          lastName: existingRegistration.lastName,
          mealType,
          availedBy: {
            idNumber: existingRegistration.idNumber,
            name: `${existingRegistration.firstName} ${existingRegistration.lastName}`
          },
          registrationDate: existingRegistration.registrationDate
        }));

      await Promise.all(historyCreates);

      return res.json({
        success: true,
        message: 'Meal registration updated successfully',
        registration: existingRegistration
      });
    }

    // Create new registration
    const registration = await MealRegistration.create({
      idNumber: user.idNumber,
      firstName: user.firstName,
      lastName: user.lastName,
      university: user.university,
      meals: {
        breakfast: meals.breakfast || false,
        lunch: meals.lunch || false,
        dinner: meals.dinner || false
      },
      mealsAvailed: {
        breakfast: !!(meals.breakfast),
        lunch: !!(meals.lunch),
        dinner: !!(meals.dinner)
      }
    });

    const userWithAccountId = await User.findOne({ idNumber: registration.idNumber })
      .select('accountID')
      .lean();

    const mealTypes = ['breakfast', 'lunch', 'dinner'];
    const historyCreates = mealTypes
      .filter((mealType) => !!(meals?.[mealType]))
      .map((mealType) => AvailHistory.create({
        registrationId: registration._id,
        idNumber: registration.idNumber,
        accountID: userWithAccountId?.accountID || null,
        firstName: registration.firstName,
        lastName: registration.lastName,
        mealType,
        availedBy: {
          idNumber: registration.idNumber,
          name: `${registration.firstName} ${registration.lastName}`
        },
        registrationDate: registration.registrationDate
      }));

    await Promise.all(historyCreates);

    res.json({
      success: true,
      message: 'Meal registration successful',
      registration
    });
  } catch (error) {
    console.error('Error registering meals:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getMealRegistration = async (req, res) => {
  try {
    const user = req.user;

    // Check if user is from LIMA
    if (user.university !== 'lima') {
      return res.status(403).json({ 
        message: 'Meal registration is only available for LIMA students' 
      });
    }

    // Use proper timezone handling with Asia/Manila timezone
    const now = new Date();
    
    // Get current time in Asia/Manila (UTC+8) for window calculations
    const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
    const philNow = new Date(utcTime + (8 * 3600000));
    
    // Compute the start of the current 5 AM–5 AM window in PH time
    const windowStart = new Date(philNow);
    windowStart.setHours(5, 0, 0, 0); // 5:00 AM
    
    // If current PH time is before 5 AM, use previous day's 5 AM as window start
    if (philNow.getHours() < 5) {
      windowStart.setDate(windowStart.getDate() - 1);
    }
    
    // Convert window boundaries back to UTC for database queries
    const windowStartUTC = new Date(windowStart.getTime() - (8 * 3600000));
    const windowEndUTC = new Date(windowStartUTC.getTime() + (24 * 3600000));

    // Find active registration in the current 5 AM–5 AM PH window
    const registration = await MealRegistration.findOne({
      idNumber: user.idNumber,
      registrationDate: {
        $gte: windowStartUTC,
        $lt: windowEndUTC
      },
      status: 'active'
    });

    res.json({
      success: true,
      registration: registration || null
    });
  } catch (error) {
    console.error('Error fetching meal registration:', error);
    res.status(500).json({ message: 'Server error' });
  }
};


// ---------------------------------------------------------------------------
// Daily Meal Vouchers (Breakfast ₱75 / Lunch ₱100 / Dinner ₱100)
// Every LIMA student gets all three vouchers each meal day (5 AM–5 AM PH).
// Vouchers reset daily, so nothing needs to "expire" – only claims are stored.
// A claim must be confirmed by the cashier typing the daily code, which is the
// day-of-month of the current PH meal day (e.g. Dec 23 -> 23). It is verified
// on the server only; the client never knows the code.
// ---------------------------------------------------------------------------
const MEAL_VOUCHERS = [
  { mealType: 'breakfast', title: 'Breakfast', amount: 75 },
  { mealType: 'lunch', title: 'Lunch', amount: 100 },
  { mealType: 'dinner', title: 'Dinner', amount: 100 }
];

const VOUCHER_MAX_WRONG_ATTEMPTS = 3;
const VOUCHER_LOCK_MS = 5 * 60 * 1000;
const voucherCodeAttempts = new Map(); // userId -> { count, lockUntil }

const getVoucherDailyCode = (mealDate) => Number(String(mealDate).slice(8, 10));

export const getStudentVouchers = async (req, res) => {
  try {
    const user = req.user;
    if (user.university !== 'lima') {
      return res.status(403).json({
        message: 'Vouchers are only available for LIMA students'
      });
    }

    const { mealDate } = getTodayBreakfastVoucherWindow();

    const claims = await MealVoucherClaim.find({ idNumber: user.idNumber })
      .sort({ mealDate: -1, claimedAt: -1 })
      .limit(120)
      .lean();

    const todayClaims = claims.filter((c) => c.mealDate === mealDate);

    const vouchers = MEAL_VOUCHERS.map((v) => {
      const claim = todayClaims.find((c) => c.mealType === v.mealType);
      return {
        ...v,
        status: claim ? 'claimed' : 'available',
        claimedAt: claim ? claim.claimedAt : null
      };
    });

    res.json({
      success: true,
      mealDate,
      vouchers,
      totalAmount: MEAL_VOUCHERS.reduce((sum, v) => sum + v.amount, 0),
      claimedAmount: todayClaims.reduce((sum, c) => sum + (c.amount || 0), 0),
      history: claims.map((c) => ({
        _id: c._id,
        mealDate: c.mealDate,
        mealType: c.mealType,
        amount: c.amount,
        claimedAt: c.claimedAt
      }))
    });
  } catch (error) {
    console.error('Error fetching student vouchers:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const claimStudentVoucher = async (req, res) => {
  try {
    const user = req.user;
    if (user.university !== 'lima') {
      return res.status(403).json({
        message: 'Vouchers are only available for LIMA students'
      });
    }

    const { mealType, code } = req.body || {};
    const voucher = MEAL_VOUCHERS.find((v) => v.mealType === mealType);
    if (!voucher) {
      return res.status(400).json({ message: 'Invalid voucher. Must be breakfast, lunch, or dinner.' });
    }

    const codeStr = String(code ?? '').trim();
    if (!/^\d{1,2}$/.test(codeStr)) {
      return res.status(400).json({ message: 'Please enter the 1 or 2 digit code from the cashier.' });
    }

    const { mealDate } = getTodayBreakfastVoucherWindow();

    // Already claimed today? (checked first so it never burns a code attempt)
    const existing = await MealVoucherClaim.findOne({ idNumber: user.idNumber, mealDate, mealType }).lean();
    if (existing) {
      return res.status(400).json({ message: `Your ${voucher.title} voucher has already been claimed today.` });
    }

    // Brute-force protection: lock after repeated wrong codes
    const attemptKey = String(user._id || user.idNumber);
    const attempts = voucherCodeAttempts.get(attemptKey) || { count: 0, lockUntil: 0 };
    if (attempts.lockUntil && attempts.lockUntil > Date.now()) {
      const mins = Math.ceil((attempts.lockUntil - Date.now()) / 60000);
      return res.status(429).json({
        message: `Too many wrong codes. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`
      });
    }

    if (Number(codeStr) !== getVoucherDailyCode(mealDate)) {
      const count = (attempts.lockUntil && attempts.lockUntil <= Date.now() ? 0 : attempts.count) + 1;
      if (count >= VOUCHER_MAX_WRONG_ATTEMPTS) {
        voucherCodeAttempts.set(attemptKey, { count: 0, lockUntil: Date.now() + VOUCHER_LOCK_MS });
        return res.status(429).json({
          message: 'Too many wrong codes. Voucher claiming is locked for 5 minutes.'
        });
      }
      voucherCodeAttempts.set(attemptKey, { count, lockUntil: 0 });
      const left = VOUCHER_MAX_WRONG_ATTEMPTS - count;
      return res.status(400).json({
        message: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`
      });
    }

    voucherCodeAttempts.delete(attemptKey);

    let claim;
    try {
      claim = await MealVoucherClaim.create({
        idNumber: user.idNumber,
        accountID: user.accountID || null,
        limaBatch: user.limaBatch || null,
        firstName: user.firstName,
        lastName: user.lastName,
        mealDate,
        mealType: voucher.mealType,
        amount: voucher.amount
      });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(400).json({ message: `Your ${voucher.title} voucher has already been claimed today.` });
      }
      throw err;
    }

    res.json({
      success: true,
      message: `${voucher.title} voucher (₱${voucher.amount}) claimed successfully!`,
      claim: {
        mealType: claim.mealType,
        amount: claim.amount,
        mealDate: claim.mealDate,
        claimedAt: claim.claimedAt
      }
    });
  } catch (error) {
    console.error('Error claiming student voucher:', error);
    res.status(500).json({ message: 'Server error' });
  }
};
