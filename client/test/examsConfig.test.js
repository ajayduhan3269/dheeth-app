import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import {
  EXAMS_CONFIG,
  MODE_CONFIG,
  SUBJECT_META,
  VALID_CATEGORIES,
  VALID_TRACKS,
  getCategoryBadge,
  getDefaultModeForTrack,
  getSavedCategoryLabel,
  normalizeExamTrack,
} from '../src/config/examsConfig.js';
import { getJourneyNodes, getNextJourneyLevel } from '../src/utils/journey.js';

const require = createRequire(import.meta.url);
const serverConfig = require('../../server/src/config/examsConfig.js');

test('client and server examsConfig stay in exact parity', () => {
  assert.deepEqual(VALID_TRACKS, serverConfig.VALID_TRACKS);
  assert.deepEqual(VALID_CATEGORIES, serverConfig.VALID_CATEGORIES);
  assert.deepEqual(Object.keys(EXAMS_CONFIG), Object.keys(serverConfig.EXAMS_CONFIG));
  assert.deepEqual(Object.keys(MODE_CONFIG), Object.keys(serverConfig.MODE_CONFIG));
  assert.deepEqual(Object.keys(SUBJECT_META), Object.keys(serverConfig.SUBJECT_META));

  for (const subject of Object.keys(SUBJECT_META)) {
    assert.equal(SUBJECT_META[subject].category, serverConfig.SUBJECT_META[subject].category);
  }
});

test('track helpers and saved category labels resolve correctly for civil_eng and ssc_allied', () => {
  assert.equal(normalizeExamTrack('ssc_cgl'), 'ssc_allied');
  assert.equal(getDefaultModeForTrack('civil_eng'), 'tech');
  assert.equal(getDefaultModeForTrack('ssc_allied'), 'aptitude_core');
  assert.equal(getCategoryBadge('aptitude_core'), '🎯 CGL & Core');
  assert.equal(getSavedCategoryLabel('Quantitative Aptitude'), 'SSC CGL & Core');
  assert.equal(getSavedCategoryLabel('Polity'), 'GS');
  assert.equal(getSavedCategoryLabel('Fluid Mechanics'), 'Civil Engineering');
});

test('getJourneyNodes and getNextJourneyLevel support grouped aptitude_core chapters', () => {
  const quant = {
    category: 'aptitude_core',
    subject: 'Quantitative Aptitude',
    icon: '🧮',
    chapters: [
      {
        chapterName: 'Percentage',
        nodes: [
          { nodeId: 'aptitude_core_quantitative_aptitude_percentage_level_1', title: 'Level 1', chapterName: 'Percentage' },
          { nodeId: 'aptitude_core_quantitative_aptitude_percentage_level_2', title: 'Level 2', chapterName: 'Percentage' },
        ],
      },
    ],
  };

  const nodes = getJourneyNodes(quant);
  assert.equal(nodes.length, 2);
  const next = getNextJourneyLevel([quant], {
    aptitude_core_quantitative_aptitude_percentage_level_1: { status: 'completed' },
  });
  assert.equal(next.node.nodeId, 'aptitude_core_quantitative_aptitude_percentage_level_2');
  assert.equal(next.nodesDone, 1);
  assert.equal(next.nodesTotal, 2);
});
