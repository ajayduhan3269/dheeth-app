// A solution figure can contain the worked answer. Keep it out of the
// question fields sent to players before they answer.
function questionDiagrams(raw) {
  const primary = raw.diagram_url || raw.diagram_link || raw.diagramUrl || null;
  const diagramUrl = raw.diagram_location === 'solution' ? null : primary;
  const solutions = [
    ...(raw.solutionDiagramUrls || []),
    ...(primary && !diagramUrl ? [primary] : []),
    ...(raw.extra_diagrams || [])
      .filter(d => d.diagram_location === 'solution')
      .map(d => d.diagram_url),
  ];
  return {
    hasDiagram: Boolean(diagramUrl),
    diagramUrl,
    ...(solutions.length && { solutionDiagramUrls: [...new Set(solutions)] }),
  };
}

module.exports = { questionDiagrams };
