import AsyncStorage from '@react-native-async-storage/async-storage';

export type SpoolWeightPreference = {
  tarePresetId: string;
  extraPresetId: string;
  reserveWeight: number;
};

export type LocalPreset = {
  id: string;
  name: string;
  grams: number;
  brand?: string;
  type?: string;
};

export type LocalPresetOverride = {
  name: string;
  grams: number;
  brand?: string;
  type?: string;
};

export type LocalColor = {
  name: string;
  hex: string;
};

export type AppPreferences = {
  schemaVersion: 1;
  forceRfidEdit: boolean;
  defaultTarePresetId: string;
  defaultExtraPresetId: string;
  customBrands: string[];
  customTypes: Record<string, string[]>;
  customColors: LocalColor[];
  customTypeColors: Record<string, LocalColor[]>;
  typeTareDefaults: Record<string, string>;
  customTarePresets: LocalPreset[];
  customExtraPresets: LocalPreset[];
  tarePresetOverrides: Record<string, LocalPresetOverride>;
  extraPresetOverrides: Record<string, LocalPresetOverride>;
  hiddenBrands: string[];
  hiddenTypes: string[];
  hiddenColors: string[];
  hiddenTarePresetIds: string[];
  hiddenExtraPresetIds: string[];
  spoolWeights: Record<string, SpoolWeightPreference>;
};

const STORAGE_KEY = 'yuliang-preferences-v1';
let saveQueue: Promise<void> = Promise.resolve();
const listeners = new Set<(preferences: AppPreferences) => void>();

export const defaultPreferences: AppPreferences = {
  schemaVersion: 1,
  forceRfidEdit: false,
  defaultTarePresetId: 'generic-200',
  defaultExtraPresetId: 'extra-none',
  customBrands: [],
  customTypes: {},
  customColors: [],
  customTypeColors: {},
  typeTareDefaults: {},
  customTarePresets: [],
  customExtraPresets: [],
  tarePresetOverrides: {},
  extraPresetOverrides: {},
  hiddenBrands: [],
  hiddenTypes: [],
  hiddenColors: [],
  hiddenTarePresetIds: [],
  hiddenExtraPresetIds: [],
  spoolWeights: {},
};

export function spoolWeightPreferenceKey(owner: string, spoolId: number) {
  return JSON.stringify([owner, spoolId]);
}

export function getSpoolWeightPreference(
  preferences: AppPreferences,
  owner: string,
  spoolId: number,
) {
  // Unscoped legacy records cannot be reliably attributed to an account.
  return preferences.spoolWeights[spoolWeightPreferenceKey(owner, spoolId)];
}

// Backups use bare spool IDs only. Never include other accounts or their storage keys.
export function exportPreferences(prefs: AppPreferences, owner: string): AppPreferences {
  const spoolWeights: AppPreferences['spoolWeights'] = {};
  for (const [key, value] of Object.entries(prefs.spoolWeights)) {
    let parts: unknown;
    try { parts = JSON.parse(key); } catch { continue; }
    if (Array.isArray(parts) && parts[0] === owner && Number.isSafeInteger(parts[1])) {
      spoolWeights[String(parts[1])] = value;
    }
  }
  return { ...prefs, spoolWeights };
}

// Old numeric IDs carry no ownership information. Only bind after explicit confirmation.
export function bindSpoolWeights(prefs: AppPreferences, owner: string, ids: number[]) {
  const spoolWeights = { ...prefs.spoolWeights };
  for (const id of ids) {
    const legacy = spoolWeights[String(id)];
    if (!legacy) continue;
    const key = spoolWeightPreferenceKey(owner, id);
    if (spoolWeights[key]) continue;
    spoolWeights[key] = legacy;
    delete spoolWeights[String(id)];
  }
  return { ...prefs, spoolWeights };
}

function unique(values: unknown) {
  return Array.isArray(values)
    ? [...new Set(values.filter((value): value is string => typeof value === 'string'))]
    : [];
}

function normalizeDefaultTarePresetId(value: unknown) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (
    id &&
    !['bambu-160', 'sunlu-200', 'esun-220', 'polymaker-200'].includes(id)
  ) {
    return id;
  }
  return 'generic-200';
}

export function normalizePreferences(value: unknown): AppPreferences {
  if (!value || typeof value !== 'object') return { ...defaultPreferences };
  const raw = value as Partial<AppPreferences>;
  const tareAliases = new Map<string, string>();
  const extraAliases = new Map<string, string>();
  const customTarePresets = normalizePresets(raw.customTarePresets, tareAliases);
  const customExtraPresets = normalizePresets(raw.customExtraPresets, extraAliases);
  const tareId = (id: string) => tareAliases.get(id) || id;
  const extraId = (id: string) => extraAliases.get(id) || id;
  return {
    schemaVersion: 1,
    forceRfidEdit: Boolean(raw.forceRfidEdit),
    defaultTarePresetId: tareId(normalizeDefaultTarePresetId(raw.defaultTarePresetId)),
    defaultExtraPresetId: extraId(
      typeof raw.defaultExtraPresetId === 'string'
        ? raw.defaultExtraPresetId
        : defaultPreferences.defaultExtraPresetId,
    ),
    customBrands: unique(raw.customBrands),
    customTypes:
      raw.customTypes && typeof raw.customTypes === 'object'
        ? Object.fromEntries(
            Object.entries(raw.customTypes).map(([key, items]) => [key, unique(items)]),
          )
        : {},
    customColors: normalizeColors(raw.customColors),
    customTypeColors: normalizeTypeColors(raw.customTypeColors),
    typeTareDefaults:
      raw.typeTareDefaults && typeof raw.typeTareDefaults === 'object'
        ? Object.fromEntries(
            Object.entries(raw.typeTareDefaults)
              .filter(([, value]) => typeof value === 'string')
              .map(([key, value]) => [key, tareId(value as string)]),
          )
        : {},
    customTarePresets,
    customExtraPresets,
    tarePresetOverrides: Object.fromEntries(
      Object.entries(normalizePresetOverrides(raw.tarePresetOverrides)).map(
        ([id, override]) => [tareId(id), override],
      ),
    ),
    extraPresetOverrides: Object.fromEntries(
      Object.entries(normalizePresetOverrides(raw.extraPresetOverrides)).map(
        ([id, override]) => [extraId(id), override],
      ),
    ),
    hiddenBrands: unique(raw.hiddenBrands),
    hiddenTypes: unique(raw.hiddenTypes),
    hiddenColors: unique(raw.hiddenColors),
    hiddenTarePresetIds: unique(unique(raw.hiddenTarePresetIds).map(tareId)).filter(
      (id) =>
        id !== 'generic-200' &&
        !['bambu-160', 'sunlu-200', 'esun-220', 'polymaker-200'].includes(id),
    ),
    hiddenExtraPresetIds: unique(unique(raw.hiddenExtraPresetIds).map(extraId)),
    spoolWeights:
      raw.spoolWeights && typeof raw.spoolWeights === 'object'
        ? Object.fromEntries(
            Object.entries(raw.spoolWeights)
              .filter(([, value]) => value && typeof value === 'object')
              .map(([key, value]) => [
                key,
                {
                  tarePresetId: tareId(String(
                    (value as SpoolWeightPreference).tarePresetId || '',
                  )),
                  extraPresetId: extraId(String(
                    (value as SpoolWeightPreference).extraPresetId || '',
                  )),
                  reserveWeight: Math.max(
                    0,
                    Math.min(
                      10000,
                      Math.round(
                        Number((value as SpoolWeightPreference).reserveWeight || 0),
                      ) || 0,
                    ),
                  ),
                },
              ])
              .filter(
                ([, value]) =>
                  (value as SpoolWeightPreference).tarePresetId &&
                  (value as SpoolWeightPreference).extraPresetId,
              ),
          )
        : {},
  };
}

export function syncablePreferences(preferences: AppPreferences, owner: string): AppPreferences {
  return {
    ...exportPreferences(preferences, owner),
    forceRfidEdit: false,
  };
}

export function restoreCloudPreferences(value: unknown, local: AppPreferences, owner: string): AppPreferences {
  const remote = normalizePreferences(value);
  const legacyIds = Object.keys(remote.spoolWeights)
    .filter(key => /^\d+$/.test(key))
    .map(Number)
    .filter(Number.isSafeInteger);
  return {
    ...bindSpoolWeights(remote, owner, legacyIds),
    forceRfidEdit: local.forceRfidEdit,
  };
}

function normalizePresets(
  value: unknown,
  aliases: Map<string, string>,
): LocalPreset[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, LocalPreset>();
  value
    .filter((preset) => preset && typeof preset === 'object')
    .map((preset) => {
      const grams = Math.round(Number(preset.grams || 0));
      return {
        id: String(
          preset.id ||
            `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ),
        name: String(preset.name || ''),
        grams: Number.isFinite(grams) ? grams : 0,
        brand: String(preset.brand || '').trim() || undefined,
        type: String(preset.type || '').trim() || undefined,
      };
    })
    .filter(
      (preset) => preset.name && preset.grams >= 0 && preset.grams <= 20000,
    )
    .forEach((preset) => byId.set(preset.id, preset));
  const identities = new Map<string, string>();
  return [...byId.values()].filter((preset) => {
    const identity = JSON.stringify([
      preset.name.trim().toLocaleLowerCase(),
      preset.grams,
      preset.brand?.toLocaleLowerCase() || '',
      preset.type?.toLocaleLowerCase() || '',
    ]);
    const canonicalId = identities.get(identity);
    if (canonicalId) {
      aliases.set(preset.id, canonicalId);
      return false;
    }
    identities.set(identity, preset.id);
    return true;
  });
}

function normalizeColors(value: unknown): LocalColor[] {
  if (!Array.isArray(value)) return [];
  const byIdentity = new Map<string, LocalColor>();
  value
    .filter((color) => color && typeof color === 'object')
    .map((color) => ({
      name: String(color.name || '').trim(),
      hex: String(color.hex || '').toUpperCase(),
    }))
    .filter((color) => color.name && /^#[0-9A-F]{6}$/.test(color.hex))
    .forEach((color) => {
      byIdentity.set(
        `${color.name.toLocaleLowerCase()}|${color.hex}`,
        color,
      );
    });
  return [...byIdentity.values()];
}

function normalizeTypeColors(value: unknown): Record<string, LocalColor[]> {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, colors]) => [key, normalizeColors(colors)] as const)
      .filter(([, colors]) => colors.length > 0),
  );
}

function normalizePresetOverrides(
  value: unknown,
): Record<string, LocalPresetOverride> {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, override]) => override && typeof override === 'object')
      .map(([id, override]) => {
        const grams = Math.round(
          Number((override as LocalPresetOverride).grams || 0),
        );
        return [
          id,
          {
            name: String((override as LocalPresetOverride).name || ''),
            grams: Number.isFinite(grams) ? grams : 0,
            brand:
              String((override as LocalPresetOverride).brand || '').trim() ||
              undefined,
            type:
              String((override as LocalPresetOverride).type || '').trim() ||
              undefined,
          },
        ] as const;
      })
      .filter(([, override]) => {
        const preset = override as LocalPresetOverride;
        return preset.name && preset.grams >= 0 && preset.grams <= 20000;
      }),
  );
}

// Missing is the only state in which defaults are safe to write back.
async function readStoredPreferences(): Promise<AppPreferences> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch {
    throw new Error('本地偏好读取失败，已停止保存，请稍后重试。');
  }
  if (raw === null) return { ...defaultPreferences };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return normalizePreferences(parsed);
  } catch {
    throw new Error('本地偏好数据损坏，已保留原数据，请用有效备份完整替换。');
  }
}

export async function loadPreferences(): Promise<AppPreferences> {
  await saveQueue;
  return readStoredPreferences();
}

export function subscribePreferences(listener: (preferences: AppPreferences) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function enqueuePreferences(prepare: () => Promise<AppPreferences>): Promise<AppPreferences> {
  const operation = saveQueue.then(async () => {
    const next = normalizePreferences(await prepare());
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    listeners.forEach((listener) => listener(next));
    return next;
  });
  saveQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export function updatePreferences(update: (current: AppPreferences) => AppPreferences) {
  return enqueuePreferences(async () => update(await readStoredPreferences()));
}

// Only a user-confirmed restore can bypass a damaged or unreadable source.
export function replacePreferences(backup: AppPreferences) {
  return enqueuePreferences(async () => backup);
}

export function savePreferences(preferences: AppPreferences, baseline?: AppPreferences): Promise<AppPreferences> {
  const next = JSON.parse(JSON.stringify(preferences)) as AppPreferences;
  const previous = baseline ? JSON.parse(JSON.stringify(baseline)) as AppPreferences : null;
  return updatePreferences((stored) => {
    if (!previous) return next;
    // Apply this screen's edits to the latest stored value, preserving other screens' changes.
    const merged = { ...stored };
    for (const key of Object.keys(next) as (keyof AppPreferences)[]) {
      if (key === 'spoolWeights') {
        merged.spoolWeights = { ...stored.spoolWeights };
        for (const id of new Set([...Object.keys(previous.spoolWeights), ...Object.keys(next.spoolWeights)])) {
          if (JSON.stringify(previous.spoolWeights[id]) === JSON.stringify(next.spoolWeights[id])) continue;
          if (id in next.spoolWeights) merged.spoolWeights[id] = next.spoolWeights[id];
          else delete merged.spoolWeights[id];
        }
      } else if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) {
        Object.assign(merged, { [key]: next[key] });
      }
    }
    return merged;
  });
}

export function mergePreferences(
  current: AppPreferences,
  incomingRaw: unknown,
): AppPreferences {
  const incoming = normalizePreferences(incomingRaw);
  const hasIncomingField = (key: keyof AppPreferences) =>
    Boolean(
      incomingRaw &&
        typeof incomingRaw === 'object' &&
        Object.prototype.hasOwnProperty.call(incomingRaw, key),
    );
  const typeVendors = new Set([
    ...Object.keys(current.customTypes),
    ...Object.keys(incoming.customTypes),
  ]);
  const typeColorKeys = new Set([
    ...Object.keys(current.customTypeColors),
    ...Object.keys(incoming.customTypeColors),
  ]);
  return normalizePreferences({
    ...current,
    ...incoming,
    forceRfidEdit: hasIncomingField('forceRfidEdit')
      ? incoming.forceRfidEdit
      : current.forceRfidEdit,
    defaultTarePresetId: hasIncomingField('defaultTarePresetId')
      ? incoming.defaultTarePresetId
      : current.defaultTarePresetId,
    defaultExtraPresetId: hasIncomingField('defaultExtraPresetId')
      ? incoming.defaultExtraPresetId
      : current.defaultExtraPresetId,
    customBrands: [...current.customBrands, ...incoming.customBrands],
    hiddenBrands: [...current.hiddenBrands, ...incoming.hiddenBrands],
    hiddenTypes: [...current.hiddenTypes, ...incoming.hiddenTypes],
    hiddenColors: [...current.hiddenColors, ...incoming.hiddenColors],
    customTypes: Object.fromEntries(
      [...typeVendors].map((vendor) => [
        vendor,
        unique([
          ...(current.customTypes[vendor] || []),
          ...(incoming.customTypes[vendor] || []),
        ]),
      ]),
    ),
    customColors: [...current.customColors, ...incoming.customColors],
    customTypeColors: Object.fromEntries(
      [...typeColorKeys].map((key) => [
        key,
        [...(current.customTypeColors[key] || []), ...(incoming.customTypeColors[key] || [])],
      ]),
    ),
    typeTareDefaults: {
      ...current.typeTareDefaults,
      ...incoming.typeTareDefaults,
    },
    customTarePresets: [...current.customTarePresets, ...incoming.customTarePresets],
    customExtraPresets: [...current.customExtraPresets, ...incoming.customExtraPresets],
    tarePresetOverrides: {
      ...current.tarePresetOverrides,
      ...incoming.tarePresetOverrides,
    },
    extraPresetOverrides: {
      ...current.extraPresetOverrides,
      ...incoming.extraPresetOverrides,
    },
    hiddenTarePresetIds: [
      ...current.hiddenTarePresetIds,
      ...incoming.hiddenTarePresetIds,
    ],
    hiddenExtraPresetIds: [
      ...current.hiddenExtraPresetIds,
      ...incoming.hiddenExtraPresetIds,
    ],
    spoolWeights: {
      ...current.spoolWeights,
      ...incoming.spoolWeights,
    },
  });
}
