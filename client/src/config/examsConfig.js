export const VALID_TRACKS = ['civil_eng', 'ssc_allied'];
export const VALID_CATEGORIES = ['tech', 'gs', 'aptitude_core'];

export const EXAMS_CONFIG = {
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

export const MODE_CONFIG = {
  tech: {
    id: 'tech',
    label: 'Civil Eng',
    badge: '🏗️ Civil Eng',
    journeyLayout: 'flat',
    questionsPerLevel: 10,
  },
  aptitude_core: {
    id: 'aptitude_core',
    label: 'CGL & Core',
    badge: '🎯 CGL & Core',
    journeyLayout: 'grouped',
    questionsPerLevel: 10,
  },
  gs: {
    id: 'gs',
    label: 'GS',
    badge: '🌍 GS',
    journeyLayout: 'grouped',
    questionsPerLevel: 10,
  },
};

export const SUBJECT_META = {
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
    planned: true,
  },
  'General Intelligence & Reasoning': {
    category: 'aptitude_core',
    emoji: '🧩',
    shortName: 'Reasoning',
    gradient: 'from-purple-500 to-fuchsia-700',
    duelColor: 'from-purple-500/20 to-fuchsia-500/10 border-purple-500/30 text-purple-400',
    planned: true,
  },
  'English Comprehension': {
    category: 'aptitude_core',
    emoji: '📖',
    shortName: 'English',
    gradient: 'from-emerald-500 to-teal-700',
    duelColor: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
    planned: true,
  },
  'Computer Proficiency': {
    category: 'aptitude_core',
    emoji: '💻',
    shortName: 'Computer',
    gradient: 'from-amber-500 to-orange-700',
    duelColor: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400',
    planned: true,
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

export function normalizeExamTrack(trackId) {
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

export function getExamConfig(trackId) {
  const normalized = normalizeExamTrack(trackId) || 'civil_eng';
  return EXAMS_CONFIG[normalized];
}

export function getDefaultModeForTrack(trackId) {
  return getExamConfig(trackId).defaultMode;
}

export function getModesForTrack(trackId) {
  return getExamConfig(trackId).modes;
}

export function isValidModeForTrack(mode, trackId) {
  return getModesForTrack(trackId).some((m) => m.id === mode);
}

export function getCategoryBadge(category) {
  return MODE_CONFIG[category]?.badge || '🏗️ Civil Eng';
}

export function civilSubjectLabel(subject) {
  return subject === 'Civil Engineering' ? 'Surveying · Extra set' : subject;
}

export function getSubjectMeta(subject) {
  const meta = SUBJECT_META[subject];
  if (meta) return meta;
  return {
    category: 'tech',
    emoji: '📖',
    gradient: 'from-zinc-600 to-zinc-800',
    duelColor: 'from-slate-500/20 to-zinc-500/10 border-slate-500/30 text-slate-300',
  };
}

export function getSubjectsForMode(mode) {
  return Object.entries(SUBJECT_META)
    .filter(([, meta]) => meta.category === mode)
    .map(([name, meta]) => ({ name, ...meta }));
}

export function getSavedCategoryLabel(subject) {
  const cat = SUBJECT_META[subject]?.category;
  if (cat === 'tech') return 'Civil Engineering';
  if (cat === 'aptitude_core') return 'SSC CGL & Core';
  if (cat === 'gs') return 'GS';
  return 'Other';
}
