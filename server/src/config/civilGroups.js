const CIVIL_GROUPS = [
  {
    id: 'structures',
    name: 'Structures',
    subjects: [
      'Strength of Materials', 'Structural Analysis',
      'Design of Steel Structures', 'Design of Masonry Structures',
    ],
  },
  {
    id: 'materials',
    name: 'Materials & Construction',
    subjects: ['Building Materials', 'Concrete Technology', 'Construction Planning and Management'],
  },
  {
    id: 'soil',
    name: 'Soil & Surveying',
    // Keep the legacy Surveying set's stored name for matches and progress.
    subjects: ['Soil Mechanics', 'Surveying', 'Civil Engineering'],
  },
  {
    id: 'water',
    name: 'Water & Environment',
    subjects: ['Fluid Mechanics', 'Irrigation Engineering', 'Environmental Engineering'],
  },
  {
    id: 'transport',
    name: 'Transportation',
    subjects: [
      'Highway Engineering', 'Railway Engineering', 'Airport Engineering',
      'Tunnel Engineering', 'Docks and Harbour Engineering',
    ],
  },
];

function getCivilGroups(availableSubjects) {
  const remaining = new Set(availableSubjects);
  const groups = [];
  for (const group of CIVIL_GROUPS) {
    const subjects = group.subjects.filter(subject => remaining.has(subject));
    if (!subjects.length) continue;
    groups.push({ ...group, subjects });
    for (const subject of subjects) remaining.delete(subject);
  }

  const other = [...remaining].filter(subject => typeof subject === 'string' && subject.trim());
  if (other.length) groups.push({ id: 'other', name: 'Other Civil subjects', subjects: other });
  return groups;
}

module.exports = { getCivilGroups };
