import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import { getLastSync, getPendingApontamentos, getPendingIntegranteChanges } from '../services/offlineStorage';
import { syncClientes, syncFuncoes, syncIntegrantesEApontamentos } from '../services/syncService';
import { getApiErrorMessage } from '../services/api';

export type SyncMode = 'clientes' | 'funcoes' | 'integrantes_apontamentos';

interface SyncPanelProps {
  mode: SyncMode;
  onSynced?: () => Promise<void> | void;
  refreshToken?: number;
}

export function SyncPanel({ mode, onSynced, refreshToken = 0 }: SyncPanelProps) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncDate, setLastSyncDate] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const updateSyncInfo = useCallback(async () => {
    const [pendingApontamentos, pendingIntegrantes] = await Promise.all([
      getPendingApontamentos(),
      getPendingIntegranteChanges(),
    ]);
    setPendingCount(
      mode === 'integrantes_apontamentos'
        ? pendingApontamentos.filter((p) => !p.synced).length + pendingIntegrantes.filter((p) => !p.synced).length
        : 0
    );
    const lastSync = await getLastSync();
    setLastSyncDate(lastSync ? lastSync.toLocaleString('pt-BR') : null);
  }, [mode]);

  useEffect(() => {
    updateSyncInfo();
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected === true);
    });
    return () => unsubscribe();
  }, [updateSyncInfo, refreshToken]);

  const handleSync = async () => {
    if (!isOnline) {
      Alert.alert('Sem conexão', 'Conecte-se à internet para sincronizar.');
      return;
    }

    setSyncing(true);
    try {
      const { syncResult, message: scopeMessage } =
        mode === 'clientes'
          ? await syncClientes()
          : mode === 'funcoes'
            ? await syncFuncoes()
            : await syncIntegrantesEApontamentos();
      await updateSyncInfo();
      await onSynced?.();

      let message = '';
      if (mode === 'integrantes_apontamentos') {
        const apontamentos = syncResult.details.filter((detail) => detail.source === 'apontamento');
        const apontamentosCache = syncResult.details.filter((detail) => detail.source === 'apontamento_cache');
        const integrantes = syncResult.details.filter((detail) => detail.source === 'integrante');
        const apontamentosOk = apontamentos.filter((detail) => detail.status === 'success').length;
        const apontamentosBaixados = apontamentosCache.reduce((total, detail) => total + (detail.total || 0), 0);
        const apontamentosRecebidos = apontamentosCache.reduce((total, detail) => total + (detail.received || 0), 0);
        const apontamentosTotalApi = apontamentosCache.reduce((total, detail) => total + (detail.totalApi || 0), 0);
        const userEmail = apontamentosCache.find((detail) => detail.userEmail)?.userEmail;
        const integrantesOk = integrantes.filter((detail) => detail.status === 'success').length;
        const unauthorized = [...integrantes, ...apontamentos].find((detail) => detail.unauthorized);
        const apontamentosErro = unauthorized ? 0 : apontamentos.filter((detail) => detail.status === 'error' || detail.error).length;
        const integrantesErro = unauthorized ? 0 : integrantes.filter((detail) => detail.status === 'error' || detail.error).length;

        if (integrantesOk > 0) message += `${integrantesOk} alteração(ões) de integrante sincronizada(s).\n`;
        if (apontamentosOk > 0) message += `${apontamentosOk} apontamento(s) sincronizado(s).\n`;
        if (apontamentosCache.length > 0) {
          if (userEmail) message += `Usuario API: ${userEmail}\n`;
          message += `${apontamentosTotalApi || apontamentosRecebidos} apontamento(s) encontrado(s) na API.\n`;
          message += `${apontamentosBaixados} apontamento(s) novo(s) salvo(s) no dispositivo.\n`;
        }
        if (unauthorized) message += `${unauthorized.error || unauthorized.message}\n`;
        if (integrantesErro > 0) message += `${integrantesErro} erro(s) em integrante(s).\n`;
        if (apontamentosErro > 0) message += `${apontamentosErro} erro(s) em apontamento(s).\n`;
        if (syncResult.totalSynced === 0 && syncResult.totalErrors === 0) message += 'Nenhuma pendência para enviar.\n';
      }
      message += scopeMessage;

      Alert.alert('Sincronização', message);
    } catch (error) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha na sincronizacao.'));
    } finally {
      setSyncing(false);
    }
  };

  const buttonLabel =
    mode === 'clientes'
      ? 'Sincronizar Clientes'
      : mode === 'funcoes'
        ? 'Sincronizar Funcoes'
        : 'Sincronizar Integrantes e Apontamentos';

  return (
    <View style={styles.card}>
      <View style={styles.statusRow}>
        <View style={styles.statusItem}>
          <View style={[styles.statusDot, { backgroundColor: isOnline ? '#4CAF50' : '#FF9800' }]} />
          <Text style={styles.statusText}>{isOnline ? 'Online' : 'Offline'}</Text>
        </View>
        {pendingCount > 0 && (
          <View style={styles.pendingBadge}>
            <Text style={styles.pendingText}>{pendingCount} pendente(s)</Text>
          </View>
        )}
      </View>

      <Text style={styles.lastDate}>
        {lastSyncDate ? `Última sincronização: ${lastSyncDate}` : 'Nenhuma sincronização realizada'}
      </Text>

      <TouchableOpacity style={[styles.button, syncing && styles.buttonDisabled]} onPress={handleSync} disabled={syncing}>
        {syncing ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Ionicons name="sync" size={20} color="#fff" />
        )}
        <Text style={styles.buttonText}>{syncing ? 'Sincronizando...' : buttonLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 8,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  statusItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  statusText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '600',
  },
  pendingBadge: {
    backgroundColor: '#FFF3E0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pendingText: {
    color: '#E65100',
    fontSize: 12,
    fontWeight: '600',
  },
  lastDate: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
  },
  button: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
