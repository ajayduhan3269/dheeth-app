import React from 'react';
import { sounds } from '../utils/sound';

const POWERUP_METADATA = {
  EMP: {
    icon: '✂️',
    title: 'EMP Disruptor (50-50)',
    shortTitle: '50-50',
    desc: 'Removes 2 wrong options',
    color: 'from-cyan-500/20 to-blue-500/10 border-cyan-400 text-cyan-300',
    ring: 'ring-cyan-400/40'
  }
};

const PowerUpDock = ({ powerupSlot, onActivate, disabled, isActivating }) => {
  if (!powerupSlot || powerupSlot.status !== 'READY') return null;

  const meta = POWERUP_METADATA[powerupSlot.type] || POWERUP_METADATA.EMP;
  const expiry = `Exp Q${powerupSlot.expiresAfterRound}`;

  const handleClick = () => {
    if (disabled || isActivating) return;
    sounds.click();
    onActivate(powerupSlot);
  };

  return (
    <button
      type="button"
      disabled={disabled || isActivating}
      aria-busy={isActivating}
      aria-label={`${isActivating ? 'Activating' : 'Use'} ${meta.title}. ${meta.desc}. Expires after question ${powerupSlot.expiresAfterRound}.`}
      onClick={handleClick}
      className={`col-start-1 flex min-h-13 w-full min-w-0 max-w-sm items-center gap-2 rounded-2xl border-2 bg-gradient-to-r ${meta.color} bg-dh-card/90 px-2 sm:min-h-16 sm:gap-3 sm:px-3 shadow-xl transition-all active:scale-95 ${
        disabled ? 'opacity-50 cursor-not-allowed border-dh-border' : `ring-2 ${meta.ring} hover:scale-[1.02] cursor-pointer animate-pulse-subtle`
      }`}
    >
      <span className="hidden min-[350px]:grid size-8 sm:size-10 shrink-0 place-items-center rounded-xl bg-black/40 border border-white/10 text-lg sm:text-2xl">
        {meta.icon}
      </span>
      <span className="min-w-0 text-left font-heading">
        <span className="block text-sm font-black text-white tracking-wide">
          <span className="sm:hidden">{meta.shortTitle}</span>
          <span className="hidden sm:inline">{meta.title}</span>
        </span>
        <span className="block text-[11px] font-medium text-slate-300">
          <span className="hidden sm:inline">{meta.desc} · </span>{expiry}
        </span>
      </span>
      <span className="ml-auto grid h-8 w-14 sm:w-16 shrink-0 place-items-center rounded-xl bg-white text-black font-heading font-black text-xs uppercase shadow-md">
        {isActivating ? <span className="size-4 animate-spin rounded-full border-2 border-t-transparent" /> : 'Use ⚡'}
      </span>
    </button>
  );
};

export default PowerUpDock;
