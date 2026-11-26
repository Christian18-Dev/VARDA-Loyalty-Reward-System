import express from 'express';
import { protect, admin } from '../middleware/authMiddleware.js';
import { getStats, createReward, getUsers, getClaimedRewards, updateUserRole, updateUserPassword, getAllPointsUsage, getRedemptionHistory, validateBorrowGraphData, verifyAdminCode } from '../controllers/adminController.js';
import { getBorrowedItems, getBorrowedItemHistory, getReturnedItemHistory, deleteReturnedItem } from '../controllers/borrowedItemController.js';
import { exportBorrowedItems, exportReturnedItems } from '../controllers/exportController.js';
import { getFeedbackStats, getFeedbackComments } from '../controllers/feedbackController.js';
import { triggerSummaryReportEmail, getBulkAutoclaimPreview, bulkAutoclaimDinner } from '../controllers/cashierController.js';

const router = express.Router();

router.get('/stats', protect, admin, getStats);
router.post('/reward', protect, admin, createReward);
router.get('/users', protect, admin, getUsers);
router.get('/claimed-rewards', protect, admin, getClaimedRewards);
router.put('/users/:userId/role', protect, admin, updateUserRole);
router.put('/users/:userId/password', protect, admin, updateUserPassword);

// Borrowed items routes
router.get('/borrowed-items', protect, admin, getBorrowedItems);
router.get('/borrowed-history', protect, admin, getBorrowedItemHistory);
router.get('/returned-history', protect, admin, getReturnedItemHistory);
router.delete('/returned-history/:id', protect, admin, deleteReturnedItem);

// Export routes
router.get('/export/borrowed-items', protect, admin, exportBorrowedItems);
router.get('/export/returned-items', protect, admin, exportReturnedItems);

// Points usage route
router.get('/points-usage', protect, admin, getAllPointsUsage);

// Redemption history route
router.get('/redemption-history', protect, admin, getRedemptionHistory);

// Get feedback statistics
router.get('/feedback-stats', protect, admin, getFeedbackStats);

// Get feedback comments with date range filtering
router.get('/feedback-comments', protect, admin, getFeedbackComments);

// Admin verification route
router.post('/verify-admin-code', protect, admin, verifyAdminCode);
router.post('/trigger-summary-email', protect, admin, triggerSummaryReportEmail);
router.post('/trigger-daily-summary-email', protect, admin, triggerSummaryReportEmail);

// Party / Event dinner auto-claim routes (Admin only)
router.get('/bulk-autoclaim-preview', protect, admin, getBulkAutoclaimPreview);
router.post('/bulk-autoclaim-dinner', protect, admin, bulkAutoclaimDinner);

export default router;
