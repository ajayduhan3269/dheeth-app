const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { normalizeExamTrack } = require('../config/examsConfig');

router.get('/', async (req, res) => {
  try {
    const rawTrack = req.query?.examTrack;
    const normalizedTrack = rawTrack && rawTrack !== 'all' ? normalizeExamTrack(rawTrack) : null;

    let filter = {};
    if (normalizedTrack === 'civil_eng') {
      filter = {
        $or: [
          { examTrack: 'civil_eng' },
          { examTrack: null },
          { examTrack: { $exists: false } },
        ],
      };
    } else if (normalizedTrack === 'ssc_allied') {
      filter = { examTrack: 'ssc_allied' };
    }

    // Fetch top 10 users sorted by ELO rating in descending order
    const topUsers = await User.find(filter)
      .sort({ eloRating: -1 })
      .limit(10)
      .select('username eloRating wins matches avatarSeed equippedAvatar examTrack targetExam');
    
    // Map to structure expected by the frontend
    const mappedUsers = topUsers.map(u => ({
      _id: u._id,
      username: u.username,
      avatarSeed: u.equippedAvatar || u.avatarSeed || 'default-seed',
      examTrack: u.examTrack || 'civil_eng',
      targetExam: u.targetExam || null,
      stats: {
        eloRating: u.eloRating,
        wins: u.wins,
        totalMatches: u.matches
      }
    }));
    
    res.json(mappedUsers);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch leaderboard' });
  }
});

module.exports = router;
