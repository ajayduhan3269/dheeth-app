const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  password: {
    type: String,
    required: true,
  },
  eloRating: {
    type: Number,
    default: 1200,
  },
  matches: {
    type: Number,
    default: 0,
  },
  wins: {
    type: Number,
    default: 0,
  },
  avatarSeed: {
    type: String,
    default: 'default-seed',
  },
  bio: {
    type: String,
    default: '',
    trim: true,
    maxlength: 160,
  },
  examTrack: {
    type: String,
    enum: ['civil_eng', 'ssc_allied', null],
    default: null,
    index: true,
  },
  targetExam: {
    type: String,
    default: null,
    trim: true,
    maxlength: 40,
  },
  examTrackUpdatedAt: {
    type: Date,
    default: null,
  },
  title: {
    type: String,
    default: 'Novice',
  },
  subjectXP: {
    type: Map,
    of: Number,
    default: {},
  },
  seenQuestions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Question'
  }],
  wrongQuestions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Question'
  }],
  journeyProgress: {
    type: Map,
    of: new mongoose.Schema({
      nodeId: String,
      status: { type: String, enum: ['locked', 'available', 'completed'], default: 'locked' },
      bestScore: { type: Number, default: 0 },
      completedAt: Date
    }, { _id: false }),
    default: {}
  },
  coins: { type: Number, default: 0 },
  // These fields are written independently. Defaults on legacy documents can
  // overwrite a concurrent favourite edit or bonus when the document is saved.
  civilFavourites: { type: [String], default: undefined, validate: names => Array.isArray(names) && names.length <= 5 },
  civilDailyClaimed: String,
  civilHourClaimed: String,
  dailyQuestionsAnswered: { type: Number, default: 0 },
  dailyWins: { type: Number, default: 0 },
  dailyGoal: { type: Number, default: 50 },
  dailyTiersClaimed: [{ type: Number }],
  lastActiveDate: { type: String, default: '' },
  streak: { type: Number, default: 0 },
  streakFreeze: { type: Number, default: 0 },
  ownedItems: [{ type: String }],
  equippedAvatar: { type: String, default: 'default-seed' },
  conqueredStates: [{
    stateId: { type: String },
    castleLevel: { type: Number, default: 1 },
    ownedSince: { type: Date, default: Date.now },
    shieldUntil: { type: Date, default: null },
    lastTributeAt: { type: Date, default: Date.now },
    lastMaintainedAt: { type: Date, default: Date.now },
  }],
  siegeCooldowns: [{
    stateId: String,
    expiresAt: Date,
  }],
  friends: [{
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    username: String,
    status: { type: String, enum: ['pending', 'pending_sent', 'pending_received', 'accepted'], default: 'pending' }
  }],
  pushSubscriptions: [{
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true }
    },
    createdAt: { type: Date, default: Date.now }
  }],
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);
