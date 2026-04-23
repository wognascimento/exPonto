import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/contexts/AuthContext';
import { SyncPanel } from '../../src/components/SyncPanel';
import { getCachedFuncoes } from '../../src/services/offlineStorage';
import { api, getApiErrorMessage } from '../../src/services/api';

interface Funcao {
  id: string;
  funcao: string;
  valor: number;
}

export default function ConfiguracoesScreen() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [funcoes, setFuncoes] = useState<Funcao[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  useEffect(() => {
    fetchFuncoes();
  }, []);

  const fetchFuncoes = async () => {
    try {
      const funcoesCache = await getCachedFuncoes();
      setFuncoes(funcoesCache);
    } catch (error) {
      console.error('Error fetching funcoes:', error);
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchFuncoes();
    setRefreshing(false);
  }, []);


  const handleLogout = () => {
    Alert.alert(
      'Sair',
      'Deseja realmente sair?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: logout,
        },
      ]
    );
  };

  const formatCurrency = (value: number) => {
    return `R$ ${value.toFixed(2)}`;
  };

  const handleSendEmail = async () => {
    setSendingEmail(true);
    try {
      await api.post('/apontamentos/enviar-email');
      Alert.alert('Email enviado', 'As informacoes dos apontamentos sincronizados foram enviadas para seu email.');
    } catch (error: any) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao enviar informacoes por email.'));
    } finally {
      setSendingEmail(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#007AFF" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      {/* User Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Usuário</Text>
        <View style={styles.userCard}>
          <View style={styles.userAvatar}>
            <Ionicons name="person" size={32} color="#007AFF" />
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{user?.nome}</Text>
            <Text style={styles.userEmail}>{user?.email}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.changePasswordButton}
          onPress={() => router.push('/(auth)/change-password')}
        >
          <Ionicons name="key-outline" size={20} color="#007AFF" />
          <Text style={styles.changePasswordText}>Alterar Senha</Text>
        </TouchableOpacity>
      </View>

      {/* Funções Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Funções autorizadas</Text>
        
        {funcoes.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>Nenhuma funcao autorizada para este usuario</Text>
          </View>
        ) : (
          funcoes.map((funcao) => (
            <View key={funcao.id} style={styles.funcaoCard}>
              <View style={styles.funcaoInfo}>
                <Text style={styles.funcaoNome}>{funcao.funcao}</Text>
                <Text style={styles.funcaoValor}>{formatCurrency(funcao.valor || 0)}/dia</Text>
              </View>
            </View>
          ))
        )}
      </View>

      {/* Sincronização Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sincronização</Text>
        <SyncPanel mode="funcoes" onSynced={fetchFuncoes} />
      </View>

      {/* Email Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Envio por email</Text>
        <View style={styles.emailCard}>
          <Text style={styles.emailText}>
            Envie para seu email o resumo dos apontamentos sincronizados com cliente, data, integrante, funcao, entrada,
            saida, total de horas, valor e status da localizacao.
          </Text>
          <TouchableOpacity
            style={[styles.emailButton, sendingEmail && styles.emailButtonDisabled]}
            onPress={handleSendEmail}
            disabled={sendingEmail}
          >
            {sendingEmail ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="mail-outline" size={20} color="#fff" />
                <Text style={styles.emailButtonText}>Enviar informacoes por email</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Logout */}
      <View style={styles.section}>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={24} color="#FF3B30" />
          <Text style={styles.logoutText}>Sair</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.bottomPadding} />

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  section: {
    marginHorizontal: 16,
    marginTop: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  addButton: {
    padding: 4,
  },
  userCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  userAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#E3F2FD',
    justifyContent: 'center',
    alignItems: 'center',
  },
  userInfo: {
    marginLeft: 16,
    flex: 1,
  },
  userName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  userEmail: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  changePasswordButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginTop: 12,
  },
  changePasswordText: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  emptyState: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: '#999',
    fontSize: 14,
  },
  funcaoCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  funcaoInfo: {
    flex: 1,
  },
  funcaoNome: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  funcaoValor: {
    fontSize: 14,
    color: '#4CAF50',
    marginTop: 4,
  },
  emailCard: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 16,
  },
  emailText: {
    fontSize: 14,
    color: '#555',
    lineHeight: 20,
    marginBottom: 14,
  },
  emailButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emailButtonDisabled: {
    opacity: 0.7,
  },
  emailButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  logoutButton: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: {
    color: '#FF3B30',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  // Sync styles
  syncCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  syncStatusItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncStatusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  syncStatusText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  syncPendingBadge: {
    backgroundColor: '#FFF3E0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  syncPendingText: {
    color: '#E65100',
    fontSize: 13,
    fontWeight: '600',
  },
  syncLastDate: {
    fontSize: 13,
    color: '#999',
    marginBottom: 12,
  },
  syncFullButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#007AFF',
    paddingVertical: 14,
    borderRadius: 10,
    gap: 8,
  },
  syncFullButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  bottomPadding: {
    height: 40,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  formGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#333',
  },
  saveButton: {
    backgroundColor: '#007AFF',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginTop: 20,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
});

