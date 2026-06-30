import { Mission, AppSettings, SystemInsights } from './types';

const MISSIONS_KEY = 'PANIC_PILOT_MISSIONS';
const SETTINGS_KEY = 'PANIC_PILOT_SETTINGS';
const STORAGE_SCOPE_KEY = 'REMINDLY_ACTIVE_STORAGE_SCOPE';
const DEFAULT_STORAGE_SCOPE = 'guest';

const DEFAULT_SETTINGS: AppSettings = {
  userName: 'Remindly User',
  voiceGender: 'female',
  fastMode: false,
  alarmTone: 'tactical_alarm',
  enableHaptic: true,
  contactEmail: '',
  contactPhone: ''
};

let activeStorageScope: string | null = null;
let memoryMissions: Mission[] | null = null;
let memorySettings: AppSettings | null = null;

const normalizeStorageScope = (scope?: string | null) => {
  const raw = String(scope || DEFAULT_STORAGE_SCOPE).trim();
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe || DEFAULT_STORAGE_SCOPE;
};

export function getStorageScope(): string {
  if (activeStorageScope) return activeStorageScope;

  try {
    activeStorageScope = normalizeStorageScope(localStorage.getItem(STORAGE_SCOPE_KEY));
  } catch {
    activeStorageScope = DEFAULT_STORAGE_SCOPE;
  }

  return activeStorageScope;
}

export function setStorageScope(scope?: string | null): void {
  const nextScope = normalizeStorageScope(scope);
  if (activeStorageScope !== nextScope) {
    memoryMissions = null;
    memorySettings = null;
  }
  activeStorageScope = nextScope;

  try {
    localStorage.setItem(STORAGE_SCOPE_KEY, nextScope);
  } catch (err) {
    console.warn("Storage scope writing disabled", err);
  }
}

export function clearStorageMemoryCache(): void {
  memoryMissions = null;
  memorySettings = null;
}

export function getScopedStorageKey(baseKey: string): string {
  return `${baseKey}__${getStorageScope()}`;
}

export function getScopedStorageJson<T>(baseKey: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(getScopedStorageKey(baseKey));
    if (!stored) return fallback;
    return JSON.parse(stored) as T;
  } catch (err) {
    console.error(`Error reading scoped storage key ${baseKey}`, err);
    return fallback;
  }
}

export function setScopedStorageJson<T>(baseKey: string, value: T): void {
  try {
    localStorage.setItem(getScopedStorageKey(baseKey), JSON.stringify(value));
  } catch (err) {
    console.error(`Error saving scoped storage key ${baseKey}`, err);
  }
}

export function getMissions(): Mission[] {
  if (memoryMissions) {
    return memoryMissions;
  }

  try {
    const stored = localStorage.getItem(getScopedStorageKey(MISSIONS_KEY));
    if (!stored) {
      memoryMissions = [];
      return [];
    }

    const parsed = JSON.parse(stored);
    memoryMissions = Array.isArray(parsed) ? parsed : [];
    return memoryMissions;
  } catch (err) {
    console.error("Error reading missions storage", err);
    memoryMissions = [];
    return [];
  }
}

export function saveMissions(missions: Mission[]): void {
  memoryMissions = missions;
  try {
    localStorage.setItem(getScopedStorageKey(MISSIONS_KEY), JSON.stringify(missions));
  } catch (err) {
    console.error("Error saving missions to storage", err);
  }
}

export function getSettings(): AppSettings {
  if (memorySettings) {
    return memorySettings;
  }

  try {
    const stored = localStorage.getItem(getScopedStorageKey(SETTINGS_KEY));
    if (!stored) {
      memorySettings = DEFAULT_SETTINGS;
      return DEFAULT_SETTINGS;
    }

    const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(stored) };
    memorySettings = parsed;
    return parsed;
  } catch (err) {
    console.error("Error reading settings storage", err);
    memorySettings = DEFAULT_SETTINGS;
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  memorySettings = settings;
  try {
    localStorage.setItem(getScopedStorageKey(SETTINGS_KEY), JSON.stringify(settings));
  } catch (err) {
    console.error("Error saving settings to storage", err);
  }
}

export function computeInsights(missions: Mission[]): SystemInsights {
  const completed = missions.filter(m => m.status === 'completed');
  const overdue = missions.filter(m => m.status === 'overdue' || (m.status as any) === 'missed');

  const blockersMap: { [key: string]: number } = {};
  missions.forEach(m => {
    m.blockers.forEach(b => {
      const cleaned = b.trim();
      blockersMap[cleaned] = (blockersMap[cleaned] || 0) + 1;
    });
  });

  const commonBlockers = Object.entries(blockersMap)
    .map(([blocker, count]) => ({ blocker, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  let ignoredRemindersCount = 0;
  missions.forEach(m => {
    m.reminderSchedule.forEach(r => {
      if (r.status === 'ignored') {
        ignoredRemindersCount++;
      }
    });
  });

  let aiRecommendation = "Your tactical survival rate is steady. To minimize blocker lockup, always prioritize the 2-minute starting action right after a panic dump to break psychological friction.";
  if (overdue.length > 0 && overdue.length >= completed.length) {
    aiRecommendation = "Warning: Deadline collapse rate is elevated. The AI recommends configuring smaller, 15-minute milestones and enabling immediate emergency phone nudges to interrupt stress loops.";
  } else if (completed.length > 2) {
    aiRecommendation = "Excellent work. Your momentum is exceptional. Your main success vector is breaking large deliverables into concrete microscopic items. Maintain this protocol.";
  }

  return {
    completedCount: completed.length,
    missedCount: overdue.length,
    ignoredRemindersCount,
    commonBlockers,
    aiRecommendation
  };
}
