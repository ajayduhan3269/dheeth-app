import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AuthContext } from './AuthContext';
import {
  getDefaultModeForTrack,
  getExamConfig,
  isValidModeForTrack,
  normalizeExamTrack,
} from '../config/examsConfig';

const AppModeContext = createContext();

export const useAppMode = () => {
  const context = useContext(AppModeContext);
  if (!context) throw new Error('useAppMode must be used within AppModeProvider');
  return context;
};

export const AppModeProvider = ({ children }) => {
  const { currentUser } = useContext(AuthContext);
  const examTrack = normalizeExamTrack(currentUser?.examTrack) || 'civil_eng';
  const examConfig = getExamConfig(examTrack);

  const [mode, setMode] = useState(() => {
    const saved = localStorage.getItem('dheeth_mode');
    return saved && isValidModeForTrack(saved, examTrack)
      ? saved
      : getDefaultModeForTrack(examTrack);
  });

  useEffect(() => {
    if (!isValidModeForTrack(mode, examTrack)) {
      const nextMode = getDefaultModeForTrack(examTrack);
      setMode(nextMode);
      localStorage.setItem('dheeth_mode', nextMode);
    }
  }, [examTrack, mode]);

  const toggleMode = useCallback((newMode) => {
    const resolved = isValidModeForTrack(newMode, examTrack)
      ? newMode
      : getDefaultModeForTrack(examTrack);
    setMode(resolved);
    localStorage.setItem('dheeth_mode', resolved);
  }, [examTrack]);

  const syncTrackMode = useCallback((newTrack, explicitDefault) => {
    const nextMode = explicitDefault && isValidModeForTrack(explicitDefault, newTrack)
      ? explicitDefault
      : getDefaultModeForTrack(newTrack);
    setMode(nextMode);
    localStorage.setItem('dheeth_mode', nextMode);
  }, []);

  return (
    <AppModeContext.Provider value={{ mode, toggleMode, examTrack, examConfig, syncTrackMode }}>
      {children}
    </AppModeContext.Provider>
  );
};
