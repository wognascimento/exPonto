import { api, getApiErrorMessage, isApiConnectionError } from './api';
import {
  cacheIntegrantes,
  cacheClientes,
  cacheFuncoes,
  cacheFaceEncodings,
  cacheRemoteApontamentos,
  getCachedIntegrantes,
  getCachedClientes,
  upsertCachedCliente,
  getPendingApontamentos,
  getPendingIntegranteChanges,
  upsertCachedIntegrante,
  markApontamentoSynced,
  markIntegranteChangeSynced,
  clearSyncedApontamentos,
  clearSyncedIntegranteChanges,
  updateApontamentosLocationStatusForSolicitacao,
  updateLocationAdjustmentStatus,
  setLastSync,
  isOnline,
  CachedIntegrante,
  RemoteApontamentosCacheResult,
} from './offlineStorage';

export interface SyncResult {
  totalSynced: number;
  totalErrors: number;
  details: any[];
}

export interface ManualSyncResult {
  syncResult: SyncResult;
  cacheRefreshed: boolean;
  message: string;
}

function hasBiometricPayload(payload: any): boolean {
  return Boolean(payload?.biometria_facial || (payload?.face_encoding?.length || 0) > 0);
}

async function reapplySyncedBiometricUpdates(details: any[]): Promise<void> {
  const biometricUpdates = details.filter(
    (detail) =>
      detail.source === 'integrante' &&
      detail.status === 'success' &&
      hasBiometricPayload(detail.payload) &&
      detail.integrante_id
  );

  if (biometricUpdates.length === 0) return;

  const cached = await getCachedIntegrantes();
  for (const detail of biometricUpdates) {
    const current = cached.find((integrante) => integrante.id === detail.integrante_id) || {};
    await upsertCachedIntegrante({
      ...current,
      ...detail.payload,
      id: detail.integrante_id,
      ativo: (current as any).ativo !== false,
      updated_at: new Date().toISOString(),
    });
  }
}

function isUnauthorized(error: any): boolean {
  return error?.response?.status === 401;
}

function syncErrorMessage(error: any, fallback = 'Erro na sincronizacao'): string {
  return isUnauthorized(error) ? unauthorizedMessage() : getApiErrorMessage(error, fallback);
}

function unauthorizedMessage(): string {
  return 'Sessao expirada ou dispositivo sem autorizacao. FaÃ§a login novamente e tente sincronizar.';
}

export async function refreshClientesCache(): Promise<boolean> {
  try {
    const online = await isOnline();
    if (!online) return false;

    const clientesRes = await api.get('/clientes');
    await cacheClientes(clientesRes.data);
    const ajustesRes = await api.get('/solicitacoes-ajuste/minhas').catch(() => null);
    const ajustes = ajustesRes?.data || [];
    if (Array.isArray(ajustes) && ajustes.length > 0) {
      const clientes = await getCachedClientes();
      const ajustesMaisRecentes = Array.from(
        ajustes.reduce((map: Map<string, any>, ajuste: any) => {
          if (!map.has(ajuste.cliente_id)) {
            map.set(ajuste.cliente_id, ajuste);
          }
          return map;
        }, new Map<string, any>()).values()
      );

      for (const ajuste of ajustesMaisRecentes) {
        const cliente = clientes.find((item) => item.id === ajuste.cliente_id);
        if (!cliente) continue;

        if (ajuste.status === 'pendente') {
          await upsertCachedCliente({
            ...cliente,
            geolocalizacao: ajuste.nova_geolocalizacao || cliente.geolocalizacao,
            ajuste_localizacao_status: 'pendente',
            solicitacao_ajuste_id: ajuste.id,
          });
        } else if (ajuste.status === 'aprovado') {
          const atualizado = {
            ...cliente,
            geolocalizacao: ajuste.nova_geolocalizacao || cliente.geolocalizacao,
            solicitacao_ajuste_id: null,
          };
          delete (atualizado as any).ajuste_localizacao_status;
          await upsertCachedCliente(atualizado);
          await updateLocationAdjustmentStatus(ajuste.id, 'aprovado');
          await updateApontamentosLocationStatusForSolicitacao(ajuste.id, 'aprovado');
        } else if (ajuste.status === 'recusado') {
          await upsertCachedCliente({
            ...cliente,
            geolocalizacao: ajuste.geolocalizacao_atual || cliente.geolocalizacao,
            ajuste_localizacao_status: 'recusado',
            solicitacao_ajuste_id: ajuste.id,
          });
          await updateLocationAdjustmentStatus(ajuste.id, 'recusado');
          await updateApontamentosLocationStatusForSolicitacao(ajuste.id, 'recusado');
        }
      }
    }
    await setLastSync(new Date());
    return true;
  } catch (error) {
    console.error('Error refreshing clientes cache:', error);
    if (isApiConnectionError(error)) throw error;
    return false;
  }
}

export async function refreshFuncoesCache(): Promise<boolean> {
  try {
    const online = await isOnline();
    if (!online) return false;

    const funcoesRes = await api.get('/funcoes');
    await cacheFuncoes(funcoesRes.data);
    await setLastSync(new Date());
    return true;
  } catch (error) {
    console.error('Error refreshing funcoes cache:', error);
    if (isApiConnectionError(error)) throw error;
    return false;
  }
}

export async function refreshIntegrantesCache(): Promise<boolean> {
  try {
    const online = await isOnline();
    if (!online) return false;

    const [integrantesRes, faceRes] = await Promise.all([
      api.get('/integrantes'),
      api.get('/integrantes/face-encodings').catch(() => null),
    ]);

    await cacheIntegrantes(integrantesRes.data);
    if (faceRes?.data?.integrantes) {
      await cacheFaceEncodings(faceRes.data.integrantes as CachedIntegrante[]);
    }

    await setLastSync(new Date());
    return true;
  } catch (error) {
    console.error('Error refreshing integrantes cache:', error);
    if (isApiConnectionError(error)) throw error;
    return false;
  }
}

const EMPTY_REMOTE_APONTAMENTOS_RESULT: RemoteApontamentosCacheResult = { received: 0, inserted: 0, ignored: 0 };

export async function refreshApontamentosCache(): Promise<RemoteApontamentosCacheResult> {
  try {
    const online = await isOnline();
    if (!online) return EMPTY_REMOTE_APONTAMENTOS_RESULT;

    const apontamentosRes = await api.get('/apontamentos/sync-cache');
    const apontamentos = Array.isArray(apontamentosRes.data?.apontamentos)
      ? apontamentosRes.data.apontamentos
      : Array.isArray(apontamentosRes.data)
        ? apontamentosRes.data
        : [];
    const result = await cacheRemoteApontamentos(apontamentos);
    await setLastSync(new Date());
    return {
      ...result,
      received: apontamentosRes.data?.total_retorno ?? result.received,
      totalApi: apontamentosRes.data?.total_usuario ?? apontamentos.length,
      userEmail: apontamentosRes.data?.user_email,
    };
  } catch (error) {
    console.error('Error refreshing apontamentos cache:', error);
    if (isApiConnectionError(error)) throw error;
    return EMPTY_REMOTE_APONTAMENTOS_RESULT;
  }
}

export async function syncPendingApontamentos(): Promise<SyncResult> {
  const result: SyncResult = { totalSynced: 0, totalErrors: 0, details: [] };

  try {
    const online = await isOnline();
    if (!online) {
      return { ...result, details: [{ source: 'apontamento', error: 'Sem conexÃ£o com a internet' }] };
    }

    const pending = await getPendingApontamentos();
    const unsyncedItems = pending.filter(
      a => !a.synced && a.localizacao_status !== 'pendente_aprovacao' && a.localizacao_status !== 'recusado'
    );

    if (unsyncedItems.length === 0) {
      return result;
    }

    // Transform to server format
    const syncPayload = unsyncedItems.map(item => ({
      offline_id: item.id,
      id_cliente: item.cliente_id,
      id_integrante: item.integrante_id,
      tipo: item.tipo,
      geolocalizacao: item.geolocalizacao,
      biometria_facial: item.biometria_facial,
      timestamp: item.timestamp,
      liveness_verified: item.liveness_verified,
      offline_face_verified: item.offline_face_verified,
      offline_device_biometric_verified: item.offline_device_biometric_verified,
      localizacao_status: item.localizacao_status,
      solicitacao_ajuste_id: item.solicitacao_ajuste_id,
    }));

    const response = await api.post('/sync/apontamentos', {
      apontamentos: syncPayload,
    });

    if (response.data?.results) {
      for (const r of response.data.results) {
        if (r.status === 'success') {
          await markApontamentoSynced(r.offline_id);
          result.totalSynced++;
        } else {
          result.totalErrors++;
        }
        result.details.push({ ...r, source: 'apontamento' });
      }
    }

    // Clean up synced items
    await clearSyncedApontamentos();

    return result;
  } catch (error: any) {
    console.error('Error syncing apontamentos:', error);
    result.totalErrors = 1;
    result.details.push({
      source: 'apontamento',
      error: syncErrorMessage(error),
      unauthorized: isUnauthorized(error),
    });
    return result;
  }
}

export async function syncClientes(): Promise<ManualSyncResult> {
  try {
    const cacheRefreshed = await refreshClientesCache();
    return {
      syncResult: { totalSynced: 0, totalErrors: 0, details: [] },
      cacheRefreshed,
      message: cacheRefreshed ? 'Clientes atualizados.' : 'Clientes nao foram atualizados.',
    };
  } catch (error) {
    return {
      syncResult: { totalSynced: 0, totalErrors: 1, details: [{ source: 'cliente', error: syncErrorMessage(error) }] },
      cacheRefreshed: false,
      message: syncErrorMessage(error, 'Clientes nao foram atualizados.'),
    };
  }
}

export async function syncPendingIntegrantes(): Promise<SyncResult> {
  const result: SyncResult = { totalSynced: 0, totalErrors: 0, details: [] };

  try {
    const online = await isOnline();
    if (!online) {
      return { ...result, details: [{ source: 'integrante', error: 'Sem conexÃ£o com a internet' }] };
    }

    const changes = await getPendingIntegranteChanges();
    if (changes.length === 0) {
      return result;
    }

    const processed = new Set<string>();
    const idMap: Record<string, string> = {};

    for (const change of changes) {
      if (processed.has(change.id)) {
        continue;
      }

      try {
        if (change.action === 'create') {
          const relatedUpdates = changes.filter(
            (candidate) =>
              candidate.action === 'update' &&
              candidate.integrante_id === change.integrante_id &&
              !processed.has(candidate.id)
          );
          const relatedDeletes = changes.filter(
            (candidate) =>
              candidate.action === 'delete' &&
              candidate.integrante_id === change.integrante_id &&
              !processed.has(candidate.id)
          );

          if (relatedDeletes.length > 0) {
            await markIntegranteChangeSynced(change.id);
            processed.add(change.id);
            result.details.push({ id: change.id, source: 'integrante', status: 'ignored', action: change.action });

            for (const update of relatedUpdates) {
              await markIntegranteChangeSynced(update.id);
              processed.add(update.id);
              result.details.push({ id: update.id, source: 'integrante', status: 'ignored', action: update.action });
            }

            for (const deletion of relatedDeletes) {
              await markIntegranteChangeSynced(deletion.id);
              processed.add(deletion.id);
              result.details.push({ id: deletion.id, source: 'integrante', status: 'success', action: deletion.action });
            }

            result.totalSynced++;
            continue;
          }

          const mergedPayload = relatedUpdates.reduce(
            (payload, update) => ({ ...payload, ...update.payload }),
            { ...change.payload }
          );

          const response = await api.post('/integrantes', mergedPayload);
          const serverId = response.data?.id || mergedPayload.id || change.integrante_id;
          idMap[change.integrante_id] = serverId;

          await markIntegranteChangeSynced(change.id);
          processed.add(change.id);
          result.totalSynced++;
          result.details.push({
            id: change.id,
            integrante_id: serverId,
            source: 'integrante',
            status: 'success',
            action: change.action,
            payload: mergedPayload,
          });

          for (const update of relatedUpdates) {
            await markIntegranteChangeSynced(update.id);
            processed.add(update.id);
            result.totalSynced++;
            result.details.push({
              id: update.id,
              integrante_id: serverId,
              source: 'integrante',
              status: 'success',
              action: update.action,
              merged: true,
              payload: update.payload,
            });
          }

          continue;
        } else if (change.action === 'update') {
          const integranteId = idMap[change.integrante_id] || change.integrante_id;
          try {
            await api.put(`/integrantes/${integranteId}`, change.payload, { skipErrorLog: true } as any);
          } catch (error: any) {
            const notFound = error.response?.status === 404;
            if (!notFound) {
              throw error;
            }

            const cached = (await getCachedIntegrantes()).find((integrante) => integrante.id === change.integrante_id);
            if (!cached) {
              await markIntegranteChangeSynced(change.id);
              processed.add(change.id);
              result.details.push({
                id: change.id,
                source: 'integrante',
                status: 'ignored',
                action: change.action,
                message: 'Pendencia local antiga ignorada porque o integrante nao existe mais no dispositivo.',
              });
              continue;
            }

            const recreatePayload = {
              id: cached.id,
              cpf: cached.cpf,
              nome: cached.nome,
              funcao_id: cached.funcao_id,
              biometria_facial: change.payload?.biometria_facial ?? cached.biometria_facial,
              face_encoding: change.payload?.face_encoding ?? cached.face_encoding,
            };

            const response = await api.post('/integrantes', recreatePayload);
            idMap[change.integrante_id] = response.data?.id || recreatePayload.id || change.integrante_id;
          }
        } else if (change.action === 'delete') {
          const integranteId = idMap[change.integrante_id] || change.integrante_id;
          try {
            await api.delete(`/integrantes/${integranteId}`, { skipErrorLog: true } as any);
          } catch (error: any) {
            if (error.response?.status !== 404) {
              throw error;
            }
          }
        }

        await markIntegranteChangeSynced(change.id);
        processed.add(change.id);
        result.totalSynced++;
        result.details.push({
          id: change.id,
          integrante_id: idMap[change.integrante_id] || change.integrante_id,
          source: 'integrante',
          status: 'success',
          action: change.action,
          payload: change.payload,
        });
      } catch (error: any) {
        result.totalErrors++;
        result.details.push({
          id: change.id,
          source: 'integrante',
          status: 'error',
          action: change.action,
          message: isUnauthorized(error)
            ? unauthorizedMessage()
            : getApiErrorMessage(error, 'Erro ao sincronizar integrante'),
          unauthorized: isUnauthorized(error),
        });
      }
    }

    await clearSyncedIntegranteChanges();
    return result;
  } catch (error: any) {
    console.error('Error syncing integrantes:', error);
    result.totalErrors = 1;
    result.details.push({
      source: 'integrante',
      error: syncErrorMessage(error, 'Erro na sincronizacao de integrantes'),
      unauthorized: isUnauthorized(error),
    });
    return result;
  }
}

export async function syncFuncoes(): Promise<ManualSyncResult> {
  try {
    const cacheRefreshed = await refreshFuncoesCache();
    return {
      syncResult: { totalSynced: 0, totalErrors: 0, details: [] },
      cacheRefreshed,
      message: cacheRefreshed ? 'Funcoes atualizadas.' : 'Funcoes nao foram atualizadas.',
    };
  } catch (error) {
    return {
      syncResult: { totalSynced: 0, totalErrors: 1, details: [{ source: 'funcao', error: syncErrorMessage(error) }] },
      cacheRefreshed: false,
      message: syncErrorMessage(error, 'Funcoes nao foram atualizadas.'),
    };
  }
}

export async function syncIntegrantesEApontamentos(): Promise<ManualSyncResult> {
  const integrantesSync = await syncPendingIntegrantes();
  const apontamentosSync = await syncPendingApontamentos();
  const syncResult = {
    totalSynced: integrantesSync.totalSynced + apontamentosSync.totalSynced,
    totalErrors: integrantesSync.totalErrors + apontamentosSync.totalErrors,
    details: [...integrantesSync.details, ...apontamentosSync.details],
  };
  let cacheRefreshed = false;
  let cacheMessage = '';
  let remoteApontamentos = EMPTY_REMOTE_APONTAMENTOS_RESULT;
  try {
    cacheRefreshed = await refreshIntegrantesCache();
    remoteApontamentos = await refreshApontamentosCache();
  } catch (error) {
    cacheMessage = syncErrorMessage(error, 'Integrantes e apontamentos nao foram atualizados.');
    syncResult.totalErrors++;
    syncResult.details.push({ source: 'integrante', error: cacheMessage });
  }
  await reapplySyncedBiometricUpdates(integrantesSync.details);
  syncResult.details.push({
    source: 'apontamento_cache',
    status: 'success',
    total: remoteApontamentos.inserted,
    received: remoteApontamentos.received,
    ignored: remoteApontamentos.ignored,
    totalApi: remoteApontamentos.totalApi,
    userEmail: remoteApontamentos.userEmail,
  });
  return {
    syncResult,
    cacheRefreshed,
    message: cacheMessage || (cacheRefreshed ? 'Integrantes e apontamentos atualizados.' : 'Integrantes e apontamentos nao foram atualizados.'),
  };
}
