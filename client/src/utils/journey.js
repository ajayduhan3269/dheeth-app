export function getJourneyNodes(subject) {
  if (subject?.category === 'gs' && subject.chapters) {
    return subject.chapters.flatMap(chapter => chapter.nodes);
  }
  return subject?.nodes || [];
}

export function getJourneyNodeStatus(nodes, index, progress) {
  const node = nodes[index];
  if (!node) return 'locked';
  const savedStatus = progress[node.nodeId]?.status;
  if (savedStatus) return savedStatus;
  return index === 0 || progress[nodes[index - 1].nodeId]?.status === 'completed' ? 'available' : 'locked';
}

export function getNextJourneyLevel(subjects, progress) {
  for (const subject of subjects) {
    const nodes = getJourneyNodes(subject);
    const node = nodes.find((_, index) => getJourneyNodeStatus(nodes, index, progress) === 'available');
    if (!node) continue;
    return {
      subjectName: subject.subject,
      subjectEmoji: subject.icon,
      node,
      nodesDone: nodes.filter(item => progress[item.nodeId]?.status === 'completed').length,
      nodesTotal: nodes.length,
    };
  }
  return null;
}

export function journeyPath(category, subject, nodeId) {
  const params = new URLSearchParams({ category, subject });
  if (nodeId) params.set('node', nodeId);
  return '/journey?' + params.toString();
}
