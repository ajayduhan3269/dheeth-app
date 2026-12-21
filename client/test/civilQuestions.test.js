import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { getSubjectsForMode, getSavedCategoryLabel } from '../src/config/examsConfig.js';

const require = createRequire(import.meta.url);
const { civilFiles, legacyCivilFiles, readCivilFile } = require('../../server/scripts/civilSeeds');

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

test('Civil math renders in prompts, options and solutions, with figures on the correct side', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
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
