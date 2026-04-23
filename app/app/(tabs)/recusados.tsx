import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import { api, getApiErrorMessage } from '../../src/services/api';

interface AjusteBatidaRecusado {
  id: string;
  cliente_nome: string;
  cliente_sigla: string;
  integrante_nome: string;
  tipo: 'entrada' | 'saida';
  timestamp: string;
  motivo?: string | null;
  status: 'pendente' | 'aprovado' | 'recusado';
  updated_at?: string | null;
  created_at: string;
}

export default function RecusadosScreen() {
  const [recusados, setRecusados] = useState<AjusteBatidaRecusado[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    fetchRecusados();
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected === true);
    });
    return () => unsubscribe();
  }, []);

  const fetchRecusados = async (showFinishedAlert = false) => {
    try {
      const response = await api.get('/solicitacoes-ajuste-batida/minhas', {
        params: { status: 'recusado' },
      });
      const data = Array.isArray(response.data) ? response.data : [];
      setRecusados(data);
      if (showFinishedAlert) {
        Alert.alert('Atualizacao concluida', `${data.length} ajuste(s) recusado(s) encontrado(s).`);
      }
    } catch (error: any) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao consultar ajustes recusados.'));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchRecusados();
    setRefreshing(false);
  };

  const handleAtualizar = async () => {
    setUpdating(true);
    await fetchRecusados(true);
    setUpdating(false);
  };

  const formatDateTime = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '--/-- --:--';

    return `${date.toLocaleDateString('pt-BR')} ${date.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#007AFF" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={styles.content}
      >
        <View style={styles.infoCard}>
          <View style={styles.infoHeader}>
            <Ionicons name={isOnline ? 'cloud-done' : 'cloud-offline'} size={20} color={isOnline ? '#2E7D32' : '#F57C00'} />
            <Text style={styles.infoTitle}>{isOnline ? 'Consulta online' : 'Sem conexao com a API'}</Text>
          </View>
          <Text style={styles.infoText}>
            Aqui aparecem os ajustes de batida recusados pelo administrador.
          </Text>
          <TouchableOpacity style={[styles.refreshButton, updating && styles.refreshButtonDisabled]} onPress={handleAtualizar} disabled={updating}>
            {updating ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="refresh" size={18} color="#fff" />
            )}
            <Text style={styles.refreshButtonText}>{updating ? 'Atualizando...' : 'Atualizar'}</Text>
          </TouchableOpacity>
        </View>

        {recusados.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="checkmark-circle-outline" size={64} color="#bbb" />
            <Text style={styles.emptyTitle}>Nenhum ajuste recusado</Text>
            <Text style={styles.emptyText}>Quando o admin recusar uma solicitacao de batida, ela aparece aqui.</Text>
          </View>
        ) : (
          recusados.map((item) => (
            <View key={item.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardTitleWrap}>
                  <Text style={styles.cliente}>{item.cliente_sigla || item.cliente_nome}</Text>
                  <Text style={styles.integrante}>{item.integrante_nome}</Text>
                </View>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>Recusado</Text>
                </View>
              </View>

              <View style={styles.row}>
                <Ionicons name={item.tipo === 'entrada' ? 'log-in' : 'log-out'} size={16} color="#555" />
                <Text style={styles.rowText}>
                  {item.tipo === 'entrada' ? 'Entrada' : 'Saida'} em {formatDateTime(item.timestamp)}
                </Text>
              </View>

              <View style={styles.row}>
                <Ionicons name="time-outline" size={16} color="#555" />
                <Text style={styles.rowText}>
                  Decisao: {formatDateTime(item.updated_at || item.created_at)}
                </Text>
              </View>

              <View style={styles.motivoBox}>
                <Text style={styles.motivoLabel}>Motivo informado</Text>
                <Text style={styles.motivoText}>{item.motivo || 'Nao informado'}</Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  content: {
    paddingBottom: 24,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 8,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
  },
  infoText: {
    fontSize: 13,
    color: '#666',
    marginTop: 8,
    lineHeight: 18,
  },
  refreshButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  refreshButtonDisabled: {
    opacity: 0.7,
  },
  refreshButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 90,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#555',
    marginTop: 14,
  },
  emptyText: {
    fontSize: 14,
    color: '#777',
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 20,
  },
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 8,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  cardTitleWrap: {
    flex: 1,
  },
  cliente: {
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
  },
  integrante: {
    fontSize: 14,
    color: '#555',
    marginTop: 3,
  },
  badge: {
    backgroundColor: '#F44336',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  rowText: {
    flex: 1,
    fontSize: 13,
    color: '#444',
  },
  motivoBox: {
    backgroundColor: '#f7f7f7',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
  },
  motivoLabel: {
    fontSize: 12,
    color: '#777',
    fontWeight: '700',
    marginBottom: 4,
  },
  motivoText: {
    fontSize: 13,
    color: '#333',
    lineHeight: 18,
  },
});
