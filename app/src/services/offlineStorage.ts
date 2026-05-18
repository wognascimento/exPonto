import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

const LEGACY_KEYS = [
  '@offline_integrantes',
  '@offline_clientes',
  '@offline_funcoes',
  '@offline_face_encodings',
  '@offline_pending_apontamentos',
  '@offline_last_sync',
];

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
const MIN_FACE_ENCODING_SIZE = 16;
const OFFLINE_DB_NAME = 'ponto_offline_secure.db';
const LEGACY_OFFLINE_DB_NAME = 'ponto_offline.db';
const OFFLINE_DB_KEY = 'offline_db_encryption_key';
const SYNCED_HISTORY_RETENTION_DAYS = 120;
const SYNCED_REQUEST_RETENTION_DAYS = 60;
const SYNCED_CHANGE_RETENTION_DAYS = 30;
const APP_TABLES = [
  'clientes',
  'integrantes',
  'funcoes',
  'face_embeddings',
  'apontamentos_pendentes',
  'apontamentos_historico',
  'solicitacoes_ajuste_pendentes',
  'solicitacoes_ajuste_batida_pendentes',
  'integrantes_pendentes',
  'sync_metadata',
  'device_state',
];
const APP_DATA_TABLES = [
  'clientes',
  'integrantes',
  'funcoes',
  'face_embeddings',
  'apontamentos_pendentes',
  'apontamentos_historico',
  'solicitacoes_ajuste_pendentes',
  'solicitacoes_ajuste_batida_pendentes',
  'integrantes_pendentes',
  'device_state',
];

export interface OfflineApontamento {
  id: string;
  cliente_id: string;
  cliente_nome: string;
  integrante_id: string;
  integrante_nome: string;
  tipo: 'entrada' | 'saida';
  geolocalizacao: { latitude: number; longitude: number };
  biometria_facial: string;
  timestamp: string;
  synced: boolean;
  liveness_verified: boolean;
  offline_face_verified: boolean;
  offline_device_biometric_verified: boolean;
  localizacao_status?: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  solicitacao_ajuste_id?: string | null;
  cronograma_fase_id?: string | null;
  cronograma_fase_sigla?: string | null;
  dia_extra?: boolean;
  funcao_extra?: boolean;
  cronograma_status?: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  cronograma_excecao_id?: string | null;
  cronograma_justificativa?: string | null;
  manutencao_status?: 'aprovado' | 'pendente_aprovacao' | 'recusado';
  manutencao_excecao_id?: string | null;
}

export interface CachedIntegrante {
  id: string;
  nome: string;
  cpf: string;
  funcao_id: string;
  funcao_nome: string;
  biometria_facial: string | null;
  face_encoding: number[] | null;
  ativo: boolean;
}

export type PendingIntegranteAction = 'create' | 'update' | 'delete';

export interface PendingIntegranteChange {
  id: string;
  integrante_id: string;
  action: PendingIntegranteAction;
  payload: any;
  synced: boolean;
  created_at: string;
}

export interface PendingLocationAdjustment {
  id: string;
  cliente_id: string;
  status: 'pendente' | 'aprovado' | 'recusado';
  geolocalizacao_atual?: { latitude: number; longitude: number };
  nova_geolocalizacao: { latitude: number; longitude: number };
  synced: boolean;
  created_at: string;
}

export interface PendingBeatAdjustment {
  id: string;
  pending_key: string;
  request_id?: string | null;
  cliente_id: string;
  integrante_id: string;
  data: string;
  status: 'pendente' | 'aprovado' | 'recusado';
  synced: boolean;
  created_at: string;
  updated_at?: string;
}

export interface RemoteApontamentosCacheResult {
  received: number;
  inserted: number;
  ignored: number;
  totalApi?: number;
  userEmail?: string;
}

export interface SystemSettings {
  batida_impar_limite_hora: number;
}

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  batida_impar_limite_hora: 10,
};

function normalizeSystemSettings(settings?: Partial<SystemSettings> | null): SystemSettings {
  const hour = Number(settings?.batida_impar_limite_hora);
  return {
    batida_impar_limite_hora: Number.isFinite(hour) ? Math.min(23, Math.max(0, Math.round(hour))) : 10,
  };
}

function sanitizeIntegranteForOffline<T extends { biometria_facial?: string | null; face_encoding?: number[] | null }>(
  integrante: T
): T {
  return {
    ...integrante,
    biometria_facial: null,
  };
}

function isEncryptedOfflineDatabaseSupported(): boolean {
  return Platform.OS !== 'web';
}

function getRandomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;

  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function escapeSqlString(value: string): string {
  return value.replace(/'/g, "''");
}

function getDatabasePath(databaseName: string): string {
  const directory = SQLite.defaultDatabaseDirectory.replace(/\/+$/, '');
  return `${directory}/${databaseName.replace(/^\/+/, '')}`;
}

function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

async function getOrCreateOfflineDatabaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(OFFLINE_DB_KEY);
  if (existing) {
    return existing;
  }

  const created = getRandomHex(32);
  await SecureStore.setItemAsync(OFFLINE_DB_KEY, created, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return created;
}

async function applyOfflineDatabaseKey(db: SQLite.SQLiteDatabase, keyHex: string): Promise<void> {
  await db.execAsync(`PRAGMA key = "x'${keyHex}'";`);
}

async function getExistingAppTableCount(db: SQLite.SQLiteDatabase): Promise<number> {
  const placeholders = APP_TABLES.map(() => '?').join(', ');
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN (${placeholders})`,
    ...APP_TABLES
  );
  return Number(row?.count ?? 0);
}

async function getExistingAppDataCount(db: SQLite.SQLiteDatabase): Promise<number> {
  const existingTables = await db.getAllAsync<{ name: string }>(
    `SELECT name
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN (${APP_DATA_TABLES.map(() => '?').join(', ')})`,
    ...APP_DATA_TABLES
  );

  let totalRows = 0;
  for (const table of existingTables) {
    const row = await db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table.name}`);
    totalRows += Number(row?.count ?? 0);
  }

  return totalRows;
}

async function openEncryptedOfflineDatabase(keyHex: string): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(OFFLINE_DB_NAME);
  await applyOfflineDatabaseKey(db, keyHex);
  return db;
}

async function migrateLegacyOfflineDatabaseIfNeeded(keyHex: string): Promise<SQLite.SQLiteDatabase> {
  const encryptedDb = await openEncryptedOfflineDatabase(keyHex);
  const encryptedTableCount = await getExistingAppTableCount(encryptedDb);
  const legacyDb = await SQLite.openDatabaseAsync(LEGACY_OFFLINE_DB_NAME);
  const legacyTableCount = await getExistingAppTableCount(legacyDb);

  const encryptedDataCount = encryptedTableCount > 0 ? await getExistingAppDataCount(encryptedDb) : 0;
  const legacyDataCount = legacyTableCount > 0 ? await getExistingAppDataCount(legacyDb) : 0;

  if (encryptedDataCount > 0 || legacyDataCount === 0) {
    await legacyDb.closeAsync();
    return encryptedDb;
  }

  await encryptedDb.closeAsync();

  const encryptedDbPath = escapeSqlString(getDatabasePath(OFFLINE_DB_NAME));
  try {
    await legacyDb.execAsync(`
      ATTACH DATABASE '${encryptedDbPath}' AS encrypted KEY "x'${keyHex}'";
      SELECT sqlcipher_export('encrypted');
      DETACH DATABASE encrypted;
    `);
    const migratedDb = await openEncryptedOfflineDatabase(keyHex);
    const migratedTableCount = await getExistingAppTableCount(migratedDb);
    const migratedDataCount = migratedTableCount > 0 ? await getExistingAppDataCount(migratedDb) : 0;
    if (migratedDataCount === 0 && legacyDataCount > 0) {
      await migratedDb.closeAsync();
      throw new Error('Falha ao migrar o banco offline para a base criptografada.');
    }

    await SQLite.deleteDatabaseAsync(LEGACY_OFFLINE_DB_NAME);
    await legacyDb.closeAsync();
    return migratedDb;
  } catch (error) {
    console.warn('Falha ao migrar base offline criptografada. Mantendo a base legado ativa temporariamente.', error);
    return legacyDb;
  }
}

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = isEncryptedOfflineDatabaseSupported()
      ? getOrCreateOfflineDatabaseKey().then(migrateLegacyOfflineDatabaseIfNeeded)
      : SQLite.openDatabaseAsync(LEGACY_OFFLINE_DB_NAME);
  }

  const db = await dbPromise;
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS clientes (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS integrantes (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS funcoes (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS face_embeddings (
      integrante_id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      embedding TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS apontamentos_pendentes (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS apontamentos_historico (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      cliente_id TEXT NOT NULL,
      integrante_id TEXT NOT NULL,
      tipo TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS solicitacoes_ajuste_pendentes (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS solicitacoes_ajuste_batida_pendentes (
      id TEXT PRIMARY KEY NOT NULL,
      pending_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrantes_pendentes (
      id TEXT PRIMARY KEY NOT NULL,
      integrante_id TEXT NOT NULL,
      action TEXT NOT NULL,
      payload TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_metadata (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_state (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  return db;
}

function parsePayload<T>(rows: Array<{ payload: string }>): T[] {
  return rows.map((row) => JSON.parse(row.payload));
}

function itemTimestamp(item: any): number {
  const value = item?.updated_at || item?.created_at;
  const timestamp = value ? new Date(value).getTime() : 0;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function mergeIntegranteWithFaceEncoding<T extends { face_encoding?: number[] | null }>(
  integrante: T,
  facePayload?: { face_encoding?: number[] | null } | null
): T {
  if ((integrante.face_encoding?.length || 0) >= MIN_FACE_ENCODING_SIZE) {
    return integrante;
  }

  if ((facePayload?.face_encoding?.length || 0) < MIN_FACE_ENCODING_SIZE) {
    return integrante;
  }

  return {
    ...integrante,
    face_encoding: facePayload?.face_encoding ?? null,
  };
}

export async function cacheIntegrantes(data: any[]): Promise<void> {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      const pendingRows = await db.getAllAsync<{ integrante_id: string; action: PendingIntegranteAction }>(
        'SELECT DISTINCT integrante_id, action FROM integrantes_pendentes WHERE synced = 0'
      );
      const pendingIds = new Set(pendingRows.map((row) => row.integrante_id));
      const pendingDeleteIds = new Set(
        pendingRows.filter((row) => row.action === 'delete').map((row) => row.integrante_id)
      );
      const existingRows = await db.getAllAsync<{ id: string; payload: string; ativo: number; updated_at: string | null }>(
        'SELECT id, payload, ativo, updated_at FROM integrantes'
      );
      const faceRows = await db.getAllAsync<{ integrante_id: string; payload: string }>(
        'SELECT integrante_id, payload FROM face_embeddings WHERE ativo = 1'
      );
      const existingById = new Map(existingRows.map((row) => [row.id, row]));
      const faceById = new Map(
        faceRows.map((row) => [row.integrante_id, row.payload ? JSON.parse(row.payload) : null])
      );
      const localRows = existingRows.filter((row) => pendingIds.has(row.id));

      await db.runAsync('DELETE FROM integrantes');
      for (const item of data) {
        if (pendingDeleteIds.has(item.id)) {
          continue;
        }

        const local = existingById.get(item.id);
        const localPayload = local?.payload ? JSON.parse(local.payload) : null;
        const shouldKeepLocal =
          localPayload &&
          itemTimestamp(localPayload) > itemTimestamp(item) &&
          (
            pendingIds.has(item.id) ||
            (localPayload.face_encoding?.length || 0) >= MIN_FACE_ENCODING_SIZE ||
            false
          );
        const mergedPayload = shouldKeepLocal
          ? { ...item, ...localPayload, funcao_nome: item.funcao_nome ?? localPayload.funcao_nome }
          : item;
        const payload = sanitizeIntegranteForOffline(
          mergeIntegranteWithFaceEncoding(mergedPayload, faceById.get(mergedPayload.id))
        );

        await db.runAsync(
          'INSERT OR REPLACE INTO integrantes (id, payload, ativo, updated_at) VALUES (?, ?, ?, ?)',
          payload.id,
          JSON.stringify(payload),
          payload.ativo === false ? 0 : 1,
          payload.updated_at || payload.created_at || new Date().toISOString()
        );
      }

      for (const local of localRows) {
        const existsOnServer = data.some((item) => item.id === local.id);
        if (!existsOnServer && !pendingDeleteIds.has(local.id)) {
          await db.runAsync(
            'INSERT OR REPLACE INTO integrantes (id, payload, ativo, updated_at) VALUES (?, ?, ?, ?)',
            local.id,
            local.payload,
            local.ativo,
            local.updated_at || new Date().toISOString()
          );
        }
      }
    });
  } catch (e) {
    console.error('Error caching integrantes:', e);
  }
}

export async function upsertCachedIntegrante(item: any): Promise<void> {
  try {
    const db = await getDb();
    const payload = sanitizeIntegranteForOffline(item);
    await db.runAsync(
      'INSERT OR REPLACE INTO integrantes (id, payload, ativo, updated_at) VALUES (?, ?, ?, ?)',
      payload.id,
      JSON.stringify(payload),
      payload.ativo === false ? 0 : 1,
      payload.updated_at || payload.created_at || new Date().toISOString()
    );

    if ((payload.face_encoding?.length || 0) >= MIN_FACE_ENCODING_SIZE && payload.ativo !== false) {
      await db.runAsync(
        'INSERT OR REPLACE INTO face_embeddings (integrante_id, payload, embedding, ativo, updated_at) VALUES (?, ?, ?, ?, ?)',
        payload.id,
        JSON.stringify(payload),
        JSON.stringify(payload.face_encoding),
        1,
        payload.updated_at || payload.created_at || new Date().toISOString()
      );
    } else {
      await db.runAsync('DELETE FROM face_embeddings WHERE integrante_id = ?', payload.id);
    }
  } catch (e) {
    console.error('Error upserting cached integrante:', e);
  }
}

export async function removeCachedIntegrante(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM integrantes WHERE id = ?', id);
      await db.runAsync('DELETE FROM face_embeddings WHERE integrante_id = ?', id);
    });
  } catch (e) {
    console.error('Error removing cached integrante:', e);
  }
}

export async function addPendingIntegranteChange(change: PendingIntegranteChange): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO integrantes_pendentes
        (id, integrante_id, action, payload, synced, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      change.id,
      change.integrante_id,
      change.action,
      JSON.stringify(change.payload),
      change.synced ? 1 : 0,
      change.created_at
    );
  } catch (e) {
    console.error('Error adding pending integrante change:', e);
  }
}

export async function getPendingIntegranteChanges(): Promise<PendingIntegranteChange[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: string;
      integrante_id: string;
      action: PendingIntegranteAction;
      payload: string;
      synced: number;
      created_at: string;
    }>('SELECT id, integrante_id, action, payload, synced, created_at FROM integrantes_pendentes WHERE synced = 0 ORDER BY created_at');

    return rows.map((row) => ({
      id: row.id,
      integrante_id: row.integrante_id,
      action: row.action,
      payload: JSON.parse(row.payload),
      synced: row.synced === 1,
      created_at: row.created_at,
    }));
  } catch (e) {
    console.error('Error reading pending integrante changes:', e);
    return [];
  }
}

export async function markIntegranteChangeSynced(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync('UPDATE integrantes_pendentes SET synced = 1 WHERE id = ?', id);
  } catch (e) {
    console.error('Error marking integrante change synced:', e);
  }
}

export async function clearSyncedIntegranteChanges(): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync('DELETE FROM integrantes_pendentes WHERE synced = 1');
  } catch (e) {
    console.error('Error clearing synced integrante changes:', e);
  }
}

export async function getCachedIntegrantes(): Promise<any[]> {
  try {
    const db = await getDb();
    const [rows, faceRows] = await Promise.all([
      db.getAllAsync<{ payload: string }>('SELECT payload FROM integrantes ORDER BY json_extract(payload, "$.nome")'),
      db.getAllAsync<{ integrante_id: string; payload: string }>(
        'SELECT integrante_id, payload FROM face_embeddings WHERE ativo = 1'
      ),
    ]);
    const faceById = new Map(
      faceRows.map((row) => [row.integrante_id, row.payload ? JSON.parse(row.payload) : null])
    );
    return parsePayload(rows).map((integrante: any) =>
      mergeIntegranteWithFaceEncoding(integrante, faceById.get(integrante.id))
    );
  } catch (e) {
    console.error('Error reading cached integrantes:', e);
    return [];
  }
}

export async function cacheClientes(data: any[]): Promise<void> {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM clientes');
      for (const item of data) {
        await db.runAsync(
          'INSERT OR REPLACE INTO clientes (id, payload, updated_at) VALUES (?, ?, ?)',
          item.id,
          JSON.stringify(item),
          item.updated_at || item.created_at || new Date().toISOString()
        );
      }
    });
  } catch (e) {
    console.error('Error caching clientes:', e);
  }
}

export async function getCachedClientes(): Promise<any[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM clientes ORDER BY json_extract(payload, "$.nome")');
    return parsePayload(rows);
  } catch (e) {
    console.error('Error reading cached clientes:', e);
    return [];
  }
}

export async function upsertCachedCliente(item: any): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      'INSERT OR REPLACE INTO clientes (id, payload, updated_at) VALUES (?, ?, ?)',
      item.id,
      JSON.stringify(item),
      item.updated_at || item.created_at || new Date().toISOString()
    );
  } catch (e) {
    console.error('Error upserting cached cliente:', e);
  }
}

export async function addPendingLocationAdjustment(adjustment: PendingLocationAdjustment): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      'INSERT OR REPLACE INTO solicitacoes_ajuste_pendentes (id, payload, synced, created_at) VALUES (?, ?, ?, ?)',
      adjustment.id,
      JSON.stringify(adjustment),
      adjustment.synced ? 1 : 0,
      adjustment.created_at
    );
  } catch (e) {
    console.error('Error adding pending location adjustment:', e);
  }
}

export async function getPendingLocationAdjustmentForCliente(clienteId: string): Promise<PendingLocationAdjustment | null> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ payload: string }>(
      `SELECT payload
       FROM solicitacoes_ajuste_pendentes
       WHERE json_extract(payload, '$.cliente_id') = ?
         AND json_extract(payload, '$.status') = 'pendente'
       ORDER BY created_at DESC
       LIMIT 1`,
      clienteId
    );
    return row?.payload ? JSON.parse(row.payload) : null;
  } catch (e) {
    console.error('Error reading pending location adjustment:', e);
    return null;
  }
}

export async function updateLocationAdjustmentStatus(id: string, status: PendingLocationAdjustment['status']): Promise<void> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM solicitacoes_ajuste_pendentes WHERE id = ?',
      id
    );
    const payload = row?.payload ? JSON.parse(row.payload) : null;
    if (!payload) return;

    await db.runAsync(
      'UPDATE solicitacoes_ajuste_pendentes SET payload = ?, synced = 1 WHERE id = ?',
      JSON.stringify({ ...payload, status, synced: true, updated_at: new Date().toISOString() }),
      id
    );
  } catch (e) {
    console.error('Error updating location adjustment status:', e);
  }
}

export async function addPendingBeatAdjustment(adjustment: PendingBeatAdjustment): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO solicitacoes_ajuste_batida_pendentes
        (id, pending_key, payload, synced, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      adjustment.id,
      adjustment.pending_key,
      JSON.stringify(adjustment),
      adjustment.synced ? 1 : 0,
      adjustment.created_at
    );
  } catch (e) {
    console.error('Error adding pending beat adjustment:', e);
  }
}

export async function getPendingBeatAdjustments(): Promise<PendingBeatAdjustment[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>(
      'SELECT payload FROM solicitacoes_ajuste_batida_pendentes ORDER BY created_at DESC'
    );
    return parsePayload<PendingBeatAdjustment>(rows);
  } catch (e) {
    console.error('Error reading pending beat adjustments:', e);
    return [];
  }
}

export async function updatePendingBeatAdjustmentStatus(
  pendingKey: string,
  status: PendingBeatAdjustment['status'],
  requestId?: string | null
): Promise<void> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM solicitacoes_ajuste_batida_pendentes WHERE pending_key = ? ORDER BY created_at DESC LIMIT 1',
      pendingKey
    );
    const payload = row?.payload ? JSON.parse(row.payload) : null;
    if (!payload) return;

    const nextPayload: PendingBeatAdjustment = {
      ...payload,
      status,
      synced: status !== 'pendente',
      request_id: requestId ?? payload.request_id ?? null,
      updated_at: new Date().toISOString(),
    };

    await db.runAsync(
      `UPDATE solicitacoes_ajuste_batida_pendentes
          SET payload = ?, synced = ?
        WHERE pending_key = ?`,
      JSON.stringify(nextPayload),
      nextPayload.synced ? 1 : 0,
      pendingKey
    );
  } catch (e) {
    console.error('Error updating pending beat adjustment status:', e);
  }
}

export async function updatePendingBeatAdjustmentStatusByRequestId(
  requestId: string,
  status: PendingBeatAdjustment['status']
): Promise<void> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ payload: string }>(
      `SELECT payload
         FROM solicitacoes_ajuste_batida_pendentes
        WHERE json_extract(payload, '$.request_id') = ?
        ORDER BY created_at DESC
        LIMIT 1`,
      requestId
    );
    const payload = row?.payload ? JSON.parse(row.payload) : null;
    if (!payload) return;

    const nextPayload: PendingBeatAdjustment = {
      ...payload,
      status,
      synced: status !== 'pendente',
      updated_at: new Date().toISOString(),
    };

    await db.runAsync(
      `UPDATE solicitacoes_ajuste_batida_pendentes
          SET payload = ?, synced = ?
        WHERE json_extract(payload, '$.request_id') = ?`,
      JSON.stringify(nextPayload),
      nextPayload.synced ? 1 : 0,
      requestId
    );
  } catch (e) {
    console.error('Error updating pending beat adjustment by request id:', e);
  }
}

export async function cacheFuncoes(data: any[]): Promise<void> {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM funcoes');
      for (const item of data) {
        await db.runAsync(
          'INSERT OR REPLACE INTO funcoes (id, payload, updated_at) VALUES (?, ?, ?)',
          item.id,
          JSON.stringify(item),
          item.updated_at || item.created_at || new Date().toISOString()
        );
      }
    });
  } catch (e) {
    console.error('Error caching funcoes:', e);
  }
}

export async function getCachedFuncoes(): Promise<any[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM funcoes ORDER BY json_extract(payload, "$.funcao")');
    return parsePayload(rows);
  } catch (e) {
    console.error('Error reading cached funcoes:', e);
    return [];
  }
}

export async function cacheFaceEncodings(integrantes: CachedIntegrante[]): Promise<void> {
  try {
    const db = await getDb();
    const withFaces = integrantes
      .map((integrante) => sanitizeIntegranteForOffline(integrante))
      .filter((i) => (i.face_encoding?.length || 0) >= MIN_FACE_ENCODING_SIZE && i.ativo);
    await db.withTransactionAsync(async () => {
      const existingRows = await db.getAllAsync<{
        integrante_id: string;
        payload: string;
        updated_at: string | null;
      }>('SELECT integrante_id, payload, updated_at FROM face_embeddings WHERE ativo = 1');
      const integranteRows = await db.getAllAsync<{ id: string; payload: string; ativo: number }>(
        'SELECT id, payload, ativo FROM integrantes'
      );
      const existingById = new Map(existingRows.map((row) => [row.integrante_id, row]));
      const integranteById = new Map(integranteRows.map((row) => [row.id, row]));

      for (const item of withFaces) {
        const existing = existingById.get(item.id);
        const existingPayload = existing?.payload ? JSON.parse(existing.payload) : null;
        if (existingPayload && itemTimestamp(existingPayload) > itemTimestamp(item)) {
          continue;
        }

        await db.runAsync(
          'INSERT OR REPLACE INTO face_embeddings (integrante_id, payload, embedding, ativo, updated_at) VALUES (?, ?, ?, ?, ?)',
          item.id,
          JSON.stringify(item),
          JSON.stringify(item.face_encoding),
          item.ativo === false ? 0 : 1,
          (item as any).updated_at || (item as any).created_at || new Date().toISOString()
        );

        const integranteRow = integranteById.get(item.id);
        if (integranteRow?.payload) {
          const integrantePayload = sanitizeIntegranteForOffline(
            mergeIntegranteWithFaceEncoding(JSON.parse(integranteRow.payload), item)
          );
          await db.runAsync(
            'INSERT OR REPLACE INTO integrantes (id, payload, ativo, updated_at) VALUES (?, ?, ?, ?)',
            integrantePayload.id,
            JSON.stringify(integrantePayload),
            integrantePayload.ativo === false ? 0 : 1,
            (integrantePayload as any).updated_at || (integrantePayload as any).created_at || new Date().toISOString()
          );
        }
      }
    });
  } catch (e) {
    console.error('Error caching face encodings:', e);
  }
}

export async function getCachedFaceEncodings(): Promise<CachedIntegrante[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM face_embeddings WHERE ativo = 1');
    return parsePayload<CachedIntegrante>(rows);
  } catch (e) {
    console.error('Error reading cached face encodings:', e);
    return [];
  }
}

export async function addPendingApontamento(apontamento: OfflineApontamento): Promise<void> {
  try {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'INSERT OR REPLACE INTO apontamentos_pendentes (id, payload, synced, timestamp) VALUES (?, ?, ?, ?)',
        apontamento.id,
        JSON.stringify(apontamento),
        apontamento.synced ? 1 : 0,
        apontamento.timestamp
      );
      await upsertApontamentoHistorico(db, apontamento);
    });
  } catch (e) {
    console.error('Error adding pending apontamento:', e);
  }
}

async function upsertApontamentoHistorico(db: SQLite.SQLiteDatabase, apontamento: OfflineApontamento): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO apontamentos_historico
      (id, payload, cliente_id, integrante_id, tipo, timestamp, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    apontamento.id,
    JSON.stringify(apontamento),
    apontamento.cliente_id,
    apontamento.integrante_id,
    apontamento.tipo,
    apontamento.timestamp,
    apontamento.synced ? 1 : 0
  );
}

export async function addApontamentoHistorico(apontamento: OfflineApontamento): Promise<void> {
  try {
    const db = await getDb();
    await upsertApontamentoHistorico(db, apontamento);
  } catch (e) {
    console.error('Error adding apontamento historico:', e);
  }
}

function toOfflineApontamentoFromApi(item: any): OfflineApontamento {
  const biometriaVerificada = item.biometria_verificada === true;
  return {
    id: item.id,
    cliente_id: item.cliente_id,
    cliente_nome: item.cliente_nome || '',
    integrante_id: item.integrante_id,
    integrante_nome: item.integrante_nome || '',
    tipo: item.tipo,
    geolocalizacao: item.geolocalizacao || { latitude: 0, longitude: 0 },
    biometria_facial: '',
    timestamp: item.timestamp,
    synced: true,
    liveness_verified: biometriaVerificada,
    offline_face_verified: biometriaVerificada,
    offline_device_biometric_verified: biometriaVerificada,
    localizacao_status: item.localizacao_status || 'aprovado',
    solicitacao_ajuste_id: item.solicitacao_ajuste_id || null,
    cronograma_fase_id: item.cronograma_fase_id || null,
    cronograma_fase_sigla: item.cronograma_fase_sigla || null,
    dia_extra: item.dia_extra === true,
    funcao_extra: item.funcao_extra === true,
    cronograma_status: item.cronograma_status || 'aprovado',
    cronograma_excecao_id: item.cronograma_excecao_id || null,
    cronograma_justificativa: item.cronograma_justificativa || null,
    manutencao_status: item.manutencao_status || 'aprovado',
    manutencao_excecao_id: item.manutencao_excecao_id || null,
  };
}

function sameApontamento(a: OfflineApontamento, b: OfflineApontamento): boolean {
  return a.cliente_id === b.cliente_id
    && a.integrante_id === b.integrante_id
    && a.tipo === b.tipo
    && new Date(a.timestamp).getTime() === new Date(b.timestamp).getTime();
}

export async function cacheRemoteApontamentos(data: any[]): Promise<RemoteApontamentosCacheResult> {
  const db = await getDb();
  let inserted = 0;
  let ignored = 0;
  await db.withTransactionAsync(async () => {
    const existingRows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM apontamentos_historico');
    const existing = parsePayload<OfflineApontamento>(existingRows);

    for (const item of data) {
      if (!item?.id || !item?.cliente_id || !item?.integrante_id || !item?.tipo || !item?.timestamp) {
        ignored++;
        continue;
      }

      const apontamento = toOfflineApontamentoFromApi(item);
      if (existing.some((row) => row.id === apontamento.id || sameApontamento(row, apontamento))) {
        ignored++;
        continue;
      }

      await upsertApontamentoHistorico(db, apontamento);
      existing.push(apontamento);
      inserted++;
    }
  });
  return { received: data.length, inserted, ignored };
}

export async function getApontamentosHistorico(clienteId: string, dataInicio?: string, dataFim?: string): Promise<OfflineApontamento[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>(
      `SELECT payload
       FROM apontamentos_historico
       WHERE cliente_id = ?
         AND (? IS NULL OR timestamp >= ?)
         AND (? IS NULL OR timestamp < ?)
       ORDER BY timestamp DESC`,
      clienteId,
      dataInicio ?? null,
      dataInicio ?? null,
      dataFim ?? null,
      dataFim ?? null
    );
    return parsePayload<OfflineApontamento>(rows);
  } catch (e) {
    console.error('Error reading apontamentos historico:', e);
    return [];
  }
}

export async function getPendingApontamentos(): Promise<OfflineApontamento[]> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM apontamentos_pendentes ORDER BY timestamp');
    return parsePayload<OfflineApontamento>(rows);
  } catch (e) {
    console.error('Error reading pending apontamentos:', e);
    return [];
  }
}

export async function removePendingApontamento(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync('DELETE FROM apontamentos_pendentes WHERE id = ?', id);
  } catch (e) {
    console.error('Error removing pending apontamento:', e);
  }
}

export async function clearSyncedApontamentos(): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync('DELETE FROM apontamentos_pendentes WHERE synced = 1');
  } catch (e) {
    console.error('Error clearing synced apontamentos:', e);
  }
}

export async function markApontamentoSynced(id: string, serverData?: Partial<OfflineApontamento> & { server_id?: string | null }): Promise<void> {
  try {
    const existing = (await getPendingApontamentos()).find((item) => item.id === id);
    const updated = existing ? {
      ...existing,
      ...serverData,
      id: serverData?.server_id || existing.id,
      synced: true,
    } : null;
    const db = await getDb();
    await db.runAsync(
      'UPDATE apontamentos_pendentes SET synced = 1, payload = COALESCE(?, payload) WHERE id = ?',
      updated ? JSON.stringify(updated) : null,
      id
    );
    if (updated) {
      await upsertApontamentoHistorico(db, updated);
    } else {
      await db.runAsync('UPDATE apontamentos_historico SET synced = 1 WHERE id = ?', id);
    }
  } catch (e) {
    console.error('Error marking apontamento synced:', e);
  }
}

export async function updateApontamentosLocationStatusForSolicitacao(
  solicitacaoId: string,
  status: 'aprovado' | 'recusado'
): Promise<void> {
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ id: string; payload: string }>(
      `SELECT id, payload
       FROM apontamentos_historico
       WHERE json_extract(payload, '$.solicitacao_ajuste_id') = ?`,
      solicitacaoId
    );

    await db.withTransactionAsync(async () => {
      for (const row of rows) {
        const payload = JSON.parse(row.payload) as OfflineApontamento;
        const updated = { ...payload, localizacao_status: status };
        await db.runAsync(
          'UPDATE apontamentos_historico SET payload = ?, synced = ? WHERE id = ?',
          JSON.stringify(updated),
          status === 'aprovado' && payload.synced ? 1 : 0,
          row.id
        );
        await db.runAsync(
          'UPDATE apontamentos_pendentes SET payload = ?, synced = ? WHERE id = ?',
          JSON.stringify({ ...updated, synced: status === 'aprovado' ? payload.synced : false }),
          status === 'aprovado' && payload.synced ? 1 : 0,
          row.id
        );
      }

      await db.runAsync(
        `DELETE FROM apontamentos_pendentes
         WHERE json_extract(payload, '$.solicitacao_ajuste_id') = ?
           AND json_extract(payload, '$.localizacao_status') = 'recusado'`,
        solicitacaoId
      );
    });
  } catch (e) {
    console.error('Error updating apontamentos location status:', e);
  }
}

export async function setLastSync(date: Date): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      'INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)',
      'last_sync',
      date.toISOString()
    );
  } catch (e) {
    console.error('Error setting last sync:', e);
  }
}

export async function setSystemSettings(settings: Partial<SystemSettings>): Promise<void> {
  try {
    const db = await getDb();
    const normalized = normalizeSystemSettings(settings);
    await db.runAsync(
      'INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)',
      'system_settings',
      JSON.stringify(normalized)
    );
  } catch (e) {
    console.error('Error saving system settings:', e);
  }
}

export async function getSystemSettings(): Promise<SystemSettings> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM sync_metadata WHERE key = ?',
      'system_settings'
    );
    if (!row?.value) return DEFAULT_SYSTEM_SETTINGS;
    return normalizeSystemSettings(JSON.parse(row.value));
  } catch (e) {
    console.error('Error reading system settings:', e);
    return DEFAULT_SYSTEM_SETTINGS;
  }
}

export async function getLastSync(): Promise<Date | null> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_metadata WHERE key = ?', 'last_sync');
    return row?.value ? new Date(row.value) : null;
  } catch (e) {
    console.error('Error reading last sync:', e);
    return null;
  }
}

export async function isOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === true;
  } catch (e) {
    return false;
  }
}

export async function clearAllCache(): Promise<void> {
  try {
    const db = await getDb();
    await db.execAsync(`
      DELETE FROM clientes;
      DELETE FROM integrantes;
      DELETE FROM funcoes;
      DELETE FROM face_embeddings;
      DELETE FROM apontamentos_pendentes;
      DELETE FROM apontamentos_historico;
      DELETE FROM integrantes_pendentes;
      DELETE FROM solicitacoes_ajuste_pendentes;
      DELETE FROM solicitacoes_ajuste_batida_pendentes;
      DELETE FROM sync_metadata;
      DELETE FROM device_state;
    `);
    await AsyncStorage.multiRemove(LEGACY_KEYS);
  } catch (e) {
    console.error('Error clearing cache:', e);
  }
}

export async function purgeOfflineRetentionData(): Promise<void> {
  try {
    const db = await getDb();
    const syncedHistoryCutoff = isoDaysAgo(SYNCED_HISTORY_RETENTION_DAYS);
    const syncedRequestCutoff = isoDaysAgo(SYNCED_REQUEST_RETENTION_DAYS);
    const syncedChangeCutoff = isoDaysAgo(SYNCED_CHANGE_RETENTION_DAYS);

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'DELETE FROM apontamentos_historico WHERE synced = 1 AND timestamp < ?',
        syncedHistoryCutoff
      );
      await db.runAsync(
        'DELETE FROM apontamentos_pendentes WHERE synced = 1 AND timestamp < ?',
        syncedHistoryCutoff
      );
      await db.runAsync(
        'DELETE FROM solicitacoes_ajuste_pendentes WHERE synced = 1 AND created_at < ?',
        syncedRequestCutoff
      );
      await db.runAsync(
        'DELETE FROM solicitacoes_ajuste_batida_pendentes WHERE synced = 1 AND created_at < ?',
        syncedRequestCutoff
      );
      await db.runAsync(
        'DELETE FROM integrantes_pendentes WHERE synced = 1 AND created_at < ?',
        syncedChangeCutoff
      );
    });
  } catch (e) {
    console.error('Error purging offline retention data:', e);
  }
}
