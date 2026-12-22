const Question = require('../models/Question');
const User = require('../models/User');
const { journeyBatch } = require('../services/journeyBatch');
const { getCivilGroups } = require('../config/civilGroups');
const { getCivilEvent } = require('../services/civilEvent');
const {
  VALID_CATEGORIES,
  buildQuestionFilter,
  getCategoriesForTrack,
  normalizeExamTrack,
} = require('../config/examsConfig');

exports.getRandomQuestions = async (req, res) => {
  try {
    const { topic, category, examTrack, subject } = req.query;
    if (subject !== undefined && (typeof subject !== 'string' || !subject.trim())) {
      return res.status(400).json({ success: false, message: 'Invalid subject.' });
    }
    if (category && !VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category.' });
    }

    const matchStage = buildQuestionFilter({ category, examTrack, subject });
    if (topic) {
      matchStage.topic = { $regex: new RegExp(`^${topic}$`, 'i') };
    }

    const selectedQuestions = await Question.aggregate([
      { $match: matchStage },
      { $sample: { size: 5 } },
      { $project: { seedKey: 0 } }
    ]);

    res.status(200).json({
      success: true,
      count: selectedQuestions.length,
      data: selectedQuestions
    });
  } catch (error) {
    console.error('Error fetching random questions:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch questions from database.',
      error: error.message
    });
  }
};

exports.getSubjects = async (req, res) => {
  try {
    const { category, examTrack } = req.query;
    if (category && !VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category.' });
    }

    let filter = buildQuestionFilter({ category, examTrack });
    const normalizedTrack = normalizeExamTrack(examTrack);
    if (!category && normalizedTrack) {
      filter = {
        ...filter,
        category: { $in: getCategoriesForTrack(normalizedTrack) },
      };
    }

    const subjects = await Question.distinct('subject', filter);
    res.status(200).json({
      success: true,
      data: subjects,
      ...(category === 'tech' ? { groups: getCivilGroups(subjects), civilEvent: getCivilEvent(subjects) } : {}),
    });
  } catch (error) {
    console.error('Error fetching subjects:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch subjects from database.',
      error: error.message
    });
  }
};

exports.getSoloPracticeQuestions = async (req, res) => {
  try {
    const { topic, category, subject, nodeIndex, examTrack } = req.query;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (category && !VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category.' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const resolvedTrack = normalizeExamTrack(examTrack) || user.examTrack || null;

    // ── Journey mode: deterministic batch by subject + nodeIndex ──
    if (subject && nodeIndex !== undefined) {
      const idx = parseInt(nodeIndex, 10);
      const { skip, size } = journeyBatch(subject, idx);

      const query = buildQuestionFilter({
        category,
        subject,
        examTrack: category === 'gs' ? resolvedTrack : null,
      });
      if (topic) {
        query.topic = topic;
      }

      // Fetch a deterministic, ordered batch so each node always serves the same questions
      const questions = await Question.find({ ...query, duplicateOf: { $exists: false } })
        .sort({ _id: 1 })
        .skip(skip)
        .limit(size)
        .lean();

      return res.status(200).json({
        success: true,
        count: questions.length,
        data: questions
      });
    }

    // ── Legacy topic-based random mode (for non-journey callers) ──
    const matchStage = buildQuestionFilter({ category, subject, examTrack: resolvedTrack });
    if (topic) matchStage.topic = { $regex: new RegExp(`^${topic}$`, 'i') };

    const wrongIds = user.wrongQuestions || [];

    // Prioritize wrong questions first
    let questions = [];
    if (wrongIds.length > 0) {
      const wrongMatch = { ...matchStage, _id: { $in: wrongIds } };
      questions = await Question.aggregate([
        { $match: wrongMatch },
        { $sample: { size: 5 } }
      ]);
    }

    // Fill remaining slots with unseen questions
    if (questions.length < 5) {
      const seenIds = user.seenQuestions || [];
      const remainingFilter = {
        ...matchStage,
        _id: {
          $nin: [...new Set([...seenIds.map(id => id.toString()), ...questions.map(q => q._id.toString())])]
        }
      };
      const additional = await Question.aggregate([
        { $match: remainingFilter },
        { $sample: { size: 5 - questions.length } }
      ]);
      questions = [...questions, ...additional];
    }

    // Stage 3: Fill remaining slots with general pool questions (seen or unseen), excluding already selected
    if (questions.length < 5) {
      const selectedIds = questions.map(q => q._id);
      const remainingFilter = {
        ...matchStage,
        _id: { $nin: selectedIds }
      };
      const additional = await Question.aggregate([
        { $match: remainingFilter },
        { $sample: { size: 5 - questions.length } }
      ]);
      questions = [...questions, ...additional];
    }

    res.status(200).json({
      success: true,
      count: questions.length,
      data: questions
    });
  } catch (error) {
    console.error('Error fetching solo practice questions:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch practice questions.',
      error: error.message
    });
  }
};

