const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Question = require('../models/Question');
const jwt = require('jsonwebtoken');
const {
  normalizeExamTrack,
  getExamConfig,
  getDefaultModeForTrack,
  getDefaultBios,
} = require('../config/examsConfig');

const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'No token provided' });
  try {
    const secret = process.env.JWT_SECRET || 'fallback_secret_key_change_me';
    req.user = jwt.verify(token, secret);
    next();
  } catch (err) {
    res.status(401).json({ message: 'Invalid token' });
  }
};

router.get('/me', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/civil-favourites', verifyToken, async (req, res) => {
  try {
    const subjects = req.body?.subjects;
    if (!Array.isArray(subjects) || subjects.length > 5 ||
        subjects.some(subject => typeof subject !== 'string' || !subject.trim()) ||
        new Set(subjects).size !== subjects.length) {
      return res.status(400).json({ success: false, message: 'Choose up to five distinct Civil subjects.' });
    }

    if (subjects.length) {
      const available = await Question.distinct('subject', { category: 'tech' });
      if (subjects.some(subject => !available.includes(subject))) {
        return res.status(400).json({ success: false, message: 'A selected Civil subject is unavailable.' });
      }
    }

    const result = await User.updateOne(
      { _id: req.user.id, examTrack: 'civil_eng' },
      { $set: { civilFavourites: subjects } },
      { runValidators: true }
    );
    if (!result.matchedCount) {
      return res.status(403).json({ success: false, message: 'Civil favourites require the Civil Engineering track.' });
    }
    res.json({ success: true, civilFavourites: subjects });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save Civil favourites.' });
  }
});

router.put('/profile', verifyToken, async (req, res) => {
  try {
    const { avatarSeed, bio, targetExam } = req.body;
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (avatarSeed !== undefined) user.avatarSeed = avatarSeed;
    if (bio !== undefined) user.bio = String(bio).slice(0, 160);
    if (targetExam !== undefined) {
      user.targetExam = typeof targetExam === 'string' && targetExam.trim()
        ? targetExam.trim().slice(0, 40)
        : null;
    }

    await user.save();
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

router.patch('/exam-track', verifyToken, async (req, res) => {
  try {
    const normalizedTrack = normalizeExamTrack(req.body?.examTrack);
    if (!normalizedTrack) {
      return res.status(400).json({ ok: false, message: 'Invalid examTrack. Choose civil_eng or ssc_allied.' });
    }

    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ ok: false, message: 'User not found' });

    const trackConfig = getExamConfig(normalizedTrack);
    const defaultBios = getDefaultBios();

    user.examTrack = normalizedTrack;
    user.examTrackUpdatedAt = new Date();

    if (req.body?.targetExam !== undefined) {
      user.targetExam = typeof req.body.targetExam === 'string' && req.body.targetExam.trim()
        ? req.body.targetExam.trim().slice(0, 40)
        : null;
    } else if (!user.targetExam || !trackConfig.targetPaperOptions.includes(user.targetExam)) {
      user.targetExam = trackConfig.targetPaperOptions[0];
    }

    if (!user.bio || !user.bio.trim() || defaultBios.includes(user.bio.trim())) {
      user.bio = trackConfig.defaultBio;
    }

    await user.save();

    res.json({
      ok: true,
      user,
      defaultMode: getDefaultModeForTrack(normalizedTrack),
    });
  } catch (err) {
    console.error('Failed to update exam track:', err);
    res.status(500).json({ ok: false, message: 'Server error updating exam track' });
  }
});

module.exports = router;
