import React, { useContext, useState } from 'react';
import api from '../api';
import { EXAMS_CONFIG, VALID_TRACKS } from '../config/examsConfig';
import { AuthContext } from '../context/AuthContext';
import { useAppMode } from '../context/AppModeContext';
import { sounds } from '../utils/sound';

export default function TrackSwitcherCard({ onSwitched }) {
  const { currentUser, updateUser } = useContext(AuthContext);
  const { examTrack, syncTrackMode } = useAppMode();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSwitch = async (nextTrack, nextTargetExam = null) => {
    if (saving) return;
    if (nextTrack === examTrack && (!nextTargetExam || nextTargetExam === currentUser?.targetExam)) {
      return;
    }

    setSaving(true);
    setError('');
    sounds.click?.();
    try {
      const payload = { examTrack: nextTrack };
      if (nextTargetExam) {
        payload.targetExam = nextTargetExam;
      }
      const res = await api.patch('/api/user/exam-track', payload);
      if (res.data?.ok && res.data.user) {
        updateUser(res.data.user);
        syncTrackMode(nextTrack, res.data.defaultMode);
        sounds.success?.();
        onSwitched?.(res.data.user);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not switch exam track.');
    } finally {
      setSaving(false);
    }
  };

  const activeConfig = EXAMS_CONFIG[examTrack];

  return (
    <div className="bg-dh-card rounded-2xl border-2 border-b-4 border-dh-border p-5 shadow-lg">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-sm font-heading font-black text-white uppercase tracking-wider flex items-center gap-2">
            <span>🎯</span>
            <span>Target Exam Track</span>
          </h2>
          <p className="text-xs text-dh-text-muted font-medium mt-0.5">
            Switching preserves all XP, Journey nodes, and Mistakes across tracks.
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-xl text-[11px] font-heading font-black bg-dh-surface border border-dh-border text-dh-accent shrink-0">
          {currentUser?.targetExam || activeConfig?.shortName}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {VALID_TRACKS.map((id) => {
          const cfg = EXAMS_CONFIG[id];
          const isCurrent = id === examTrack;
          return (
            <button
              key={id}
              type="button"
              disabled={saving || isCurrent}
              onClick={() => handleSwitch(id, cfg.targetPaperOptions?.[0])}
              className={`px-3.5 py-3 rounded-xl text-left border-2 border-b-4 transition-all active:translate-y-0.5 active:border-b-2 disabled:cursor-default ${
                isCurrent
                  ? 'bg-dh-surface border-dh-accent text-white'
                  : 'bg-dh-surface/60 border-dh-border text-dh-text-muted hover:text-white hover:border-dh-border-dark cursor-pointer'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-heading font-black">{cfg.name}</span>
                {isCurrent && <span className="text-xs text-dh-accent font-black">✓ Active</span>}
              </div>
              <div className="text-[11px] text-dh-text-muted font-semibold mt-0.5">
                {cfg.examBadges.slice(0, 3).join(' · ')}
              </div>
            </button>
          );
        })}
      </div>

      {activeConfig?.targetPaperOptions?.length > 0 && (
        <div className="mt-3 pt-3 border-t border-dh-border/60">
          <p className="text-[10px] font-heading font-bold uppercase tracking-wider text-dh-text-muted mb-2">
            Focused Paper Badge
          </p>
          <div className="flex flex-wrap gap-1.5">
            {activeConfig.targetPaperOptions.map((paper) => {
              const isActivePaper = (currentUser?.targetExam || activeConfig.targetPaperOptions[0]) === paper;
              return (
                <button
                  key={paper}
                  type="button"
                  disabled={saving}
                  onClick={() => handleSwitch(examTrack, paper)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-heading font-bold border transition-all cursor-pointer ${
                    isActivePaper
                      ? 'bg-dh-accent/15 text-dh-accent border-dh-accent/50'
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
        <p role="alert" className="mt-3 text-xs font-heading font-bold text-dh-red">
          {error}
        </p>
      )}
    </div>
  );
}
