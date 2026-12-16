import React from 'react';
import { useAppMode } from '../context/AppModeContext';
import { getModesForTrack } from '../config/examsConfig';

const ModeToggle = () => {
  const { mode, toggleMode, examTrack } = useAppMode();
  const modes = getModesForTrack(examTrack);

  return (
    <div
      role="tablist"
      aria-label="Subject category"
      className="flex items-center justify-center gap-1 bg-dh-surface p-1 rounded-xl border border-dh-border w-fit mx-auto"
    >
      {modes.map((tab) => {
        const isActive = mode === tab.id;
        const activeStyle =
          tab.id === 'gs'
            ? 'bg-dh-orange text-white shadow-lg shadow-dh-orange/30 scale-105'
            : tab.id === 'aptitude_core'
            ? 'bg-dh-blue text-dh-bg shadow-lg shadow-dh-blue/30 scale-105'
            : 'bg-dh-purple text-white shadow-lg shadow-dh-purple/30 scale-105';

        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => toggleMode(tab.id)}
            className={`flex items-center gap-1.5 px-5 py-2 rounded-lg text-sm font-heading font-bold transition-all duration-300 ${
              isActive ? activeStyle : 'text-dh-text-muted hover:text-dh-text'
            }`}
          >
            <span className="text-base">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default ModeToggle;
