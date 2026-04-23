/**
 * Liveness Detection Utility
 *
 * Anti-spoofing measures to reduce clock-in attempts with photos or videos:
 * 1. Random challenge prompts.
 * 2. Two-frame comparison to reject static images.
 * 3. Basic quality checks to reject low-quality or repetitive captures.
 */

export const LIVENESS_CHALLENGES = [
  { id: 'blink', instruction: 'Pisque os olhos', icon: 'eye-off-outline' as const },
  { id: 'smile', instruction: 'Sorria', icon: 'happy-outline' as const },
  { id: 'turn_left', instruction: 'Vire levemente a cabeca para esquerda', icon: 'arrow-back-outline' as const },
  { id: 'turn_right', instruction: 'Vire levemente a cabeca para direita', icon: 'arrow-forward-outline' as const },
  { id: 'nod', instruction: 'Incline a cabeca para baixo', icon: 'arrow-down-outline' as const },
];

export function getRandomChallenge() {
  const index = Math.floor(Math.random() * LIVENESS_CHALLENGES.length);
  return LIVENESS_CHALLENGES[index];
}

export function compareImageSimilarity(base64_1: string, base64_2: string): number {
  try {
    const normalized1 = base64_1.includes(',') ? base64_1.split(',')[1] : base64_1;
    const normalized2 = base64_2.includes(',') ? base64_2.split(',')[1] : base64_2;
    const sample1 = normalized1.substring(0, 12000);
    const sample2 = normalized2.substring(0, 12000);

    if (sample1.length === 0 || sample2.length === 0) return 0;

    let matches = 0;
    const minLen = Math.min(sample1.length, sample2.length);

    for (let i = 0; i < minLen; i++) {
      if (sample1[i] === sample2[i]) {
        matches++;
      }
    }

    return matches / minLen;
  } catch (e) {
    console.error('Error comparing images:', e);
    return 0;
  }
}

export function analyzeImageAuthenticity(base64Image: string): {
  isLikelySpoofed: boolean;
  confidence: number;
  reason: string;
} {
  try {
    const normalized = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;

    if (normalized.length < 20000) {
      return {
        isLikelySpoofed: true,
        confidence: 0.75,
        reason: 'Imagem muito pequena ou com baixa qualidade',
      };
    }

    const sample = normalized.substring(1000, 7000);
    const uniqueChars = new Set(sample).size;
    const charDiversity = uniqueChars / Math.min(sample.length, 64);

    if (charDiversity < 0.3) {
      return {
        isLikelySpoofed: true,
        confidence: 0.6,
        reason: 'Padrao de imagem suspeito',
      };
    }

    const paddingRatio = (normalized.match(/=/g)?.length || 0) / normalized.length;
    if (paddingRatio > 0.02) {
      return {
        isLikelySpoofed: true,
        confidence: 0.55,
        reason: 'Captura com codificacao suspeita',
      };
    }

    return {
      isLikelySpoofed: false,
      confidence: 0.8,
      reason: 'Imagem aparenta ser autentica',
    };
  } catch {
    return {
      isLikelySpoofed: false,
      confidence: 0.5,
      reason: 'Não foi possível analisar',
    };
  }
}

export interface LivenessResult {
  passed: boolean;
  challengeCompleted: boolean;
  imageAuthenticityPassed: boolean;
  motionDetected: boolean;
  details: string;
}

export function verifyLiveness(
  frame1Base64: string,
  frame2Base64: string,
  challengeId: string
): LivenessResult {
  if (!challengeId) {
    return {
      passed: false,
      challengeCompleted: false,
      imageAuthenticityPassed: false,
      motionDetected: false,
      details: 'Desafio de vivacidade invalido.',
    };
  }

  const similarity = compareImageSimilarity(frame1Base64, frame2Base64);
  const motionDetected = similarity > 0.35 && similarity < 0.93;
  const authenticity = analyzeImageAuthenticity(frame2Base64);
  const passed = motionDetected && !authenticity.isLikelySpoofed;

  return {
    passed,
    challengeCompleted: motionDetected,
    imageAuthenticityPassed: !authenticity.isLikelySpoofed,
    motionDetected,
    details: passed
      ? 'Verificação de vivacidade aprovada'
      : !motionDetected
        ? 'Movimento insuficiente ou captura instável. Siga a instrução exibida em tempo real.'
        : authenticity.reason,
  };
}
