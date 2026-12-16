const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { normalizeExamTrack, getExamConfig } = require('../config/examsConfig');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_key_change_me';

// POST /register
router.post('/register', async (req, res) => {
  try {
    const { username, password, examTrack: rawExamTrack, targetExam } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }

    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res.status(409).json({ message: 'Username already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const normalizedTrack = normalizeExamTrack(rawExamTrack);
    const cleanTargetExam = typeof targetExam === 'string' && targetExam.trim()
      ? targetExam.trim().slice(0, 40)
      : null;

    const newUser = new User({
      username,
      password: hashedPassword,
      examTrack: normalizedTrack,
      targetExam: cleanTargetExam,
      examTrackUpdatedAt: normalizedTrack ? new Date() : null,
      bio: normalizedTrack ? getExamConfig(normalizedTrack).defaultBio : '',
    });

    await newUser.save();

    const token = jwt.sign(
      { id: newUser._id, username: newUser.username },
      JWT_SECRET,
      { expiresIn: '1d' }
    );

    res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: newUser._id,
        username: newUser.username,
        eloRating: newUser.eloRating,
        matches: newUser.matches,
        wins: newUser.wins,
        examTrack: newUser.examTrack ?? null,
        targetExam: newUser.targetExam ?? null,
        needsOnboarding: !newUser.examTrack,
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// POST /login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    const token = jwt.sign(
      { id: user._id, username: user.username },
      JWT_SECRET,
      { expiresIn: '1d' }
    );

    res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        username: user.username,
        eloRating: user.eloRating,
        matches: user.matches,
        wins: user.wins,
        examTrack: user.examTrack ?? null,
        targetExam: user.targetExam ?? null,
        needsOnboarding: !user.examTrack,
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

module.exports = router;
