import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { getSubjectsForMode, getSavedCategoryLabel } from '../src/config/examsConfig.js';

const require = createRequire(import.meta.url);
const { civilFiles, legacyCivilFiles, readCivilFile } = require('../../server/scripts/civilSeeds');
const { getCivilGroups } = require('../../server/src/config/civilGroups');

test('Civil cards are distinct and categorized for duels and Notebook', () => {
  const tech = getSubjectsForMode('tech');
  const icons = new Set();
  for (const { subject } of civilFiles.values()) {
    const card = tech.find(s => s.name === subject);
    assert.ok(card?.gradient && card.duelColor && card.emoji);
    assert.equal(getSavedCategoryLabel(subject), 'Civil Engineering');
    assert.ok(!getSubjectsForMode('gs').some(s => s.name === subject));
    icons.add(card.emoji);
  }
  assert.equal(icons.size, 11);
});

let vite;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
});
after(() => vite?.close());

test('Civil Arena keeps every subject accessible and disables all play buttons during a search', async () => {
  const { default: CivilBattles } = await vite.ssrLoadModule('/src/components/CivilBattles.jsx');
  const subjects = getSubjectsForMode('tech').map(item => item.name);
  const groups = getCivilGroups(subjects);
  const html = renderToStaticMarkup(createElement(CivilBattles, { groups, disabled: true }));
  assert.equal((html.match(/<summary /g) || []).length, 5);
  assert.match(html, /Quick Match/);
  assert.match(html, /Play any subject in Structures/);
  for (const subject of subjects) {
    assert.ok(html.includes(subject === 'Civil Engineering' ? 'Surveying · Extra set' : subject), subject);
  }
  const buttons = html.match(/<button [^>]*>/g);
  assert.equal(buttons.length, 1 + groups.length + subjects.length);
  assert.ok(buttons.every(button => button.includes('disabled')));

  const single = renderToStaticMarkup(createElement(CivilBattles, { groups: getCivilGroups(['Surveying']) }));
  assert.doesNotMatch(single, /Play any subject in|disabled=""/);
  assert.equal((single.match(/<button /g) || []).length, 2);
});

test('Civil Arena only lists live entries when available and never renders private queue IDs', async () => {
  const { default: CivilBattles } = await vite.ssrLoadModule('/src/components/CivilBattles.jsx');
  const groups = getCivilGroups(['Soil Mechanics', 'Surveying']);
  const render = waiting => renderToStaticMarkup(createElement(CivilBattles, { groups, waiting }));
  assert.doesNotMatch(render([]), /Live opponents/);
  const html = render([{ subject: 'Soil Mechanics', waitingId: 'private-row', expiresAt: Date.now() + 5000 }]);
  assert.match(html, /1 player waiting/);
  assert.match(html, /Join →/);
  assert.match(html, /Suggest other live subjects/);
  assert.doesNotMatch(html, /private-row/);
});

test('My subjects limits play to published favourites, including the older Surveying set', async () => {
  const { default: CivilBattles } = await vite.ssrLoadModule('/src/components/CivilBattles.jsx');
  const groups = getCivilGroups(['Civil Engineering', 'Surveying', 'Soil Mechanics']);
  const render = (saved, disabled = false) => renderToStaticMarkup(createElement(CivilBattles, {
    groups, disabled, profile: { civilFavourites: saved }, onSaveFavourites() {},
  }));
  assert.match(render([]), /Pick up to 5 favourites/);
  assert.doesNotMatch(render(['Unavailable']), /Play my subjects/);
  assert.match(render(['Unavailable']), /Saved subjects unavailable/);
  const partial = render(['Unavailable', 'Civil Engineering', 'Soil Mechanics']);
  assert.match(partial, /Surveying · Extra set · Soil Mechanics/);
  assert.match(partial, /Play my subjects/);
  assert.doesNotMatch(partial, />Unavailable</);
  assert.match(render(['Surveying'], true), /<button [^>]*disabled=""[^>]*aria-label="Play my subjects"/);
});

test('daily card tracks the server clock, both reward markers, and midnight expiry', async t => {
  const { default: CivilDailyBattle } = await vite.ssrLoadModule('/src/components/CivilDailyBattle.jsx');
  const startsAt = Date.parse('2026-12-22T21:00:00+05:30');
  const endsAt = startsAt + 3_600_000;
  const resetsAt = endsAt + 7_200_000;
  const day = '2026-12-22';
  const event = { day, subject: 'Surveying', serverNow: startsAt - 60_000, receivedAt: 1000,
    startsAt, endsAt, resetsAt, dailyCoins: 25, hourCoins: 40 };
  t.mock.timers.enable({ apis: ['Date'], now: event.receivedAt });
  const render = (profile = {}) => renderToStaticMarkup(createElement(CivilDailyBattle, { event, profile, disabled: true }));
  const before = render({ civilDailyClaimed: '2026-12-21' });
  assert.match(before, /3\/5 correct/);
  assert.match(before, /9–10 PM IST · in 1m/);
  assert.match(before, /disabled="" aria-label="Play Daily Civil Battle in Surveying"/);
  t.mock.timers.tick(60_000);
  const live = render({ civilDailyClaimed: day });
  assert.match(live, /Live · 1h left/);
  assert.match(live, /Daily bonus earned · \+25 coins/);
  assert.match(live, /First win vs a player/);
  const won = render({ civilHourClaimed: day });
  assert.match(won, /3\/5 correct/);
  assert.match(won, /\+40 coins earned/);
  assert.doesNotMatch(won, /First win/);
  t.mock.timers.tick(3_600_000);
  assert.match(render(), /Ended for today/);
  assert.doesNotMatch(render(), /First win/);
  t.mock.timers.tick(7_200_000);
  assert.equal(render(), '');
});

test('the alternative card labels the original and offered subjects and removes expired actions', async () => {
  const { default: MatchSearchCard } = await vite.ssrLoadModule('/src/components/MatchSearchCard.jsx');
  const base = { phase: 'searching', intent: {}, subject: 'Design of Steel Structures', deadline: Date.now() + 9000 };
  const render = changes => renderToStaticMarkup(createElement(MatchSearchCard, { search: { ...base, ...changes } }));
  const offer = { id: 'offer', subject: 'Soil Mechanics', expiresAt: Date.now() + 6000 };
  const html = render({ offer });
  for (const text of ['Design of Steel Structures', 'Play Soil Mechanics', 'Ranked', 'Keep searching', 'Play bot now']) {
    assert.ok(html.includes(text), text);
  }
  assert.doesNotMatch(render({ offer: { ...offer, expiresAt: Date.now() - 1 } }), /Play Soil Mechanics/);
  assert.doesNotMatch(render({ offer, phase: 'starting_match' }), /Play Soil Mechanics/);
  assert.doesNotMatch(render({ phase: 'failed', intent: { waitingId: 'old' } }), /Retry/);
  const expiredDaily = render({ phase: 'failed', intent: { featuredDay: '2026-12-22' } });
  assert.match(expiredDaily, /Refresh battles/);
  assert.doesNotMatch(expiredDaily, /Retry/);
  assert.match(render({ phase: 'failed' }), /Retry/);
});

test('Civil math renders in prompts, options and solutions, with figures on the correct side', async () => {
  const { default: LatexRenderer } = await vite.ssrLoadModule('/src/components/LatexRenderer.jsx');
  const { default: Figures } = await vite.ssrLoadModule('/src/components/QuestionFigures.jsx');
  let formulas = 0;
  for (const file of [...civilFiles.keys(), ...legacyCivilFiles.keys()]) {
    for (const question of readCivilFile(file, require('../../server/data/seeds/' + file))) {
      for (const text of [question.questionText, ...Object.values(question.options), question.explanation]) {
        if (!text.includes('$')) continue;
        const html = renderToStaticMarkup(createElement(LatexRenderer, { text }));
        assert.doesNotMatch(html, /katex-error|latex-renderer__error|class="latex-renderer__text">[^<]*\$/);
        assert.match(html, /class="katex"|<table /);
        if (html.includes('<table ')) assert.doesNotMatch(html, /\\(?:textbf|text|mathrm)\{\}/);
        formulas += (html.match(/class="katex"/g) || []).length;
      }
      if (question.solutionDiagramUrls) {
        const prompt = renderToStaticMarkup(createElement(Figures, { question }));
        const solution = renderToStaticMarkup(createElement(Figures, { question, solution: true }));
        for (const src of question.solutionDiagramUrls) {
          assert.ok(!prompt.includes(src));
          assert.ok(solution.includes(src));
        }
      }
    }
  }
  assert.ok(formulas > 7000);
});
