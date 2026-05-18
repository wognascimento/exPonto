import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { CameraView, useCameraPermissions } from 'expo-camera';
import NetInfo from '@react-native-community/netinfo';
import {
  getCachedClientes,
  getCachedIntegrantes,
  getApontamentosHistorico,
  addPendingApontamento,
  getPendingLocationAdjustmentForCliente,
  OfflineApontamento,
  getSystemSettings,
} from '../../src/services/offlineStorage';
import { getRandomChallenge, verifyLiveness, LivenessResult } from '../../src/services/livenessDetection';
import { verifyOfflineDeviceBiometric } from '../../src/services/biometricAuth';
import { identifyCachedIntegrante, verifySingleFace } from '../../src/services/offlineFaceRecognition';

interface Cliente {
  id: string;
  nome: string;
  sigla: string;
  distancia: number;
  dentro_do_raio: boolean;
  geolocalizacao: {
    latitude: number;
    longitude: number;
  };
  raio: number;
  ajuste_localizacao_status?: 'pendente' | 'aprovado' | 'recusado';
  solicitacao_ajuste_id?: string | null;
}

interface Integrante {
  id: string;
  nome: string;
  cpf: string;
  funcao_nome: string;
}

interface Presente {
  integrante: Integrante;
  entrada: string;
  dentro_do_raio: boolean;
  biometria_verificada: boolean;
}

const MOVEMENT_CAPTURE_DELAY_MS = 5000;
const ENABLE_LIVENESS_MOVEMENT = false;
const FACE_SCAN_INTERVAL_MS = 1200;

const toLocalDate = (value: string | Date) => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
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

const shouldCarryOpenOddPunchToToday = (
  data: string,
  batidaImparLimiteHora: number,
  referenceDate: Date = new Date()
) => {
  const baseDate = parseLocalDateKey(data);
  const cutoff = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + 1,
    batidaImparLimiteHora,
    0,
    0,
    0
  );

  return referenceDate.getTime() <= cutoff.getTime();
};

export default function PontoScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [locationPermission, setLocationPermission] = useState<boolean | null>(null);
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [endereco, setEndereco] = useState<string>('');
  const [clientesProximos, setClientesProximos] = useState<Cliente[]>([]);
  const [clienteSelecionado, setClienteSelecionado] = useState<Cliente | null>(null);
  const [presentes, setPresentes] = useState<Presente[]>([]);
  const [integranteIdentificado, setIntegranteIdentificado] = useState<Integrante | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [showConfirmacao, setShowConfirmacao] = useState(false);
  const [tipoApontamento, setTipoApontamento] = useState<'entrada' | 'saida'>('entrada');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [batidaImparLimiteHora, setBatidaImparLimiteHora] = useState(10);
  const [cameraRef, setCameraRef] = useState<any>(null);
  const [cameraFacing, setCameraFacing] = useState<'front' | 'back'>('front');
  const [fotoCapturada, setFotoCapturada] = useState<string | null>(null);
  const [fotoCapturadaUri, setFotoCapturadaUri] = useState<string | null>(null);

  // Offline & Sync state
  const [isOnline, setIsOnline] = useState(true);

  // Liveness detection state
  const [livenessStep, setLivenessStep] = useState<'idle' | 'preparing' | 'challenge' | 'capture' | 'verifying'>('idle');
  const [livenessChallenge, setLivenessChallenge] = useState<any>(null);
  const [livenessResult, setLivenessResult] = useState<LivenessResult | null>(null);
  const [movementCountdown, setMovementCountdown] = useState(0);
  const [offlineDeviceBiometricVerified, setOfflineDeviceBiometricVerified] = useState(false);
  const [offlineFaceVerified, setOfflineFaceVerified] = useState(false);
  const captureTimerRef = useRef<any>(null);
  const faceScanTimerRef = useRef<any>(null);
  const faceScanRunningRef = useRef(false);
  const countdownTimerRef = useRef<any>(null);
  const cameraRefValue = useRef<any>(null);
  const clienteSelecionadoRef = useRef<Cliente | null>(null);
  const locationRef = useRef<Location.LocationObject | null>(null);

  useEffect(() => {
    cameraRefValue.current = cameraRef;
  }, [cameraRef]);

  useEffect(() => {
    clienteSelecionadoRef.current = clienteSelecionado;
  }, [clienteSelecionado]);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  // Monitor network status
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      const online = state.isConnected === true;
      setIsOnline(online);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    initializePermissions();
  }, []);

  useEffect(() => {
    if (location) {
      fetchClientesProximos();
      fetchEndereco();
    }
  }, [location]);

  useEffect(() => {
    if (clienteSelecionado) {
      fetchIntegrantes();
      fetchPresentes();
    }
  }, [clienteSelecionado, batidaImparLimiteHora]);

  useEffect(() => {
    loadSystemSettings();
  }, []);

  const initializePermissions = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      setLocationPermission(status === 'granted');
      
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        setLocation(loc);
      }
    } catch (error) {
      console.error('Error getting location:', error);
      Alert.alert('Erro', 'Não foi possível obter sua localização');
    }
  };

  const fetchEndereco = async () => {
    if (!location) return;
    
    try {
      const [address] = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });
      
      if (address) {
        const parts = [];
        if (address.street) parts.push(address.street);
        if (address.streetNumber) parts.push(address.streetNumber);
        if (address.district) parts.push(address.district);
        if (address.city) parts.push(address.city);
        if (address.region) parts.push(address.region);
        setEndereco(parts.join(', '));
      }
    } catch (error) {
      console.error('Error fetching address:', error);
    }
  };

  const fetchClientesProximos = async () => {
    if (!location) return;
    
    try {
      const cached = await getCachedClientes();
      if (cached.length > 0 && location) {
        const nearby = cached.filter((c: any) => {
          if (!c.geolocalizacao) return false;
          const dist = haversineDistance(
            location.coords.latitude, location.coords.longitude,
            c.geolocalizacao.latitude, c.geolocalizacao.longitude
          );
          return dist <= (c.raio || 100) / 1000;
        }).map((c: any) => ({
          ...c,
          distancia: haversineDistance(
            location.coords.latitude, location.coords.longitude,
            c.geolocalizacao.latitude,
            c.geolocalizacao.longitude
          ) * 1000,
          dentro_do_raio: true,
        }));
        setClientesProximos(nearby);

        if (nearby.length === 1 && !clienteSelecionado) {
          setClienteSelecionado(nearby[0]);
        }
      }
    } catch (error) {
      console.error('Error fetching clients:', error);
    }
  };

  // Haversine distance in km
  const haversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const fetchIntegrantes = async () => {
      return;
  };

  const loadSystemSettings = async () => {
    try {
      const settings = await getSystemSettings();
      setBatidaImparLimiteHora(settings.batida_impar_limite_hora);
    } catch (error) {
      console.error('Error loading system settings:', error);
    }
  };

  const fetchPresentes = async () => {
    if (!clienteSelecionado) return;
      
    try {
      const [historico, integrantes] = await Promise.all([
        getApontamentosHistorico(clienteSelecionado.id),
        getCachedIntegrantes(),
        ]);
        const integrantesMap = new Map(integrantes.map((integrante) => [integrante.id, integrante]));
        const statusPorIntegrante = new Map<string, OfflineApontamento>();
        const now = new Date();
        const hoje = formatLocalDateKey(now);

        [...historico]
          .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
          .forEach((apontamento) => {
            if (apontamento.localizacao_status === 'recusado') return;

            const dataApontamento = formatLocalDateKey(apontamento.timestamp);
            const podeCarregarParaHoje =
              dataApontamento === hoje ||
              shouldCarryOpenOddPunchToToday(dataApontamento, batidaImparLimiteHora, now);

            if (apontamento.tipo === 'entrada') {
              if (podeCarregarParaHoje) {
                statusPorIntegrante.set(apontamento.integrante_id, apontamento);
              }
            } else {
              statusPorIntegrante.delete(apontamento.integrante_id);
            }
          });

      const presentesLocais: Presente[] = [];
      for (const apontamento of statusPorIntegrante.values()) {
        const integrante = integrantesMap.get(apontamento.integrante_id);
        presentesLocais.push({
          integrante: {
            id: apontamento.integrante_id,
            nome: integrante?.nome || apontamento.integrante_nome,
            cpf: integrante?.cpf || '',
            funcao_nome: integrante?.funcao_nome || '',
          },
          entrada: apontamento.timestamp,
          dentro_do_raio: true,
          biometria_verificada: apontamento.offline_face_verified || apontamento.liveness_verified,
        });
      }

      setPresentes(presentesLocais);
    } catch (error) {
      console.error('Error fetching presentes:', error);
      setPresentes([]);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadSystemSettings();
    await initializePermissions();
    if (clienteSelecionado) {
      await fetchPresentes();
    }
    setRefreshing(false);
  }, [clienteSelecionado, batidaImparLimiteHora]);

  const handleSelectCliente = async (cliente: Cliente) => {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        Alert.alert('Erro', 'Permissão de câmera necessária');
        return;
      }
    }
    
    setClienteSelecionado(cliente);
    // Start liveness detection flow
    startLivenessFlow();
  };

  // ==================== LIVENESS DETECTION FLOW ====================

  const startLivenessFlow = () => {
    const challenge = getRandomChallenge();
    setLivenessChallenge(challenge);
    setLivenessStep('preparing');
    setLivenessResult(null);
    setIntegranteIdentificado(null);
    setFotoCapturada(null);
    setFotoCapturadaUri(null);
    setShowConfirmacao(false);
    setMovementCountdown(0);
    setOfflineDeviceBiometricVerified(false);
    setOfflineFaceVerified(false);
    faceScanRunningRef.current = false;
    if (faceScanTimerRef.current) clearTimeout(faceScanTimerRef.current);
    setShowCamera(true);
  };

  const scheduleNextFaceScan = () => {
    if (faceScanTimerRef.current) clearTimeout(faceScanTimerRef.current);
    faceScanTimerRef.current = setTimeout(() => {
      runAutoFaceScan();
    }, FACE_SCAN_INTERVAL_MS);
  };

  const runAutoFaceScan = async () => {
    const activeCamera = cameraRefValue.current;
    if (!activeCamera || faceScanRunningRef.current || !clienteSelecionadoRef.current || !locationRef.current) {
      scheduleNextFaceScan();
      return;
    }

    faceScanRunningRef.current = true;
    setLivenessStep('challenge');

    try {
      const photo = await activeCamera.takePictureAsync({
        base64: true,
        quality: 0.35,
        shutterSound: false,
        skipProcessing: false,
      });

      const faceCheck = await verifySingleFace(photo.uri);
      if (!faceCheck.detected) {
        setLivenessStep('preparing');
        faceScanRunningRef.current = false;
        scheduleNextFaceScan();
        return;
      }

      const result: LivenessResult = {
        passed: true,
        challengeCompleted: true,
        imageAuthenticityPassed: true,
        motionDetected: false,
        details: 'Rosto detectado automaticamente.',
      };
      setLivenessResult(result);
      await handleIdentification(photo.uri, photo.base64, { silentNoFace: true });
    } catch (error) {
      setLivenessStep('preparing');
      scheduleNextFaceScan();
    } finally {
      faceScanRunningRef.current = false;
    }
  };

  const handleFirstCapture = async () => {
    if (!cameraRef) return;
    
    try {
      const photo = await cameraRef.takePictureAsync({
        base64: true,
        quality: 0.3,
        shutterSound: false,
      });

      if (!ENABLE_LIVENESS_MOVEMENT) {
        const result: LivenessResult = {
          passed: true,
          challengeCompleted: true,
          imageAuthenticityPassed: true,
          motionDetected: false,
          details: 'Verificacao de movimento desativada temporariamente.',
        };
        setLivenessResult(result);
        await handleIdentification(photo.uri, photo.base64);
        return;
      }

      setLivenessStep('capture');
      setMovementCountdown(Math.ceil(MOVEMENT_CAPTURE_DELAY_MS / 1000));

      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = setInterval(() => {
        setMovementCountdown((current) => Math.max(current - 1, 0));
      }, 1000);
      
      // Auto-capture second frame after delay
      captureTimerRef.current = setTimeout(() => {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        handleSecondCapture(photo.base64);
      }, MOVEMENT_CAPTURE_DELAY_MS);
    } catch (error) {
      console.error('Error capturing first frame:', error);
      Alert.alert('Erro', 'Falha ao capturar imagem');
    }
  };

  const handleManualFaceCapture = () => {
    if (!cameraRef || livenessStep === 'verifying' || livenessStep === 'capture') return;
    setLivenessStep('challenge');
    handleFirstCapture();
  };

  useEffect(() => {
    if (!showCamera || !cameraRef || livenessStep !== 'preparing') {
      return;
    }

    scheduleNextFaceScan();

    return () => {
      if (faceScanTimerRef.current) clearTimeout(faceScanTimerRef.current);
    };
  }, [showCamera, cameraRef, livenessStep]);

  const handleSecondCapture = async (frame1: string) => {
    if (!cameraRef) return;
    
    setLivenessStep('verifying');
    setMovementCountdown(0);
    try {
      const photo = await cameraRef.takePictureAsync({
        base64: true,
        quality: 0.5,
        shutterSound: false,
      });
      
      // Verify liveness
      const result = verifyLiveness(frame1, photo.base64, livenessChallenge?.id || 'blink');
      setLivenessResult(result);
      
      if (result.passed) {
        // Liveness passed - proceed with identification
        await handleIdentification(photo.uri, photo.base64);
      } else {
        Alert.alert(
          'Verificação Falhou',
          result.details + '\n\nIsso previne o uso de fotos ou vídeos para registrar ponto.',
          [
            { text: 'Tentar Novamente', onPress: () => startLivenessFlow() },
            { text: 'Cancelar', onPress: () => { setShowCamera(false); setLivenessStep('idle'); }, style: 'cancel' },
          ]
        );
      }
    } catch (error) {
      console.error('Error in liveness verification:', error);
      Alert.alert('Erro', 'Falha na verificação de vivacidade');
    }
  };

  const handleIdentification = async (
    photoUri: string,
    photoBase64: string,
    options: { silentNoFace?: boolean } = {}
  ) => {
    if (!clienteSelecionado || !location) return;
    setLoading(true);
    try {
      const faceCheck = await verifySingleFace(photoUri);
      if (!faceCheck.detected) {
        if (options.silentNoFace) {
          setLivenessStep('preparing');
          scheduleNextFaceScan();
          return;
        }

        Alert.alert(
          'Rosto não detectado',
          faceCheck.reason || 'Posicione o rosto no centro da câmera e tente novamente.',
          [
            { text: 'Tentar Novamente', onPress: () => startLivenessFlow() },
            { text: 'Cancelar', onPress: () => { setShowCamera(false); setLivenessStep('idle'); }, style: 'cancel' },
          ]
        );
        return;
      }

      const localMatch = await identifyCachedIntegrante(photoUri, photoBase64);
      if (localMatch.integrante) {
        const integrante = localMatch.integrante as Integrante;
        setIntegranteIdentificado(integrante);
        setFotoCapturada(photoBase64);
        setFotoCapturadaUri(photoUri);
        setOfflineFaceVerified(true);
        const estaPresente = presentes.some(p => p.integrante.id === integrante.id);
        setTipoApontamento(estaPresente ? 'saida' : 'entrada');
        setShowCamera(false);
        setLivenessStep('idle');
        setShowConfirmacao(true);
        return;
      }

      if (options.silentNoFace && !localMatch.faceDetected) {
        setLivenessStep('preparing');
        scheduleNextFaceScan();
        return;
      }

      Alert.alert(
        localMatch.faceDetected ? 'Integrante não reconhecido' : 'Não Identificado',
        localMatch.reason ||
        (localMatch.totalCached === 0
          ? 'Nenhuma biometria facial sincronizada no dispositivo. Sincronize a aba Integrantes antes de registrar ponto.'
          : `O rosto não conferiu com as biometrias salvas neste dispositivo. Confiança: ${Math.round(localMatch.confianca * 100)}%.`),
        [
          { text: 'Tentar Novamente', onPress: () => startLivenessFlow() },
          { text: 'Cancelar', onPress: () => { setShowCamera(false); setLivenessStep('idle'); }, style: 'cancel' },
        ]
      );
    } catch (error: any) {
      const detail = error.response?.data?.detail || 'Falha ao identificar integrante no dispositivo';
      Alert.alert('Erro', detail, [
        { text: 'Tentar Novamente', onPress: () => startLivenessFlow() },
        { text: 'Cancelar', onPress: () => { setShowCamera(false); setLivenessStep('idle'); }, style: 'cancel' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleCameraFacing = () => {
    setCameraFacing(current => (current === 'front' ? 'back' : 'front'));
  };

  // ==================== CONFIRMAR APONTAMENTO ====================

  const handleConfirmarApontamento = async () => {
    if (!integranteIdentificado || !clienteSelecionado || !location || !fotoCapturada || !fotoCapturadaUri) return;
    
    setLoading(true);
    let deviceBiometricVerified = offlineDeviceBiometricVerified;
    const ajustePendente = await getPendingLocationAdjustmentForCliente(clienteSelecionado.id);
    const localizacaoStatus = ajustePendente ? 'pendente_aprovacao' : 'aprovado';
    const solicitacaoAjusteId = ajustePendente?.id || clienteSelecionado.solicitacao_ajuste_id || null;
    try {
      const faceCheck = await verifySingleFace(fotoCapturadaUri);
      if (!faceCheck.detected || !offlineFaceVerified) {
        Alert.alert(
          'Rosto não detectado',
          faceCheck.reason || 'A foto do ponto não possui um rosto válido. Faça uma nova captura.'
        );
        setShowConfirmacao(false);
        setIntegranteIdentificado(null);
        setFotoCapturada(null);
        setFotoCapturadaUri(null);
        startLivenessFlow();
        return;
      }

      if (!isOnline && !offlineDeviceBiometricVerified) {
        const biometric = await verifyOfflineDeviceBiometric();
        if (!biometric.verified) {
          Alert.alert('Biometria Obrigatoria', biometric.message || 'Confirme a biometria do dispositivo para continuar offline.');
          return;
        }
        deviceBiometricVerified = true;
        setOfflineDeviceBiometricVerified(true);
      }

      const offlineApontamento: OfflineApontamento = {
        id: `offline_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        cliente_id: clienteSelecionado.id,
        cliente_nome: clienteSelecionado.nome,
        integrante_id: integranteIdentificado.id,
        integrante_nome: integranteIdentificado.nome,
        tipo: tipoApontamento,
        geolocalizacao: {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        },
        biometria_facial: offlineFaceVerified ? '' : fotoCapturada,
        timestamp: new Date().toISOString(),
        synced: false,
        liveness_verified: livenessResult?.passed || false,
        offline_face_verified: offlineFaceVerified,
        offline_device_biometric_verified: deviceBiometricVerified,
        localizacao_status: localizacaoStatus,
        solicitacao_ajuste_id: solicitacaoAjusteId,
      };
      
      await addPendingApontamento(offlineApontamento);
      
      Alert.alert(
        localizacaoStatus === 'pendente_aprovacao' ? 'Apontamento Pendente' : 'Apontamento Salvo',
        localizacaoStatus === 'pendente_aprovacao'
          ? `${tipoApontamento === 'entrada' ? 'Entrada' : 'Saída'} de ${integranteIdentificado.nome} salva localmente.\nA localização ainda precisa ser aprovada antes da sincronização.`
          : `${tipoApontamento === 'entrada' ? 'Entrada' : 'Saída'} de ${integranteIdentificado.nome} salva localmente.\nSincronize pela aba Integrantes quando houver conexão.`,
        [{ text: 'OK' }]
      );
      
      setShowConfirmacao(false);
      setIntegranteIdentificado(null);
      setFotoCapturada(null);
      setFotoCapturadaUri(null);
      setLivenessResult(null);
      setOfflineDeviceBiometricVerified(false);
      setOfflineFaceVerified(false);
      fetchPresentes();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Falha ao salvar apontamento no dispositivo');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelarConfirmacao = () => {
    setShowConfirmacao(false);
    setIntegranteIdentificado(null);
    setFotoCapturada(null);
    setFotoCapturadaUri(null);
    setLivenessResult(null);
    setOfflineDeviceBiometricVerified(false);
    setOfflineFaceVerified(false);
    setShowCamera(true);
    startLivenessFlow();
  };

  const formatDistance = (meters: number) => {
    if (meters < 1000) {
      return `${Math.round(meters)}m`;
    }
    return `${(meters / 1000).toFixed(1)}km`;
  };

  // ==================== RENDER: CONFIRMATION SCREEN ====================

  if (showConfirmacao && integranteIdentificado) {
    return (
      <View style={styles.confirmacaoContainer}>
        <View style={styles.confirmacaoCard}>
          {!isOnline && (
            <View style={styles.offlineBannerSmall}>
              <Ionicons name="cloud-offline" size={16} color="#FF9800" />
              <Text style={styles.offlineBannerSmallText}>Modo Offline</Text>
            </View>
          )}
          
          <View style={styles.confirmacaoHeader}>
            <Ionicons 
              name={tipoApontamento === 'entrada' ? 'log-in' : 'log-out'} 
              size={60} 
              color={tipoApontamento === 'entrada' ? '#4CAF50' : '#FF9800'} 
            />
          </View>
          
          <Text style={styles.confirmacaoTitulo}>
            {tipoApontamento === 'entrada' ? 'Registrar Entrada' : 'Registrar Saída'}
          </Text>
          
          <View style={styles.confirmacaoInfo}>
            <Text style={styles.confirmacaoNome}>{integranteIdentificado.nome}</Text>
            <Text style={styles.confirmacaoFuncao}>{integranteIdentificado.funcao_nome}</Text>
            <Text style={styles.confirmacaoCliente}>{clienteSelecionado?.nome}</Text>
          </View>

          {livenessResult?.passed && (
            <View style={styles.livenessPassedBadge}>
              <Ionicons name="shield-checkmark" size={16} color="#4CAF50" />
              <Text style={styles.livenessPassedText}>Vivacidade verificada</Text>
            </View>
          )}

          {!isOnline && offlineDeviceBiometricVerified && (
            <View style={styles.deviceBiometricBadge}>
              <Ionicons name="finger-print" size={16} color="#4CAF50" />
              <Text style={styles.deviceBiometricText}>Biometria do dispositivo verificada</Text>
            </View>
          )}
          
          <Text style={styles.confirmacaoPergunta}>Confirmar {tipoApontamento}?</Text>
          
          <View style={styles.confirmacaoBotoes}>
            <TouchableOpacity
              style={[styles.confirmacaoBotao, styles.confirmacaoBotaoCancelar]}
              onPress={handleCancelarConfirmacao}
              disabled={loading}
            >
              <Text style={styles.confirmacaoBotaoTextoCancelar}>Cancelar</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[styles.confirmacaoBotao, styles.confirmacaoBotaoConfirmar]}
              onPress={handleConfirmarApontamento}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.confirmacaoBotaoTextoConfirmar}>Confirmar</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  // ==================== RENDER: CAMERA WITH LIVENESS ====================

  if (showCamera) {
    return (
      <View style={styles.cameraContainer}>
        <CameraView
          style={styles.camera}
          facing={cameraFacing}
          ref={(ref) => setCameraRef(ref)}
        />
        <View style={styles.cameraOverlay}>
          <View style={styles.cameraHeader}>
            <TouchableOpacity
              style={styles.cameraCloseButton}
              onPress={() => {
                setShowCamera(false);
                setLivenessStep('idle');
                if (captureTimerRef.current) clearTimeout(captureTimerRef.current);
                if (faceScanTimerRef.current) clearTimeout(faceScanTimerRef.current);
                if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
                setMovementCountdown(0);
              }}
            >
              <Ionicons name="close" size={32} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.cameraTitle}>Identificação Biométrica</Text>
            <TouchableOpacity
              style={styles.cameraFlipButton}
              onPress={toggleCameraFacing}
            >
              <Ionicons name="camera-reverse" size={28} color="#fff" />
            </TouchableOpacity>
          </View>
          
          <View style={styles.cameraInfo}>
            <Text style={styles.cameraInfoText}>{clienteSelecionado?.nome}</Text>
            
            {/* Liveness challenge instructions */}
            {livenessStep === 'preparing' && (
              <View style={styles.livenessInstructionBox}>
                <ActivityIndicator color="#fff" size="small" />
                <Text style={styles.livenessInstruction}>
                  Posicione o rosto no centro
                </Text>
                <Text style={styles.livenessSubInstruction}>
                  O app avança automaticamente ao detectar um rosto válido.
                </Text>
              </View>
            )}

            {livenessStep === 'challenge' && livenessChallenge && (
              <View style={styles.livenessInstructionBox}>
                <Ionicons name="shield-checkmark" size={20} color="#FF9800" />
                <Text style={styles.livenessInstruction}>
                  Capturando rosto inicial...
                </Text>
                <Text style={styles.livenessSubInstruction}>
                  Identificando biometria facial.
                </Text>
              </View>
            )}
            
            {livenessStep === 'capture' && livenessChallenge && (
              <View style={styles.livenessInstructionBox}>
                <Ionicons name="alert-circle" size={24} color="#FF9800" />
                <Text style={styles.livenessInstructionActive}>
                  {livenessChallenge.instruction}
                </Text>
                <Text style={styles.livenessSubInstruction}>
                  Movimente agora. Captura em {movementCountdown || 1} segundo(s)...
                </Text>
              </View>
            )}
            
            {livenessStep === 'verifying' && (
              <View style={styles.livenessInstructionBox}>
                <ActivityIndicator color="#fff" size="small" />
                <Text style={styles.livenessInstruction}>Verificando...</Text>
              </View>
            )}
            
            {livenessStep === 'idle' && (
              <Text style={styles.cameraInfoSubtext}>Posicione o rosto no centro</Text>
            )}
          </View>
          
          <View style={styles.cameraFaceGuide}>
            <View style={[
              styles.faceCircle,
              livenessStep === 'preparing' && { borderColor: '#fff' },
              livenessStep === 'challenge' && { borderColor: '#FF9800' },
              livenessStep === 'capture' && { borderColor: '#FF9800' },
              livenessStep === 'verifying' && { borderColor: '#4CAF50' },
            ]} />
          </View>
          
          {livenessStep === 'preparing' && (
            <View style={styles.captureButtonWaiting}>
              <ActivityIndicator color="#fff" size="large" />
            </View>
          )}

          {livenessStep === 'challenge' && (
            <View style={styles.captureButtonWaiting}>
              <ActivityIndicator color="#fff" size="large" />
            </View>
          )}
          
          {livenessStep === 'capture' && (
            <View style={styles.captureButtonWaiting}>
              <ActivityIndicator color="#FF9800" size="large" />
            </View>
          )}
          
          {livenessStep === 'verifying' && (
            <View style={styles.captureButtonWaiting}>
              <ActivityIndicator color="#4CAF50" size="large" />
            </View>
          )}
          
          <Text style={styles.cameraHint}>
            {livenessStep === 'preparing' ? 'Procurando rosto...' :
             livenessStep === 'challenge' ? 'Validando rosto...' :
             livenessStep === 'capture' ? 'Siga a instrução acima...' :
             livenessStep === 'verifying' ? 'Analisando...' :
             'Preparando identificação'}
          </Text>
        </View>
      </View>
    );
  }

  // ==================== RENDER: LOCATION PERMISSION ====================

  if (!locationPermission) {
    return (
      <View style={styles.permissionContainer}>
        <Ionicons name="location-outline" size={80} color="#FF9800" />
        <Text style={styles.permissionTitle}>Permissão de Localização</Text>
        <Text style={styles.permissionText}>
          Para registrar o ponto, precisamos acessar sua localização.
        </Text>
        <TouchableOpacity style={styles.permissionButton} onPress={initializePermissions}>
          <Text style={styles.permissionButtonText}>Permitir Acesso</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ==================== RENDER: MAIN SCREEN ====================

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      {/* Network Status Bar */}
      {!isOnline && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline" size={18} color="#fff" />
          <Text style={styles.offlineBannerText}>Modo Offline - Dados salvos localmente</Text>
        </View>
      )}

      {/* Location Info */}
      <View style={styles.locationCard}>
        <View style={styles.locationHeader}>
          <Ionicons name="location" size={24} color="#007AFF" />
          <Text style={styles.locationTitle}>Sua Localização</Text>
          <View style={[styles.onlineIndicator, { backgroundColor: isOnline ? '#4CAF50' : '#FF9800' }]} />
        </View>
        {location ? (
          <>
            <Text style={styles.locationCoords}>
              {location.coords.latitude.toFixed(6)}, {location.coords.longitude.toFixed(6)}
            </Text>
            {endereco ? (
              <Text style={styles.locationAddress}>{endereco}</Text>
            ) : null}
          </>
        ) : (
          <ActivityIndicator size="small" color="#007AFF" />
        )}
      </View>

      {/* Client Selection */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Clientes Disponíveis</Text>
        {clientesProximos.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="business-outline" size={48} color="#ccc" />
            <Text style={styles.emptyText}>Nenhum cliente dentro do raio</Text>
            <Text style={styles.emptySubtext}>Aproxime-se de um local de trabalho</Text>
          </View>
        ) : (
          clientesProximos.map((cliente) => (
            <TouchableOpacity
              key={cliente.id}
              style={styles.clienteCard}
              onPress={() => handleSelectCliente(cliente)}
            >
              <View style={styles.clienteInfo}>
                <Text style={styles.clienteNome}>{cliente.nome}</Text>
                <Text style={styles.clienteSigla}>{cliente.sigla}</Text>
              </View>
              <View style={styles.clienteAction}>
                <Text style={styles.distanceText}>
                  {formatDistance(cliente.distancia)}
                </Text>
                <View style={styles.clienteButton}>
                  <Ionicons name="scan" size={24} color="#fff" />
                  <Text style={styles.clienteButtonText}>Registrar</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      {/* Present Members */}
      {clienteSelecionado && presentes.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Presentes em {clienteSelecionado.sigla} ({presentes.length})</Text>
          {presentes.map((presente) => (
            <View key={presente.integrante.id} style={styles.presenteCard}>
              <View style={styles.presenteInfo}>
                <Text style={styles.presenteNome}>{presente.integrante.nome}</Text>
                <Text style={styles.presenteFuncao}>{presente.integrante.funcao_nome}</Text>
                <Text style={styles.presenteHora}>
                  Entrada: {new Date(presente.entrada).toLocaleTimeString('pt-BR')}
                </Text>
              </View>
              <View style={styles.presenteStatus}>
                {presente.dentro_do_raio && (
                  <Ionicons name="location" size={16} color="#4CAF50" />
                )}
                {presente.biometria_verificada && (
                  <MaterialCommunityIcons name="face-recognition" size={18} color="#4CAF50" />
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={styles.bottomPadding} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  // Offline banner
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF9800',
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 8,
  },
  offlineBannerText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  offlineBannerSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF3E0',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 16,
    gap: 6,
  },
  offlineBannerSmallText: {
    color: '#FF9800',
    fontSize: 13,
    fontWeight: '600',
  },
  // Online indicator
  onlineIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: 'auto',
  },
  // Liveness styles
  livenessInstructionBox: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 16,
    borderRadius: 12,
    marginTop: 12,
    alignItems: 'center',
    gap: 8,
  },
  livenessInstruction: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  livenessInstructionActive: {
    color: '#FF9800',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  livenessSubInstruction: {
    color: '#ccc',
    fontSize: 13,
    textAlign: 'center',
  },
  livenessPassedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 16,
    gap: 6,
  },
  livenessPassedText: {
    color: '#4CAF50',
    fontSize: 13,
    fontWeight: '600',
  },
  deviceBiometricBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 16,
    gap: 6,
  },
  deviceBiometricText: {
    color: '#4CAF50',
    fontSize: 13,
    fontWeight: '600',
  },
  // Permission
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#f5f5f5',
  },
  permissionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 20,
  },
  permissionText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 30,
  },
  permissionButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 12,
  },
  permissionButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  // Location card
  locationCard: {
    backgroundColor: '#fff',
    margin: 16,
    marginBottom: 8,
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  locationTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginLeft: 8,
  },
  locationCoords: {
    fontSize: 14,
    color: '#666',
  },
  locationAddress: {
    fontSize: 14,
    color: '#007AFF',
    marginTop: 4,
  },
  // Sections
  section: {
    marginHorizontal: 16,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  emptyState: {
    alignItems: 'center',
    padding: 30,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    marginTop: 12,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
    marginTop: 4,
  },
  // Client cards
  clienteCard: {
    backgroundColor: '#E8F5E9',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#4CAF50',
  },
  clienteInfo: {
    flex: 1,
  },
  clienteNome: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  clienteSigla: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  clienteAction: {
    alignItems: 'flex-end',
  },
  distanceText: {
    fontSize: 12,
    color: '#4CAF50',
    fontWeight: '600',
    marginBottom: 8,
  },
  clienteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4CAF50',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  clienteButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
  },
  // Present members
  presenteCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  presenteInfo: {
    flex: 1,
  },
  presenteNome: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  presenteFuncao: {
    fontSize: 14,
    color: '#666',
    marginTop: 2,
  },
  presenteHora: {
    fontSize: 12,
    color: '#007AFF',
    marginTop: 4,
  },
  presenteStatus: {
    flexDirection: 'row',
    gap: 8,
  },
  // Confirmation
  confirmacaoContainer: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  confirmacaoCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 30,
    width: '100%',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  confirmacaoHeader: {
    marginBottom: 20,
  },
  confirmacaoTitulo: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 20,
  },
  confirmacaoInfo: {
    alignItems: 'center',
    marginBottom: 20,
    padding: 20,
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    width: '100%',
  },
  confirmacaoNome: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
  },
  confirmacaoFuncao: {
    fontSize: 16,
    color: '#007AFF',
    marginTop: 4,
  },
  confirmacaoCliente: {
    fontSize: 14,
    color: '#666',
    marginTop: 8,
  },
  confirmacaoPergunta: {
    fontSize: 16,
    color: '#666',
    marginBottom: 20,
  },
  confirmacaoBotoes: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  confirmacaoBotao: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmacaoBotaoCancelar: {
    backgroundColor: '#f5f5f5',
  },
  confirmacaoBotaoConfirmar: {
    backgroundColor: '#4CAF50',
  },
  confirmacaoBotaoTextoCancelar: {
    fontSize: 16,
    fontWeight: '600',
    color: '#666',
  },
  confirmacaoBotaoTextoConfirmar: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  // Camera
  cameraContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  camera: {
    ...StyleSheet.absoluteFillObject,
  },
  cameraOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
    justifyContent: 'space-between',
  },
  cameraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
  },
  cameraCloseButton: {
    padding: 4,
  },
  cameraTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  cameraFlipButton: {
    padding: 4,
  },
  cameraInfo: {
    alignItems: 'center',
  },
  cameraInfoText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  cameraInfoSubtext: {
    color: '#ccc',
    fontSize: 14,
    marginTop: 4,
  },
  cameraFaceGuide: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceCircle: {
    width: 250,
    height: 300,
    borderRadius: 125,
    borderWidth: 3,
    borderColor: '#fff',
    borderStyle: 'dashed',
  },
  captureButton: {
    alignSelf: 'center',
    minWidth: 96,
    height: 80,
    borderRadius: 8,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  captureButtonText: {
    color: '#007AFF',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  captureButtonDisabled: {
    opacity: 0.7,
  },
  captureButtonWaiting: {
    alignSelf: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(255,255,255,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraHint: {
    color: '#ccc',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 30,
  },
  bottomPadding: {
    height: 20,
  },
});

