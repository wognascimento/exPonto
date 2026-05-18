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
  Modal,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { api, getApiErrorMessage } from '../../src/services/api';
import {
  getApontamentosHistorico,
  getCachedClientes,
  getCachedFuncoes,
  getCachedIntegrantes,
  addPendingLocationAdjustment,
  addPendingBeatAdjustment,
  getPendingBeatAdjustments,
  OfflineApontamento,
  PendingBeatAdjustment,
  updatePendingBeatAdjustmentStatusByRequestId,
  upsertCachedCliente,
} from '../../src/services/offlineStorage';
import { refreshApontamentosCache, refreshClientesCache } from '../../src/services/syncService';

interface GeoLocation {
  latitude: number;
  longitude: number;
}

interface Cliente {
  id: string;
  id_aprovado: string;
  nome: string;
  sigla: string;
  geolocalizacao: GeoLocation;
  raio: number;
  ajuste_localizacao_status?: 'pendente' | 'aprovado' | 'recusado';
  solicitacao_ajuste_id?: string | null;
}

interface IntegranteResumo {
  integrante_id: string;
  integrante_nome: string;
  funcao_nome: string;
  valor: number;
  entrada: string | null;
  saida: string | null;
  tempo_minutos: number;
  localizacao_status: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  batidas_impares: boolean;
  fase?: string | null;
  dia_extra?: boolean;
  funcao_extra?: boolean;
  cronograma_status?: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  manutencao_status?: 'aprovado' | 'pendente_aprovacao' | 'recusado';
}

interface DiaResumo {
  data: string;
  total_pessoas: number;
  total_horas: number;
  total_valor: number;
  valor_aprovado: number;
  valor_nao_aprovado: number;
  possui_ajustes: boolean;
}

interface ClienteApontamentoResumo {
  total: number;
  hoje: number;
  pendentes: number;
  ultimo: string | null;
}

interface ClienteValoresResumo {
  aprovado: number;
  naoAprovado: number;
}

interface PendenciaBatida {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  cliente_sigla: string;
  integrante_id: string;
  integrante_nome: string;
  data: string;
  tipo_sugerido: 'entrada' | 'saida';
  horario_sugerido: string;
  referencia_timestamp: string;
  ajuste_status?: 'pendente' | 'aprovado' | 'recusado' | null;
}

interface AjusteBatidaApiResumo {
  status: 'pendente' | 'aprovado' | 'recusado';
  timestamp: string;
  created_at?: string;
  updated_at?: string;
}

const MAX_JORNADA_MS = 18 * 60 * 60 * 1000;

interface JornadaIntegranteResumo {
  entrada: string | null;
  saida: string | null;
  tempo_minutos: number;
  localizacao_status: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  batidas_impares: boolean;
  fase?: string | null;
  dia_extra: boolean;
  funcao_extra: boolean;
  cronograma_status: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  manutencao_status: 'aprovado' | 'pendente_aprovacao' | 'recusado';
}

const toLocalDate = (value: string | Date) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date();
};

const formatLocalDateKey = (value: string | Date) => {
  const date = toLocalDate(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseLocalDateKey = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return toLocalDate(value);

  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day));
};

const parsePtBrDate = (value: string) => {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;

  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isFinite(date.getTime()) ? date : null;
};

const formatPtBrDate = (date: Date) =>
  date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

const formatTimeMasked = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
};

const normalizeCliente = (cliente: any): Cliente | null => {
  if (!cliente?.id) return null;

  const latitude = Number(cliente.geolocalizacao?.latitude ?? cliente.latitude ?? 0);
  const longitude = Number(cliente.geolocalizacao?.longitude ?? cliente.longitude ?? 0);

  return {
    ...cliente,
    id: String(cliente.id),
    id_aprovado: String(cliente.id_aprovado ?? ''),
    nome: String(cliente.nome ?? 'Cliente sem nome'),
    sigla: String(cliente.sigla ?? ''),
    geolocalizacao: {
      latitude: Number.isFinite(latitude) ? latitude : 0,
      longitude: Number.isFinite(longitude) ? longitude : 0,
    },
    raio: Number.isFinite(Number(cliente.raio)) ? Number(cliente.raio) : 0,
  };
};

const agruparApontamentosPorJornada = (apontamentos: OfflineApontamento[]) => {
  const grupos: Record<string, OfflineApontamento[]> = {};
  let jornadaAtual: { data: string; inicio: number } | null = null;

  [...apontamentos]
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .forEach((apt) => {
      const timestamp = new Date(apt.timestamp).getTime();

      if (!jornadaAtual || timestamp - jornadaAtual.inicio > MAX_JORNADA_MS) {
        jornadaAtual = { data: formatLocalDateKey(apt.timestamp), inicio: timestamp };
      }

      if (!grupos[jornadaAtual.data]) {
        grupos[jornadaAtual.data] = [];
      }
      grupos[jornadaAtual.data].push(apt);
    });

  return grupos;
};

const incluirPendenciasAbertasNoDiaAtual = (grupos: Record<string, OfflineApontamento[]>) => {
  const hoje = formatLocalDateKey(new Date());
  const resultado: Record<string, OfflineApontamento[]> = { ...grupos };

  Object.entries(grupos).forEach(([data, apontamentos]) => {
    if (data >= hoje) return;

    const porIntegrante = apontamentos.reduce<Record<string, OfflineApontamento[]>>((acc, apt) => {
      acc[apt.integrante_id] = acc[apt.integrante_id] || [];
      acc[apt.integrante_id].push(apt);
      return acc;
    }, {});

    Object.values(porIntegrante).forEach((registros) => {
      const jornada = calcularJornadaIntegrante(registros);
      if (!jornada.batidas_impares) return;

      resultado[hoje] = resultado[hoje] || [];
      const idsHoje = new Set(resultado[hoje].map((apt) => apt.id));
      registros.forEach((apt) => {
        if (!idsHoje.has(apt.id)) {
          resultado[hoje].push(apt);
        }
      });
    });
  });

  return resultado;
};

const calcularJornadaIntegrante = (apontamentos: OfflineApontamento[]): JornadaIntegranteResumo => {
  const ordenados = [...apontamentos].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  let entradaAberta: string | null = null;
  let primeiraEntrada: string | null = null;
  let ultimaSaida: string | null = null;
  let totalMinutos = 0;
  let status: JornadaIntegranteResumo['localizacao_status'] = 'aprovado';
  let cronogramaStatus: JornadaIntegranteResumo['cronograma_status'] = 'aprovado';
  let manutencaoStatus: JornadaIntegranteResumo['manutencao_status'] = 'aprovado';
  let saldoAberto = 0;
  let fase: string | null = null;
  let diaExtra = false;
  let funcaoExtra = false;

  ordenados.forEach((apt) => {
    if (apt.tipo === 'entrada') {
      entradaAberta = apt.timestamp;
      if (!primeiraEntrada) primeiraEntrada = apt.timestamp;
      saldoAberto++;
    } else if (apt.tipo === 'saida') {
      ultimaSaida = apt.timestamp;
      if (entradaAberta) {
        const diff = new Date(apt.timestamp).getTime() - new Date(entradaAberta).getTime();
        if (diff > 0) totalMinutos += Math.round(diff / 60000);
        entradaAberta = null;
      }
      saldoAberto--;
    }

    if (apt.localizacao_status === 'recusado') {
      status = 'recusado';
    } else if ((apt.localizacao_status === 'pendente_aprovacao' || !apt.synced) && status !== 'recusado') {
      status = 'pendente_aprovacao';
    }

    if (!fase && apt.cronograma_fase_sigla) fase = apt.cronograma_fase_sigla;
    diaExtra = diaExtra || apt.dia_extra === true;
    funcaoExtra = funcaoExtra || apt.funcao_extra === true;
    if (apt.cronograma_status === 'recusado') {
      cronogramaStatus = 'recusado';
    } else if (apt.cronograma_status === 'pendente_aprovacao' && cronogramaStatus !== 'recusado') {
      cronogramaStatus = 'pendente_aprovacao';
    }
    if (apt.manutencao_status === 'recusado') {
      manutencaoStatus = 'recusado';
    } else if (apt.manutencao_status === 'pendente_aprovacao' && manutencaoStatus !== 'recusado') {
      manutencaoStatus = 'pendente_aprovacao';
    }
  });

  const batidasImpares = ordenados.length % 2 !== 0 || saldoAberto !== 0;
  if (batidasImpares && String(status) !== 'recusado') {
    status = 'pendente_aprovacao';
    totalMinutos = 0;
  }

  return {
    entrada: primeiraEntrada,
    saida: ultimaSaida,
    tempo_minutos: totalMinutos,
    localizacao_status: status,
    batidas_impares: batidasImpares,
    fase,
    dia_extra: diaExtra,
    funcao_extra: funcaoExtra,
    cronograma_status: cronogramaStatus,
    manutencao_status: manutencaoStatus,
  };
};

export default function MeusPontosScreen() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [ajusteModalVisible, setAjusteModalVisible] = useState(false);
  const [clienteDetalhes, setClienteDetalhes] = useState<Cliente | null>(null);
  const [diasResumo, setDiasResumo] = useState<DiaResumo[]>([]);
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [integrantesResumo, setIntegrantesResumo] = useState<IntegranteResumo[]>([]);
  const [loadingDetalhes, setLoadingDetalhes] = useState(false);
  const [enderecosClientes, setEnderecosClientes] = useState<Record<string, string>>({});
  const [apontamentosPorCliente, setApontamentosPorCliente] = useState<Record<string, ClienteApontamentoResumo>>({});
  const [valoresResumoCliente, setValoresResumoCliente] = useState<ClienteValoresResumo>({ aprovado: 0, naoAprovado: 0 });
  const [filtroClientes, setFiltroClientes] = useState('');
  const [pendenciasBatida, setPendenciasBatida] = useState<PendenciaBatida[]>([]);
  const [batidaModalVisible, setBatidaModalVisible] = useState(false);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [pendenciaSelecionada, setPendenciaSelecionada] = useState<PendenciaBatida | null>(null);
  const [ajusteBatidaData, setAjusteBatidaData] = useState('');
  const [ajusteBatidaHora, setAjusteBatidaHora] = useState('');
  const [ajusteBatidaMotivo, setAjusteBatidaMotivo] = useState('');
  const [savingAjusteBatida, setSavingAjusteBatida] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [ajustesBatidaApi, setAjustesBatidaApi] = useState<Record<string, AjusteBatidaApiResumo>>({});
  
  // Ajuste de localizacao
  const [novaLatitude, setNovaLatitude] = useState('');
  const [novaLongitude, setNovaLongitude] = useState('');
  const [motivo, setMotivo] = useState('');
  const [gettingLocation, setGettingLocation] = useState(false);
  const [savingAjuste, setSavingAjuste] = useState(false);

  useEffect(() => {
    fetchClientes();
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSubscription = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates?.height || 0);
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const fetchClientes = async () => {
    try {
      let clientesData = (await getCachedClientes())
        .map(normalizeCliente)
        .filter((cliente): cliente is Cliente => Boolean(cliente));

      if (clientesData.length === 0) {
        const refreshed = await refreshClientesCache().catch(() => false);
        if (refreshed) {
          clientesData = (await getCachedClientes())
            .map(normalizeCliente)
            .filter((cliente): cliente is Cliente => Boolean(cliente));
        }
      }

      if (clientesData.length > 0) {
        await refreshApontamentosCache().catch(() => null);
      }

      setClientes(clientesData);
      await loadApontamentosClientes(clientesData);
      const ajustesApi = await refreshBeatAdjustmentStatuses();
      await buildPendenciasBatida(clientesData, ajustesApi);
      resolveEnderecosClientes(clientesData);
    } catch (error) {
      console.error('Error fetching clientes:', error);
      Alert.alert('Erro', 'Falha ao carregar clientes');
    } finally {
      setLoading(false);
    }
  };

  const refreshBeatAdjustmentStatuses = async (): Promise<Record<string, AjusteBatidaApiResumo>> => {
    try {
      const response = await api.get('/solicitacoes-ajuste-batida/minhas');
      const rows = Array.isArray(response.data) ? response.data : [];
      const nextResumo: Record<string, AjusteBatidaApiResumo> = {};

      for (const row of rows) {
        if (!row?.id || !row?.status) continue;
        await updatePendingBeatAdjustmentStatusByRequestId(String(row.id), row.status);

        const key = `${row.cliente_id}:${row.integrante_id}`;
        const current = nextResumo[key];
        const currentTime = current
          ? new Date(current.updated_at || current.created_at || current.timestamp).getTime()
          : 0;
        const nextTime = new Date(row.updated_at || row.created_at || row.timestamp).getTime();

        if (!current || nextTime >= currentTime) {
          nextResumo[key] = {
            status: row.status,
            timestamp: row.timestamp,
            created_at: row.created_at,
            updated_at: row.updated_at,
          };
        }
      }

      setAjustesBatidaApi(nextResumo);
      return nextResumo;
    } catch (error) {
      console.log('Beat adjustment statuses unavailable, using local cache only');
      return ajustesBatidaApi;
    }
  };

  const loadApontamentosClientes = async (clientesData: Cliente[]) => {
    try {
      const today = new Date().toDateString();
      const resumo: Record<string, ClienteApontamentoResumo> = {};

      for (const cliente of clientesData) {
        const apontamentos = await getApontamentosHistorico(cliente.id);
        const hoje = apontamentos.filter((apt) => new Date(apt.timestamp).toDateString() === today).length;
        const pendentes = apontamentos.filter((apt) => !apt.synced || apt.localizacao_status === 'pendente_aprovacao').length;

        resumo[cliente.id] = {
          total: apontamentos.length,
          hoje,
          pendentes,
          ultimo: apontamentos[0]?.timestamp || null,
        };
      }

      setApontamentosPorCliente(resumo);
    } catch (error) {
      console.error('Error loading cliente apontamentos:', error);
    }
  };

  const buildPendenciasBatida = async (
    clientesData: Cliente[],
    ajustesApiMap: Record<string, AjusteBatidaApiResumo> = ajustesBatidaApi
  ) => {
    try {
      const integrantesCache = await getCachedIntegrantes();
      const ajustesLocais = await getPendingBeatAdjustments();
      const ajustesPorChave = new Map<string, PendingBeatAdjustment>();
      ajustesLocais.forEach((ajuste) => {
        if (!ajuste.pending_key) return;
        const atual = ajustesPorChave.get(ajuste.pending_key);
        if (!atual || new Date(ajuste.updated_at || ajuste.created_at).getTime() >= new Date(atual.updated_at || atual.created_at).getTime()) {
          ajustesPorChave.set(ajuste.pending_key, ajuste);
        }
      });
      const integrantesPorId = integrantesCache.reduce<Record<string, string>>((acc: Record<string, string>, integrante: any) => {
        acc[integrante.id] = integrante.nome;
        return acc;
      }, {});
      const pendencias: PendenciaBatida[] = [];
      const seen = new Set<string>();

      for (const cliente of clientesData) {
        const apontamentos = await getApontamentosHistorico(cliente.id);
        const grupos = incluirPendenciasAbertasNoDiaAtual(agruparApontamentosPorJornada(apontamentos));

        Object.entries(grupos).forEach(([data, registrosDia]) => {
          const porIntegrante = registrosDia.reduce<Record<string, OfflineApontamento[]>>((acc, apt) => {
            acc[apt.integrante_id] = acc[apt.integrante_id] || [];
            acc[apt.integrante_id].push(apt);
            return acc;
          }, {});

          Object.entries(porIntegrante).forEach(([integranteId, registros]) => {
            const jornada = calcularJornadaIntegrante(registros);
            if (!jornada.batidas_impares) return;

            const ordenados = [...registros].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
            const ultimo = ordenados[ordenados.length - 1];
            if (!ultimo) return;

            const key = `${cliente.id}:${integranteId}:${ultimo.id}`;
            if (seen.has(key)) return;
            seen.add(key);

            pendencias.push({
              id: key,
              cliente_id: cliente.id,
              cliente_nome: cliente.nome,
              cliente_sigla: cliente.sigla,
              integrante_id: integranteId,
              integrante_nome: ultimo.integrante_nome || integrantesPorId[integranteId] || 'Integrante',
              data,
              tipo_sugerido: ultimo.tipo === 'entrada' ? 'saida' : 'entrada',
              horario_sugerido: formatTime(ultimo.timestamp),
              referencia_timestamp: ultimo.timestamp,
              ajuste_status:
                ajustesPorChave.get(key)?.status ??
                ajustesApiMap[`${cliente.id}:${integranteId}`]?.status ??
                null,
            });
          });
        });
      }

      setPendenciasBatida(pendencias.sort((a, b) =>
        a.cliente_sigla.localeCompare(b.cliente_sigla, 'pt-BR', { sensitivity: 'base' }) ||
        a.integrante_nome.localeCompare(b.integrante_nome, 'pt-BR', { sensitivity: 'base' })
      ));
    } catch (error) {
      console.error('Error loading beat pendencies:', error);
      setPendenciasBatida([]);
    }
  };

  const resolveEnderecosClientes = async (clientesData: Cliente[]) => {
    const updates: Record<string, string> = {};

    for (const cliente of clientesData) {
      const latitude = cliente.geolocalizacao?.latitude;
      const longitude = cliente.geolocalizacao?.longitude;

      if (!isValidCoordinate(latitude, longitude)) {
        updates[cliente.id] = 'Endereço indisponível: coordenadas não informadas';
        continue;
      }

      try {
        const [address] = await Location.reverseGeocodeAsync({ latitude, longitude });
        updates[cliente.id] = address ? formatAddress(address) : 'Endereço não encontrado';
      } catch {
        updates[cliente.id] = 'Endereço não encontrado';
      }

      setEnderecosClientes((current) => ({ ...current, ...updates }));
    }
  };

  const isValidCoordinate = (latitude?: number, longitude?: number) => {
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
    if (latitude === 0 && longitude === 0) return false;
    return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
  };

  const formatAddress = (address: Location.LocationGeocodedAddress) => {
    const parts: string[] = [];
    if (address.street) parts.push(address.street);
    if (address.streetNumber) parts.push(address.streetNumber);
    if (address.district) parts.push(address.district);
    if (address.city) parts.push(address.city);
    if (address.region) parts.push(address.region);
    return parts.join(', ') || 'Endereço não encontrado';
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchClientes();
    setRefreshing(false);
  }, []);

  const openClienteDetalhes = async (cliente: Cliente) => {
    setClienteDetalhes(cliente);
    setDiaSelecionado(null);
    setIntegrantesResumo([]);
    setModalVisible(true);
    await fetchDiasResumo(cliente.id);
  };

  const openAjusteModal = (cliente: Cliente) => {
    setClienteDetalhes(cliente);
    setNovaLatitude(String(cliente.geolocalizacao?.latitude ?? 0));
    setNovaLongitude(String(cliente.geolocalizacao?.longitude ?? 0));
    setMotivo('');
    setAjusteModalVisible(true);
  };

  const fetchDiasResumo = async (clienteId: string) => {
    setLoadingDetalhes(true);
    try {
      const apontamentos = await getApontamentosHistorico(clienteId);
      const funcoesResponse = await getCachedFuncoes();
      const funcoes: { [key: string]: { valor: number } } = {};
      funcoesResponse.forEach((f: any) => {
        funcoes[f.id] = { valor: f.valor || 0 };
      });

      const integrantesResponse = await getCachedIntegrantes();
      const integrantes: { [key: string]: { funcao_id: string } } = {};
      integrantesResponse.forEach((i: any) => {
        integrantes[i.id] = { funcao_id: i.funcao_id };
      });
      
      const apontamentosPorDia = incluirPendenciasAbertasNoDiaAtual(agruparApontamentosPorJornada(apontamentos));
      
      // Calcular resumo por dia
      const resumos: DiaResumo[] = Object.keys(apontamentosPorDia)
        .sort((a, b) => b.localeCompare(a))
        .map(data => {
          const apontamentos = apontamentosPorDia[data];
          const integrantesUnicos = new Set(apontamentos.map(a => a.integrante_id));
          let totalPessoasComBatidaPar = 0;
          let valorAprovado = 0;
          let valorNaoAprovado = 0;
          
          let totalMinutos = 0;

          integrantesUnicos.forEach((integranteId) => {
            const registros = apontamentos.filter((apt) => apt.integrante_id === integranteId);
            const jornada = calcularJornadaIntegrante(registros);
            totalMinutos += jornada.tempo_minutos;
            if (!jornada.batidas_impares && (jornada.entrada || jornada.saida)) {
              totalPessoasComBatidaPar++;
            }
            const funcaoId = integrantes[integranteId]?.funcao_id;
            const valor = funcaoId ? funcoes[funcaoId]?.valor || 0 : 0;
            const aprovado = !jornada.batidas_impares
              && registros.every((apt) => apt.synced && (apt.localizacao_status || 'aprovado') === 'aprovado');
            const cronogramaAprovado = jornada.cronograma_status === 'aprovado';
            const manutencaoAprovada = jornada.manutencao_status === 'aprovado';
            if (aprovado && cronogramaAprovado && manutencaoAprovada) {
              valorAprovado += valor;
            } else if (jornada.entrada || jornada.saida) {
              valorNaoAprovado += valor;
            }
          });
          
          return {
            data,
            total_pessoas: totalPessoasComBatidaPar,
            total_horas: Math.round(totalMinutos / 60 * 10) / 10,
            total_valor: valorAprovado + valorNaoAprovado,
            valor_aprovado: valorAprovado,
            valor_nao_aprovado: valorNaoAprovado,
            possui_ajustes: Array.from(integrantesUnicos).some((integranteId) => {
              const registros = apontamentos.filter((apt) => apt.integrante_id === integranteId);
              return calcularJornadaIntegrante(registros).batidas_impares;
            }),
          };
        });
      
      setDiasResumo(resumos);
      setValoresResumoCliente({
        aprovado: resumos.reduce((acc, dia) => acc + dia.valor_aprovado, 0),
        naoAprovado: resumos.reduce((acc, dia) => acc + dia.valor_nao_aprovado, 0),
      });
    } catch (error) {
      const err = error as any;
      console.error('Error fetching dias resumo:', err.response?.data || err.message || err);
    } finally {
      setLoadingDetalhes(false);
    }
  };

  const fetchIntegrantesDia = async (data: string) => {
    if (!clienteDetalhes) return;
    
    setDiaSelecionado(data);
    setLoadingDetalhes(true);
    
    try {
      const todosApontamentos = await getApontamentosHistorico(clienteDetalhes.id);
      const apontamentos =
        incluirPendenciasAbertasNoDiaAtual(agruparApontamentosPorJornada(todosApontamentos))[data] || [];
      
      // Buscar funcoes para obter valores
      const funcoesResponse = await getCachedFuncoes();
      const funcoes: { [key: string]: { funcao: string; valor: number } } = {};
      funcoesResponse.forEach((f: any) => {
        funcoes[f.id] = { funcao: f.funcao, valor: f.valor || 0 };
      });
      
      // Buscar integrantes para obter funcao
      const integrantesResponse = await getCachedIntegrantes();
      const integrantes: { [key: string]: { nome: string; funcao_id: string; funcao_nome: string } } = {};
      integrantesResponse.forEach((i: any) => {
        integrantes[i.id] = { nome: i.nome, funcao_id: i.funcao_id, funcao_nome: i.funcao_nome };
      });
      
      // Agrupar por integrante
      const integrantesMap: { [key: string]: IntegranteResumo } = {};
      
      apontamentos.forEach((apt) => {
        if (!integrantesMap[apt.integrante_id]) {
          const integranteInfo = integrantes[apt.integrante_id];
          const funcaoInfo = integranteInfo ? funcoes[integranteInfo.funcao_id] : null;
          
          integrantesMap[apt.integrante_id] = {
            integrante_id: apt.integrante_id,
            integrante_nome: apt.integrante_nome || integranteInfo?.nome || 'Desconhecido',
            funcao_nome: integranteInfo?.funcao_nome || 'Sem função',
            valor: funcaoInfo?.valor || 0,
            entrada: null,
            saida: null,
            tempo_minutos: 0,
            localizacao_status: 'aprovado',
            batidas_impares: false,
            fase: null,
            dia_extra: false,
            funcao_extra: false,
            cronograma_status: 'aprovado',
            manutencao_status: 'aprovado',
          };
        }
        
        if (apt.tipo === 'entrada') {
          integrantesMap[apt.integrante_id].entrada = apt.timestamp;
        } else if (apt.tipo === 'saida') {
          integrantesMap[apt.integrante_id].saida = apt.timestamp;
        }

        if (apt.localizacao_status === 'recusado') {
          integrantesMap[apt.integrante_id].localizacao_status = 'recusado';
        } else if (
          apt.localizacao_status === 'pendente_aprovacao' ||
          (!apt.synced && integrantesMap[apt.integrante_id].localizacao_status !== 'recusado')
        ) {
          integrantesMap[apt.integrante_id].localizacao_status = 'pendente_aprovacao';
        }
      });
      
      // Calcular tempo para cada integrante
      Object.values(integrantesMap).forEach(int => {
        if (int.entrada && int.saida) {
          const diff = new Date(int.saida).getTime() - new Date(int.entrada).getTime();
          int.tempo_minutos = Math.round(diff / 60000);
        }
      });
      
      Object.keys(integrantesMap).forEach((integranteId) => {
        const jornada = calcularJornadaIntegrante(apontamentos.filter((apt) => apt.integrante_id === integranteId));
        integrantesMap[integranteId].entrada = jornada.entrada;
        integrantesMap[integranteId].saida = jornada.saida;
        integrantesMap[integranteId].tempo_minutos = jornada.tempo_minutos;
        integrantesMap[integranteId].localizacao_status = jornada.localizacao_status;
        integrantesMap[integranteId].batidas_impares = jornada.batidas_impares;
        integrantesMap[integranteId].fase = jornada.fase;
        integrantesMap[integranteId].dia_extra = jornada.dia_extra;
        integrantesMap[integranteId].funcao_extra = jornada.funcao_extra;
        integrantesMap[integranteId].cronograma_status = jornada.cronograma_status;
        integrantesMap[integranteId].manutencao_status = jornada.manutencao_status;
        if (jornada.batidas_impares) {
          integrantesMap[integranteId].funcao_nome = `${integrantesMap[integranteId].funcao_nome} - batida pendente`;
        }
      });

      setIntegrantesResumo(Object.values(integrantesMap));
    } catch (error) {
      console.error('Error fetching integrantes dia:', error);
    } finally {
      setLoadingDetalhes(false);
    }
  };

  const getCurrentLocation = async () => {
    setGettingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Erro', 'Permissão de localização negada');
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      setNovaLatitude(location.coords.latitude.toString());
      setNovaLongitude(location.coords.longitude.toString());
    } catch (error) {
      Alert.alert('Erro', 'Falha ao obter localização');
    } finally {
      setGettingLocation(false);
    }
  };

  const handleSolicitarAjuste = async () => {
    if (!clienteDetalhes || !novaLatitude || !novaLongitude) {
      Alert.alert('Erro', 'Por favor, preencha a nova localização');
      return;
    }

    if (!motivo.trim()) {
      Alert.alert('Erro', 'Informe o motivo do ajuste de localizacao.');
      return;
    }

    setSavingAjuste(true);
    try {
      const novaGeolocalizacao = {
        latitude: parseFloat(novaLatitude),
        longitude: parseFloat(novaLongitude),
      };
      const response = await api.post('/solicitacoes-ajuste', {
        cliente_id: clienteDetalhes.id,
        nova_geolocalizacao: novaGeolocalizacao,
        motivo: motivo.trim(),
      });
      const solicitacaoId = response.data?.id;
      await addPendingLocationAdjustment({
        id: solicitacaoId || `ajuste_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        cliente_id: clienteDetalhes.id,
        status: 'pendente',
        geolocalizacao_atual: clienteDetalhes.geolocalizacao,
        nova_geolocalizacao: novaGeolocalizacao,
        synced: true,
        created_at: new Date().toISOString(),
      });
      await upsertCachedCliente({
        ...clienteDetalhes,
        geolocalizacao: novaGeolocalizacao,
        updated_at: new Date().toISOString(),
      });
      Alert.alert(
        'Solicitação Enviada',
        'Sua solicitação de ajuste de localização foi enviada e está aguardando aprovação. O cliente já pode ser usado para apontamento, mas ficará pendente de aprovação.'
      );
      setAjusteModalVisible(false);
      fetchClientes();
    } catch (error: any) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao enviar solicitacao'));
    } finally {
      setSavingAjuste(false);
    }
  };

  const openAjusteBatidaModal = (pendencia: PendenciaBatida) => {
    setPendenciaSelecionada(pendencia);
    setAjusteBatidaData(formatDateInputPtBr(pendencia.data));
    setAjusteBatidaHora(pendencia.horario_sugerido);
    setAjusteBatidaMotivo('');
    const dataBase = parseLocalDateKey(pendencia.data);
    if (Number.isFinite(dataBase.getTime())) {
      setCalendarMonth(new Date(dataBase.getFullYear(), dataBase.getMonth(), 1));
    }
    setBatidaModalVisible(true);
  };

  const normalizeAdjustmentTimestamp = (baseDate: Date, timeValue: string, referenceTimestamp: string) => {
    const horaMatch = timeValue.match(/^(\d{2}):(\d{2})$/);
    if (!horaMatch) return { error: 'Informe o horario como HH:mm.' };

    const [, hourText, minuteText] = horaMatch;
    const hour = Number(hourText);
    const minute = Number(minuteText);
    if (hour > 23 || minute > 59) {
      return { error: 'Horario invalido.' };
    }

    const selected = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      hour,
      minute,
      0,
      0
    );
    const reference = new Date(referenceTimestamp);
    if (!Number.isFinite(reference.getTime())) {
      return { error: 'Nao foi possivel validar a jornada.' };
    }

    let normalized = selected;
    if (normalized.getTime() < reference.getTime()) {
      normalized = new Date(normalized);
      normalized.setDate(normalized.getDate() + 1);
    }

    if (normalized.getTime() < reference.getTime()) {
      return { error: 'O horario do ajuste nao pode ser menor que a ultima entrada/batida registrada.' };
    }

    if (normalized.getTime() - reference.getTime() > MAX_JORNADA_MS) {
      return { error: 'O horario informado ultrapassa a janela maxima da jornada.' };
    }

    return { timestamp: normalized };
  };

  const buildCalendarDays = (monthDate: Date) => {
    const firstDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const firstWeekday = (firstDay.getDay() + 6) % 7;
    const start = new Date(firstDay);
    start.setDate(firstDay.getDate() - firstWeekday);

    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      return day;
    });
  };

  const handleSolicitarAjusteBatida = async () => {
    if (!pendenciaSelecionada) return;

    if (!ajusteBatidaMotivo.trim()) {
      Alert.alert('Erro', 'Informe o motivo do ajuste.');
      return;
    }

    const selectedDate = parsePtBrDate(ajusteBatidaData);
    if (!selectedDate) {
      Alert.alert('Erro', 'Selecione a data do ajuste no calendario.');
      return;
    }

    const normalized = normalizeAdjustmentTimestamp(
      selectedDate,
      ajusteBatidaHora,
      pendenciaSelecionada.referencia_timestamp
    );
    if (!normalized.timestamp) {
      Alert.alert('Erro', normalized.error || 'Data ou horario invalido.');
      return;
    }

    setSavingAjusteBatida(true);
    try {
      const response = await api.post('/solicitacoes-ajuste-batida', {
        cliente_id: pendenciaSelecionada.cliente_id,
        integrante_id: pendenciaSelecionada.integrante_id,
        tipo: pendenciaSelecionada.tipo_sugerido,
        timestamp: normalized.timestamp.toISOString(),
        motivo: ajusteBatidaMotivo.trim(),
      });

      await addPendingBeatAdjustment({
        id: response.data?.id || `ajuste_batida_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        pending_key: pendenciaSelecionada.id,
        request_id: response.data?.id || null,
        cliente_id: pendenciaSelecionada.cliente_id,
        integrante_id: pendenciaSelecionada.integrante_id,
        data: pendenciaSelecionada.data,
        status: 'pendente',
        synced: false,
        created_at: new Date().toISOString(),
      });

      setPendenciasBatida((current) =>
        current.map((item) =>
          item.id === pendenciaSelecionada.id
            ? { ...item, ajuste_status: 'pendente' }
            : item
        )
      );

      Alert.alert(
        'Solicitacao enviada',
        'O ajuste de batida foi enviado para aprovacao do administrador.'
      );
      setBatidaModalVisible(false);
    } catch (error: any) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao enviar ajuste de batida'));
    } finally {
      setSavingAjusteBatida(false);
    }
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

  const formatTime = (dateString: string | null) => {
    if (!dateString) return '--:--';
    const date = new Date(dateString);
    if (!Number.isFinite(date.getTime())) return '--:--';
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  const formatMinutos = (minutos: number) => {
    const horas = Math.floor(minutos / 60);
    const mins = minutos % 60;
    return `${horas}h ${mins}min`;
  };

  const formatDate = (dateString: string) => {
    const date = parseLocalDateKey(dateString);
    if (!Number.isFinite(date.getTime())) return '--/--';
    return date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
  };

  const formatDateInputPtBr = (dateString: string) => {
    const date = parseLocalDateKey(dateString);
    if (!Number.isFinite(date.getTime())) return '';
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const formatDateTime = (dateString: string) => {
    const date = new Date(dateString);
    if (!Number.isFinite(date.getTime())) return '--/-- --:--';
    return `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const getTotalPessoasDia = () => {
    return integrantesResumo.filter((int) => !int.batidas_impares && (!!int.entrada || !!int.saida)).length;
  };

  const getValorAprovadoDia = () => {
    if (!diaSelecionado) return 0;
    return diasResumo.find((dia) => dia.data === diaSelecionado)?.valor_aprovado || 0;
  };

  const getPendenciaBatida = (clienteId: string, integranteId: string, data: string) => {
    return pendenciasBatida.find(
      (pendencia) =>
        pendencia.cliente_id === clienteId &&
        pendencia.integrante_id === integranteId &&
        pendencia.data === data
    );
  };

  const clientesFiltrados = clientes
    .filter((cliente) => (apontamentosPorCliente[cliente.id]?.total || 0) > 0)
    .filter((cliente) => {
      const termo = filtroClientes.trim().toLowerCase();
      if (!termo) return true;

      return [cliente.nome, cliente.sigla, cliente.id_aprovado]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(termo));
    })
    .sort((a, b) => {
      const aTemApontamento = (apontamentosPorCliente[a.id]?.total || 0) > 0 ? 1 : 0;
      const bTemApontamento = (apontamentosPorCliente[b.id]?.total || 0) > 0 ? 1 : 0;
      if (aTemApontamento !== bTemApontamento) {
        return bTemApontamento - aTemApontamento;
      }

      return String(a.sigla || a.nome).localeCompare(String(b.sigla || b.nome), 'pt-BR', {
        sensitivity: 'base',
      });
    });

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
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Envio por email</Text>
          <View style={styles.emailCard}>
            <Text style={styles.emailText}>
              Envie para seu email o resumo dos apontamentos sincronizados com cliente, data, integrante, funcao,
              entrada, saida, total de horas, valor e status da localizacao.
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
        <View style={styles.searchContainer}>
          <Ionicons name="search-outline" size={18} color="#666" />
          <TextInput
            style={styles.searchInput}
            value={filtroClientes}
            onChangeText={setFiltroClientes}
            placeholder="Filtrar por cliente, sigla ou codigo"
            placeholderTextColor="#999"
          />
          {filtroClientes.length > 0 && (
            <TouchableOpacity onPress={() => setFiltroClientes('')}>
              <Ionicons name="close-circle" size={20} color="#999" />
            </TouchableOpacity>
          )}
        </View>
        {clientes.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="business-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>Nenhum cliente autorizado</Text>
            <Text style={styles.emptySubtext}>Clientes sao liberados pela API</Text>
          </View>
        ) : clientesFiltrados.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="document-text-outline" size={48} color="#ccc" />
            <Text style={styles.emptyText}>Nenhum cliente com apontamento</Text>
          </View>
        ) : (
          clientesFiltrados.map((cliente) => (
            <View key={cliente.id} style={styles.card}>
              <TouchableOpacity
                style={styles.cardMain}
                onPress={() => openClienteDetalhes(cliente)}
              >
                <View style={styles.cardInfo}>
                  <Text style={styles.cardName}>{cliente.nome}</Text>
                  <Text style={styles.cardSigla}>{cliente.sigla}</Text>
                  <Text style={styles.apontamentoResumoText}>
                    Ultimo apontamento: {apontamentosPorCliente[cliente.id]?.ultimo
                      ? formatDateTime(apontamentosPorCliente[cliente.id].ultimo!)
                      : '--/-- --:--'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={24} color="#007AFF" />
              </TouchableOpacity>
            </View>
          ))
        )}
        <View style={styles.bottomPadding} />
      </ScrollView>

      {/* Modal de Detalhes do Cliente */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => {
              if (diaSelecionado) {
                setDiaSelecionado(null);
                setIntegrantesResumo([]);
              } else {
                setModalVisible(false);
              }
            }}>
              <Ionicons name="arrow-back" size={24} color="#333" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>
              {diaSelecionado ? formatDate(diaSelecionado) : clienteDetalhes?.nome}
            </Text>
            <View style={{ width: 24 }} />
          </View>

          {loadingDetalhes ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#007AFF" />
            </View>
          ) : diaSelecionado ? (
            // Lista de integrantes do dia
            <ScrollView style={styles.modalContent}>
              {integrantesResumo.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyText}>Nenhum registro neste dia</Text>
                </View>
              ) : (
                <>
                  {integrantesResumo.map((int) => (
                    <View key={int.integrante_id} style={styles.integranteCard}>
                      {(() => {
                        const pendencia = clienteDetalhes && diaSelecionado
                          ? getPendenciaBatida(clienteDetalhes.id, int.integrante_id, diaSelecionado)
                          : undefined;

                        return (
                          <>
                      <View style={styles.integranteHeader}>
                        <Text style={styles.integranteNome}>{int.integrante_nome}</Text>
                        <Text style={styles.integranteFuncao}>{int.funcao_nome}</Text>
                        <View
                          style={[
                            styles.statusBadge,
                            int.localizacao_status === 'aprovado'
                              ? styles.statusApontamentoHoje
                              : int.localizacao_status === 'recusado'
                                ? styles.statusRecusado
                                : styles.statusPendente,
                          ]}
                        >
                          <Text style={styles.statusBadgeText}>
                            {int.localizacao_status === 'aprovado'
                              ? 'Localizacao aprovada'
                              : int.localizacao_status === 'recusado'
                                ? 'Localizacao recusada'
                                : 'Localizacao pendente'}
                          </Text>
                        </View>
                        <View style={styles.cronogramaBadges}>
                          <View style={styles.infoBadge}>
                            <Text style={styles.infoBadgeText}>Fase: {int.fase || '-'}</Text>
                          </View>
                          {int.dia_extra && (
                            <View style={[styles.infoBadge, styles.infoBadgeWarning]}>
                              <Text style={styles.infoBadgeText}>Dia extra</Text>
                            </View>
                          )}
                          {int.funcao_extra && (
                            <View style={[styles.infoBadge, styles.infoBadgeWarning]}>
                              <Text style={styles.infoBadgeText}>Funcao extra</Text>
                            </View>
                          )}
                          {int.cronograma_status && int.cronograma_status !== 'aprovado' && (
                            <View
                              style={[
                                styles.infoBadge,
                                int.cronograma_status === 'recusado' ? styles.infoBadgeDanger : styles.infoBadgeWarning,
                              ]}
                            >
                              <Text style={styles.infoBadgeText}>
                                {int.cronograma_status === 'recusado' ? 'Cronograma recusado' : 'Cronograma pendente'}
                              </Text>
                            </View>
                          )}
                          {int.manutencao_status && int.manutencao_status !== 'aprovado' && (
                            <View
                              style={[
                                styles.infoBadge,
                                int.manutencao_status === 'recusado' ? styles.infoBadgeDanger : styles.infoBadgeWarning,
                              ]}
                            >
                              <Text style={styles.infoBadgeText}>
                                {int.manutencao_status === 'recusado' ? 'Manutencao recusada' : 'Manutencao pendente'}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                      <View style={styles.integranteHorarios}>
                        <View style={styles.horarioItem}>
                          <Ionicons name="log-in" size={16} color="#4CAF50" />
                          <Text style={styles.horarioText}>{formatTime(int.entrada)}</Text>
                        </View>
                        <View style={styles.horarioItem}>
                          <Ionicons name="log-out" size={16} color="#FF9800" />
                          <Text style={styles.horarioText}>{formatTime(int.saida)}</Text>
                        </View>
                        <View style={styles.horarioItem}>
                          <Ionicons name="time" size={16} color="#007AFF" />
                          <Text style={styles.horarioText}>{formatMinutos(int.tempo_minutos)}</Text>
                        </View>
                      </View>
                      {int.batidas_impares && pendencia?.ajuste_status === 'pendente' ? (
                        <View style={styles.integranteAjusteInfo}>
                          <Ionicons name="time-outline" size={16} color="#E65100" />
                          <Text style={styles.integranteAjusteInfoText}>Ajuste aguardando aprovação</Text>
                        </View>
                      ) : int.batidas_impares && pendencia?.ajuste_status === 'aprovado' ? (
                        <View style={[styles.integranteAjusteInfo, styles.integranteAjusteInfoAprovado]}>
                          <Ionicons name="checkmark-circle-outline" size={16} color="#2E7D32" />
                          <Text style={[styles.integranteAjusteInfoText, styles.integranteAjusteInfoTextAprovado]}>Ajuste aprovado</Text>
                        </View>
                      ) : int.batidas_impares && pendencia?.ajuste_status === 'recusado' ? (
                        <View style={[styles.integranteAjusteInfo, styles.integranteAjusteInfoRecusado]}>
                          <Ionicons name="close-circle-outline" size={16} color="#C62828" />
                          <Text style={[styles.integranteAjusteInfoText, styles.integranteAjusteInfoTextRecusado]}>Ajuste recusado</Text>
                        </View>
                      ) : int.batidas_impares && pendencia ? (
                        <TouchableOpacity
                          style={styles.integranteAjusteButton}
                          onPress={() => openAjusteBatidaModal(pendencia)}
                        >
                          <Ionicons name="create-outline" size={16} color="#fff" />
                          <Text style={styles.integranteAjusteButtonText}>Ajustar batida</Text>
                        </TouchableOpacity>
                      ) : null}
                          </>
                        );
                      })()}
                    </View>
                  ))}
                  
                  {/* Totais */}
                  <View style={styles.totaisCard}>
                    <Text style={styles.totaisTitle}>Resumo do Dia</Text>
                    <View style={styles.totaisRow}>
                      <Text style={styles.totaisLabel}>Total de pessoas:</Text>
                      <Text style={styles.totaisValue}>{getTotalPessoasDia()}</Text>
                    </View>
                    <View style={styles.totaisRow}>
                      <Text style={styles.totaisLabel}>Total aprovado:</Text>
                      <Text style={styles.totaisValue}>R$ {getValorAprovadoDia().toFixed(2)}</Text>
                    </View>
                  </View>
                </>
              )}
            </ScrollView>
          ) : (
            // Lista de dias
            <ScrollView style={styles.modalContent}>
              {diasResumo.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="calendar-outline" size={48} color="#ccc" />
                  <Text style={styles.emptyText}>Nenhum registro encontrado</Text>
                </View>
              ) : (
                <>
                  <View style={styles.valoresResumoCard}>
                    <Text style={styles.valoresResumoTitle}>Resumo de valores</Text>
                    <View style={styles.valoresResumoRow}>
                      <Text style={styles.valoresResumoLabel}>Aprovado</Text>
                      <Text style={styles.valoresResumoAprovado}>R$ {valoresResumoCliente.aprovado.toFixed(2)}</Text>
                    </View>
                    <View style={styles.valoresResumoRow}>
                      <Text style={styles.valoresResumoLabel}>Não aprovado</Text>
                      <Text style={styles.valoresResumoNaoAprovado}>R$ {valoresResumoCliente.naoAprovado.toFixed(2)}</Text>
                    </View>
                  </View>
                  {diasResumo.map((dia) => (
                    <TouchableOpacity
                      key={dia.data}
                      style={styles.diaCard}
                      onPress={() => fetchIntegrantesDia(dia.data)}
                    >
                      <View style={styles.diaInfo}>
                        <Text style={styles.diaData}>{formatDate(dia.data)}</Text>
                        <Text style={styles.diaResumo}>
                          {dia.total_pessoas} pessoas - {dia.total_horas}h
                        </Text>
                        {dia.possui_ajustes && (
                          <Text style={styles.diaAjusteInfo}>Com ajustes</Text>
                        )}
                        <Text style={styles.diaValoresResumo}>
                          Aprovado: R$ {dia.valor_aprovado.toFixed(2)} | Não aprovado: R$ {dia.valor_nao_aprovado.toFixed(2)}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color="#007AFF" />
                    </TouchableOpacity>
                  ))}
                </>
              )}
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* Modal Ajuste de Localização */}
      <Modal
        visible={ajusteModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setAjusteModalVisible(false)}
      >
        <View style={styles.ajusteOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.ajusteKeyboard}
          >
            <ScrollView
              style={styles.ajusteScroll}
              contentContainerStyle={[
                styles.ajusteScrollContent,
                { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 12 : 0 },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <View style={[styles.ajusteContent, keyboardHeight > 0 && { marginBottom: keyboardHeight }]}> 
                <View style={styles.ajusteHeader}>
                  <Text style={styles.ajusteTitle}>Ajustar Localizacao</Text>
                  <TouchableOpacity onPress={() => setAjusteModalVisible(false)}>
                    <Ionicons name="close" size={24} color="#333" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.ajusteClienteNome}>{clienteDetalhes?.nome}</Text>

                <View style={styles.ajusteInfo}>
                  <Ionicons name="information-circle" size={20} color="#FF9800" />
                  <Text style={styles.ajusteInfoText}>
                    A solicitacao sera enviada para aprovacao da equipe.
                  </Text>
                </View>

                <View style={styles.formGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>Nova Localizacao</Text>
                    <TouchableOpacity
                      style={styles.locationButton}
                      onPress={getCurrentLocation}
                      disabled={gettingLocation}
                    >
                      {gettingLocation ? (
                        <ActivityIndicator size="small" color="#007AFF" />
                      ) : (
                        <>
                          <Ionicons name="navigate" size={16} color="#007AFF" />
                          <Text style={styles.locationButtonText}>Usar atual</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                  <View style={styles.coordsRow}>
                    <TextInput
                      style={[styles.input, styles.coordInput]}
                      value={novaLatitude}
                      onChangeText={setNovaLatitude}
                      placeholder="Latitude"
                      keyboardType="numeric"
                    />
                    <TextInput
                      style={[styles.input, styles.coordInput]}
                      value={novaLongitude}
                      onChangeText={setNovaLongitude}
                      placeholder="Longitude"
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Motivo</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={motivo}
                    onChangeText={setMotivo}
                    placeholder="Descreva o motivo do ajuste..."
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.saveButton, savingAjuste && styles.saveButtonDisabled]}
                  onPress={handleSolicitarAjuste}
                  disabled={savingAjuste}
                >
                  {savingAjuste ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Solicitar Ajuste</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Modal Ajuste de Batida */}
      <Modal
        visible={batidaModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setBatidaModalVisible(false)}
      >
        <View style={styles.ajusteOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.ajusteKeyboard}
          >
            <ScrollView
              style={styles.ajusteScroll}
              contentContainerStyle={[
                styles.ajusteScrollContent,
                { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 12 : 0 },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <View style={[styles.ajusteContent, keyboardHeight > 0 && { marginBottom: keyboardHeight }]}> 
                <View style={styles.ajusteHeader}>
                  <Text style={styles.ajusteTitle}>Ajustar Batida</Text>
                  <TouchableOpacity onPress={() => setBatidaModalVisible(false)}>
                    <Ionicons name="close" size={24} color="#333" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.ajusteClienteNome}>
                  {pendenciaSelecionada?.cliente_sigla || pendenciaSelecionada?.cliente_nome}
                </Text>
                <Text style={styles.pendenciaIntegrante}>{pendenciaSelecionada?.integrante_nome}</Text>

                <View style={styles.ajusteInfo}>
                  <Ionicons name="information-circle" size={20} color="#FF9800" />
                  <Text style={styles.ajusteInfoText}>
                    Informe a data, o horario correto e o motivo para enviar a solicitacao ao administrador.
                  </Text>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Tipo de batida</Text>
                  <Text style={styles.readOnlyValue}>
                    {pendenciaSelecionada?.tipo_sugerido === 'entrada' ? 'Entrada' : 'Saida'}
                  </Text>
                </View>

                <View style={styles.coordsRow}>
                  <View style={[styles.formGroup, styles.coordInput]}>
                    <Text style={styles.label}>Data</Text>
                    <TouchableOpacity
                      style={styles.dateButton}
                      onPress={() => setCalendarVisible(true)}
                    >
                      <Text style={ajusteBatidaData ? styles.dateButtonText : styles.dateButtonPlaceholder}>
                        {ajusteBatidaData || 'Selecionar data'}
                      </Text>
                      <Ionicons name="calendar-outline" size={18} color="#666" />
                    </TouchableOpacity>
                  </View>
                  <View style={[styles.formGroup, styles.coordInput]}>
                    <Text style={styles.label}>Hora</Text>
                    <TextInput
                      style={styles.input}
                      value={ajusteBatidaHora}
                      onChangeText={(value) => setAjusteBatidaHora(formatTimeMasked(value))}
                      placeholder="HH:mm"
                      keyboardType="number-pad"
                      maxLength={5}
                    />
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>Motivo</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={ajusteBatidaMotivo}
                    onChangeText={setAjusteBatidaMotivo}
                    placeholder="Ex.: integrante saiu sem registrar a batida"
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.saveButton, savingAjusteBatida && styles.saveButtonDisabled]}
                  onPress={handleSolicitarAjusteBatida}
                  disabled={savingAjusteBatida}
                >
                  {savingAjusteBatida ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Enviar para Admin</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={calendarVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View style={styles.calendarOverlay}>
          <View style={styles.calendarCard}>
            <View style={styles.calendarHeader}>
              <TouchableOpacity
                style={styles.calendarArrowButton}
                onPress={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}
              >
                <Ionicons name="chevron-back" size={20} color="#333" />
              </TouchableOpacity>
              <Text style={styles.calendarTitle}>
                {calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
              </Text>
              <TouchableOpacity
                style={styles.calendarArrowButton}
                onPress={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}
              >
                <Ionicons name="chevron-forward" size={20} color="#333" />
              </TouchableOpacity>
            </View>

            <View style={styles.calendarWeekHeader}>
              {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom'].map((label) => (
                <Text key={label} style={styles.calendarWeekLabel}>{label}</Text>
              ))}
            </View>

            <View style={styles.calendarGrid}>
              {buildCalendarDays(calendarMonth).map((day) => {
                const selectedDate = parsePtBrDate(ajusteBatidaData);
                const dayKey = formatLocalDateKey(day);
                const isSelected = selectedDate ? formatLocalDateKey(selectedDate) === dayKey : false;
                const isCurrentMonth = day.getMonth() === calendarMonth.getMonth();

                return (
                  <TouchableOpacity
                    key={day.toISOString()}
                    style={[
                      styles.calendarDayButton,
                      isSelected && styles.calendarDayButtonSelected,
                    ]}
                    onPress={() => {
                      setAjusteBatidaData(formatPtBrDate(day));
                      setCalendarVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.calendarDayText,
                        !isCurrentMonth && styles.calendarDayTextMuted,
                        isSelected && styles.calendarDayTextSelected,
                      ]}
                    >
                      {day.getDate()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.calendarCloseButton}
              onPress={() => setCalendarVisible(false)}
            >
              <Text style={styles.calendarCloseButtonText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  section: {
    marginHorizontal: 16,
    marginTop: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 100,
  },
  emptyText: {
    fontSize: 18,
    color: '#666',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
    marginTop: 8,
  },
  searchContainer: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E0E0E0',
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
  searchInput: {
    flex: 1,
    color: '#333',
    fontSize: 14,
  },
  pendenciasCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 8,
    padding: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#F57C00',
  },
  pendenciasHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  pendenciasTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
  },
  pendenciasSubtitle: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  pendenciaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 10,
    marginTop: 10,
    gap: 10,
  },
  pendenciaInfo: {
    flex: 1,
  },
  pendenciaCliente: {
    fontSize: 14,
    fontWeight: '700',
    color: '#333',
  },
  pendenciaIntegrante: {
    fontSize: 13,
    color: '#555',
    marginTop: 2,
  },
  pendenciaDetalhe: {
    fontSize: 12,
    color: '#F57C00',
    marginTop: 2,
    fontWeight: '600',
  },
  pendenciaButton: {
    backgroundColor: '#F57C00',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pendenciaButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  cardComApontamento: {
    borderLeftWidth: 4,
    borderLeftColor: '#2E7D32',
  },
  cardMain: {
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  cardName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  cardSigla: {
    fontSize: 14,
    color: '#007AFF',
    fontWeight: '600',
    marginTop: 4,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 6,
  },
  statusPendente: {
    backgroundColor: '#FFC107',
  },
  statusRecusado: {
    backgroundColor: '#F44336',
  },
  statusApontamento: {
    backgroundColor: '#1976D2',
  },
  statusApontamentoHoje: {
    backgroundColor: '#2E7D32',
  },
  statusBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  cronogramaBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  infoBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#1976D2',
  },
  infoBadgeWarning: {
    backgroundColor: '#F9A825',
  },
  infoBadgeDanger: {
    backgroundColor: '#C62828',
  },
  infoBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  apontamentoResumo: {
    marginTop: 8,
    marginBottom: 4,
  },
  apontamentoResumoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  apontamentoResumoText: {
    color: '#2E7D32',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  locationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  locationText: {
    fontSize: 12,
    color: '#666',
    marginLeft: 4,
  },
  addressInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 4,
  },
  addressText: {
    flex: 1,
    fontSize: 12,
    color: '#666',
    marginLeft: 4,
  },
  raioInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  raioText: {
    fontSize: 12,
    color: '#007AFF',
    marginLeft: 4,
  },
  ajusteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  ajusteButtonText: {
    color: '#FF9800',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
  },
  bottomPadding: {
    height: 20,
  },
  // Modal
  modalContainer: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  modalContent: {
    flex: 1,
    padding: 16,
  },
  // Dias
  diaCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  diaInfo: {
    flex: 1,
  },
  diaData: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  diaResumo: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  diaAjusteInfo: {
    fontSize: 12,
    color: '#F57C00',
    fontWeight: '700',
    marginTop: 4,
  },
  diaValoresResumo: {
    fontSize: 12,
    color: '#444',
    marginTop: 4,
    fontWeight: '600',
  },
  valoresResumoCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#2E7D32',
  },
  valoresResumoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
    marginBottom: 10,
  },
  valoresResumoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  valoresResumoLabel: {
    fontSize: 14,
    color: '#555',
  },
  valoresResumoAprovado: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '700',
  },
  valoresResumoNaoAprovado: {
    fontSize: 14,
    color: '#F57C00',
    fontWeight: '700',
  },
  // Integrantes
  integranteCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  integranteHeader: {
    marginBottom: 12,
  },
  integranteNome: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  integranteFuncao: {
    fontSize: 14,
    color: '#007AFF',
    marginTop: 2,
  },
  integranteHorarios: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  horarioItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  horarioText: {
    fontSize: 14,
    color: '#333',
    marginLeft: 6,
  },
  integranteAjusteButton: {
    marginTop: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#F57C00',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  integranteAjusteButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  integranteAjusteInfo: {
    marginTop: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#FFF3E0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  integranteAjusteInfoText: {
    color: '#E65100',
    fontSize: 14,
    fontWeight: '600',
  },
  integranteAjusteInfoAprovado: {
    backgroundColor: '#E8F5E9',
  },
  integranteAjusteInfoRecusado: {
    backgroundColor: '#FDECEC',
  },
  integranteAjusteInfoTextAprovado: {
    color: '#2E7D32',
  },
  integranteAjusteInfoTextRecusado: {
    color: '#C62828',
  },
  integranteValor: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  valorLabel: {
    fontSize: 14,
    color: '#666',
  },
  valorTotal: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4CAF50',
  },
  // Totais
  totaisCard: {
    backgroundColor: '#007AFF',
    padding: 16,
    borderRadius: 12,
    marginTop: 8,
  },
  totaisTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 12,
  },
  totaisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  totaisLabel: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.8)',
  },
  totaisValue: {
    fontSize: 14,
    color: '#fff',
  },
  totaisRowFinal: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.3)',
    marginBottom: 0,
  },
  totaisLabelFinal: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  totaisValueFinal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  // Ajuste Modal
  ajusteOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  ajusteKeyboard: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  ajusteScroll: {
    maxHeight: '90%',
  },
  ajusteScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  ajusteContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  ajusteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  ajusteTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  ajusteClienteNome: {
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '600',
    marginBottom: 16,
  },
  ajusteInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF3E0',
    padding: 12,
    borderRadius: 8,
    marginBottom: 20,
  },
  ajusteInfoText: {
    fontSize: 13,
    color: '#E65100',
    marginLeft: 8,
    flex: 1,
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
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationButtonText: {
    color: '#007AFF',
    marginLeft: 4,
    fontSize: 14,
  },
  coordsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  coordInput: {
    flex: 1,
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#333',
  },
  dateButton: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateButtonText: {
    color: '#333',
    fontSize: 16,
  },
  dateButtonPlaceholder: {
    color: '#999',
    fontSize: 16,
  },
  readOnlyValue: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#333',
    fontWeight: '600',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  saveButton: {
    backgroundColor: '#FF9800',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  calendarOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  calendarCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  calendarArrowButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
    textTransform: 'capitalize',
  },
  calendarWeekHeader: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  calendarWeekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    color: '#666',
    fontWeight: '600',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDayButton: {
    width: '14.285%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  calendarDayButtonSelected: {
    backgroundColor: '#007AFF',
  },
  calendarDayText: {
    fontSize: 14,
    color: '#333',
  },
  calendarDayTextMuted: {
    color: '#B0B0B0',
  },
  calendarDayTextSelected: {
    color: '#fff',
    fontWeight: '700',
  },
  calendarCloseButton: {
    marginTop: 12,
    alignSelf: 'flex-end',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  calendarCloseButtonText: {
    color: '#007AFF',
    fontSize: 14,
    fontWeight: '600',
  },
});







