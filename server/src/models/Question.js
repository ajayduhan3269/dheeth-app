const mongoose = require('mongoose');
const { VALID_CATEGORIES, getDefaultExamTags } = require('../config/examsConfig');

const questionSchema = new mongoose.Schema({
  subject: { type: String, required: true },
  topic: { type: String, required: false },
  category: { type: String, enum: VALID_CATEGORIES, default: 'tech', index: true },
  examTags: { type: [String], default: undefined },
  paperTag: { type: String, default: null, trim: true },
  questionNumber: { type: String },
  questionText: { type: String, required: true },
  options: {
    a: { type: String, required: true },
    b: { type: String, required: true },
    c: { type: String, required: true },
    d: { type: String, required: true }
  },
  correctOption: { type: String, required: true },
  explanation: { type: String, required: true },
  hasDiagram: { type: Boolean, default: false },
  diagramUrl: { type: String, default: null },
  solutionDiagramUrls: { type: [String], default: undefined },
  seedKey: { type: String, select: false },
  duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', select: false }
});

// Keep old IDs resolvable by history and drills, but never sample their copies.
questionSchema.pre('aggregate', function () {
  const stages = this.pipeline();
  const sample = stages.findIndex(stage => stage.$sample);
  if (sample >= 0) stages.splice(sample, 0, { $match: { duplicateOf: { $exists: false } } });
});

questionSchema.pre('save', function () {
  if (!this.examTags || this.examTags.length === 0) {
    this.examTags = getDefaultExamTags(this.category);
  }
});

questionSchema.index({ category: 1, subject: 1, topic: 1 });
questionSchema.index({ examTags: 1, category: 1, subject: 1 });

module.exports = mongoose.model('Question', questionSchema);
