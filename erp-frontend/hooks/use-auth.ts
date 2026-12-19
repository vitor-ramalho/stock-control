import { useAuthStore } from '@/lib/store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { AuthResponse, LoginCredentials, RegisterResponse, User } from '@/types';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

export function useAuth() {
  const { user, token, setAuth, logout, isAuthenticated, hasRole } = useAuthStore();

  const hasAnyRole = (roles: string[]) => hasRole(roles as User['role'][]);

  return {
    user,
    token,
    isAuthenticated: isAuthenticated(),
    hasRole: hasAnyRole,
    setAuth,
    logout,
  };
}

export function useLogin() {
  const { setAuth } = useAuthStore();

  return useMutation<AuthResponse, Error, LoginCredentials>({
    mutationFn: async (credentials) => {
      const response = await api.post('/auth/login', credentials);
      return response.data;
    },
    onSuccess: (data) => {
      setAuth(data.user, data.access_token, data.refresh_token);
      toast.success('Login realizado com sucesso!');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha no login');
    },
  });
}

export interface RegisterData {
  company: {
    name: string;
    email: string;
    phone?: string;
  };
  user: {
    fullName: string;
    email: string;
    password: string;
  };
}

export function useRegister() {
  const router = useRouter();

  return useMutation<RegisterResponse, Error, RegisterData>({
    mutationFn: async (data) => {
      const response = await api.post('/auth/register', data);
      return response.data;
    },
    onSuccess: () => {
      // No tokens: the account stays pending until a superadmin activates it.
      toast.success('Conta criada! Aguarde a ativação pela nossa equipe para entrar.');
      router.push('/login');
    },
    onError: (error) => {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Falha ao criar conta');
    },
  });
}

export function useLogout() {
  const { logout } = useAuthStore();
  const queryClient = useQueryClient();

  return () => {
    logout();
    queryClient.clear();
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  };
}

export function useCurrentUser() {
  const { isAuthenticated } = useAuth();

  return useQuery<User>({
    queryKey: ['currentUser'],
    queryFn: async () => {
      const response = await api.get('/auth/me');
      return response.data;
    },
    enabled: isAuthenticated,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}
