const fs = require('node:fs');
const path = require('node:path');
const { SUBJECT_META, getDefaultExamTags } = require('../src/config/examsConfig');
const { questionDiagrams } = require('../src/services/questionDiagrams');

// The file names are stable even when the printed chapter title is longer.
const civilFiles = new Map([
  ['Soil Mechanics', 437],
  ['Design of Steel Structures', 231],
  ['Concrete Technology', 354],
  ['Strength of Materials', 364],
  ['Structural Analysis', 170],
  ['Airport Engineering', 45],
  ['Design of Masonry Structures', 56],
  ['Railway Engineering', 122],
  ['Construction Planning and Management', 162],
  ['Docks and Harbour Engineering', 46],
  ['Tunnel Engineering', 33],
].map(([subject, count]) => [
  subject.toLowerCase().replaceAll(' ', '_') + '_questions.json', { subject, count },
]));

// The original Survey file drives two existing cards with separate progress.
const legacyCivilFiles = new Map([
  ['building_materials_questions.json', { subject: 'Building Materials', count: 228 }],
  ['environmental_engineering_questions.json', { subject: 'Environmental Engineering', count: 330 }],
  ['fluid_mechanics_questions.json', { subject: 'Fluid Mechanics', count: 368 }],
  ['highway_engineering_questions.json', { subject: 'Highway Engineering', count: 166 }],
  ['irrigation_engineering_questions.json', { subject: 'Irrigation Engineering', count: 193 }],
  ['survey_questions.json', { subject: 'Surveying', count: 366 }],
]);

function readCivilFile(file, rows) {
  const legacy = legacyCivilFiles.get(file);
  const { subject, count } = legacy || civilFiles.get(file);
  if (SUBJECT_META[subject]?.category !== 'tech' || rows.length !== count) {
    throw new Error('Expected ' + count + ' technical questions in ' + file);
  }
  return rows.map(q => {
    const location = file + ' #' + q.question_number;
    const fields = [q.question_text, q.solution, ...['a','b','c','d'].map(k => q.options?.[k])];
    if (!q.question_number || fields.some(v => typeof v !== 'string' || !v.trim()) ||
        !/^[abcd]$/.test(q.correct_answer) || new Set(fields.slice(2)).size !== 4) {
      throw new Error('Invalid question or answer at ' + location);
    }
    const diagrams = questionDiagrams(q);
    const urls = [diagrams.diagramUrl, ...(diagrams.solutionDiagramUrls || [])].filter(Boolean);
    if (urls.length !== Number(q.has_diagram) + (q.extra_diagrams?.length || 0) ||
        (q.has_diagram && !['question', 'solution'].includes(q.diagram_location))) {
      throw new Error('Missing or misplaced diagram at ' + location);
    }
    for (const url of urls) {
      if (url.startsWith('https://res.cloudinary.com/')) continue;
      if (!/^\/diagrams\/[a-z_]+\/[a-z0-9_]+\.png$/.test(url) ||
          !fs.existsSync(path.join(__dirname, '../../client/public', url))) {
        throw new Error('Invalid diagram URL at ' + location);
      }
    }
    const card = file === 'survey_questions.json' && q.subject === 'Civil Engineering'
      ? q.subject : subject;
    const legacyTopic = q.subject && q.subject !== card
      ? q.subject : q.topic || q.chapter_name || 'General';
    return {
      category: 'tech',
      examTags: getDefaultExamTags('tech'),
      subject: card,
      topic: legacy ? legacyTopic : q.chapter_name || subject,
      questionNumber: String(q.question_number),
      questionText: q.question_text,
      options: q.options,
      correctOption: q.correct_answer,
      explanation: q.solution,
      ...diagrams,
    };
  });
}

module.exports = { civilFiles, legacyCivilFiles, readCivilFile };
