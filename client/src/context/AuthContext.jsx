import React, { createContext, useState, useEffect, useCallback } from 'react';
import api from '../api';
import { socket } from '../socket';
import { subscribeToPush } from '../utils/pushNotifications';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [userSynced, setUserSynced] = useState(false);

  const updateUser = useCallback((nextUser) => {
    if (!nextUser) return;
    setCurrentUser(nextUser);
    localStorage.setItem('dheeth_user', JSON.stringify(nextUser));
    setUserSynced(true);
  }, []);

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('dheeth_token');
    if (!token) {
      setUserSynced(true);
      return null;
    }
    try {
      const res = await api.get('/api/user/me');
      if (res.data) {
        setCurrentUser(res.data);
        localStorage.setItem('dheeth_user', JSON.stringify(res.data));
        setUserSynced(true);

        // If user already granted notification permission, ensure backend has current subscription
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          subscribeToPush().catch(() => {});
        }

        return res.data;
      }
    } catch (err) {
      console.error('Failed to refresh user profile:', err);
      setUserSynced(true);
    }
    return null;
  }, []);

  useEffect(() => {
    // Check if token exists on initial load
    const token = localStorage.getItem('dheeth_token');
    const user = localStorage.getItem('dheeth_user');

    if (token && user) {
      try {
        setCurrentUser(JSON.parse(user));
      } catch {
        localStorage.removeItem('dheeth_user');
      }
      socket.connect();
      refreshUser();
    } else {
      setUserSynced(true);
    }
    setLoading(false);
  }, [refreshUser]);

  const login = (token, user) => {
    localStorage.setItem('dheeth_token', token);
    localStorage.setItem('dheeth_user', JSON.stringify(user));
    setCurrentUser(user);
    setUserSynced(Object.hasOwn(user || {}, 'examTrack'));
    socket.connect();
    refreshUser();
  };

  const logout = () => {
    localStorage.removeItem('dheeth_token');
    localStorage.removeItem('dheeth_user');
    setCurrentUser(null);
    setUserSynced(true);
    socket.disconnect();
  };

  return (
    <AuthContext.Provider value={{ currentUser, updateUser, login, logout, refreshUser, loading, userSynced }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
