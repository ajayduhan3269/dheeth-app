const express = require('express');
const router = express.Router();
const SavedQuestion = require('../models/SavedQuestion');
const Question = require('../models/Question');
const { isObjectIdOrHexString } = require('mongoose');
const verifyToken = require('../middleware/auth');

router.post('/', verifyToken, async (req, res) => {
  try {
    const { questionId, questionText, options, correctOption, explanation, subject } = req.body;
    
    if (questionId) {
      const existing = await SavedQuestion.findOne({ userId: req.user.id, questionId });
      if (existing) {
        return res.status(200).json({ message: 'Already saved', savedQuestion: existing });
      }
    }

    // Read the figures from the original, including bookmarks made at round reveal.
    const figures = isObjectIdOrHexString(questionId)
      ? await Question.findById(questionId).select('diagramUrl solutionDiagramUrls -_id').lean()
      : null;
    const savedQuestion = new SavedQuestion({
      ...figures,
      userId: req.user.id,
      questionId,
      questionText,
      options,
      correctOption,
      explanation,
      subject
    });

    await savedQuestion.save();
    res.status(201).json({ message: 'Question saved', savedQuestion });
  } catch (err) {
    console.error('Bookmark Error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/', verifyToken, async (req, res) => {
  try {
    const bookmarks = await SavedQuestion.find({ userId: req.user.id }).sort({ savedAt: -1 }).lean();
    // Older saves contain snapshots. Resolve corrections in one read without
    // overwriting saved IDs, timestamps or snapshots for unavailable questions.
    const ids = bookmarks.map(bookmark => bookmark.questionId).filter(isObjectIdOrHexString);
    if (!ids.length) return res.json(bookmarks);
    const questions = await Question.find({ category: 'tech', _id: { $in: ids } })
      .select('questionText options correctOption explanation diagramUrl solutionDiagramUrls').lean();
    const latest = new Map(questions.map(({ _id, ...content }) => [String(_id), content]));
    res.json(bookmarks.map(bookmark => {
      const current = latest.get(bookmark.questionId);
      return current
        ? { ...bookmark, diagramUrl: null, solutionDiagramUrls: [], ...current }
        : bookmark;
    }));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/:id', verifyToken, async (req, res) => {
  try {
    await SavedQuestion.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    res.json({ message: 'Bookmark removed' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
