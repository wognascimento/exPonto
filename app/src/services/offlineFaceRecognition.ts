import { NativeModules } from 'react-native';
import { CachedIntegrante, getCachedFaceEncodings } from './offlineStorage';

const MIN_FACE_MATCH_SCORE = 0.7;
const MIN_MATCH_MARGIN = 0.08;
const MIN_FACE_ENCODING_SIZE = 16;

interface FaceRecognitionNativeModule {
  createEmbedding(photoUri: string): Promise<number[]>;
  compareFaces(capturedPhotoUri: string, storedFaceBase64: string): Promise<number>;
}

const FaceRecognition = NativeModules.FaceRecognition as FaceRecognitionNativeModule | undefined;

export interface OfflineFaceResult {
  integrante: CachedIntegrante | null;
  confianca: number;
  totalCached: number;
  faceDetected?: boolean;
  reason?: string;
}

function getNativeEngine(): FaceRecognitionNativeModule {
  if (!FaceRecognition?.createEmbedding) {
    throw new Error('Motor facial nativo indisponivel. Gere e instale o APK de desenvolvimento; o Expo Go nao executa este motor.');
  }

  return FaceRecognition;
}

function normalizeEncoding(encoding: number[]): number[] {
  const valid = encoding.filter((value) => Number.isFinite(value));
  const norm = Math.sqrt(valid.reduce((sum, value) => sum + value * value, 0));

  if (!valid.length || norm <= 0) {
    return [];
  }

  return valid.map((value) => value / norm);
}

export async function verifySingleFace(photoUri: string): Promise<{ detected: boolean; reason?: string }> {
  try {
    await createOfflineFaceEncoding(photoUri);
    return { detected: true };
  } catch (error: any) {
    return {
      detected: false,
      reason: error?.message || 'Nao foi possivel detectar um rosto na captura.',
    };
  }
}

export async function createOfflineFaceEncoding(photoUri: string, _photoBase64?: string): Promise<number[]> {
  if (!photoUri) {
    throw new Error('Imagem sem URI para detectar o rosto.');
  }

  const embedding = await getNativeEngine().createEmbedding(photoUri);
  const normalized = normalizeEncoding(embedding || []);

  if (!normalized.length) {
    throw new Error('Nao foi possivel gerar a biometria facial. Refaca a captura com boa iluminacao.');
  }

  return normalized;
}

function cosineSimilarity(known: number[], unknown: number[]): number {
  const normalizedKnown = normalizeEncoding(known);
  const normalizedUnknown = normalizeEncoding(unknown);

  if (!normalizedKnown.length || normalizedKnown.length !== normalizedUnknown.length) return 0;

  let dot = 0;
  for (let i = 0; i < normalizedKnown.length; i++) {
    dot += normalizedKnown[i] * normalizedUnknown[i];
  }

  return Math.max(0, Math.min(1, dot));
}

function isFaceDetectionError(message: string): boolean {
  return (
    message.includes('Nenhum rosto') ||
    message.includes('Mais de um rosto') ||
    message.includes('Rosto muito pequeno')
  );
}

export async function identifyCachedIntegrante(photoUri: string, photoBase64?: string): Promise<OfflineFaceResult> {
  const cached = await getCachedFaceEncodings();
  const active = cached.filter(
    (integrante) => integrante.ativo && (integrante.face_encoding?.length || 0) >= MIN_FACE_ENCODING_SIZE
  );

  if (active.length === 0) {
    const hasInvalidLocalBiometrics = cached.some(
      (integrante) => integrante.ativo && (integrante.biometria_facial || integrante.face_encoding?.length)
    );

    return {
      integrante: null,
      confianca: 0,
      totalCached: 0,
      faceDetected: false,
      reason: hasInvalidLocalBiometrics
        ? 'As biometrias salvas neste dispositivo foram geradas por uma versao antiga. Recadastre a biometria do integrante.'
        : 'Nenhuma biometria facial cadastrada no dispositivo.',
    };
  }

  let capturedEncoding: number[];
  try {
    capturedEncoding = await createOfflineFaceEncoding(photoUri, photoBase64);
  } catch (error: any) {
    const message = error?.message || 'Falha ao processar a biometria facial no dispositivo.';
    return {
      integrante: null,
      confianca: 0,
      totalCached: active.length,
      faceDetected: !isFaceDetectionError(message),
      reason: message,
    };
  }

  const ranked = active
    .map((integrante) => ({
      integrante,
      score: cosineSimilarity(integrante.face_encoding || [], capturedEncoding),
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const second = ranked[1];
  const margin = second ? best.score - second.score : 1;

  if (!best || best.score < MIN_FACE_MATCH_SCORE || margin < MIN_MATCH_MARGIN) {
    return {
      integrante: null,
      confianca: best?.score || 0,
      totalCached: active.length,
      faceDetected: true,
      reason:
        margin < MIN_MATCH_MARGIN
          ? 'A biometria ficou parecida com mais de um integrante. Refaca a captura com o rosto centralizado.'
          : `O rosto nao conferiu com as biometrias salvas neste dispositivo. Confianca: ${Math.round((best?.score || 0) * 100)}%.`,
    };
  }

  return {
    integrante: best.integrante,
    confianca: Math.round(best.score * 1000) / 1000,
    totalCached: active.length,
    faceDetected: true,
  };
}

export function getOfflineFaceMatchThreshold(): number {
  return MIN_FACE_MATCH_SCORE;
}
