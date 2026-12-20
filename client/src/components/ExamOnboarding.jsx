import React, { useContext, useState } from 'react';
import api from '../api';
import { AuthContext } from '../context/AuthContext';
import { useAppMode } from '../context/AppModeContext';
import { EXAMS_CONFIG } from '../config/examsConfig';
import { sounds } from '../utils/sound';

const TRACK_CARDS = [
  {
    id: 'civil_eng',
    emoji: '🏗️',
    selectedBorder: 'border-dh-accent shadow-[0_0_28px_rgba(0,230,118,0.18)]',
    pillBg: 'bg-dh-accent/15 text-dh-accent border-dh-accent/30',
    ctaClass: 'bg-dh-accent border-dh-accent-dark text-dh-bg hover:brightness-105',
    preview: ['Fluid Mechanics', 'Soil Mechanics', 'Structural Analysis', 'Surveying', '+14 Tech & 7 GS'],
  },
  {
    id: 'ssc_allied',
    emoji: '🎯',
    selectedBorder: 'border-dh-blue shadow-[0_0_28px_rgba(28,176,246,0.18)]',
    pillBg: 'bg-dh-blue/15 text-dh-blue border-dh-blue/30',
    ctaClass: 'bg-dh-blue border-dh-blue-dark text-dh-bg hover:brightness-105',
    preview: ['Quantitative Aptitude', 'Reasoning', 'English', 'Computer', 'General Awareness (GS)'],
  },
];

export default function ExamOnboarding({ onComplete, isModal = false }) {
  const [selected, setSelected] = useState(null);
  const [targetExam, setTargetExam] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const { updateUser } = useContext(AuthContext);
  const { syncTrackMode } = useAppMode();

  const handleSelectTrack = (trackId) => {
    sounds.click?.();
    setSelected(trackId);
    const defaultPaper = EXAMS_CONFIG[trackId]?.targetPaperOptions?.[0] || '';
    setTargetExam(defaultPaper);
    setError('');
  };

  const handleConfirm = async () => {
    if (!selected || submitting) return;
    setSubmitting(true);
    setError('');
    sounds.click?.();
    try {
      const res = await api.patch('/api/user/exam-track', {
        examTrack: selected,
        targetExam: targetExam || EXAMS_CONFIG[selected]?.targetPaperOptions?.[0] || null,
      });
      if (res.data?.ok && res.data.user) {
        updateUser(res.data.user);
        syncTrackMode(selected, res.data.defaultMode);
        sounds.success?.();
        onComplete?.(res.data.user);
      } else {
        setError('Could not save your exam track. Please try again.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save your exam track. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeCard = TRACK_CARDS.find((c) => c.id === selected);
  const activeConfig = selected ? EXAMS_CONFIG[selected] : null;

  return (
    <div
      className={`${
        isModal
          ? 'fixed inset-0 z-50 bg-dh-bg/90 backdrop-blur-md'
          : 'min-h-screen bg-dh-bg'
      } flex items-center justify-center p-4 sm:p-6 font-sans text-dh-text`}
    >
      <div className="w-full max-w-3xl bg-dh-surface border-2 border-b-4 border-dh-border rounded-3xl p-5 sm:p-8 shadow-2xl animate-pop-in">
        <div className="text-center mb-6 sm:mb-8">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-heading font-black uppercase tracking-wider bg-dh-card border border-dh-border text-dh-yellow mb-3">
            ⚡ Choose Your Arena
          </span>
          <h1 className="text-2xl sm:text-4xl font-heading font-black tracking-tight text-white">
            What are you preparing for?
          </h1>
          <p className="mt-2 text-sm sm:text-base text-dh-text-muted font-medium">
            We&apos;ll tailor your subjects, Journey map, and battles. You can switch anytime in Profile.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {TRACK_CARDS.map((card) => {
            const config = EXAMS_CONFIG[card.id];
            const isSelected = selected === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleSelectTrack(card.id)}
                aria-pressed={isSelected}
                className={`group text-left rounded-2xl p-5 bg-dh-card border-2 border-b-4 transition-all duration-150 cursor-pointer active:translate-y-0.5 active:border-b-2 ${
                  isSelected
                    ? card.selectedBorder
                    : 'border-dh-border hover:border-dh-border-dark'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-dh-surface border-2 border-dh-border text-2xl shrink-0">
                      {card.emoji}
                    </span>
                    <div>
                      <h2 className="text-lg sm:text-xl font-heading font-black text-white leading-tight">
                        {config.name}
                      </h2>
                      <p className="text-xs text-dh-text-muted font-semibold mt-0.5">
                        {config.tagline}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-black transition-colors ${
                      isSelected
                        ? 'bg-dh-accent border-dh-accent text-dh-bg'
                        : 'border-dh-border-dark bg-dh-surface text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 mt-4">
                  {config.examBadges.map((badge) => (
                    <span
                      key={badge}
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-heading font-black border ${card.pillBg}`}
                    >
                      {badge}
                    </span>
                  ))}
                </div>

                <div className="mt-4 pt-3.5 border-t border-dh-border/80">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-dh-text-muted mb-2">
                    Included Subjects
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {card.preview.map((subj) => (
                      <span
                        key={subj}
                        className="px-2 py-1 rounded-lg bg-dh-surface border border-dh-border text-xs font-semibold text-dh-text"
                      >
                        {subj}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Specific Paper Badge Selector (optional refinement) */}
        {activeConfig?.targetPaperOptions?.length > 0 && (
          <div className="mt-5 p-4 rounded-2xl bg-dh-card/70 border border-dh-border">
            <p className="text-[11px] font-heading font-black uppercase tracking-wider text-dh-text-muted mb-2.5">
              Primary Target Paper (Optional Badge)
            </p>
            <div className="flex flex-wrap gap-2">
              {activeConfig.targetPaperOptions.map((paper) => {
                const isPaperSelected = targetExam === paper;
                return (
                  <button
                    key={paper}
                    type="button"
                    onClick={() => {
                      sounds.click?.();
                      setTargetExam(paper);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-heading font-bold border transition-all cursor-pointer ${
                      isPaperSelected
                        ? 'bg-dh-accent/20 text-dh-accent border-dh-accent'
                        : 'bg-dh-surface text-dh-text-muted border-dh-border hover:text-white'
                    }`}
                  >
                    {paper}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-4 rounded-xl bg-dh-red/15 border border-dh-red/40 px-4 py-2.5 text-sm font-semibold text-dh-red">
            {error}
          </div>
        )}

        <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-dh-text-muted font-medium">
            Your XP, streaks, and General Studies progress stay synced if you switch tracks later.
          </p>
          <button
            type="button"
            disabled={!selected || submitting}
            onClick={handleConfirm}
            className={`w-full sm:w-auto px-7 py-3.5 rounded-2xl font-heading font-black text-base tracking-wide border-2 border-b-4 transition-all active:translate-y-0.5 active:border-b-2 disabled:opacity-40 disabled:cursor-not-allowed ${
              activeCard
                ? activeCard.ctaClass
                : 'bg-dh-border border-dh-surface text-dh-text-muted'
            }`}
          >
            {submitting
              ? 'Setting up Arena...'
              : selected
              ? `Start ${activeConfig.shortName} Prep →`
              : 'Select an Exam Track'}
          </button>
        </div>
      </div>
    </div>
  );
}
