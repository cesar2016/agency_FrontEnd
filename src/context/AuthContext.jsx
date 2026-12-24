import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const fetchingRef = useRef(false);

  const fetchUser = useCallback(async () => {
    if (fetchingRef.current) return null;
    fetchingRef.current = true;
    try {
      const { data } = await api.get('/me');
      setUser((prev) => {
        const wasBlocked =
          prev &&
          (prev.is_active === false ||
            prev.rental_status === 'expired_grace_period' ||
            prev.free_quota?.limit_reached === true);
        const isNowActive =
          data &&
          data.is_active !== false &&
          data.rental_status !== 'expired_grace_period' &&
          data.free_quota?.limit_reached !== true;
        if (wasBlocked && isNowActive) {
          sessionStorage.clear();
        }
        return data;
      });
      return data;
    } catch (err) {
      // Solo limpiamos sesión si el token ya no es válido (401); errores transitorios de red no expulsan al usuario
      if (err?.response?.status === 401 || !localStorage.getItem('token')) {
        localStorage.removeItem('token');
        setUser(null);
      }
      return null;
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (localStorage.getItem('token')) {
      fetchUser();
    } else {
      setLoading(false);
    }
  }, [fetchUser]);

  useEffect(() => {
    const handleAccountDisabled = () => {
      if (localStorage.getItem('token')) {
        fetchUser();
      }
    };
    window.addEventListener('auth:account-disabled', handleAccountDisabled);
    return () => window.removeEventListener('auth:account-disabled', handleAccountDisabled);
  }, [fetchUser]);

  const login = async (email, password) => {
    sessionStorage.clear();
    const { data } = await api.post('/login', { email, password });
    localStorage.setItem('token', data.token);
    setUser(data.user);
    return data;
  };

  const logout = async () => {
    try {
      await api.post('/logout');
    } finally {
      localStorage.removeItem('token');
      sessionStorage.clear();
      setUser(null);
    }
  };

  const updateUser = useCallback((updatedFields) => {
    setUser((prev) => (prev ? { ...prev, ...updatedFields } : prev));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, fetchUser, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
