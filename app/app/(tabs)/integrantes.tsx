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
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { api, getApiErrorMessage } from '../../src/services/api';
import { Picker } from '@react-native-picker/picker';
import {
  addPendingIntegranteChange,
  getCachedFuncoes,
  getCachedIntegrantes,
  getPendingApontamentos,
  removeCachedIntegrante,
  upsertCachedIntegrante,
} from '../../src/services/offlineStorage';
import { createOfflineFaceEncoding } from '../../src/services/offlineFaceRecognition';
import { SyncPanel } from '../../src/components/SyncPanel';
import { refreshFuncoesCache, refreshIntegrantesCache } from '../../src/services/syncService';
import { useAuth } from '../../src/contexts/AuthContext';

interface Funcao {
  id: string;
  funcao: string;
}

interface Integrante {
  id: string;
  nome: string;
  cpf: string;
  funcao_id: string;
  funcao_nome: string;
  biometria_facial: string | null;
  face_encoding?: number[] | null;
  ativo: boolean;
}

export default function IntegrantesScreen() {
  const { user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [integrantes, setIntegrantes] = useState<Integrante[]>([]);
  const [funcoes, setFuncoes] = useState<Funcao[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [linkedModalVisible, setLinkedModalVisible] = useState(false);
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [selectedIntegrante, setSelectedIntegrante] = useState<Integrante | null>(null);
  const [cameraRef, setCameraRef] = useState<any>(null);
  const [cameraFacing, setCameraFacing] = useState<'front' | 'back'>('front');

  const hasBiometria = (integrante: Integrante) =>
    (integrante.face_encoding?.length || 0) > 0;
  const [syncInfoVersion, setSyncInfoVersion] = useState(0);
  const [pendingApontamentosCount, setPendingApontamentosCount] = useState(0);
  const [pendingLocationApontamentosCount, setPendingLocationApontamentosCount] = useState(0);
  const isLinkedUser = Boolean(user?.master_user_id);
  
  // Form state
  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [funcaoId, setFuncaoId] = useState('');
  const [saving, setSaving] = useState(false);
  const [linkedEmail, setLinkedEmail] = useState('');
  const [linkedName, setLinkedName] = useState('');
  const [savingLinkedUser, setSavingLinkedUser] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      let [integrantesCache, funcoesCache] = await Promise.all([
        getCachedIntegrantes(),
        getCachedFuncoes(),
      ]);

      if (integrantesCache.length === 0 || funcoesCache.length === 0) {
        await Promise.all([
          integrantesCache.length === 0 ? refreshIntegrantesCache().catch(() => false) : Promise.resolve(false),
          funcoesCache.length === 0 ? refreshFuncoesCache().catch(() => false) : Promise.resolve(false),
        ]);

        [integrantesCache, funcoesCache] = await Promise.all([
          getCachedIntegrantes(),
          getCachedFuncoes(),
        ]);
      }

      const pendingApontamentos = await getPendingApontamentos();
      setIntegrantes(integrantesCache.filter((integrante) => integrante.ativo !== false));
      setFuncoes(funcoesCache);
      setPendingApontamentosCount(pendingApontamentos.filter((item) => !item.synced).length);
      setPendingLocationApontamentosCount(
        pendingApontamentos.filter((item) => !item.synced && item.localizacao_status === 'pendente_aprovacao').length
      );
    } catch (error) {
      console.error('Error fetching data:', error);
      Alert.alert('Erro', 'Falha ao carregar dados');
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, []);

  const formatCPF = (value: string) => {
    const numbers = value.replace(/\D/g, '');
    if (numbers.length <= 3) return numbers;
    if (numbers.length <= 6) return `${numbers.slice(0, 3)}.${numbers.slice(3)}`;
    if (numbers.length <= 9) return `${numbers.slice(0, 3)}.${numbers.slice(3, 6)}.${numbers.slice(6)}`;
    return `${numbers.slice(0, 3)}.${numbers.slice(3, 6)}.${numbers.slice(6, 9)}-${numbers.slice(9, 11)}`;
  };

  const handleCPFChange = (value: string) => {
    setCpf(formatCPF(value));
  };

  const openModal = (integrante?: Integrante) => {
    if (isLinkedUser) {
      Alert.alert('Acesso vinculado', 'Este usuario recebe os integrantes do master e nao pode alterar o cadastro.');
      return;
    }

    if (integrante) {
      setSelectedIntegrante(integrante);
      setNome(integrante.nome);
      setCpf(integrante.cpf);
      setFuncaoId(integrante.funcao_id);
    } else {
      setSelectedIntegrante(null);
      setNome('');
      setCpf('');
      setFuncaoId(funcoes[0]?.id || '');
    }
    setModalVisible(true);
  };

  const openLinkedModal = (integrante: Integrante) => {
    setSelectedIntegrante(integrante);
    setLinkedName(integrante.nome);
    setLinkedEmail('');
    setLinkedModalVisible(true);
  };

  const handleCreateLinkedUser = async () => {
    if (!selectedIntegrante) return;
    if (!linkedEmail.trim()) {
      Alert.alert('Erro', 'Informe o email do usuario vinculado.');
      return;
    }

    setSavingLinkedUser(true);
    try {
      await api.post('/usuarios-vinculados', {
        integrante_id: selectedIntegrante.id,
        nome: linkedName.trim() || selectedIntegrante.nome,
        email: linkedEmail.trim(),
      });

      setLinkedModalVisible(false);
      Alert.alert(
        'Usuario vinculado criado',
        'O acesso foi criado e enviado por email. Esse usuario usara os integrantes do master e os apontamentos ficarao vinculados ao master.'
      );
    } catch (error) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao criar usuario vinculado'));
    } finally {
      setSavingLinkedUser(false);
    }
  };

  const handleSave = async () => {
    if (!nome || !cpf || !funcaoId) {
      Alert.alert('Erro', 'Por favor, preencha todos os campos');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      if (selectedIntegrante) {
        const updated = {
          ...selectedIntegrante,
          nome,
          funcao_id: funcaoId,
          funcao_nome: funcoes.find((f) => f.id === funcaoId)?.funcao || selectedIntegrante.funcao_nome,
          updated_at: now,
        };
        await upsertCachedIntegrante(updated);
        await addPendingIntegranteChange({
          id: `integrante_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          integrante_id: selectedIntegrante.id,
          action: 'update',
          payload: { nome, funcao_id: funcaoId },
          synced: false,
          created_at: now,
        });
        setSyncInfoVersion((value) => value + 1);
        Alert.alert('Salvo no dispositivo', 'Integrante atualizado localmente. Sincronize a aba Integrantes para enviar.');
      } else {
        const localId = `local_integrante_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const payload = {
          id: localId,
          nome,
          cpf: cpf.replace(/\D/g, ''),
          funcao_id: funcaoId,
        };
        await upsertCachedIntegrante({
          ...payload,
          funcao_nome: funcoes.find((f) => f.id === funcaoId)?.funcao || '',
          biometria_facial: null,
          ativo: true,
          created_at: now,
        });
        await addPendingIntegranteChange({
          id: `integrante_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          integrante_id: localId,
          action: 'create',
          payload,
          synced: false,
          created_at: now,
        });
        setSyncInfoVersion((value) => value + 1);
        Alert.alert('Salvo no dispositivo', 'Integrante cadastrado localmente. Sincronize a aba Integrantes para enviar.');
      }
      setModalVisible(false);
      fetchData();
    } catch (error: any) {
      Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao salvar'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (integrante: Integrante) => {
    Alert.alert(
      'Confirmar Exclusão',
      `Deseja excluir ${integrante.nome}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              const now = new Date().toISOString();
              await addPendingIntegranteChange({
                id: `integrante_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
                integrante_id: integrante.id,
                action: 'delete',
                payload: {},
                synced: false,
                created_at: now,
              });
              setSyncInfoVersion((value) => value + 1);
              await removeCachedIntegrante(integrante.id);
              Alert.alert('Salvo no dispositivo', 'Integrante excluído localmente. Sincronize a aba Integrantes para enviar.');
              fetchData();
            } catch (error: any) {
              Alert.alert('Erro', getApiErrorMessage(error, 'Falha ao excluir'));
            }
          },
        },
      ]
    );
  };

  const openCameraModal = async (integrante: Integrante) => {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        Alert.alert('Erro', 'Permissão de câmera necessária');
        return;
      }
    }
    setSelectedIntegrante(integrante);
    setCameraFacing('front');
    setCameraModalVisible(true);
  };

  const toggleCameraFacing = () => {
    setCameraFacing(current => (current === 'front' ? 'back' : 'front'));
  };

  const handleCaptureFace = async () => {
    if (!cameraRef || !selectedIntegrante) return;

    try {
      const photo = await cameraRef.takePictureAsync({
        base64: true,
        quality: 0.7,
        shutterSound: false,
      });

      const now = new Date().toISOString();
      const faceEncoding = await createOfflineFaceEncoding(photo.uri, photo.base64);
      await upsertCachedIntegrante({
        ...selectedIntegrante,
        biometria_facial: null,
        face_encoding: faceEncoding,
        updated_at: now,
      });
      await addPendingIntegranteChange({
        id: `integrante_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        integrante_id: selectedIntegrante.id,
        action: 'update',
        payload: { biometria_facial: null, face_encoding: faceEncoding },
        synced: false,
        created_at: now,
      });
      setSyncInfoVersion((value) => value + 1);

      Alert.alert('Salvo no dispositivo', 'Biometria facial salva localmente. Sincronize a aba Integrantes para enviar.');
      setCameraModalVisible(false);
      fetchData();
    } catch (error: any) {
      console.error('Error capturing biometric face:', error);
      const detail = getApiErrorMessage(error, 'Falha ao capturar biometria');
      Alert.alert('Erro', detail);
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
    <View style={styles.container}>
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <SyncPanel mode="integrantes_apontamentos" refreshToken={syncInfoVersion} onSynced={fetchData} />
        {pendingApontamentosCount > 0 && (
          <View style={styles.pendingApontamentoBanner}>
            <Ionicons name="warning-outline" size={22} color="#E65100" />
            <View style={styles.pendingApontamentoTextWrap}>
              <Text style={styles.pendingApontamentoTitle}>
                {pendingApontamentosCount} apontamento(s) nao sincronizado(s)
              </Text>
              <Text style={styles.pendingApontamentoText}>
                Sincronize nesta aba quando houver internet.
                {pendingLocationApontamentosCount > 0
                  ? ` ${pendingLocationApontamentosCount} aguardando aprovacao da localizacao.`
                  : ''}
              </Text>
            </View>
          </View>
        )}
        {integrantes.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>Nenhum integrante cadastrado</Text>
            <Text style={styles.emptySubtext}>Toque no botão + para adicionar</Text>
          </View>
        ) : (
          integrantes.map((integrante) => (
            <View key={integrante.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardName}>{integrante.nome}</Text>
                  <Text style={styles.cardCpf}>{formatCPF(integrante.cpf)}</Text>
                  <Text style={styles.cardFuncao}>{integrante.funcao_nome}</Text>
                </View>
                <View style={styles.cardStatus}>
                  {hasBiometria(integrante) || isLinkedUser ? (
                    <View style={styles.biometriaOk}>
                      <MaterialCommunityIcons
                        name="face-recognition"
                        size={24}
                        color={hasBiometria(integrante) ? '#4CAF50' : '#999'}
                      />
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.biometriaPending}
                      onPress={() => openCameraModal(integrante)}
                    >
                      <MaterialCommunityIcons name="face-recognition" size={24} color="#FF9800" />
                      <Text style={styles.biometriaText}>Cadastrar</Text>
                    </TouchableOpacity>
                  )}
                  {!isLinkedUser && (
                    <TouchableOpacity
                      style={styles.linkButton}
                      onPress={() => openLinkedModal(integrante)}
                    >
                      <Ionicons name="phone-portrait-outline" size={18} color="#2E7D32" />
                      <Text style={styles.linkButtonText}>Vincular</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              {!isLinkedUser && (
                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => openModal(integrante)}
                  >
                    <Ionicons name="create-outline" size={20} color="#007AFF" />
                    <Text style={styles.editButtonText}>Editar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => handleDelete(integrante)}
                  >
                    <Ionicons name="trash-outline" size={20} color="#FF3B30" />
                    <Text style={styles.deleteButtonText}>Excluir</Text>
                  </TouchableOpacity>
                  {hasBiometria(integrante) && (
                    <TouchableOpacity
                      style={styles.recaptureButton}
                      onPress={() => openCameraModal(integrante)}
                    >
                      <Ionicons name="camera-outline" size={20} color="#FF9800" />
                      <Text style={styles.recaptureButtonText}>Recapturar</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          ))
        )}
        <View style={styles.bottomPadding} />
      </ScrollView>

      {!isLinkedUser && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => openModal()}
        >
          <Ionicons name="add" size={30} color="#fff" />
        </TouchableOpacity>
      )}

      {/* Form Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {selectedIntegrante ? 'Editar Integrante' : 'Novo Integrante'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Nome</Text>
              <TextInput
                style={styles.input}
                value={nome}
                onChangeText={setNome}
                placeholder="Nome completo"
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>CPF</Text>
              <TextInput
                style={[styles.input, selectedIntegrante && styles.inputDisabled]}
                value={cpf}
                onChangeText={handleCPFChange}
                placeholder="000.000.000-00"
                keyboardType="numeric"
                maxLength={14}
                editable={!selectedIntegrante}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Função</Text>
              {Platform.OS === 'ios' ? (
                <View style={styles.pickerContainer}>
                  <Picker
                    selectedValue={funcaoId}
                    onValueChange={setFuncaoId}
                    style={styles.picker}
                  >
                    {funcoes.map((f) => (
                      <Picker.Item key={f.id} label={f.funcao} value={f.id} />
                    ))}
                  </Picker>
                </View>
              ) : (
                <View style={styles.pickerContainerAndroid}>
                  <Picker
                    selectedValue={funcaoId}
                    onValueChange={setFuncaoId}
                    style={styles.pickerAndroid}
                  >
                    {funcoes.map((f) => (
                      <Picker.Item key={f.id} label={f.funcao} value={f.id} />
                    ))}
                  </Picker>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.saveButtonText}>Salvar</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Linked User Modal */}
      <Modal
        visible={linkedModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setLinkedModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Vincular aplicativo</Text>
              <TouchableOpacity onPress={() => setLinkedModalVisible(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>

            <Text style={styles.linkDescription}>
              O usuario vinculado acessa os mesmos integrantes do master e envia os apontamentos para o master.
            </Text>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Integrante</Text>
              <TextInput
                style={[styles.input, styles.inputDisabled]}
                value={selectedIntegrante?.nome || ''}
                editable={false}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Nome do acesso</Text>
              <TextInput
                style={styles.input}
                value={linkedName}
                onChangeText={setLinkedName}
                placeholder="Nome do usuario vinculado"
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={linkedEmail}
                onChangeText={setLinkedEmail}
                placeholder="email@empresa.com.br"
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <TouchableOpacity
              style={[styles.saveButton, savingLinkedUser && styles.saveButtonDisabled]}
              onPress={handleCreateLinkedUser}
              disabled={savingLinkedUser}
            >
              {savingLinkedUser ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.saveButtonText}>Criar acesso vinculado</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Camera Modal */}
      <Modal
        visible={cameraModalVisible}
        animationType="slide"
        onRequestClose={() => setCameraModalVisible(false)}
      >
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
                onPress={() => setCameraModalVisible(false)}
              >
                <Ionicons name="close" size={32} color="#fff" />
              </TouchableOpacity>
              <Text style={styles.cameraTitle}>Cadastrar Biometria Facial</Text>
              <TouchableOpacity
                style={styles.cameraFlipButton}
                onPress={toggleCameraFacing}
              >
                <Ionicons name="camera-reverse" size={28} color="#fff" />
              </TouchableOpacity>
            </View>

            <View style={styles.cameraInfo}>
              <Text style={styles.cameraInfoText}>{selectedIntegrante?.nome}</Text>
              <Text style={styles.cameraInfoSubtext}>Posicione o rosto no centro</Text>
            </View>

            <View style={styles.cameraFaceGuide}>
              <View style={styles.faceCircle} />
            </View>

            <TouchableOpacity
              style={styles.captureButton}
              onPress={handleCaptureFace}
            >
              <Ionicons name="camera" size={40} color="#007AFF" />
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
  pendingApontamentoBanner: {
    backgroundColor: '#FFF3E0',
    borderRadius: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  pendingApontamentoTextWrap: {
    flex: 1,
    marginLeft: 10,
  },
  pendingApontamentoTitle: {
    color: '#E65100',
    fontSize: 14,
    fontWeight: '700',
  },
  pendingApontamentoText: {
    color: '#6D4C41',
    fontSize: 12,
    marginTop: 4,
  },
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cardInfo: {
    flex: 1,
  },
  cardName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  cardCpf: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  cardFuncao: {
    fontSize: 14,
    color: '#007AFF',
    marginTop: 4,
  },
  cardStatus: {
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  biometriaOk: {
    padding: 8,
  },
  biometriaPending: {
    alignItems: 'center',
    padding: 8,
  },
  biometriaText: {
    fontSize: 10,
    color: '#FF9800',
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editButtonText: {
    color: '#007AFF',
    marginLeft: 4,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deleteButtonText: {
    color: '#FF3B30',
    marginLeft: 4,
  },
  recaptureButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  recaptureButtonText: {
    color: '#FF9800',
    marginLeft: 4,
  },
  linkButton: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#E8F5E9',
  },
  linkButtonText: {
    color: '#2E7D32',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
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
    maxHeight: '80%',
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
  linkDescription: {
    color: '#555',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#333',
  },
  inputDisabled: {
    backgroundColor: '#eee',
    color: '#999',
  },
  pickerContainer: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    overflow: 'hidden',
  },
  picker: {
    height: 150,
  },
  pickerContainerAndroid: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    overflow: 'hidden',
  },
  pickerAndroid: {
    height: 50,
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
  bottomPadding: {
    height: 100,
  },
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
    flex: 1,
    textAlign: 'center',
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
    marginBottom: 50,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
});

