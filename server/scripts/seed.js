const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const fs = require('fs');
const path = require('path');
if (require.main === module) require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const Question = require('../src/models/Question');
const { getDefaultExamTags } = require('../src/config/examsConfig');
const { civilFiles, legacyCivilFiles, readCivilFile } = require('./civilSeeds');

// Different questions may share a prompt such as "Select the correct statement".
// Compare the full choice set, independent of its order and whitespace.
function questionKey(q) {
  const clean = v => String(v ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const choices = ['a', 'b', 'c', 'd'].map(k => clean(q.options?.[k])).sort();
  const content = [q.category, clean(q.questionText), ...choices];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

async function insertMissing(questions, { dryRun = false } = {}) {
  const categories = [...new Set(questions.map(q => q.category))];
  const known = new Set();
  // Include old rows which predate seedKey without rewriting their IDs or data.
  const existing = Question.find({ category: { $in: categories } })
    .select('category questionText options +seedKey').lean().cursor();
  for await (const q of existing) {
    known.add(questionKey(q));
    if (q.seedKey) known.add(q.seedKey);
  }
  const pending = [];
  for (const q of questions) {
    const seedKey = questionKey(q);
    if (known.has(seedKey)) continue;
    known.add(seedKey);
    const doc = new Question({ ...q, seedKey });
    await doc.validate();
    pending.push(doc.toObject());
  }
  console.log('Input:', questions.length, 'Skipped:', questions.length - pending.length, 'New:', pending.length);
  if (dryRun || !pending.length) return 0;

  // The sparse index also guards against two concurrent seed processes.
  await Question.collection.createIndex({ seedKey: 1 }, { unique: true, sparse: true });
  const result = await Question.collection.bulkWrite(pending.map(doc => ({
    updateOne: {
      filter: { seedKey: doc.seedKey },
      update: { $setOnInsert: doc },
      upsert: true,
    },
  })));
  return result.upsertedCount;
}

const seedDatabase = async () => {
  try {
    const args = process.argv.slice(2);
    if (args.some(arg => !['--civil', '--dry-run'].includes(arg))) {
      throw new Error('Expected node scripts/seed.js [--civil] [--dry-run]');
    }
    const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.MONGODB_URL;
    if (!mongoUri) {
      console.error('No MongoDB URI found in .env');
      process.exit(1);
    }
    console.log('Connecting to MongoDB...');
    await mongoose.connect(mongoUri, { autoIndex: false, autoCreate: false });
    console.log('Connected to DB...');

    const seedsDir = path.join(__dirname, '..', 'data', 'seeds');
    console.log('Looking for seed files in:', seedsDir);
    const files = args.includes('--civil')
      ? [...civilFiles.keys()]
      : fs.readdirSync(seedsDir).filter(file => file.endsWith('.json'));
    console.log('Found files:', files);

    if (files.length === 0) {
      console.log('No seed files found in data/seeds. Exiting.');
      process.exit(0);
    }

    let allQuestions = [];

    for (const file of files) {
      const filePath = path.join(seedsDir, file);
      const fileData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (civilFiles.has(file) || legacyCivilFiles.has(file)) {
        allQuestions.push(...readCivilFile(file, fileData));
        console.log('Loaded', fileData.length, 'questions from', file);
        continue;
      }

      const isGsFile = file.includes('BIOLOGY') || file.includes('HISTORY') || file.includes('POLITY') || file.includes('GEOGRAPHY');

      const formattedQuestions = fileData.map(q => {
        let baseSubject = q.subject;
        let finalTopic = q.topic || q.chapter_name || 'General';
        let category = 'tech';
        let qNum = q.question_number || '';

        if (isGsFile) {
          category = 'gs';
          
          // Clean topic/chapter name (e.g. CELL -> Cell, MUGHALS -> Mughals)
          if (finalTopic && finalTopic === finalTopic.toUpperCase()) {
            finalTopic = finalTopic
              .toLowerCase()
              .split(' ')
              .map(word => word.charAt(0).toUpperCase() + word.slice(1))
              .join(' ')
              .replace(/\/([a-z])/g, (m, p1) => '/' + p1.toUpperCase());
          }

          // Clean question number for Biology (e.g. Level I - 12 -> 12)
          if (typeof qNum === 'string') {
            const match = qNum.match(/Level\s+[IVXLCDM]+\s*-\s*(\d+)/i);
            if (match) {
              qNum = match[1];
            } else if (qNum.includes('-')) {
              const parts = qNum.split('-');
              qNum = parts[parts.length - 1].trim();
            }
          }
        } else {
          // Technical subject resolving logic
          if (file.includes('fluid_mechanics')) baseSubject = 'Fluid Mechanics';
          if (file.includes('highway_engineering')) baseSubject = 'Highway Engineering';
          if (file.includes('soil_mechanics')) baseSubject = 'Soil Mechanics';
          if (file.includes('building_materials')) baseSubject = 'Building Materials';
          if (file.includes('environmental_engineering')) baseSubject = 'Environmental Engineering';
          if (file.includes('irrigation_engineering')) baseSubject = 'Irrigation Engineering';

          if (q.subject && q.subject !== baseSubject) {
            finalTopic = q.subject;
          }
        }

        return {
          subject: baseSubject,
          topic: finalTopic,
          category: category,
          examTags: getDefaultExamTags(category),
          paperTag: q.paperTag || q.paper_tag || null,
          questionNumber: qNum,
          questionText: q.question_text || q.questionText || 'No question text',
          options: {
            a: q.options?.a || 'N/A',
            b: q.options?.b || 'N/A',
            c: q.options?.c || 'N/A',
            d: q.options?.d || 'N/A'
          },
          correctOption: q.correct_answer || q.correctOption || 'a',
          explanation: q.solution || q.explanation || 'No explanation provided.',
          hasDiagram: q.has_diagram || false,
          diagramUrl: q.diagram_link || q.diagram_url || null
        };
      });

      allQuestions = allQuestions.concat(formattedQuestions);
      console.log(`Loaded ${fileData.length} questions from ${file}`);
    }

    const inserted = await insertMissing(allQuestions, { dryRun: args.includes('--dry-run') });
    console.log('Inserted:', inserted);
  } catch (err) {
    console.error('Error seeding data:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) seedDatabase();
module.exports = { questionKey, insertMissing };
