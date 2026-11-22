import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getJourneyNodes, getJourneyNodeStatus, getNextJourneyLevel, journeyPath } from '../src/utils/journey.js';

const gs = {
  category: 'gs',
  subject: 'Geography & Resources',
  chapters: [
    { chapterName: 'Climate', nodes: [{ nodeId: 'climate-1', title: 'Level 1', nodeIndex: 0, chapterName: 'Climate' }] },
    { chapterName: 'Rivers', nodes: [
      { nodeId: 'rivers-1', title: 'Level 1', nodeIndex: 0, chapterName: 'Rivers' },
      { nodeId: 'rivers-2', title: 'Level 2', nodeIndex: 1, chapterName: 'Rivers' },
    ] },
  ],
};

const civil = {
  category: 'tech', subject: 'Surveying',
  nodes: [{ nodeId: 'surveying-1', title: 'Level 1' }, { nodeId: 'surveying-2', title: 'Level 2' }],
};

test('Civil resumes at the first available level', () => {
  const progress = { 'surveying-1': { status: 'completed' } };
  assert.equal(getNextJourneyLevel([civil], progress).node.nodeId, 'surveying-2');
});

test('GS includes every chapter and opens the next chapter after its predecessor is complete', () => {
  const nodes = getJourneyNodes(gs);
  assert.deepEqual(nodes.map(node => node.nodeId), ['climate-1', 'rivers-1', 'rivers-2']);
  assert.equal(getJourneyNodeStatus(nodes, 1, {}), 'locked');
  const progress = { 'climate-1': { status: 'completed' } };
  const next = getNextJourneyLevel([gs], progress);
  assert.equal(next.node.nodeId, 'rivers-1');
  assert.equal(next.node.chapterName, 'Rivers');
  assert.equal(next.nodesDone, 1);
  assert.equal(next.nodesTotal, 3);
  const url = new URL(journeyPath('gs', next.subjectName, next.node.nodeId), 'http://localhost');
  assert.equal(url.searchParams.get('category'), 'gs');
  assert.equal(url.searchParams.get('subject'), gs.subject);
  assert.equal(url.searchParams.get('node'), 'rivers-1');
});

test('saved locks and missing levels are never offered as resume targets', () => {
  const progress = { 'surveying-1': { status: 'locked' } };
  assert.equal(getNextJourneyLevel([civil], progress), null);
  assert.equal(getJourneyNodeStatus(civil.nodes, -1, progress), 'locked');
});
