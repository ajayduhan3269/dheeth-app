const VALID_TRACKS = ['civil_eng', 'ssc_allied'];
const VALID_CATEGORIES = ['tech', 'gs', 'aptitude_core'];

const EXAMS_CONFIG = {
  civil_eng: {
    id: 'civil_eng',
    name: 'Civil Engineering',
    shortName: 'Civil Eng',
    examBadges: ['SSC JE', 'GATE', 'State AE', 'RRB JE'],
    targetPaperOptions: ['SSC JE', 'GATE CE', 'State AE', 'RRB JE'],
    tagline: 'Core technical engineering + General Studies',
    defaultMode: 'tech',
    defaultBio: 'Aspiring Civil Engineer',
    accentColor: 'dh-accent',
    modes: [
      { id: 'tech', label: 'Civil Eng', shortLabel: 'Tech', icon: '🏗️' },
      { id: 'gs', label: 'GS', shortLabel: 'GS', icon: '🌍' },
    ],
  },
  ssc_allied: {
    id: 'ssc_allied',
    name: 'SSC CGL & Similar Exams',
    shortName: 'SSC & Govt',
    examBadges: ['SSC CGL', 'CHSL', 'CPO', 'MTS', 'RRB NTPC'],
    targetPaperOptions: ['SSC CGL', 'SSC CHSL', 'SSC CPO', 'SSC MTS', 'RRB NTPC', 'State Govt'],
    tagline: 'Quant, Reasoning, English, Computer & General Awareness',
    defaultMode: 'aptitude_core',
    defaultBio: 'SSC & Govt Exam Aspirant',
    accentColor: 'dh-blue',
    modes: [
      { id: 'aptitude_core', label: 'CGL & Core', shortLabel: 'Core', icon: '🎯' },
      { id: 'gs', label: 'GS / GA', shortLabel: 'GA', icon: '🌍' },
    ],
  },
};

const MODE_CONFIG = {
  tech: {
    id: 'tech',
    label: 'Civil Eng',
    badge: '🏗️ Civil Eng',
    journeyLayout: 'flat',
    questionsPerLevel: 10,
    defaultExamTags: ['civil_eng'],
  },
  aptitude_core: {
    id: 'aptitude_core',
    label: 'CGL & Core',
    badge: '🎯 CGL & Core',
    journeyLayout: 'grouped',
    questionsPerLevel: 10,
    defaultExamTags: ['ssc_allied'],
  },
  gs: {
    id: 'gs',
    label: 'General Studies & Awareness',
    badge: '🌍 GS',
    journeyLayout: 'grouped',
    questionsPerLevel: 10,
    defaultExamTags: ['civil_eng', 'ssc_allied'],
  },
};

const SUBJECT_META = {
  // Civil Engineering (tech)
  'Fluid Mechanics': {
    category: 'tech',
    emoji: '💧',
    gradient: 'from-cyan-500 to-blue-700',
    duelColor: 'from-blue-500/20 to-cyan-500/10 border-blue-500/30 text-blue-400',
  },
  'Building Materials': {
    category: 'tech',
    emoji: '🧱',
    gradient: 'from-rose-500 to-red-700',
    duelColor: 'from-rose-500/20 to-pink-500/10 border-rose-500/30 text-rose-400',
  },
  'Highway Engineering': {
    category: 'tech',
    emoji: '🛣️',
    gradient: 'from-slate-500 to-gray-700',
    duelColor: 'from-slate-500/20 to-zinc-500/10 border-slate-500/30 text-slate-300',
  },
  'Irrigation Engineering': {
    category: 'tech',
    emoji: '🌾',
    gradient: 'from-lime-500 to-green-700',
    duelColor: 'from-lime-500/20 to-green-500/10 border-lime-500/30 text-lime-400',
  },
  'Environmental Engineering': {
    category: 'tech',
    emoji: '🌿',
    gradient: 'from-teal-500 to-emerald-700',
    duelColor: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
  },
  'Soil Mechanics': {
    category: 'tech',
    emoji: '🪨',
    gradient: 'from-amber-500 to-orange-700',
    duelColor: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400',
  },
  'Structural Analysis': {
    category: 'tech',
    emoji: '🏗️',
    gradient: 'from-purple-500 to-indigo-700',
    duelColor: 'from-purple-500/20 to-indigo-500/10 border-purple-500/30 text-purple-400',
  },
  'Design of Steel Structures': {
    category: 'tech',
    emoji: '🔩',
    gradient: 'from-slate-500 to-blue-700',
    duelColor: 'from-slate-500/20 to-blue-500/10 border-slate-500/30 text-slate-400',
  },
  'Concrete Technology': {
    category: 'tech',
    emoji: '🏢',
    gradient: 'from-stone-500 to-zinc-700',
    duelColor: 'from-stone-500/20 to-zinc-500/10 border-stone-500/30 text-stone-400',
  },
  'Strength of Materials': {
    category: 'tech',
    emoji: '💪',
    gradient: 'from-red-500 to-orange-700',
    duelColor: 'from-red-500/20 to-orange-500/10 border-red-500/30 text-red-400',
  },
  'Airport Engineering': {
    category: 'tech',
    emoji: '✈️',
    gradient: 'from-sky-500 to-indigo-700',
    duelColor: 'from-sky-500/20 to-indigo-500/10 border-sky-500/30 text-sky-400',
  },
  'Design of Masonry Structures': {
    category: 'tech',
    emoji: '🏛️',
    gradient: 'from-orange-500 to-amber-700',
    duelColor: 'from-orange-500/20 to-amber-500/10 border-orange-500/30 text-orange-400',
  },
  'Railway Engineering': {
    category: 'tech',
    emoji: '🚆',
    gradient: 'from-indigo-500 to-violet-700',
    duelColor: 'from-indigo-500/20 to-violet-500/10 border-indigo-500/30 text-indigo-400',
  },
  'Construction Planning and Management': {
    category: 'tech',
    emoji: '📋',
    gradient: 'from-yellow-500 to-amber-700',
    duelColor: 'from-yellow-500/20 to-amber-500/10 border-yellow-500/30 text-yellow-400',
  },
  'Docks and Harbour Engineering': {
    category: 'tech',
    emoji: '⚓',
    gradient: 'from-blue-500 to-teal-700',
    duelColor: 'from-blue-500/20 to-teal-500/10 border-blue-500/30 text-blue-400',
  },
  'Tunnel Engineering': {
    category: 'tech',
    emoji: '🚇',
    gradient: 'from-violet-500 to-slate-700',
    duelColor: 'from-violet-500/20 to-slate-500/10 border-violet-500/30 text-violet-400',
  },
  'Surveying': {
    category: 'tech',
    emoji: '🔭',
    gradient: 'from-blue-500 to-indigo-700',
    duelColor: 'from-indigo-500/20 to-purple-500/10 border-indigo-500/30 text-indigo-400',
  },
  'Civil Engineering': {
    category: 'tech',
    emoji: '🏗️',
    gradient: 'from-orange-500 to-red-700',
    duelColor: 'from-orange-500/20 to-red-500/10 border-orange-500/30 text-orange-400',
  },

  // SSC CGL & Allied Core (aptitude_core)
  'Quantitative Aptitude': {
    category: 'aptitude_core',
    emoji: '🧮',
    shortName: 'Quant',
    gradient: 'from-sky-500 to-indigo-700',
    duelColor: 'from-sky-500/20 to-indigo-500/10 border-sky-500/30 text-sky-400',
  },
  'General Intelligence & Reasoning': {
    category: 'aptitude_core',
    emoji: '🧩',
    shortName: 'Reasoning',
    gradient: 'from-purple-500 to-fuchsia-700',
    duelColor: 'from-purple-500/20 to-fuchsia-500/10 border-purple-500/30 text-purple-400',
  },
  'English Comprehension': {
    category: 'aptitude_core',
    emoji: '📖',
    shortName: 'English',
    gradient: 'from-emerald-500 to-teal-700',
    duelColor: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
  },
  'Computer Proficiency': {
    category: 'aptitude_core',
    emoji: '💻',
    shortName: 'Computer',
    gradient: 'from-amber-500 to-orange-700',
    duelColor: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400',
  },

  // Shared General Studies / Awareness (gs)
  'General Studies': {
    category: 'gs',
    emoji: '📚',
    gradient: 'from-emerald-500 to-teal-700',
    duelColor: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
  },
  'Ancient History': {
    category: 'gs',
    emoji: '🏺',
    gradient: 'from-amber-500 to-amber-700',
    duelColor: 'from-amber-700/20 to-orange-700/10 border-amber-600/30 text-amber-300',
  },
  'Medieval History': {
    category: 'gs',
    emoji: '🏰',
    gradient: 'from-rose-600 to-red-800',
    duelColor: 'from-rose-600/20 to-red-600/10 border-rose-500/30 text-rose-400',
  },
  'Modern History': {
    category: 'gs',
    emoji: '📜',
    gradient: 'from-slate-500 to-slate-700',
    duelColor: 'from-slate-600/20 to-gray-600/10 border-slate-500/30 text-slate-300',
  },
  'Biology': {
    category: 'gs',
    emoji: '🧬',
    gradient: 'from-emerald-500 to-green-700',
    duelColor: 'from-emerald-500/20 to-green-500/10 border-emerald-500/30 text-emerald-400',
  },
  'Polity': {
    category: 'gs',
    emoji: '🏛️',
    gradient: 'from-blue-600 to-indigo-800',
    duelColor: 'from-sky-500/20 to-indigo-500/10 border-sky-500/30 text-sky-400',
  },
  'World Core & Climate': {
    category: 'gs',
    emoji: '🌏',
    gradient: 'from-cyan-600 to-blue-800',
    duelColor: 'from-teal-500/20 to-emerald-500/10 border-teal-500/30 text-teal-400',
  },
  'Indian Geography & Resources': {
    category: 'gs',
    emoji: '🗺️',
    gradient: 'from-amber-600 to-orange-800',
    duelColor: 'from-amber-600/20 to-yellow-600/10 border-amber-500/30 text-amber-400',
  },
  'Economics & Budget': {
    category: 'gs',
    emoji: '📊',
    gradient: 'from-yellow-500 to-amber-700',
    duelColor: 'from-yellow-500/20 to-amber-500/10 border-yellow-500/30 text-yellow-400',
  },
  'Physics & Chemistry': {
    category: 'gs',
    emoji: '⚛️',
    gradient: 'from-violet-500 to-purple-700',
    duelColor: 'from-violet-500/20 to-purple-500/10 border-violet-500/30 text-violet-400',
  },
  'Static GK & Current Affairs': {
    category: 'gs',
    emoji: '🎭',
    gradient: 'from-pink-500 to-rose-700',
    duelColor: 'from-pink-500/20 to-rose-500/10 border-pink-500/30 text-pink-400',
  },
};

function normalizeExamTrack(trackId) {
  if (!trackId) return null;
  const raw = String(trackId).trim().toLowerCase();
  if (raw === 'ssc_cgl' || raw === 'ssc_allied' || raw === 'ssc' || raw === 'govt_exams') {
    return 'ssc_allied';
  }
  if (raw === 'civil_eng' || raw === 'civil' || raw === 'gate_ce') {
    return 'civil_eng';
  }
  return VALID_TRACKS.includes(raw) ? raw : null;
}

function getExamConfig(trackId) {
  const normalized = normalizeExamTrack(trackId) || 'civil_eng';
  return EXAMS_CONFIG[normalized];
}

function getDefaultModeForTrack(trackId) {
  return getExamConfig(trackId).defaultMode;
}

function getModesForTrack(trackId) {
  return getExamConfig(trackId).modes;
}

function isValidModeForTrack(mode, trackId) {
  return getModesForTrack(trackId).some((m) => m.id === mode);
}

function resolveCategoryForSubject(subject, explicitCategory) {
  if (explicitCategory && VALID_CATEGORIES.includes(explicitCategory)) {
    return explicitCategory;
  }
  if (subject && SUBJECT_META[subject]?.category) {
    return SUBJECT_META[subject].category;
  }
  return 'tech';
}

function getDefaultExamTags(category) {
  return MODE_CONFIG[category]?.defaultExamTags || ['civil_eng'];
}

function getCategoriesForTrack(trackId) {
  return getModesForTrack(trackId).map((m) => m.id);
}

function buildQuestionFilter({ category, subject, examTrack } = {}) {
  const filter = {};
  if (category && VALID_CATEGORIES.includes(category)) {
    filter.category = category;
  }
  if (subject && subject !== 'Mix') {
    filter.subject = subject;
  }
  const normalizedTrack = normalizeExamTrack(examTrack);
  if (normalizedTrack && (!category || category === 'gs')) {
    filter.$or = [
      { examTags: normalizedTrack },
      { examTags: { $exists: false } },
      { examTags: { $size: 0 } },
    ];
  }
  return filter;
}

function getDefaultBios() {
  return Object.values(EXAMS_CONFIG).map((cfg) => cfg.defaultBio);
}

module.exports = {
  VALID_TRACKS,
  VALID_CATEGORIES,
  EXAMS_CONFIG,
  MODE_CONFIG,
  SUBJECT_META,
  normalizeExamTrack,
  getExamConfig,
  getDefaultModeForTrack,
  getModesForTrack,
  isValidModeForTrack,
  resolveCategoryForSubject,
  getDefaultExamTags,
  getCategoriesForTrack,
  buildQuestionFilter,
  getDefaultBios,
};
