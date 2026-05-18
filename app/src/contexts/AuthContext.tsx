import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { api, getApiErrorMessage, resetUnauthorizedSessionNotification } from '../services/api';
import { clearAllCache, purgeOfflineRetentionData } from '../services/offlineStorage';
import {
  clearStoredAuth,
  getStoredAuthToken,
  getStoredAuthUser,
  setStoredAuth,
  subscribeUnauthorizedSession,
} from '../services/authSession';

interface User {
  id: string;
  owner_id?: string;
  master_user_id?: string | null;
  integrante_vinculado_id?: string | null;
  nome: string;
  email: string;
  must_change_password: boolean;
  ativo: boolean;
  funcoes?: Array<{
    id: string;
    funcao: string;
    valor: number;
  }>;
  clientes?: Array<{
    id: string;
    nome: string;
    sigla: string;
  }>;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string, deviceId: string) => Promise<{ must_change_password: boolean; previous_device_blocked?: boolean; current_device_was_blocked?: boolean }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    loadStoredAuth();
  }, []);

  useEffect(() => {
    return subscribeUnauthorizedSession(() => {
      setToken(null);
      setUser(null);
      router.replace('/(auth)/login');
      Alert.alert(
        'Sessao encerrada',
        'Sua sessao expirou ou este dispositivo nao esta mais autorizado. Faça login novamente para validar o dispositivo.'
      );
    });
  }, [router]);

  const loadStoredAuth = async () => {
    try {
      const storedToken = await getStoredAuthToken();
      const storedUser = await getStoredAuthUser();

      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
        api.defaults.headers.common['Authorization'] = `Bearer ${storedToken}`;
        await purgeOfflineRetentionData();
      }
    } catch (error) {
      console.error('Error loading auth:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const clearAuth = async () => {
    await clearStoredAuth();
    delete api.defaults.headers.common['Authorization'];
    setToken(null);
    setUser(null);
  };

  const login = async (email: string, password: string, deviceId: string) => {
    try {
      const response = await api.post('/auth/login', {
        email: email.trim(),
        password: password.trim(),
        device_id: deviceId,
      });

      const {
        access_token,
        user: userData,
        must_change_password,
        previous_device_blocked,
        current_device_was_blocked,
      } = response.data;

      if (current_device_was_blocked || previous_device_blocked) {
        await clearAllCache();
      }

      await purgeOfflineRetentionData();

      await setStoredAuth(access_token, userData);

      resetUnauthorizedSessionNotification();
      api.defaults.headers.common['Authorization'] = `Bearer ${access_token}`;
      setToken(access_token);
      setUser(userData);

      return { must_change_password, previous_device_blocked, current_device_was_blocked };
    } catch (error: any) {
      throw new Error(getApiErrorMessage(error, 'Falha ao fazer login'));
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (error) {
      console.error('Error logging out:', error);
    } finally {
      await clearAuth();
    }
  };

  const refreshUser = async () => {
    try {
      const storedUser = await getStoredAuthUser();
      if (storedUser) {
        setUser(JSON.parse(storedUser));
      }
    } catch (error) {
      console.error('Error refreshing user:', error);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
