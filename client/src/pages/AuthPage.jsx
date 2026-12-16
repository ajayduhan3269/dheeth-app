import React, { useState, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { AuthContext } from '../context/AuthContext';
import { useAppMode } from '../context/AppModeContext';
import { EXAMS_CONFIG, VALID_TRACKS } from '../config/examsConfig';
import { sounds } from '../utils/sound';

const TRACK_STYLE = {
  civil_eng: {
    emoji: '🏗️',
    active: 'border-dh-accent bg-dh-accent/10 shadow-[0_0_20px_rgba(0,230,118,0.16)]',
    badge: 'bg-dh-accent/15 text-dh-accent border-dh-accent/30',
    check: 'bg-dh-accent border-dh-accent text-dh-bg',
  },
  ssc_allied: {
    emoji: '🎯',
    active: 'border-dh-blue bg-dh-blue/10 shadow-[0_0_20px_rgba(28,176,246,0.16)]',
    badge: 'bg-dh-blue/15 text-dh-blue border-dh-blue/30',
    check: 'bg-dh-blue border-dh-blue text-dh-bg',
  },
};

export default function AuthPage({ defaultIsLogin = true }) {
  const [isLogin, setIsLogin] = useState(defaultIsLogin);
  const [formData, setFormData] = useState({ username: '', password: '' });
  const [selectedTrack, setSelectedTrack] = useState('');
  const [targetExam, setTargetExam] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const { login } = useContext(AuthContext);
  const { syncTrackMode } = useAppMode();
  const navigate = useNavigate();

  const handleToggleMode = () => {
    setIsLogin((prev) => !prev);
    setError('');
  };

  const handleSelectTrack = (trackId) => {
    sounds.click?.();
    setSelectedTrack(trackId);
    setTargetExam(EXAMS_CONFIG[trackId]?.targetPaperOptions?.[0] || '');
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isLogin && !selectedTrack) {
      setError('Please select Civil Engineering or SSC CGL & Similar Exams to continue.');
      return;
    }

    setIsLoading(true);

    const endpoint = isLogin ? '/api/auth/login' : '/api/auth/register';
    const payload = isLogin
      ? formData
      : {
          ...formData,
          examTrack: selectedTrack,
          targetExam: targetExam || EXAMS_CONFIG[selectedTrack]?.targetPaperOptions?.[0] || null,
        };

    try {
      const res = await api.post(`${endpoint}`, payload);
      login(res.data.token, res.data.user);
      if (res.data.user?.examTrack) {
        syncTrackMode(res.data.user.examTrack);
      }
      
      const searchRedirect = new URLSearchParams(window.location.search).get('redirect');
      const savedRedirect = sessionStorage.getItem('auth_redirect');
      const target = searchRedirect || savedRedirect || '/dashboard';
      sessionStorage.removeItem('auth_redirect');

      const isUrgentDuel = target.startsWith('/duel/') || target.startsWith('/d/');
      if (!res.data.user?.examTrack && !isUrgentDuel) {
        navigate('/onboarding', { replace: true, state: { redirectTo: target } });
      } else {
        navigate(target, { replace: true });
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Something went wrong. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const activeTrackConfig = selectedTrack ? EXAMS_CONFIG[selectedTrack] : null;

  return (
    <div className="min-h-screen bg-dh-bg flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-dh-accent/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-dh-accent/5 rounded-full blur-3xl pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10" style={{ animation: 'fadeInUp 0.6s ease-out forwards' }}>
        <h1 className="text-center text-5xl font-heading font-black text-white tracking-tight">
          DHEETH
        </h1>
        <p className="mt-1 text-center text-dh-accent font-heading font-bold text-sm tracking-widest uppercase">Exam Prep Arena</p>
        <h2 className="mt-4 text-center text-lg text-dh-text-muted font-medium">
          {isLogin ? 'Sign in to continue your streak' : 'Register for the arena'}
        </h2>
      </div>

      <div className={`mt-8 sm:mx-auto sm:w-full ${isLogin ? 'sm:max-w-md' : 'sm:max-w-xl'} relative z-10 transition-all`} style={{ animation: 'fadeInUp 0.8s ease-out forwards' }}>
        <div className="bg-dh-card py-8 px-6 rounded-2xl border-2 border-b-4 border-dh-border">
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-bold text-dh-text-muted uppercase tracking-wider mb-2">Username</label>
              <input 
                type="text" 
                required 
                value={formData.username}
                className="appearance-none block w-full px-4 py-3 bg-dh-surface border-2 border-dh-border rounded-xl text-dh-text placeholder-dh-text-muted focus:outline-none focus:border-dh-accent transition-colors text-sm"
                placeholder="Enter your username"
                onChange={(e) => setFormData({...formData, username: e.target.value})}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-dh-text-muted uppercase tracking-wider mb-2">Password</label>
              <input 
                type="password" 
                required 
                value={formData.password}
                className="appearance-none block w-full px-4 py-3 bg-dh-surface border-2 border-dh-border rounded-xl text-dh-text placeholder-dh-text-muted focus:outline-none focus:border-dh-accent transition-colors text-sm"
                placeholder="Enter your password"
                onChange={(e) => setFormData({...formData, password: e.target.value})}
              />
            </div>

            {!isLogin && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-dh-text-muted uppercase tracking-wider">
                    Preparing For <span className="text-dh-red">*</span>
                  </label>
                  <span className="text-[11px] text-dh-text-muted font-semibold">
                    Switch anytime later
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {VALID_TRACKS.map((trackId) => {
                    const cfg = EXAMS_CONFIG[trackId];
                    const style = TRACK_STYLE[trackId];
                    const isSelected = selectedTrack === trackId;
                    return (
                      <button
                        key={trackId}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectTrack(trackId)}
                        className={`text-left rounded-2xl p-3.5 border-2 border-b-4 transition-all cursor-pointer active:translate-y-0.5 active:border-b-2 ${
                          isSelected
                            ? style.active
                            : 'bg-dh-surface/80 border-dh-border hover:border-dh-border-dark'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-dh-card border border-dh-border text-lg shrink-0">
                              {style.emoji}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-heading font-black text-white leading-tight">
                                {cfg.name}
                              </p>
                              <p className="text-[11px] text-dh-text-muted font-semibold mt-0.5 leading-snug">
                                {cfg.tagline}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-black ${
                              isSelected ? style.check : 'border-dh-border-dark bg-dh-card text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 mt-2.5">
                          {cfg.examBadges.slice(0, 4).map((badge) => (
                            <span
                              key={badge}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-heading font-bold border ${style.badge}`}
                            >
                              {badge}
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeTrackConfig?.targetPaperOptions?.length > 0 && (
                  <div className="rounded-xl bg-dh-surface/70 border border-dh-border p-3">
                    <p className="text-[10px] font-heading font-black uppercase tracking-wider text-dh-text-muted mb-2">
                      Primary Target Exam (Optional)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeTrackConfig.targetPaperOptions.map((paper) => {
                        const isPaperActive = targetExam === paper;
                        return (
                          <button
                            key={paper}
                            type="button"
                            onClick={() => {
                              sounds.click?.();
                              setTargetExam(paper);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-heading font-bold border transition-all cursor-pointer ${
                              isPaperActive
                                ? 'bg-dh-accent/20 text-dh-accent border-dh-accent'
                                : 'bg-dh-card text-dh-text-muted border-dh-border hover:text-white'
                            }`}
                          >
                            {paper}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="text-dh-red text-sm font-medium bg-dh-red/10 p-3 rounded-xl border border-dh-red/20">
                {error}
              </div>
            )}

            <button 
              type="submit" 
              disabled={isLoading}
              className="w-full flex justify-center py-3 px-4 rounded-xl text-sm font-heading font-black uppercase tracking-wide text-white bg-dh-accent border-b-4 border-dh-accent-dark focus:outline-none disabled:opacity-50 transition-all active:translate-y-[2px] active:border-b-0"
            >
              {isLoading ? (
                <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              ) : (isLogin ? 'Enter Arena' : 'Create Account')}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button 
              type="button"
              onClick={handleToggleMode} 
              className="text-sm font-medium text-dh-accent-light hover:text-dh-accent transition-colors"
            >
              {isLogin ? "Need an account? Register here." : "Already have an account? Sign in."}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}