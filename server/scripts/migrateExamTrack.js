const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const User = require('../src/models/User');
const Question = require('../src/models/Question');
const { getDefaultExamTags } = require('../src/config/examsConfig');

async function migrateExamTrack() {
  const mongoUri = process.env.MONGODB_URL || process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error('No MongoDB URI found in .env');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB for examTrack migration...');

  const now = new Date();
  const userResult = await User.updateMany(
    { $or: [{ examTrack: null }, { examTrack: { $exists: false } }] },
    {
      $set: {
        examTrack: 'civil_eng',
        examTrackUpdatedAt: now,
      },
    }
  );
  console.log(`Backfilled examTrack='civil_eng' for ${userResult.modifiedCount} existing user(s).`);

  for (const category of ['tech', 'gs', 'aptitude_core']) {
    const tags = getDefaultExamTags(category);
    const qResult = await Question.updateMany(
      {
        category,
        $or: [{ examTags: { $exists: false } }, { examTags: { $size: 0 } }],
      },
      { $set: { examTags: tags } }
    );
    console.log(`Backfilled examTags=${JSON.stringify(tags)} for ${qResult.modifiedCount} ${category} question(s).`);
  }

  await mongoose.disconnect();
  console.log('Migration complete.');
}

if (require.main === module) {
  migrateExamTrack().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}

module.exports = { migrateExamTrack };
