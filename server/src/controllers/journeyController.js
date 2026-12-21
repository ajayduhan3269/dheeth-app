const User = require('../models/User');
const Question = require('../models/Question');
const {
  VALID_CATEGORIES,
  MODE_CONFIG,
  SUBJECT_META,
  buildQuestionFilter,
  normalizeExamTrack,
} = require('../config/examsConfig');

const { BATCH_SIZE, journeyBatch } = require('../services/journeyBatch');

function buildNodeId({ category, subject, chapterName, index }) {
  const subjectSlug = subject.toLowerCase().replace(/\s+/g, '_');
  if (category === 'gs') {
    const chapterSlug = chapterName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return `${subjectSlug}_${chapterSlug}_level_${index + 1}`;
  }
  if (category === 'aptitude_core') {
    const chapterSlug = chapterName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return `aptitude_core_${subjectSlug}_${chapterSlug}_level_${index + 1}`;
  }
  return `${subjectSlug}_level_${index + 1}`;
}

async function buildSubjectJourneyData(subject, category, baseFilter) {
  const layout = MODE_CONFIG[category]?.journeyLayout || 'flat';
  const icon = SUBJECT_META[subject]?.emoji || '📖';

  if (layout === 'grouped') {
    const matchFilter = { ...baseFilter, subject, category };
    const chaptersData = await Question.aggregate([
      { $match: matchFilter },
      { $group: { _id: '$topic', count: { $sum: 1 }, minId: { $min: '$_id' } } },
      { $sort: { minId: 1 } },
    ]);

    let totalQuestionsForSubject = 0;
    const chapters = chaptersData.map((chap) => {
      const chapterName = chap._id || 'General';
      const totalQuestions = chap.count;
      totalQuestionsForSubject += totalQuestions;
      const nodeCount = Math.ceil(totalQuestions / BATCH_SIZE);

      const nodes = [];
      for (let i = 0; i < nodeCount; i++) {
        const isLast = i === nodeCount - 1;
        const questionsInNode = isLast ? totalQuestions - i * BATCH_SIZE : BATCH_SIZE;
        const isMilestone = (i + 1) % 5 === 0;
        nodes.push({
          nodeId: buildNodeId({ category, subject, chapterName, index: i }),
          title: `Level ${i + 1}`,
          chapterName,
          nodeIndex: i,
          isMilestone,
          coins: isMilestone ? 150 : (i < 5 ? 50 : i < 15 ? 75 : 100),
          questionsRequired: questionsInNode,
          passScore: 70,
        });
      }
      return { chapterName, totalQuestions, nodes };
    });

    return {
      subject,
      category,
      icon,
      totalQuestions: totalQuestionsForSubject,
      chapters,
    };
  }

  const totalQuestions = await Question.countDocuments({
    ...baseFilter, subject, duplicateOf: { $exists: false },
  });

  const nodes = [];
  for (let i = 0; ; i++) {
    const { skip, size } = journeyBatch(subject, i);
    if (skip >= totalQuestions) break;
    const questionsInNode = Math.min(size, totalQuestions - skip);
    const isMilestone = (i + 1) % 5 === 0;
    nodes.push({
      nodeId: buildNodeId({ category, subject, index: i }),
      title: `Level ${i + 1}`,
      nodeIndex: i,
      isMilestone,
      coins: isMilestone ? 150 : (i < 5 ? 50 : i < 15 ? 75 : 100),
      questionsRequired: questionsInNode,
      passScore: 70,
    });
  }

  return {
    subject,
    category: category || 'tech',
    icon,
    totalQuestions,
    nodes,
  };
}

exports.getJourneySubjects = async (req, res) => {
  try {
    const { category, examTrack } = req.query;
    if (category && !VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category.' });
    }

    const filter = buildQuestionFilter({ category, examTrack });

    // Get only subjects that actually have questions in the DB
    const subjectNames = await Question.distinct('subject', filter);

    const subjects = await Promise.all(
      subjectNames.map(async (subject) => {
        let resolvedCategory = category;
        if (!resolvedCategory) {
          const sample = await Question.findOne({ ...filter, subject }).select('category').lean();
          resolvedCategory = sample?.category || 'tech';
        }
        return buildSubjectJourneyData(subject, resolvedCategory, filter);
      })
    );

    // Sort alphabetically for consistency
    subjects.sort((a, b) => a.subject.localeCompare(b.subject));

    res.json({ success: true, data: subjects });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getJourneyProgress = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const progress = {};
    if (user.journeyProgress) {
      user.journeyProgress.forEach((value, key) => {
        progress[key] = value;
      });
    }

    res.json({
      success: true,
      data: {
        progress,
        coins: user.coins || 0,
        streakFreeze: user.streakFreeze || 0,
        streak: user.streak || 0
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.completeNode = async (req, res) => {
  try {
    const { subject, nodeId, score, totalQuestions, answers, category: requestedCategory, examTrack: requestedTrack } = req.body;
    if (!subject || !nodeId || score === undefined) {
      return res.status(400).json({ success: false, message: 'subject, nodeId, and score are required' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const resolvedTrack = normalizeExamTrack(requestedTrack) || user.examTrack || null;
    const sampleQuery = buildQuestionFilter({
      subject,
      category: requestedCategory && VALID_CATEGORIES.includes(requestedCategory) ? requestedCategory : undefined,
      examTrack: resolvedTrack,
    });

    const sampleQuestion = await Question.findOne(sampleQuery);
    if (!sampleQuestion) {
      return res.status(404).json({ success: false, message: 'Subject not found or has no questions' });
    }
    const category = sampleQuestion.category || 'tech';
    const baseFilter = buildQuestionFilter({
      category,
      examTrack: category === 'gs' ? resolvedTrack : null,
    });

    const journeyData = await buildSubjectJourneyData(subject, category, baseFilter);
    const nodes = Array.isArray(journeyData.chapters)
      ? journeyData.chapters.flatMap((chap) => chap.nodes)
      : (journeyData.nodes || []);

    const node = nodes.find(n => n.nodeId === nodeId);
    if (!node) return res.status(404).json({ success: false, message: 'Node not found' });

    const percentage = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
    const passed = percentage >= node.passScore;

    if (!user.journeyProgress) user.journeyProgress = new Map();

    const existingProgress = user.journeyProgress.get(nodeId) || { status: 'available', bestScore: 0 };
    const currentBest = existingProgress.bestScore || 0;
    const wasCompleted = existingProgress.status === 'completed';
    let coinsAwarded = 0;
    let streakShieldAwarded = false;

    if (passed) {
      user.journeyProgress.set(nodeId, {
        nodeId,
        status: 'completed',
        bestScore: Math.max(percentage, currentBest),
        completedAt: existingProgress.completedAt || new Date()
      });

      // Unlock next node
      const nodeIndex = nodes.findIndex(n => n.nodeId === nodeId);
      if (nodeIndex >= 0 && nodeIndex < nodes.length - 1) {
        const nextNodeId = nodes[nodeIndex + 1].nodeId;
        const nextProgress = user.journeyProgress.get(nextNodeId);
        if (!nextProgress || nextProgress.status === 'locked') {
          user.journeyProgress.set(nextNodeId, { nodeId: nextNodeId, status: 'available', bestScore: nextProgress?.bestScore || 0 });
        }
      }

      // Award coins and streak shield only on first completion
      if (!wasCompleted) {
        coinsAwarded = node.coins;
        user.coins = (user.coins || 0) + node.coins;

        // Milestone bonus: every 5th node awards a Streak Shield!
        if (node.isMilestone) {
          user.streakFreeze = (user.streakFreeze || 0) + 1;
          streakShieldAwarded = true;
        }
      }
    } else if (percentage > currentBest) {
      user.journeyProgress.set(nodeId, { nodeId, status: 'available', bestScore: percentage });
    }

    // Process seen and wrong questions for spaced repetition
    if (answers && Array.isArray(answers)) {
      if (!user.seenQuestions) user.seenQuestions = [];
      if (!user.wrongQuestions) user.wrongQuestions = [];

      answers.forEach(ans => {
        if (!ans.questionId) return;
        const qIdStr = ans.questionId.toString();
        
        // Add to seen if not already there
        if (!user.seenQuestions.some(id => id.toString() === qIdStr)) {
          user.seenQuestions.push(ans.questionId);
        }
      });

      // Limit seen questions list to the last 50 questions (FIFO sliding window)
      const MAX_SEEN_LIMIT = 50;
      if (user.seenQuestions.length > MAX_SEEN_LIMIT) {
        user.seenQuestions = user.seenQuestions.slice(-MAX_SEEN_LIMIT);
      }

      answers.forEach(ans => {
        if (!ans.questionId) return;
        const qIdStr = ans.questionId.toString();

        // Handle wrong/right for spaced repetition
        const isWrongListIdx = user.wrongQuestions.findIndex(id => id.toString() === qIdStr);
        if (ans.isCorrect) {
          // Remove from wrong list if they got it right!
          if (isWrongListIdx !== -1) {
            user.wrongQuestions.splice(isWrongListIdx, 1);
          }
        } else {
          // Add to wrong list if not already there
          if (isWrongListIdx === -1) {
            user.wrongQuestions.push(ans.questionId);
          }
        }
      });
    }

    await user.save();

    const progressObj = {};
    user.journeyProgress.forEach((value, key) => {
      progressObj[key] = value;
    });

    res.json({
      success: true,
      data: {
        passed,
        percentage,
        coinsAwarded,
        totalCoins: user.coins,
        isMilestone: !!node.isMilestone,
        streakShieldAwarded,
        streakFreeze: user.streakFreeze,
        progress: progressObj
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
