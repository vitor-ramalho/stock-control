import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User } from '@/types';

const normalizeRole = (role: string) => role.toLowerCase();

interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  setAuth: (user: User, token: string, refreshToken: string) => void;
  setTokens: (token: string, refreshToken: string) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
  hasRole: (roles: User['role'][]) => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      refreshToken: null,
      setAuth: (user, token, refreshToken) => {
        set({ user, token, refreshToken });
        if (typeof window !== 'undefined') {
          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(user));
        }
      },
      setTokens: (token, refreshToken) => {
        set({ token, refreshToken });
        if (typeof window !== 'undefined') {
          localStorage.setItem('token', token);
        }
      },
      logout: () => {
        set({ user: null, token: null, refreshToken: null });
        if (typeof window !== 'undefined') {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        }
      },
      isAuthenticated: () => {
        const { token, user } = get();
        return !!token && !!user;
      },
      hasRole: (roles) => {
        const { user } = get();
        if (!user) return false;

        const normalizedUserRole = normalizeRole(user.role);
        return roles.some((role) => normalizeRole(role) === normalizedUserRole);
      },
    }),
    {
      name: 'auth-storage',
    }
  )
);
