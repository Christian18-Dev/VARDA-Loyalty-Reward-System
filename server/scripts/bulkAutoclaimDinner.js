import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

import { getBulkAutoclaimPreview, executeBulkAutoclaimDinner } from '../utils/bulkAutoclaimService.js';

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  const args = process.argv.slice(2);
  let dateArg = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  let dryRun = false;
  let batchArg = null;
  let activeDays = 7;

  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--date=')) {
      dateArg = args[i].split('=')[1];
    } else if (args[i] === '--date' && args[i + 1]) {
      dateArg = args[++i];
    } else if (args[i] === '--dry-run') {
      dryRun = true;
    } else if (args[i].startsWith('--batch=')) {
      batchArg = args[i].split('=')[1];
    } else if (args[i] === '--batch' && args[i + 1]) {
      batchArg = args[++i];
    } else if (args[i].startsWith('--days=')) {
      activeDays = parseInt(args[i].split('=')[1], 10);
    } else if (args[i] === '--days' && args[i + 1]) {
      activeDays = parseInt(args[++i], 10);
    }
  }

  (async () => {
    try {
      await mongoose.connect(process.env.MONGO_URI);
      console.log('✅ Connected to MongoDB');
      console.log(`🎯 Date: ${dateArg} | Batch: ${batchArg || 'All Active Batches'} | Lookback: ${activeDays} days | DryRun: ${dryRun}`);

      const preview = await getBulkAutoclaimPreview({
        targetDate: dateArg,
        activeDays,
        batch: batchArg
      });

      console.log('\n📊 --- ELIGIBILITY PREVIEW ---');
      console.log(`• Total Active Students: ${preview.totalActive}`);
      console.log(`• Already Claimed Dinner: ${preview.alreadyAvailedCount}`);
      console.log(`• Pending Dinner Claim:   ${preview.pendingAvailCount}`);
      console.log('• Batch Breakdown:', JSON.stringify(preview.batchBreakdown, null, 2));

      if (dryRun) {
        console.log('\nℹ️ Dry run completed. No records were modified.');
      } else {
        console.log(`\n🚀 Executing Auto-Claim for ${preview.pendingAvailCount} pending students...`);
        const result = await executeBulkAutoclaimDinner({
          targetDate: dateArg,
          activeDays,
          batch: batchArg,
          availedBy: {
            idNumber: 'AUTOCLAIM-CLI',
            name: 'Christmas Party Auto-Claim CLI'
          },
          dryRun: false
        });

        console.log('\n✅ --- EXECUTION SUMMARY ---');
        console.log(`• Target Date: ${result.targetDate}`);
        console.log(`• Newly Availed: ${result.newlyAvailedCount}`);
        console.log(`• Already Availed: ${result.alreadyAvailedCount}`);
        console.log(`• Failed: ${result.failedCount}`);
        if (result.errors.length > 0) {
          console.log('• Errors:', result.errors);
        }
      }

      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('❌ Fatal error:', err);
      process.exit(1);
    }
  })();
}
