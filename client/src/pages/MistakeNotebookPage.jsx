import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import { sounds } from '../utils/sound';
import { useAppMode } from '../context/AppModeContext';
import { getSubjectMeta } from '../config/examsConfig';

const CircularMasteryDial = ({ percentage, size = 110, strokeWidth = 9 }) => {
  const pct = Math.min(Math.max(percentage, 0), 100);
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg aria-hidden="true" width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#1f1f38" strokeWidth={strokeWidth} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={pct >= 80 ? '#00e676' : pct >= 50 ? '#ffb300' : '#ff5252'}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-1000 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-heading font-black text-white leading-none">{pct}%</span>
        <span className="text-[10px] font-heading font-bold text-dh-text-muted mt-1 uppercase">Mastery</span>
      </div>
    </div>
  );
};

function drillPath(subject, topic) {
  const query = new URLSearchParams({ subject });
  if (topic) query.set('topic', topic);
  return `/notebook/drill?${query}`;
}

const drillLinkClass = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-dh-accent/50 px-4 text-sm font-heading font-bold text-dh-accent hover:bg-dh-accent/10';

function NotebookSummary({ summary, selectedSubject, setSelectedSubject }) {
  const { totals, subjects, topics } = summary;
  const filteredSubjects = subjects
    .filter(s => !selectedSubject || s.subject === selectedSubject)
    .sort((a, b) => b.active - a.active || a.subject.localeCompare(b.subject));
  const filteredTopics = topics
    .filter(t => !selectedSubject || t.subject === selectedSubject)
    .sort((a, b) => b.activeMistakes - a.activeMistakes || a.accuracyPercent - b.accuracyPercent ||
      a.subject.localeCompare(b.subject) || a.topic.localeCompare(b.topic));

  return (
    <>
        <div className="bg-gradient-to-br from-dh-card via-dh-surface to-dh-card/90 border-2 border-dh-border rounded-3xl p-6 shadow-xl relative overflow-hidden">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-3 sm:gap-5">
              {totals.uniqueMistakes > 0 && <CircularMasteryDial percentage={totals.masteryPercent} />}
              <div className="space-y-1 text-left">
                <h2 className="text-xl font-heading font-black text-white">
                  {totals.uniqueMistakes === 0 ? 'Your notebook is empty' : `${totals.active} active mistake${totals.active === 1 ? '' : 's'}`}
                </h2>
                <p className="text-xs text-dh-text-muted">
                  {totals.uniqueMistakes === 0 ? 'Questions you miss in matches will appear here for review.' : `${totals.dueNow} due for review now`}
                </p>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-3 w-full md:w-auto">
              {totals.active > 0 && <Link
                to="/notebook/drill"
                onClick={() => sounds.click()}
                className="px-6 py-3.5 rounded-2xl bg-dh-accent hover:bg-yellow-400 text-black font-heading font-black text-sm transition-all shadow-lg shadow-dh-accent/20 active:scale-95 flex items-center justify-center gap-2"
              >
                Start Smart Drill
              </Link>}
              <Link
                to="/notebook/redeem"
                onClick={() => sounds.click()}
                className="px-5 py-3.5 rounded-2xl bg-gradient-to-r from-dh-green to-emerald-500 hover:from-green-400 hover:to-emerald-400 text-black font-heading font-black text-sm transition-all shadow-lg shadow-dh-green/20 active:scale-95 flex items-center justify-center gap-2"
              >
                <span aria-hidden="true">⚡</span> Daily Redeem
              </Link>
            </div>
          </div>

          {/* Leitner Level Badges Row */}
          {totals.uniqueMistakes > 0 && <div className="grid grid-cols-3 gap-2 mt-6 pt-5 border-t border-dh-border/60">
            <div className="bg-dh-red/10 border border-dh-red/30 rounded-2xl p-3 text-center">
              <span className="text-[10px] font-heading font-black uppercase text-dh-red block">Level 1 • Critical</span>
              <span className="text-2xl font-heading font-black text-dh-red">{totals.critical}</span>
            </div>
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3 text-center">
              <span className="text-[10px] font-heading font-black uppercase text-amber-400 block">Level 2 • In Review</span>
              <span className="text-2xl font-heading font-black text-amber-400">{totals.review}</span>
            </div>
            <div className="bg-dh-green/10 border border-dh-green/30 rounded-2xl p-3 text-center">
              <span className="text-[10px] font-heading font-black uppercase text-dh-green block">Level 3 • Mastered</span>
              <span className="text-2xl font-heading font-black text-dh-green">{totals.mastered}</span>
            </div>
          </div>}
        </div>

        {subjects.length > 0 && <section>
          <div className="space-y-3 mb-3">
            <h2 className="text-lg font-heading font-black text-white">Subject mastery</h2>
            <div role="group" aria-label="Filter subjects and topics" className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={!selectedSubject}
                onClick={() => setSelectedSubject(null)}
                className={`min-h-10 px-3 py-1 text-xs font-heading font-bold rounded-lg transition-all ${
                  !selectedSubject ? 'bg-dh-accent text-black font-black' : 'bg-dh-card text-dh-text-muted hover:text-white border border-dh-border'
                }`}
              >
                All subjects
              </button>
              {subjects.map(s => (
                <button
                  key={s.subject}
                  type="button"
                  aria-pressed={selectedSubject === s.subject}
                  onClick={() => setSelectedSubject(s.subject)}
                  className={`min-h-10 max-w-full break-words px-3 py-1 text-xs font-heading font-bold rounded-lg transition-all ${
                    selectedSubject === s.subject ? 'bg-dh-accent text-black font-black' : 'bg-dh-card text-dh-text-muted hover:text-white border border-dh-border'
                  }`}
                >
                  {s.subject}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredSubjects.map(sub => (
              <div
                key={sub.subject}
                className="bg-dh-card border border-dh-border rounded-2xl p-4 space-y-3 hover:border-dh-border/80 transition-all"
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words font-heading font-black text-white text-base leading-tight">
                      {sub.category === 'tech' && <span aria-hidden="true">{getSubjectMeta(sub.subject).emoji} </span>}
                      {sub.subject}
                    </h3>
                    <p className="text-[11px] text-dh-text-muted mt-0.5">
                      {sub.active} active errors • {sub.mastered} mastered
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-heading font-black px-2 py-0.5 rounded-full bg-dh-surface border border-dh-border text-dh-accent">
                    {sub.masteryPercent}% Mastery
                  </span>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2 bg-dh-surface rounded-full overflow-hidden flex">
                  <div style={{ width: `${sub.masteryPercent}%` }} className="bg-dh-green h-full transition-all duration-700" />
                  <div style={{ width: `${100 - sub.masteryPercent}%` }} className="bg-dh-red/60 h-full transition-all duration-700" />
                </div>

                <div className="flex justify-between items-center text-[10px] font-heading font-bold text-dh-text-muted pt-1">
                  <span>Critical: <strong className="text-dh-red">{sub.critical}</strong></span>
                  <span>Review: <strong className="text-amber-400">{sub.review}</strong></span>
                  <span>Accuracy: <strong className="text-white">{sub.attemptAccuracyPercent}%</strong></span>
                </div>
                {sub.active > 0 && (
                  <Link to={drillPath(sub.subject)} onClick={() => sounds.click()} className={drillLinkClass}>
                    Drill this subject<span className="sr-only"> ({sub.subject})</span>
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>}

        {totals.uniqueMistakes > 0 && <section>
          <h2 className="text-lg font-heading font-black text-white mb-3">Mistakes by topic</h2>
          {filteredTopics.length === 0 ? (
            <div className="bg-dh-card rounded-2xl p-8 text-center border border-dh-border text-dh-text-muted text-sm">
              No topics recorded for this subject.
            </div>
          ) : (
            <div className="bg-dh-card border border-dh-border rounded-2xl divide-y divide-dh-border overflow-hidden">
              {filteredTopics.map(top => (
                <div key={drillPath(top.subject, top.topic)} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5 break-words">
                    <span className="text-[10px] font-heading font-bold text-dh-text-muted uppercase">
                      {top.subject}
                    </span>
                    <h3 className="font-heading font-bold text-sm text-white">
                      {top.topic}
                    </h3>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:text-right sm:shrink-0">
                    <div>
                      <span className="text-xs font-heading font-black text-dh-red block">
                        {top.activeMistakes} active {top.activeMistakes === 1 ? 'mistake' : 'mistakes'}
                      </span>
                      <span className="text-[10px] text-dh-text-muted">
                        {top.accuracyPercent}% attempt accuracy
                      </span>
                    </div>
                    {top.activeMistakes > 0 && (
                      <Link to={drillPath(top.subject, top.topic)} onClick={() => sounds.click()} className={drillLinkClass}>
                        Drill this topic<span className="sr-only"> ({top.topic} in {top.subject})</span>
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>}
    </>
  );
}

const MistakeNotebookPage = () => {
  const { examTrack, examConfig } = useAppMode();
  const [trackFilter, setTrackFilter] = useState('track'); // 'track' | 'all'
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selectedSubject, setSelectedSubject] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSummary() {
      try {
        const { data } = await api.get('/api/mistakes/summary', {
          params: { examTrack: trackFilter === 'track' ? examTrack : 'all' },
          signal: controller.signal,
        });
        if (!data?.ok || !data.totals || !Array.isArray(data.subjects) || !Array.isArray(data.topics)) {
          throw new Error('Invalid notebook summary');
        }
        if (!controller.signal.aborted) {
          setSummary(data);
          setSelectedSubject(current => data.subjects.some(s => s.subject === current) ? current : null);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    loadSummary();
    return () => controller.abort();
  }, [refresh, examTrack, trackFilter]);

  function refreshSummary() {
    sounds.click();
    setSummary(null);
    setFailed(false);
    setRefresh(value => value + 1);
  }

  return (
    <div className="min-h-screen bg-dh-bg text-dh-text flex flex-col">
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 pt-6 pb-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl md:text-3xl font-heading font-black text-white">Mistake Notebook</h1>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-dh-card p-1 rounded-xl border border-dh-border">
              <button
                type="button"
                onClick={() => { sounds.click(); setSummary(null); setTrackFilter('track'); }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-heading font-bold transition-all ${
                  trackFilter === 'track' ? 'bg-dh-accent text-dh-bg font-black' : 'text-dh-text-muted hover:text-white'
                }`}
              >
                {examConfig.shortName}
              </button>
              <button
                type="button"
                onClick={() => { sounds.click(); setSummary(null); setTrackFilter('all'); }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-heading font-bold transition-all ${
                  trackFilter === 'all' ? 'bg-dh-accent text-dh-bg font-black' : 'text-dh-text-muted hover:text-white'
                }`}
              >
                All
              </button>
            </div>
            <button type="button" onClick={refreshSummary} disabled={!summary && !failed} className="min-h-11 px-3 rounded-xl bg-dh-card border border-dh-border hover:border-dh-accent text-sm font-heading font-bold disabled:opacity-50">
              {failed ? 'Retry' : 'Refresh'}
            </button>
          </div>
        </div>
        {failed ? (
          <p role="alert" className="rounded-2xl border border-dh-border bg-dh-card p-5">Your notebook couldn’t load. Try again to see your mistakes.</p>
        ) : summary ? (
          <NotebookSummary summary={summary} selectedSubject={selectedSubject} setSelectedSubject={setSelectedSubject} />
        ) : (
          <p role="status" className="rounded-2xl border border-dh-border bg-dh-card p-5 text-dh-text-muted">Loading your notebook…</p>
        )}
      </main>
    </div>
  );
};

export default MistakeNotebookPage;
