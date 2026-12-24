import { useAuthStore } from '@/lib/store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api, { apiErrorCode, apiErrorMessage } from '@/lib/api';
import { WHATSAPP_URL } from '@/lib/contact';
import { AuthResponse, LoginCredentials, RegisterResponse, User } from '@/types';
import { toast } from 'sonner';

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
      const message = apiErrorMessage(error, 'Não foi possível entrar. Tente novamente.');
      if (apiErrorCode(error) === 'TENANT_INACTIVE') {
        toast.info(message, {
          id: 'tenant-inactive',
          duration: 15000,
          action: { label: 'Falar no WhatsApp', onClick: () => window.open(WHATSAPP_URL, '_blank', 'noopener') },
        });
        return;
      }
      toast.error(message);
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

// No tokens on success: the account stays pending until a superadmin activates it (the page shows next steps).
export function useRegister() {
  return useMutation<RegisterResponse, Error, RegisterData>({
    mutationFn: async (data) => {
      const response = await api.post('/auth/register', data);
      return response.data;
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error, 'Não foi possível criar a conta. Tente novamente.'));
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
