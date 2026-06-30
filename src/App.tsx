import React, { useState, useEffect, useRef } from 'react';
import { 
  Flame, 
  Bell,
  Clock, 
  AlertTriangle, 
  CheckCircle2, 
  HelpCircle, 
  Plus, 
  Trash2, 
  Play, 
  Settings as SettingsIcon, 
  TrendingUp, 
  TrendingDown,
  Info,
  User, 
  ListTodo, 
  Calendar, 
  Activity, 
  ChevronRight, 
  ChevronDown,
  ChevronUp,
  RefreshCw, 
  ShieldAlert, 
  Mail, 
  Phone, 
  FileText, 
  Volume2, 
  Power,
  Sparkles,
  ArrowRight,
  LogOut,
  Sliders,
  Settings,
  KeyRound,
  FileCheck,
  Send,
  Zap,
  Check,
  LayoutTemplate,
  Filter,
  Tag,
  Copy,
  PlusCircle,
  CheckSquare,
  Square,
  Circle,
  Sun,
  Compass,
  Sunset,
  Moon,
  ExternalLink
} from 'lucide-react';
import { Mission, AppSettings, ReminderItem, StuckGuide, CustomCategory, Template, TemplateItem, AccountabilityConfig, computeReminderSummary } from './types';
import { getMissions, saveMissions, getSettings, saveSettings, computeInsights } from './storage';
import { computeAdvancedInsights, getLocalFallbackSummary } from './utils/insights';
import AudioRecorder from './components/AudioRecorder';
import NotificationModal from './components/NotificationModal';
import ReminderPlanModal from './components/ReminderPlanModal';
import { Logo, LogoIcon } from './components/Logo';
import OnboardingModal from './components/OnboardingModal';
import {
  generateLocalFallbackExtraction,
  normalizeWithLocalIntelligence,
  assignSharedTimingToExtractedTasks,
  buildReminderPlan,
  resolveReminderChannel
} from './extractor';
import {
  formatLocalDate,
  formatLocalTime,
  calculateDeadlineTime,
  getTimeRemaining,
  formatCountdown,
  normalizeTaskTiming,
  getTimingPreviewText
} from './timeUtils';
// Firebase Integrations
import { auth, FIREBASE_CONFIG_STORAGE_KEY } from './firebase';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  User as FirebaseUser,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect
} from 'firebase/auth';
import { 
  isFirebaseConfigured, 
  getOrCreateUserProfile, 
  updateUserProfile, 
  saveMissionToFirestore, 
  updateMissionStatusInFirestore, 
  updateReminderStatusInFirestore, 
  getMissionsFromFirestore, 
  getEventsFromFirestore, 
  getOrComputeInsightsInFirestore, 
  logCustomEvent,
  UserProfile,
  FirestoreEvent,
  FirestoreInsights,
  checkUserProfileExists,
  getUserProfile,
  createUserProfile,
  getCustomCategories,
  saveCustomCategory,
  deleteCustomCategory,
  getTemplates,
  saveTemplate,
  deleteTemplate,
  saveAgentRecommendation,
  getAgentRecommendations,
  getMissionFromFirestore,
  getAccountabilityEscalationsForTask,
  saveAccountabilityEscalationToFirestore,
  registerQuotaExceededCallback
} from './firebaseService';

const isActiveReminderRecord = (reminder: ReminderItem) =>
  !['cancelled', 'skipped', 'failed'].includes(reminder.status);

const getReminderTriggerGraceMs = (fastMode: boolean) =>
  fastMode ? 10 * 1000 : 2 * 60 * 1000;

const createDefaultAccountability = (createdAt: string = new Date().toISOString()): AccountabilityConfig => ({
  enabled: false,
  contactName: '',
  contactPhone: '',
  consentConfirmed: false,
  ignoredReminderThreshold: 3,
  finalCallMinutesBeforeDeadline: 15,
  channel: 'call',
  status: 'not_configured',
  lastCheckedAt: null,
  escalatedAt: null,
  escalationCallSid: null,
  escalationReason: '',
  shareTaskName: false,
  createdAt,
  updatedAt: createdAt
});

const normalizeAccountability = (
  accountability?: Partial<AccountabilityConfig> | null,
  fallbackCreatedAt: string = new Date().toISOString()
): AccountabilityConfig => {
  const base = createDefaultAccountability(fallbackCreatedAt);
  const enabled = !!accountability?.enabled;
  return {
    ...base,
    ...accountability,
    enabled,
    consentConfirmed: !!accountability?.consentConfirmed,
    ignoredReminderThreshold: accountability?.ignoredReminderThreshold === 4 ? 4 : 3,
    finalCallMinutesBeforeDeadline:
      accountability?.finalCallMinutesBeforeDeadline === 30
        ? 30
        : accountability?.finalCallMinutesBeforeDeadline === 10
          ? 10
          : 15,
    channel: 'call',
    status: enabled ? (accountability?.status || 'configured') : 'not_configured',
    shareTaskName: !!accountability?.shareTaskName,
    createdAt: accountability?.createdAt || fallbackCreatedAt,
    updatedAt: accountability?.updatedAt || new Date().toISOString()
  };
};

const normalizePhoneNumber = (phone: string = '') => {
  let cleaned = phone.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return '';
  if (!cleaned.startsWith('+')) {
    if (cleaned.startsWith('00')) {
      return '+' + cleaned.substring(2);
    }
    // If exactly 10 digits, prepend +1 for US/Canada (default) or +91 for India based on timezone
    if (/^\d{10}$/.test(cleaned)) {
      const tz = typeof window !== 'undefined' ? (Intl.DateTimeFormat().resolvedOptions().timeZone || '') : '';
      const isIndia = /india|kolkata|calcutta|asia/i.test(tz);
      if (isIndia) {
        return '+91' + cleaned;
      } else {
        return '+1' + cleaned;
      }
    }
    // If 11 digits starting with 1 (US/Canada with country code)
    if (/^1\d{10}$/.test(cleaned)) {
      return '+' + cleaned;
    }
    // If starts with 91 and has 12 digits (India with country code)
    if (/^91[6-9]\d{9}$/.test(cleaned)) {
      return '+' + cleaned;
    }
    if (/^[1-9]\d{6,14}$/.test(cleaned)) {
      return '+' + cleaned;
    }
  }
  return cleaned;
};
const isValidAccountabilityPhone = (phone: string = '') => /^\+[1-9]\d{7,14}$/.test(normalizePhoneNumber(phone));
const maskPhoneNumber = (phone: string = '') => {
  const normalized = normalizePhoneNumber(phone);
  if (normalized.length <= 6) return normalized || 'Not set';
  return `${normalized.slice(0, 3)}***${normalized.slice(-3)}`;
};

const DONE_REMINDER_STATUSES = new Set<ReminderItem['status']>([
  'triggered',
  'sent',
  'completed',
  'partial_success',
  'simulated',
  'acknowledged',
  'ignored',
  'popup_ignored'
]);

const isDoneReminderRecord = (reminder: ReminderItem) =>
  DONE_REMINDER_STATUSES.has(reminder.status);

const getReminderTypeForChannel = (channel: 'in_app' | 'email' | 'call'): ReminderItem['type'] => {
  if (channel === 'call') return 'call_triggered';
  if (channel === 'email') return 'email_sent';
  return 'popup_sent';
};

const getReminderScheduledTimeMs = (
  mission: Mission,
  reminder: ReminderItem,
  fastMode: boolean
) => {
  const scheduledMs = reminder.scheduledAt ? new Date(reminder.scheduledAt).getTime() : NaN;
  if (Number.isFinite(scheduledMs)) return scheduledMs;

  const createdMs = new Date(mission.createdAt).getTime();
  const safeCreatedMs = Number.isFinite(createdMs) ? createdMs : Date.now();
  const offset = Number.isFinite(reminder.triggerTimeOffsetMinutes)
    ? reminder.triggerTimeOffsetMinutes
    : 0;
  return safeCreatedMs + offset * (fastMode ? 1000 : 60 * 1000);
};

const normalizeReminderForMission = (
  mission: Mission,
  reminder: ReminderItem,
  index: number,
  fastMode: boolean,
  nowIso: string
): ReminderItem => {
  const channel = resolveReminderChannel(reminder);
  const scheduledMs = getReminderScheduledTimeMs(mission, reminder, fastMode);
  const createdMs = new Date(mission.createdAt).getTime();
  const safeCreatedMs = Number.isFinite(createdMs) ? createdMs : Date.now();
  const factor = fastMode ? 1000 : 60 * 1000;
  const triggerTimeOffsetMinutes = Math.max(
    0,
    Math.round((scheduledMs - safeCreatedMs) / factor)
  );

  return {
    ...reminder,
    id: reminder.id || `rem-repaired-${mission.id}-${index}`,
    taskId: reminder.taskId || mission.id,
    channel,
    type: reminder.type || getReminderTypeForChannel(channel),
    status: reminder.status || 'pending',
    scheduledAt: new Date(scheduledMs).toISOString(),
    triggerTimeOffsetMinutes,
    createdAt: reminder.createdAt || mission.createdAt || nowIso,
    updatedAt: reminder.updatedAt || reminder.createdAt || mission.createdAt || nowIso,
    completedAt: reminder.completedAt ?? null,
    sentAt: reminder.sentAt ?? null,
    triggeredAt: reminder.triggeredAt ?? null
  };
};

const looksLikeBrokenDefaultReminderPlan = (
  mission: Mission,
  reminderSchedule: ReminderItem[],
  fastMode: boolean,
  nowMs: number
) => {
  if (mission.status !== 'active' || mission.deadlineTime <= nowMs) return false;

  const activeItems = reminderSchedule.filter(isActiveReminderRecord);
  if (activeItems.length < 2) return false;
  if (activeItems.some(item => item.status !== 'pending')) return false;
  if (activeItems.some(item =>
    item.id.includes('custom') ||
    /user-defined|custom/i.test(item.reminderReason || '')
  )) return false;

  const offsets = activeItems.map(item => item.triggerTimeOffsetMinutes);
  const uniqueOffsets = new Set(offsets);
  if (uniqueOffsets.size < activeItems.length) return true;

  if (fastMode) return false;
  const visibleMinuteKeys = activeItems.map(item => {
    const ms = getReminderScheduledTimeMs(mission, item, fastMode);
    return Math.floor(ms / 60000);
  });
  return new Set(visibleMinuteKeys).size < activeItems.length;
};

function reconcileOverdueTasks(
  tasks: Mission[],
  now: Date,
  fastMode: boolean
): { missions: Mission[]; changedMissionIds: Set<string> } {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const graceMs = getReminderTriggerGraceMs(fastMode);
  const changedMissionIds = new Set<string>();

  const missions = tasks.map((mission) => {
    const existingSchedule = Array.isArray(mission.reminderSchedule)
      ? mission.reminderSchedule
      : [];
    let missionChanged = false;
    let nextStatus = mission.status;
    let nextOverdueAt = mission.overdueAt || mission.missedAt || null;

    const deadlineMs = Number(mission.deadlineTime);
    const deadlinePassed = Number.isFinite(deadlineMs) && deadlineMs <= nowMs;
    const statusValue = String(mission.status || '').toLowerCase();
    if (statusValue === 'missed') {
      nextStatus = 'overdue';
      nextOverdueAt = mission.overdueAt || mission.missedAt || nowIso;
      missionChanged = true;
    }
    const taskCompletedOrCancelled =
      statusValue === 'completed' ||
      statusValue === 'cancelled' ||
      statusValue === 'done';

    if (mission.status === 'active' && deadlinePassed) {
      nextStatus = 'overdue';
      nextOverdueAt = mission.overdueAt || mission.missedAt || nowIso;
      missionChanged = true;
    }

    const normalizedSchedule = existingSchedule.map((rawReminder, index) => {
      const reminder = normalizeReminderForMission(mission, rawReminder, index, fastMode, nowIso);

      if (reminder.status !== 'pending') {
        return reminder;
      }

      const scheduledMs = getReminderScheduledTimeMs(mission, reminder, fastMode);
      const scheduledIsValid = Number.isFinite(scheduledMs);
      const isTooOld = scheduledIsValid && scheduledMs < nowMs - graceMs;

      if (taskCompletedOrCancelled) {
        missionChanged = true;
        return {
          ...reminder,
          status: 'cancelled' as const,
          cancelledAt: reminder.cancelledAt || nowIso,
          cancellationReason: statusValue === 'completed' || statusValue === 'done' ? 'task_completed' : 'task_cancelled',
          updatedAt: nowIso
        };
      }

      if (!scheduledIsValid || deadlinePassed || isTooOld || nextStatus === 'overdue') {
        missionChanged = true;
        return {
          ...reminder,
          status: 'skipped' as const,
          cancellationReason: nextStatus === 'overdue' || deadlinePassed ? 'task_overdue' : reminder.cancellationReason,
          updatedAt: nowIso
        };
      }

      return reminder;
    }).sort((a, b) =>
      getReminderScheduledTimeMs(mission, a, fastMode) -
      getReminderScheduledTimeMs(mission, b, fastMode)
    );

    if (JSON.stringify(normalizedSchedule) !== JSON.stringify(existingSchedule)) {
      missionChanged = true;
    }

    if (!missionChanged) {
      return mission;
    }

    changedMissionIds.add(mission.id);
    return {
      ...mission,
      status: nextStatus,
      overdueAt: nextOverdueAt,
      missedAt: nextOverdueAt,
      reminderSchedule: normalizedSchedule,
      reminderSummary: computeReminderSummary(normalizedSchedule),
      updatedAt: nowIso
    };
  });

  return { missions, changedMissionIds };
}

const getReminderStatsByChannel = (
  reminderSchedule: ReminderItem[] = [],
  channel: 'in_app' | 'email' | 'call'
) => {
  const reminders = reminderSchedule.filter(
    reminder => resolveReminderChannel(reminder) === channel && isActiveReminderRecord(reminder)
  );

  return {
    total: reminders.length,
    done: reminders.filter(isDoneReminderRecord).length
  };
};

const getReminderActivityTime = (reminder: ReminderItem) => {
  const timestamp =
    reminder.ignoredAt ||
    reminder.acknowledgedAt ||
    reminder.snoozedAt ||
    reminder.completedAt ||
    reminder.triggeredAt ||
    reminder.sentAt ||
    reminder.updatedAt ||
    reminder.createdAt ||
    reminder.scheduledAt;
  const time = timestamp ? new Date(timestamp).getTime() : NaN;
  return Number.isFinite(time) ? time : 0;
};

const getIgnoredReminderCount = (reminderSchedule: ReminderItem[] = []) =>
  reminderSchedule.filter(reminder => {
    if (reminder.status === 'ignored' || reminder.status === 'popup_ignored' || reminder.status === 'missed') {
      return true;
    }
    if (reminder.status === 'skipped') {
      return !['task_completed', 'task_cancelled', 'task_overdue'].includes(reminder.cancellationReason || '');
    }
    return false;
  }).length;

const hasRecentReminderResponse = (
  reminderSchedule: ReminderItem[] = [],
  finalWindowMinutes: number,
  now: Date
) => {
  const ignoredTimes = reminderSchedule
    .filter(reminder => ['ignored', 'popup_ignored', 'missed', 'skipped'].includes(reminder.status))
    .map(getReminderActivityTime)
    .filter(Boolean);
  const latestIgnoredAt = ignoredTimes.length > 0 ? Math.max(...ignoredTimes) : 0;
  const responseTimes = reminderSchedule
    .filter(reminder => ['acknowledged', 'snoozed', 'completed'].includes(reminder.status))
    .map(getReminderActivityTime)
    .filter(Boolean);
  if (responseTimes.length === 0) return false;

  const latestResponseAt = Math.max(...responseTimes);
  const responseWindowMs = Math.max(finalWindowMinutes, 10) * 60 * 1000;
  return latestResponseAt > latestIgnoredAt || now.getTime() - latestResponseAt <= responseWindowMs;
};

function shouldTriggerAccountabilityCall(
  task: Mission,
  reminderSchedule: ReminderItem[] = [],
  reminderSummary: any,
  timelineEvents: any[] = [],
  now: Date = new Date()
) {
  const accountability = normalizeAccountability(task.accountability, task.createdAt);
  const ignoredReminderCount = getIgnoredReminderCount(reminderSchedule);
  const deadlineTime = Number(task.deadlineTime);
  const timeRemainingMinutes = Number.isFinite(deadlineTime)
    ? Math.floor((deadlineTime - now.getTime()) / 60000)
    : Number.POSITIVE_INFINITY;

  const blockedStatuses = new Set(['called', 'calling', 'cancelled', 'skipped']);
  const previousCallExists = timelineEvents.some(evt =>
    [
      'accountability_call_triggered',
      'accountability_call_completed',
      'accountability_call_skipped'
    ].includes(evt?.type)
  );

  if (task.status !== 'active') return { shouldTrigger: false, reason: 'Task is not active.', ignoredReminderCount, timeRemainingMinutes };
  if (!accountability.enabled) return { shouldTrigger: false, reason: 'Accountability escalation is not enabled.', ignoredReminderCount, timeRemainingMinutes };
  if (!accountability.consentConfirmed) return { shouldTrigger: false, reason: 'Contact consent has not been confirmed.', ignoredReminderCount, timeRemainingMinutes };
  if (!accountability.contactName.trim()) return { shouldTrigger: false, reason: 'Accountability contact name is missing.', ignoredReminderCount, timeRemainingMinutes };
  if (!isValidAccountabilityPhone(accountability.contactPhone)) return { shouldTrigger: false, reason: 'Accountability contact phone number is invalid.', ignoredReminderCount, timeRemainingMinutes };
  if (!Number.isFinite(deadlineTime)) return { shouldTrigger: false, reason: 'Task deadline is missing.', ignoredReminderCount, timeRemainingMinutes };
  if (deadlineTime <= now.getTime()) return { shouldTrigger: false, reason: 'Deadline already passed.', ignoredReminderCount, timeRemainingMinutes };
  if (timeRemainingMinutes > accountability.finalCallMinutesBeforeDeadline) {
    return { shouldTrigger: false, reason: 'Deadline is not close enough for final escalation.', ignoredReminderCount, timeRemainingMinutes };
  }
  if (ignoredReminderCount < accountability.ignoredReminderThreshold) {
    return { shouldTrigger: false, reason: `Only ${ignoredReminderCount} ignored reminders; threshold is ${accountability.ignoredReminderThreshold}.`, ignoredReminderCount, timeRemainingMinutes };
  }
  if (hasRecentReminderResponse(reminderSchedule, accountability.finalCallMinutesBeforeDeadline, now)) {
    return { shouldTrigger: false, reason: 'User recently acknowledged or snoozed a reminder.', ignoredReminderCount, timeRemainingMinutes };
  }
  if (blockedStatuses.has(accountability.status)) {
    return { shouldTrigger: false, reason: `Accountability escalation status is ${accountability.status}.`, ignoredReminderCount, timeRemainingMinutes };
  }
  if (previousCallExists) {
    return { shouldTrigger: false, reason: 'An accountability escalation already exists for this task.', ignoredReminderCount, timeRemainingMinutes };
  }

  return {
    shouldTrigger: true,
    reason: `${ignoredReminderCount} ignored reminders and ${timeRemainingMinutes} minutes remain before deadline.`,
    ignoredReminderCount,
    timeRemainingMinutes
  };
}

const getAccountabilityValidationError = (accountability?: Partial<AccountabilityConfig> | null) => {
  const normalized = normalizeAccountability(accountability);
  if (!normalized.enabled) return null;
  if (!normalized.contactName.trim()) return 'Enter the accountability contact name before enabling escalation.';
  if (!isValidAccountabilityPhone(normalized.contactPhone)) {
    return 'Enter the accountability phone number in E.164 format, for example +916363548150.';
  }
  if (!normalized.consentConfirmed) {
    return 'Confirm that you have permission to use this contact for accountability escalation.';
  }
  return null;
};

const mergeUniqueById = (existingTasks: Mission[], newTasks: Mission[]) => {
  const merged = [...existingTasks];
  newTasks.forEach(task => {
    const taskKey = task.id || (task as any).taskId;
    const existingIndex = merged.findIndex(item => {
      const itemKey = item.id || (item as any).taskId;
      return itemKey === taskKey;
    });
    if (existingIndex >= 0) {
      merged[existingIndex] = { ...merged[existingIndex], ...task };
    } else {
      merged.unshift(task);
    }
  });
  return merged;
};

const SORT_DEADLINE_FALLBACK = Number.MAX_SAFE_INTEGER;

const isValidTaskDate = (value: any) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
};

const isValidTaskTime = (value: any) =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const getTaskSortDeadline = (task: Partial<Mission>) => {
  const storedDeadline = Number(task.deadlineTime);
  if (Number.isFinite(storedDeadline) && storedDeadline > 0) {
    return storedDeadline;
  }

  const dueDate = isValidTaskDate(task.dueDate) ? task.dueDate! : '';
  if (!dueDate) return SORT_DEADLINE_FALLBACK;

  if (isValidTaskTime(task.dueTime)) {
    return calculateDeadlineTime(dueDate, task.dueTime!, task.timeBlock || 'Anytime Today', new Date());
  }

  return calculateDeadlineTime(dueDate, '', '', new Date());
};

const getSeverityRank = (value: any) => {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'critical') return 4;
  if (normalized === 'high') return 3;
  if (normalized === 'medium') return 2;
  if (normalized === 'low') return 1;
  return 0;
};

const getCreatedAtSortValue = (task: Partial<Mission>) => {
  const value = task.createdAt ? new Date(task.createdAt).getTime() : NaN;
  return Number.isFinite(value) ? value : SORT_DEADLINE_FALLBACK;
};

const sortTodayPriorities = (tasks: Mission[], now: Date = new Date()) => {
  const todayStr = formatLocalDate(now);
  const nowMs = now.getTime();
  const endOfTodayMs = calculateDeadlineTime(todayStr, '23:59', 'Anytime Today', now);

  return tasks
    .filter(task => {
      if (task.status !== 'active') return false;

      const deadline = getTaskSortDeadline(task);
      if (deadline === SORT_DEADLINE_FALLBACK) return true;

      const dueDate = isValidTaskDate(task.dueDate)
        ? task.dueDate!
        : formatLocalDate(new Date(deadline));

      const isOverdueActive = deadline <= nowMs;
      const isToday = dueDate === todayStr || deadline <= endOfTodayMs;
      return isOverdueActive || isToday;
    })
    .sort((a, b) => {
      const deadlineDiff = getTaskSortDeadline(a) - getTaskSortDeadline(b);
      if (deadlineDiff !== 0) return deadlineDiff;

      const priorityDiff = getSeverityRank(b.priority) - getSeverityRank(a.priority);
      if (priorityDiff !== 0) return priorityDiff;

      const criticalnessDiff = getSeverityRank(b.criticalness) - getSeverityRank(a.criticalness);
      if (criticalnessDiff !== 0) return criticalnessDiff;

      return getCreatedAtSortValue(a) - getCreatedAtSortValue(b);
    });
};

const TEMPLATE_STORAGE_KEY = 'PANIC_PILOT_TEMPLATES';

const createBlankTemplateStep = (order: number = 0): TemplateItem => ({
  stepId: `step-${Date.now()}-${order}-${Math.random().toString(36).slice(2, 6)}`,
  title: '',
  description: '',
  timeMode: 'fixed_time',
  fixedTime: '09:00',
  dayOffset: order,
  priority: '',
  criticalness: '',
  reminderProfile: 'normal',
  order
});

const normalizeTemplateSteps = (template: Partial<Template>): TemplateItem[] => {
  const rawSteps = Array.isArray(template.steps) && template.steps.length > 0
    ? template.steps
    : Array.isArray(template.items)
      ? template.items
      : [];

  return rawSteps.map((step, index) => ({
    stepId: step.stepId || `step-${template.id || 'template'}-${index}`,
    title: step.title || `Step ${index + 1}`,
    description: step.description || '',
    timeMode: step.timeMode || 'fixed_time',
    fixedTime: step.fixedTime || step.dueTime || '09:00',
    dayOffset: Number.isFinite(Number(step.dayOffset)) ? Number(step.dayOffset) : 0,
    priority: step.priority || '',
    criticalness: step.criticalness || '',
    reminderProfile: step.reminderProfile || 'normal',
    order: step.order ?? index,
    dueTime: step.dueTime || step.fixedTime || '09:00',
    timeBlock: step.timeBlock || 'Anytime Today',
    recurrence: step.recurrence || 'None'
  }));
};

const normalizeTemplateBlueprint = (template: Partial<Template>): Template => {
  const nowIso = new Date().toISOString();
  const id = template.id || template.templateId || `template-${Date.now()}`;
  const steps = normalizeTemplateSteps({ ...template, id });
  const name = template.name || template.templateName || 'Untitled Template';
  return {
    id,
    templateId: id,
    userId: template.userId,
    name,
    templateName: name,
    category: template.category || 'Other',
    description: template.description || '',
    defaultPriority: template.defaultPriority || 'medium',
    defaultCriticalness: template.defaultCriticalness || 'Medium',
    recurrenceType: template.recurrenceType || 'manual',
    steps,
    items: steps,
    createdAt: template.createdAt || nowIso,
    updatedAt: template.updatedAt || nowIso,
    lastAppliedAt: template.lastAppliedAt || null,
    lastAppliedTargetDate: template.lastAppliedTargetDate || null,
    isActive: template.isActive !== false
  };
};

const saveTemplatesLocal = (templates: Template[]) => {
  try {
    localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(templates));
  } catch (e) {
    console.warn("Storage writing disabled", e);
  }
};

const getTemplateDisplayName = (template: Template) =>
  template.name || template.templateName || 'Untitled Template';

const looksLikeRawRecommendationJson = (value: string) =>
  /^\s*\{/.test(value || '') ||
  /"(agentState|summary|userFriendlyMessage|recommendedAction|nextBestStep)"\s*:/i.test(value || '');

const getReadableRecommendationMessage = (rec: any, taskName: string = 'this task') => {
  const raw = rec?.userFriendlyMessage || rec?.summary || '';
  if (raw && !looksLikeRawRecommendationJson(raw)) {
    return raw;
  }

  const summary = rec?.summary && !looksLikeRawRecommendationJson(rec.summary)
    ? rec.summary
    : `Gemini reviewed "${taskName}" and prepared a practical next plan.`;
  const action = rec?.recommendedAction && !looksLikeRawRecommendationJson(rec.recommendedAction)
    ? rec.recommendedAction
    : 'Create the smallest complete version first, then improve only if time remains.';
  const nextStep = rec?.nextBestStep && !looksLikeRawRecommendationJson(rec.nextBestStep)
    ? rec.nextBestStep
    : 'Spend five minutes writing the first outline, draft, file, or checklist item.';

  return [
    '## Timeline Diagnosis',
    summary,
    '',
    '## My Personal Recommendation',
    `I personally suggest this: ${action}`,
    '',
    '## Next 5 Minutes',
    `1. ${nextStep}`,
    '2. Make the task submittable or usable before polishing.',
    '3. Mark progress or write the exact blocker after the five-minute sprint.'
  ].join('\n');
};

function TaskContextHeader({
  task,
  onBack,
  onClose
}: {
  task: Mission | null;
  onBack?: () => void;
  onClose?: () => void;
}) {
  if (!task) {
    return (
      <div className="sticky top-0 z-20 bg-white border border-rose-100 rounded-2xl p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-rose-500 font-bold">Task Context</p>
            <h2 className="text-base font-black text-slate-900">Task not found</h2>
          </div>
          {(onBack || onClose) && (
            <button
              type="button"
              onClick={onBack || onClose}
              className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-2 rounded-xl text-xs font-bold border-0 cursor-pointer"
            >
              {onBack ? 'Back' : 'Close'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const normalizedStatus = ((task.status as any) === 'missed' ? 'overdue' : task.status) as Mission['status'];
  const dueText = `${task.dueDate || formatLocalDate(new Date(task.deadlineTime))}${task.dueTime ? `, ${task.dueTime}` : ''}`;
  const statusClass =
    normalizedStatus === 'completed'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : normalizedStatus === 'overdue'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : normalizedStatus === 'cancelled'
          ? 'bg-slate-100 text-slate-600 border-slate-200'
          : 'bg-indigo-50 text-indigo-700 border-indigo-200';

  return (
    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border border-slate-200 rounded-2xl p-4 shadow-sm">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3 min-w-0 w-full">
          {(onBack || onClose) && (
            <button
              type="button"
              onClick={onBack || onClose}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2 rounded-xl text-xs font-bold border-0 cursor-pointer shrink-0"
            >
              {onBack ? 'Back' : 'Close'}
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">Task</p>
            <h2 className="text-base md:text-lg font-black text-slate-950 leading-snug whitespace-normal break-words max-w-full">
              {task.taskName}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase">
          <span className={`px-2.5 py-1 rounded-lg border ${statusClass}`}>{normalizedStatus}</span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 border border-slate-200">Due: {dueText}</span>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-100">Priority: {task.priority || 'medium'}</span>
          <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-100">Criticalness: {task.criticalness || task.priority || 'medium'}</span>
        </div>
      </div>
    </div>
  );
}

function getFriendlyAuthError(error: any): string {
  const code = error?.code || "";
  if (code === "auth/operation-not-allowed") {
    return "This sign-in method is not enabled for the Firebase project yet. Enable it under Firebase Authentication → Sign-in method.";
  }
  if (code === "auth/unauthorized-domain") {
    return "This domain is not authorized in Firebase. Add localhost under Firebase Authentication → Settings → Authorized domains.";
  }
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Google sign-in was cancelled before completion.";
  }
  if (code === "auth/network-request-failed") {
    return "Google sign-in could not reach Firebase. Check your internet connection and try again.";
  }
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "The email or password is incorrect.";
  }
  if (code === "auth/email-already-in-use") {
    return "An account already exists for this email address. Use Sign In instead.";
  }
  if (code === "auth/weak-password") {
    return "Use a stronger password with at least six characters.";
  }
  return error?.message || "Google Authentication failed. Please try again.";
}

export function generateRemindersForPriority(
  priority: 'low' | 'medium' | 'high' | 'critical',
  fastMode: boolean,
  taskName: string
): ReminderItem[] {
  const baseId = `rem-${Date.now()}`;
  
  if (fastMode) {
    if (priority === 'critical') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 10, // 10s
          message: `🔴 [P0 T+10s] PILOT ALARM: High-stress state for '${taskName}'. Drop all secondary tasks and start Step 1!`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 20, // 20s
          message: `🚨 [P0 T+20s] LEVEL 1 ESCALATION: We detected no activity for '${taskName}'. Are you stuck? Open guide!`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 30, // 30s
          message: `💥 [P0 T+30s] FINAL PROTOCOL: Critical checkpoint near-collapse! Proceed to execute micro-steps immediately.`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else if (priority === 'high') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 15, // 15s
          message: `🟠 [P1 T+15s] HIGH ALERT: Begin task '${taskName}' with a simple micro-step. Zero friction.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 30, // 30s
          message: `⚡ [P1 T+30s] STRATEGY NUDGE: Action dissolves anxiety. Is the first micro-step complete?`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 45, // 45s
          message: `🛡️ [P1 T+45s] MOMENTUM DETECTED: Stick to the tactical flight path for '${taskName}'!`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else if (priority === 'medium') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 20, // 20s
          message: `🟡 [P2 T+20s] STEADY NUDGE: Initiate checkpoint strategy for '${taskName}'.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 40, // 40s
          message: `📈 [P2 T+40s] MIDPOINT FOCUS: Consistency beats speed. Keep breathing and moving.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 60, // 60s
          message: `🏁 [P2 T+60s] STEADY TRACK: Maintain focus. You are making positive progress!`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 30, // 30s
          message: `🟢 [P3 T+30s] GENTLE SPARK: Just open your workspace for '${taskName}'. No pressure.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 60, // 60s
          message: `🧘 [P3 T+60s] FLOW NUDGE: Focus solely on writing one sentence or setting one tool.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 90, // 90s
          message: `✨ [P3 T+90s] CALM VECTOR: You have established stable flow for '${taskName}'. Well done.`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    }
  } else {
    // Normal Mode (minutes)
    if (priority === 'critical') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 2,
          message: `🔴 [P0 T+2m] PILOT ALARM: High-stress state for '${taskName}'. Drop all secondary tasks and start Step 1!`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 4,
          message: `🚨 [P0 T+4m] LEVEL 1 ESCALATION: We detected no activity for '${taskName}'. Are you stuck? Open guide!`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 6,
          message: `💥 [P0 T+6m] FINAL PROTOCOL: Critical checkpoint near-collapse! Proceed to execute micro-steps immediately.`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else if (priority === 'high') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 5,
          message: `🟠 [P1 T+5m] HIGH ALERT: Begin task '${taskName}' with a simple micro-step. Zero friction.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 10,
          message: `⚡ [P1 T+10m] STRATEGY NUDGE: Action dissolves anxiety. Is the first micro-step complete?`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 15,
          message: `🛡️ [P1 T+15m] MOMENTUM DETECTED: Stick to the tactical flight path for '${taskName}'!`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else if (priority === 'medium') {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 10,
          message: `🟡 [P2 T+10m] STEADY NUDGE: Initiate checkpoint strategy for '${taskName}'.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 20,
          message: `📈 [P2 T+20m] MIDPOINT FOCUS: Consistency beats speed. Keep breathing and moving.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 30,
          message: `🏁 [P2 T+30m] STEADY TRACK: Maintain focus. You are making positive progress!`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    } else {
      return [
        {
          id: `${baseId}-0`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 15,
          message: `🟢 [P3 T+15m] GENTLE SPARK: Just open your workspace for '${taskName}'. No pressure.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-1`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 30,
          message: `🧘 [P3 T+30m] FLOW NUDGE: Focus solely on writing one sentence or setting one tool.`,
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `${baseId}-2`,
          type: 'popup_sent',
          triggerTimeOffsetMinutes: 45,
          message: `✨ [P3 T+45m] CALM VECTOR: You have established stable flow for '${taskName}'. Well done.`,
          status: 'pending',
          triggeredAt: null
        }
      ];
    }
  }
}

// Deterministic Local Agent Decision Engine
function runLocalAgentDecision(context: any) {
  const task = context?.task || {};
  const schedule = context?.reminderSchedule || task?.reminderSchedule || [];
  const events = context?.timelineEvents || [];
  const timeRemainingMinutes = typeof context?.timeRemainingMinutes === "number" ? context.timeRemainingMinutes : 9999;

  // Counts
  const ignoredCount = schedule.filter((r: any) => r.status === "ignored" || r.status === "popup_ignored").length;
  const snoozedCount = schedule.filter((r: any) => r.status === "snoozed").length;
  const acknowledgedCount = schedule.filter((r: any) => r.status === "acknowledged" || r.status === "completed").length;
  const stuckCount = events.filter((e: any) => e.type === "user_stuck" || (e.description && e.description.toLowerCase().includes("stuck"))).length;
  const isCompleted = task.status === "completed" || task.status === "done";

  let agentState = "unclear";
  let confidence = 0.5;
  let summary = "";
  const reasoning: string[] = [];
  let recommendedAction = "";
  let nextBestStep = "";
  let reminderPlanAdvice = {
    action: "keep" as "keep" | "reduce" | "escalate" | "pause" | "cancel" | "add",
    reason: "",
    suggestedChanges: [] as string[]
  };
  let shouldEscalate = false;
  let shouldCall = false;
  let shouldEmail = false;
  let shouldPause = false;
  let userFriendlyMessage = "";

  if (isCompleted) {
    agentState = "completed";
    confidence = 1.0;
    summary = "The task has been completed successfully.";
    reasoning.push("Task status is marked as completed.");
    recommendedAction = "None needed.";
    nextBestStep = "Enjoy your accomplishment!";
    reminderPlanAdvice = {
      action: "cancel" as const,
      reason: "Task is completed.",
      suggestedChanges: []
    };
    userFriendlyMessage = "Mission accomplished. No further alerts will be sent.";
  } else if (schedule.filter((r: any) => ["triggered", "completed", "ignored", "snoozed", "acknowledged", "popup_ignored"].includes(r.status)).length === 0) {
    agentState = "not_enough_data";
    confidence = 0.2;
    summary = "Not enough reminder activity has occurred yet.";
    reasoning.push("No reminders have been triggered or actioned.");
    recommendedAction = "Wait for schedule triggers.";
    nextBestStep = "Review your current micro-steps and start on the first one.";
    reminderPlanAdvice = {
      action: "keep" as const,
      reason: "No reminder triggers have occurred to analyze behavior.",
      suggestedChanges: []
    };
    userFriendlyMessage = "Not enough reminder activity yet. Check again after the first reminder.";
  } else if (ignoredCount >= 2 && timeRemainingMinutes <= 20) {
    agentState = "urgent";
    confidence = 0.9;
    summary = "Critical deadline approaching and multiple popups were ignored.";
    reasoning.push(`Ignored reminders: ${ignoredCount}. Only ${timeRemainingMinutes} minutes left.`);
    recommendedAction = "Take one micro-step now to break the paralysis.";
    
    const actionPlan = task.actionPlan || [];
    nextBestStep = actionPlan[0] || "Open the task and focus on the absolute smallest step.";
    
    const callExists = schedule.some((r: any) => r.type === "call" || r.channel === "call" || r.type === "call_triggered");
    const isCriticalOrHigh = task.priority === "Critical" || task.priority === "High";

    reminderPlanAdvice = {
      action: "keep" as const,
      reason: "Maintain remaining schedule to ensure rescue call remains active if needed.",
      suggestedChanges: []
    };
    shouldEscalate = true;
    shouldCall = isCriticalOrHigh && callExists;
    userFriendlyMessage = `You ignored ${ignoredCount} popups and have ${timeRemainingMinutes} minutes left. Your schedule is critical. Start now by: "${nextBestStep}".`;
  } else if (snoozedCount >= 2) {
    agentState = "snoozing";
    confidence = 0.85;
    summary = "Multiple reminders snoozed, indicating friction or distraction.";
    reasoning.push(`Snoozed count: ${snoozedCount}.`);
    recommendedAction = "Simplify the task scope or reduce alert volume.";
    nextBestStep = "Scribble a 5-minute draft or define an incredibly tiny first step.";
    reminderPlanAdvice = {
      action: "reduce" as const,
      reason: "Repeated snoozes suggest the reminder cadence is causing noise or resistance.",
      suggestedChanges: ["Reduce duplicate popup reminders to spacing intervals."]
    };
    userFriendlyMessage = `You snoozed this task ${snoozedCount} times. More reminders may create noise. Let's reduce one popup and start with a 5-minute first step now.`;
  } else if (stuckCount >= 1) {
    agentState = "stuck";
    confidence = 0.8;
    summary = "User self-reported as stuck or blocked.";
    reasoning.push(`Stuck signals logged: ${stuckCount}.`);
    recommendedAction = "Review micro-steps or ask for AI coaching guidance.";
    nextBestStep = "Break down your next task block into an even simpler bullet point.";
    reminderPlanAdvice = {
      action: "keep" as const,
      reason: "Maintain reminders but do not spam or add extra stress.",
      suggestedChanges: []
    };
    userFriendlyMessage = `You are stuck. I recommend breaking down your task into one concrete next step and focusing purely on that. No extra alerts will be spammed.`;
  } else if (acknowledgedCount >= 1 && ignoredCount === 0) {
    agentState = "on_track";
    confidence = 0.9;
    summary = "User is actively engaging and acknowledging reminders on time.";
    reasoning.push(`Acknowledged reminders: ${acknowledgedCount}, Ignored reminders: ${ignoredCount}.`);
    recommendedAction = "Maintain progress and keep current schedule.";
    nextBestStep = "Proceed with the next step in your action plan.";
    reminderPlanAdvice = {
      action: "keep" as const,
      reason: "User response patterns are ideal.",
      suggestedChanges: []
    };
    userFriendlyMessage = "You acknowledged the reminder and no alerts were ignored. You are on track. Keep up the steady progress!";
  } else {
    agentState = "on_track";
    confidence = 0.5;
    summary = "Normal tracking active.";
    reasoning.push("No critical anomalies detected in user behavior.");
    recommendedAction = "Stay focused on the upcoming micro-step.";
    nextBestStep = "Continue working on your current milestone.";
    reminderPlanAdvice = {
      action: "keep" as const,
      reason: "No intervention required.",
      suggestedChanges: []
    };
    userFriendlyMessage = "Your reminder schedule is running. Let me know if you run into any friction!";
  }

  return {
    agentState,
    confidence,
    summary,
    reasoning,
    recommendedAction,
    nextBestStep,
    reminderPlanAdvice,
    shouldEscalate,
    shouldCall,
    shouldEmail,
    shouldPause,
    userFriendlyMessage
  };
}

function getLocalRecommendationDomainAdvice(task: Mission, fallbackStep: string) {
  const text = `${task.taskName || ''} ${task.description || ''} ${task.intent || ''} ${task.category || ''}`.toLowerCase();

  if (/\b(assignment|homework|submission|submit|essay|worksheet|project)\b/.test(text)) {
    return {
      domain: 'assignment',
      strategy: 'Use a submission-first sprint: confirm exactly what must be submitted, finish the minimum acceptable version, then polish only if time remains.',
      nextStep: 'Open the assignment brief and submission page, then write down the exact file/link/question that must be completed first.',
      tips: [
        'Do not start by making it perfect. First make it submittable.',
        'If there is one hour or less, split time as: 10 minutes to understand requirements, 35 minutes to produce the core answer/file, 10 minutes to review, 5 minutes to submit.',
        'Keep the upload page or submission instructions open while working so you do not miss the final step.'
      ]
    };
  }

  if (/\b(study|exam|test|quiz|revision|revise)\b/.test(text)) {
    return {
      domain: 'study',
      strategy: 'Use active recall instead of rereading: identify the highest-value topic, test yourself, then patch only the gaps.',
      nextStep: 'Open the syllabus/notes and write three questions you expect to be tested on.',
      tips: [
        'Start with the chapter or topic most likely to appear, not the easiest one.',
        'Use short recall cycles: question, answer from memory, check notes, correct.',
        'Stop summarizing everything; focus on what you can actually remember under time pressure.'
      ]
    };
  }

  if (/\b(report|presentation|slides|ppt|document|proposal)\b/.test(text)) {
    return {
      domain: 'document',
      strategy: 'Build the skeleton first: title, required sections, rough bullet content, then refine the weakest section.',
      nextStep: 'Open the file and create headings for every required section before writing full paragraphs.',
      tips: [
        'A complete rough structure beats one polished paragraph with missing sections.',
        'Fill each heading with ugly bullets first, then convert the most important bullets into clean text.',
        'Reserve the final few minutes for formatting, export, and submission.'
      ]
    };
  }

  if (/\b(code|bug|debug|deploy|build|api|database|backend|frontend|error)\b/.test(text)) {
    return {
      domain: 'coding',
      strategy: 'Use a reproduce-first debugging loop: identify the failing behavior, inspect the exact error, make one small change, and verify it.',
      nextStep: 'Open the failing screen/log/file and write the exact error or expected behavior in one sentence.',
      tips: [
        'Do not edit multiple files at once. Change the smallest thing that could explain the failure.',
        'After each change, run the smallest available check before continuing.',
        'If stuck, compare what the code expects versus what the data actually contains.'
      ]
    };
  }

  if (/\b(bill|payment|pay|fee|invoice|rent|emi|subscription)\b/.test(text)) {
    return {
      domain: 'payment',
      strategy: 'Use a verification-first payment flow: confirm amount, due account, and payment method before completing it.',
      nextStep: 'Open the bill/payment app and verify the amount and payee before paying.',
      tips: [
        'Keep confirmation/screenshot as proof immediately after payment.',
        'If payment cannot be completed now, set one specific blocker: missing balance, OTP, portal login, or payee detail.',
        'Do not postpone after opening the portal unless a real blocker appears.'
      ]
    };
  }

  if (/\b(call|meeting|interview|appointment|class|session)\b/.test(text)) {
    return {
      domain: 'meeting',
      strategy: 'Prepare the join/action material first so the meeting or call can happen without last-minute searching.',
      nextStep: 'Open the meeting/call details and place the link, notes, or required document in front of you.',
      tips: [
        'Write the one outcome you need from the meeting before joining.',
        'Prepare only the notes/documents needed for the first five minutes.',
        'If it is an interview, write a 30-second self-introduction and one example story.'
      ]
    };
  }

  if (/\b(water|medicine|medication|walk|exercise|workout|health)\b/.test(text)) {
    return {
      domain: 'health',
      strategy: 'Make this a direct physical action instead of a planning task.',
      nextStep: text.includes('water')
        ? 'Drink one full glass of water now, then mark the task done.'
        : 'Stand up and complete the first physical action connected to this health task.',
      tips: [
        'Do the action before editing the reminder plan.',
        'Keep the completion step simple: act, confirm, mark done.',
        'If this repeats daily, keep reminders gentle unless it is medically important.'
      ]
    };
  }

  return {
    domain: 'general',
    strategy: `Use a small-action sprint: make "${task.taskName}" concrete, complete the first visible part, then decide the next step.`,
    nextStep: fallbackStep,
    tips: [
      'Turn the task into one visible action you can do without deciding anything else.',
      'Work for five minutes before changing the reminder plan.',
      'After five minutes, mark progress or write the exact blocker.'
    ]
  };
}

function generateLocalTaskRecommendation(
  task: Mission,
  reminderSchedule: ReminderItem[] = [],
  reminderSummary: any,
  timelineEvents: any[] = [],
  now: Date = new Date()
) {
  const deadlineTime = Number(task.deadlineTime);
  const timeRemainingMinutes = Number.isFinite(deadlineTime)
    ? Math.floor((deadlineTime - now.getTime()) / 60000)
    : 9999;
  const timeRemainingText = Number.isFinite(deadlineTime)
    ? formatCountdown(deadlineTime, now)
    : 'unknown time remaining';
  const priority = String(task.priority || 'medium').toLowerCase();
  const criticalness = String(task.criticalness || task.priority || 'medium').toLowerCase();
  const actionSteps =
    task.actionPlan?.length ? task.actionPlan :
    task.rescuePlan?.length ? task.rescuePlan :
    [];
  const completedStepMarkers = task.completedSteps || [];
  const isStepDone = (index: number) =>
    completedStepMarkers[index] === true || (completedStepMarkers as any[]).includes(index);
  const completedSteps = actionSteps.filter((_, index) => isStepDone(index)).length;
  const totalSteps = actionSteps.length;
  const remainingSteps = actionSteps.filter((_, index) => !isStepDone(index));
  const firstIncompleteStep =
    remainingSteps[0] ||
    actionSteps[0] ||
    `Open "${task.taskName}" and complete the smallest visible action.`;

  const ignoredCount = reminderSchedule.filter(r => r.status === 'ignored' || r.status === 'popup_ignored').length;
  const snoozedCount = reminderSchedule.filter(r => r.status === 'snoozed').length;
  const acknowledgedCount = reminderSchedule.filter(r => r.status === 'acknowledged' || r.status === 'completed' || r.status === 'triggered').length;
  const failedEmailOrCallCount = reminderSchedule.filter(r =>
    r.status === 'failed' && (resolveReminderChannel(r) === 'email' || resolveReminderChannel(r) === 'call')
  ).length;
  const pendingCount = reminderSchedule.filter(r => r.status === 'pending').length;
  const historyCount = reminderSchedule.filter(r => r.status !== 'pending').length + timelineEvents.length;
  const hasCallEscalation = reminderSchedule.some(r => resolveReminderChannel(r) === 'call');
  const hasEmailEscalation = reminderSchedule.some(r => resolveReminderChannel(r) === 'email');
  const isNearDeadline = timeRemainingMinutes >= 0 && timeRemainingMinutes <= 20;

  const domainAdvice = getLocalRecommendationDomainAdvice(task, String(firstIncompleteStep));
  const taskSpecificStep = domainAdvice.nextStep;

  let agentState = 'not_enough_data';
  let confidence = 0.72;
  let summary = '';
  let recommendedAction = '';
  let nextBestStep = taskSpecificStep;
  let reminderPlanAdvice = {
    action: 'keep' as 'keep' | 'reduce' | 'escalate' | 'pause' | 'cancel' | 'add',
    reason: 'The current reminder plan is safe to keep.',
    suggestedChanges: [] as string[]
  };
  const evidence = [
    `Time remaining: ${timeRemainingText}.`,
    `Reminder history: ${ignoredCount} ignored, ${snoozedCount} snoozed, ${acknowledgedCount} acknowledged/triggered, ${pendingCount} pending.`,
    `Checklist progress: ${completedSteps}/${totalSteps} steps completed.`,
    `Task type detected: ${domainAdvice.domain}.`
  ];

  if (task.status === 'completed') {
    agentState = 'completed';
    confidence = 1;
    summary = 'This task is already completed. No further reminder action is needed.';
    recommendedAction = 'No action needed.';
    nextBestStep = 'No next step required.';
    reminderPlanAdvice = {
      action: 'cancel',
      reason: 'The task is complete, so remaining pending reminders should stay cancelled.',
      suggestedChanges: []
    };
  } else if (Number.isFinite(deadlineTime) && deadlineTime <= now.getTime()) {
    agentState = 'overdue';
    confidence = 0.95;
    summary = 'The deadline has passed. Review whether this task still needs follow-up.';
    recommendedAction = `Decide whether "${task.taskName}" should be rescheduled, archived, or followed up manually.`;
    nextBestStep = `Open "${task.taskName}" and write one sentence: reschedule, follow up, or close.`;
    reminderPlanAdvice = {
      action: 'pause',
      reason: 'The deadline has passed, so old pending reminders should not keep firing.',
      suggestedChanges: ['Pause or cancel expired reminders and create a fresh task only if follow-up is still needed.']
    };
  } else if (ignoredCount >= 2 && timeRemainingMinutes <= 20) {
    agentState = 'urgent';
    confidence = 0.92;
    summary = `You ignored ${ignoredCount} reminders and only have ${timeRemainingText} left. Immediate action is needed.`;
    recommendedAction = `Stop adjusting reminders and execute the fastest useful version of "${task.taskName}" now. ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
    reminderPlanAdvice = {
      action: 'keep',
      reason: hasCallEscalation || hasEmailEscalation
        ? 'A final escalation already exists; do not create extra noise automatically.'
        : 'Do not add extra escalation automatically. Focus on one direct action now.',
      suggestedChanges: []
    };
  } else if (snoozedCount >= 2) {
    agentState = 'snoozing';
    confidence = 0.88;
    summary = `You snoozed this task ${snoozedCount} times, which suggests reminder noise or task friction.`;
    recommendedAction = `Reduce reminder noise and complete one small concrete part of "${task.taskName}". ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
    reminderPlanAdvice = {
      action: 'reduce',
      reason: 'Repeated snoozes suggest too many reminders may be creating resistance.',
      suggestedChanges: ['Keep the next useful pending reminder and cancel duplicate popup reminders.']
    };
  } else if (acknowledgedCount >= 1 && ignoredCount === 0) {
    agentState = 'on_track';
    confidence = 0.86;
    summary = 'You acknowledged at least one reminder and have not ignored any reminders, so the task is on track.';
    recommendedAction = `Keep the current plan and continue the next unfinished step for "${task.taskName}". ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
    reminderPlanAdvice = {
      action: 'keep',
      reason: 'The current reminder cadence is working because reminders are being acknowledged.',
      suggestedChanges: []
    };
  } else if ((criticalness === 'low' || priority === 'low') && isNearDeadline) {
    agentState = 'casual_urgent';
    confidence = 0.8;
    summary = `This is low criticalness but near its deadline (${timeRemainingText}), so use a simple popup-based action only.`;
    recommendedAction = `Do the quick version of "${task.taskName}" now, without email or call escalation. ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
    reminderPlanAdvice = {
      action: 'keep',
      reason: 'Low-criticalness tasks should stay popup-only even when close to the deadline.',
      suggestedChanges: []
    };
  } else if ((criticalness === 'high' || criticalness === 'critical' || priority === 'high' || priority === 'critical') && isNearDeadline) {
    agentState = 'urgent';
    confidence = 0.86;
    summary = `This high-importance task is near its deadline (${timeRemainingText}).`;
    recommendedAction = `Use the existing escalation plan, but start the next concrete step immediately. ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
    reminderPlanAdvice = {
      action: 'keep',
      reason: hasCallEscalation || hasEmailEscalation
        ? 'A final escalation already exists. Keep it, but do not create extra calls automatically.'
        : 'No extra call should be created automatically; use the current plan and act now.',
      suggestedChanges: []
    };
  } else if (historyCount === 0) {
    agentState = 'not_enough_data';
    confidence = 0.65;
    summary = 'Not enough reminder activity yet. The task is scheduled, but no reminder response history exists yet.';
    recommendedAction = `Start with the first practical step for "${task.taskName}" and wait for reminder response history before changing the plan. ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
  } else {
    agentState = 'on_track';
    confidence = 0.72;
    summary = `The task has active tracking and ${timeRemainingText} left. Continue with the next unfinished step.`;
    recommendedAction = `Continue the current plan for "${task.taskName}" without adding more reminders. ${domainAdvice.strategy}`;
    nextBestStep = taskSpecificStep;
  }

  if (failedEmailOrCallCount > 0) {
    evidence.push(`${failedEmailOrCallCount} email/call reminder attempt failed; avoid relying only on external escalation.`);
  }
  if (reminderSummary?.nextReminderAt) {
    evidence.push(`Next pending reminder: ${new Date(reminderSummary.nextReminderAt).toLocaleString()}.`);
  }

  const progressText = totalSteps > 0
    ? `Checklist progress is ${completedSteps}/${totalSteps}. ${remainingSteps[0] ? `The next unfinished checklist item is: "${remainingSteps[0]}".` : 'All checklist items appear complete.'}`
    : 'There is no checklist yet, so I am turning the task text into a concrete first action.';
  const behaviorText = ignoredCount || snoozedCount || acknowledgedCount
    ? `Reminder behavior so far: ${ignoredCount} ignored, ${snoozedCount} snoozed, ${acknowledgedCount} acknowledged/triggered, and ${pendingCount} still pending.`
    : `No reminder has been acted on yet. That means the best move is to start the task directly instead of changing the reminder plan.`;
  const tipText = domainAdvice.tips.map(tip => `- ${tip}`).join('\n');

  const userFriendlyMessage = [
    `## Timeline Diagnosis`,
    `I looked at "${task.taskName}" with the current reminder history. You have ${timeRemainingText}. ${progressText} ${behaviorText}`,
    `## My Personal Recommendation`,
    `I personally suggest this: ${recommendedAction}`,
    tipText,
    `## Next 5 Minutes`,
    `1. ${nextBestStep}\n2. Set a 5-minute timer and work only on that action.\n3. When the timer ends, either mark one checklist step complete or write the exact blocker so the next recommendation can react to real progress.`
  ].join('\n\n');

  return {
    source: 'local_agent',
    agentState,
    confidence,
    summary,
    evidence,
    reasoning: evidence,
    recommendedAction,
    nextBestStep,
    reminderPlanAdvice,
    shouldEscalate: false,
    shouldCall: false,
    shouldEmail: false,
    shouldPause: reminderPlanAdvice.action === 'pause',
    autoApplied: false,
    userFriendlyMessage,
    createdAt: now.toISOString()
  };
}

export default function App() {
  // Navigation & Session State
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const guestModeRef = useRef(false);
  const [currentView, setCurrentView] = useState<string>('dashboard');
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
  const [isEditingReminderPlan, setIsEditingReminderPlan] = useState<boolean>(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);

  // Insights Dashboard State
  const [lastAnalyzedTime, setLastAnalyzedTime] = useState<number>(() => {
    const stored = localStorage.getItem('remindly_insights_last_analyzed');
    return stored ? parseInt(stored, 10) : Date.now();
  });
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [polishedSummary, setPolishedSummary] = useState<string>(() => {
    return localStorage.getItem('remindly_insights_polished_summary') || '';
  });
  const [lastPolishedTime, setLastPolishedTime] = useState<number>(() => {
    const stored = localStorage.getItem('remindly_insights_last_polished_time');
    return stored ? parseInt(stored, 10) : 0;
  });
  const [isPolishing, setIsPolishing] = useState<boolean>(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [showAllBlockers, setShowAllBlockers] = useState<boolean>(false);

  // Firebase Authentication & Profile State
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isQuotaExceeded, setIsQuotaExceeded] = useState<boolean>(false);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);
  const [isSignUp, setIsSignUp] = useState<boolean>(false);

  // Profile Setup Form State
  const [profileNeedsSetup, setProfileNeedsSetup] = useState<boolean>(false);
  const [setupName, setSetupName] = useState<string>('');
  const [setupPhone, setSetupPhone] = useState<string>('');
  const [setupTimezone, setSetupTimezone] = useState<string>(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [setupEmailEnabled, setSetupEmailEnabled] = useState<boolean>(true);
  const [setupCallEscalationEnabled, setSetupCallEscalationEnabled] = useState<boolean>(false);

  // Sign up form state
  const [signUpName, setSignUpName] = useState<string>('');
  const [signUpEmail, setSignUpEmail] = useState<string>('');
  const [signUpPassword, setSignUpPassword] = useState<string>('');
  const [signUpPhone, setSignUpPhone] = useState<string>('');

  // Sign in form state
  const [signInEmail, setSignInEmail] = useState<string>('');
  const [signInPassword, setSignInPassword] = useState<string>('');

  // Firestore specific states
  const [cloudEvents, setCloudEvents] = useState<FirestoreEvent[]>([]);
  const [localEvents, setLocalEvents] = useState<any[]>(() => {
    try {
      const stored = localStorage.getItem('PANIC_PILOT_EVENTS');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [cloudInsights, setCloudInsights] = useState<FirestoreInsights | null>(null);
  const [dbLoading, setDbLoading] = useState<boolean>(false);

  // Custom Firebase configuration text (for custom override capability)
  const [customConfigText, setCustomConfigText] = useState<string>('');
  const [configSaveSuccess, setConfigSaveSuccess] = useState<boolean>(false);

  // AI Recommendation Engine States (task-specific)
  const [recommendationsByTaskId, setRecommendationsByTaskId] = useState<Record<string, any>>({});
  const [recommendationLoadingByTaskId, setRecommendationLoadingByTaskId] = useState<Record<string, boolean>>({});
  const [recommendationErrorByTaskId, setRecommendationErrorByTaskId] = useState<Record<string, string>>({});
  const [showProactiveBadge, setShowProactiveBadge] = useState<boolean>(false);
  const [recommendationHistory, setRecommendationHistory] = useState<any[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToastMessage = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Core local & memory states
  const [missions, setMissions] = useState<Mission[]>([]);
  const [settings, setAppSettings] = useState<AppSettings>(getSettings());
  const firestoreRefreshInFlightRef = useRef(false);
  const accountabilityCallInFlightRef = useRef<Set<string>>(new Set());
  const activationInFlightRef = useRef<Set<string>>(new Set());
  const activateAllInFlightRef = useRef(false);
  const applyingTemplateIdsRef = useRef<Set<string>>(new Set());

  const prepareMissionForLocalState = (
    mission: Mission,
    syncStatus: Mission['syncStatus']
  ): Mission => {
    const nowIso = new Date().toISOString();
    const createdAt = mission.createdAt || nowIso;
    const reminderSchedule = mission.reminderSchedule || [];
    return {
      ...mission,
      createdAt,
      updatedAt: nowIso,
      reminderSchedule,
      reminderSummary: computeReminderSummary(reminderSchedule),
      accountability: normalizeAccountability(mission.accountability, createdAt),
      syncStatus
    };
  };

  const upsertMissionLocal = (mission: Mission) => {
    setMissions(prev => {
      const updated = [mission, ...prev.filter(item => item.id !== mission.id)];
      saveMissions(updated);
      return updated;
    });
  };

  const saveNewMissionWithDbVerification = async (mission: Mission): Promise<Mission> => {
    const pendingMission = prepareMissionForLocalState(mission, fbUser ? 'pending' : 'synced');
    upsertMissionLocal(pendingMission);

    if (!fbUser) {
      return pendingMission;
    }

    try {
      await saveMissionToFirestore(fbUser.uid, pendingMission);
      const verifiedMission = await getMissionFromFirestore(fbUser.uid, pendingMission.id);
      if (!verifiedMission) {
        throw new Error(`Firestore read-back verification failed for task ${pendingMission.id}`);
      }

      const syncedMission = prepareMissionForLocalState(verifiedMission, 'synced');
      upsertMissionLocal(syncedMission);
      return syncedMission;
    } catch (err: any) {
      console.error("Firestore task save failed:", err);
      const failedMission = prepareMissionForLocalState(pendingMission, 'failed');
      upsertMissionLocal(failedMission);
      showToastMessage(`Database save failed for "${mission.taskName}". Kept local backup as sync failed.`);
      return failedMission;
    }
  };

  const withFirestoreTimeout = async <T,>(
    operation: Promise<T>,
    timeoutMs: number,
    label: string
  ): Promise<T> => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<T>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)} seconds.`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([operation, timeout]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  };
  
  // Form / Temporary State
  const [extractionLoading, setExtractionLoading] = useState<boolean>(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [showFullError, setShowFullError] = useState<boolean>(false);
  const [usedLocalExtractor, setUsedLocalExtractor] = useState<boolean>(false);
  
  // Extracted mission waiting for review
  const [provisionalMission, setProvisionalMission] = useState<Partial<Mission> | null>(null);
  const [provisionalMissions, setProvisionalMissions] = useState<Partial<Mission>[]>([]);
  const [activatingTaskIds, setActivatingTaskIds] = useState<Set<string>>(() => new Set());
  const [isActivatingAll, setIsActivatingAll] = useState<boolean>(false);
  const [activationProgressText, setActivationProgressText] = useState<string | null>(null);
  const [activationErrorByTaskId, setActivationErrorByTaskId] = useState<Record<string, string>>({});
  const handleProvisionalTimingChange = (prov: Partial<Mission>, idx: number, field: string, value: any) => {
    const updatedProv = { ...prov, [field]: value };
    const now = new Date();
    // We pass empty string as originalInput since timing changes are explicit overrides
    const timing = normalizeTaskTiming(updatedProv, "", now);
    
    updatedProv.dueDate = timing.dueDate;
    updatedProv.dueTime = timing.dueTime;
    updatedProv.timeBlock = timing.timeBlock as any;
    updatedProv.deadlineTime = timing.deadlineTime;
    updatedProv.timezone = timing.timezone;
    updatedProv.hasExactTime = timing.hasExactTime;
    updatedProv.timeWasInferred = timing.timeWasInferred;
    updatedProv.deadline = `By ${timing.dueTime || "end of day"} on ${timing.dueDate}`;

    updatedProv.reminderSchedule = buildReminderPlan(
      {
        id: updatedProv.id,
        taskName: updatedProv.taskName,
        dueDate: timing.dueDate,
        dueTime: timing.dueTime,
        deadlineTime: timing.deadlineTime,
        priority: (updatedProv.priority || 'medium') as any,
        createdAt: updatedProv.createdAt || now.toISOString(),
        riskScore: updatedProv.riskScore
      },
      settings,
      now
    );

    const updatedMissions = [...provisionalMissions];
    updatedMissions[idx] = updatedProv;
    setProvisionalMissions(updatedMissions);
  };

  const handleProvisionalAccountabilityChange = (
    prov: Partial<Mission>,
    idx: number,
    updates: Partial<AccountabilityConfig>
  ) => {
    const current = normalizeAccountability(prov.accountability, prov.createdAt || new Date().toISOString());
    let nextStatus: AccountabilityConfig['status'] = current.status;
    if (updates.enabled === false) {
      nextStatus = 'not_configured';
    } else if (updates.enabled === true && current.status === 'not_configured') {
      nextStatus = 'configured';
    }
    const next = normalizeAccountability(
      {
        ...current,
        ...updates,
        status: nextStatus,
        updatedAt: new Date().toISOString()
      },
      current.createdAt
    );
    const updatedMissions = [...provisionalMissions];
    updatedMissions[idx] = { ...prov, accountability: next };
    setProvisionalMissions(updatedMissions);
  };

  const createMissionFromProvisional = (prov: Partial<Mission>, index: number): Mission => {
    const now = new Date();
    const createdAt = now.toISOString();
    const targetDate = prov.dueDate || formatLocalDate(now);
    const targetTime = prov.dueTime || "";
    const timeBlock = prov.timeBlock || "Anytime Today";
    const deadlineTime = calculateDeadlineTime(targetDate, targetTime, timeBlock, now);
    const id = prov.id || `mission-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
    
    const resolvedCriticalness = prov.criticalness || "Medium";
    
    const reminderSchedule = buildReminderPlan(
      {
        id,
        taskName: prov.taskName || "Active Task",
        dueDate: targetDate,
        dueTime: targetTime,
        deadlineTime,
        reminderType: (prov.reminderType || "popup") as any,
        priority: (prov.priority || "medium") as any,
        createdAt,
        riskScore: prov.riskScore || 50,
        criticalness: resolvedCriticalness as any,
        criticalnessLocked: true
      },
      settings,
      now
    );

    return {
      id,
      taskName: prov.taskName || "Active Task",
      description: prov.description || prov.intent || "",
      intent: prov.description || prov.intent || "Complete task",
      category: prov.category || "Other",
      subCategory: prov.subCategory || "",
      priority: prov.priority || "medium",
      riskScore: prov.riskScore || 50,
      dueDate: targetDate,
      dueTime: targetTime,
      timeBlock,
      recurrence: prov.recurrence || "None",
      reminderType: prov.reminderType || "popup",
      blockers: prov.blockers || [],
      rescuePlan: prov.actionPlan || prov.rescuePlan || [],
      actionPlan: prov.actionPlan || prov.rescuePlan || [],
      reminderSchedule,
      reminderSummary: computeReminderSummary(reminderSchedule),
      status: "active",
      createdAt,
      updatedAt: createdAt,
      completedAt: null,
      missedAt: null,
      stuckGuides: [],
      currentSnoozesCount: 0,
      deadline: `By ${targetTime || "end of day"} on ${targetDate}`,
      deadlineTime,
      timezone: prov.timezone,
      hasExactTime: !!targetTime,
      timeWasInferred: prov.timeWasInferred,
      criticalness: resolvedCriticalness,
      criticalnessReason: prov.criticalnessReason || "Standard importance assigned for general tasks.",
      criticalnessSource: prov.criticalnessSource || "default",
      criticalnessLocked: true,
      accountability: normalizeAccountability(prov.accountability, createdAt)
    };
  };

  const createNextRecurringMission = (mission: Mission): Mission | null => {
    if (!["Daily", "Weekly", "Monthly"].includes(mission.recurrence || "")) return null;

    const [year, month, day] = (mission.dueDate || formatLocalDate(new Date())).split("-").map(Number);
    let nextDate = new Date(year, month - 1, day);
    if (mission.recurrence === "Daily") nextDate.setDate(nextDate.getDate() + 1);
    if (mission.recurrence === "Weekly") nextDate.setDate(nextDate.getDate() + 7);
    if (mission.recurrence === "Monthly") {
      const targetMonthStart = new Date(year, month, 1);
      const lastDayOfTargetMonth = new Date(
        targetMonthStart.getFullYear(),
        targetMonthStart.getMonth() + 1,
        0
      ).getDate();
      nextDate = new Date(
        targetMonthStart.getFullYear(),
        targetMonthStart.getMonth(),
        Math.min(day, lastDayOfTargetMonth)
      );
    }

    const now = new Date();
    const createdAt = now.toISOString();
    const dueDate = formatLocalDate(nextDate);
    const dueTime = mission.dueTime || "";
    const timeBlock = mission.timeBlock || "Anytime Today";
    const deadlineTime = calculateDeadlineTime(dueDate, dueTime, timeBlock, now);
    const id = `${mission.id}-next-${Date.now()}`;

    const reminderSchedule = buildReminderPlan({
      id,
      taskName: mission.taskName,
      dueDate,
      dueTime,
      deadlineTime,
      reminderType: mission.reminderType as any,
      priority: mission.priority as any,
      createdAt,
      riskScore: mission.riskScore
    }, settings, now);

    return {
      ...mission,
      id,
      dueDate,
      deadlineTime,
      deadline: `By ${dueTime || "end of day"} on ${dueDate}`,
      status: "active",
      createdAt,
      updatedAt: createdAt,
      completedAt: null,
      missedAt: null,
      completedSteps: mission.rescuePlan.map(() => false),
      stuckGuides: [],
      currentSnoozesCount: 0,
      reminderSchedule,
      reminderSummary: computeReminderSummary(reminderSchedule),
      accountability: mission.accountability?.enabled
        ? {
            ...normalizeAccountability(mission.accountability, createdAt),
            status: 'configured',
            lastCheckedAt: null,
            escalatedAt: null,
            escalationCallSid: null,
            escalationReason: '',
            createdAt,
            updatedAt: createdAt
          }
        : createDefaultAccountability(createdAt),
      syncStatus: 'pending'
    };
  };
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [rawDumpInput, setRawDumpInput] = useState<string>('');

  // Smart Filter states
  const [selectedFilterCategory, setSelectedFilterCategory] = useState<string>('All');
  const [selectedFilterPriority, setSelectedFilterPriority] = useState<string>('All');
  const [selectedFilterTimeBlock, setSelectedFilterTimeBlock] = useState<string>('All');
  const [selectedFilterRecurrence, setSelectedFilterRecurrence] = useState<string>('All');
  const [selectedFilterStatus, setSelectedFilterStatus] = useState<string>('All');
  const [selectedFilterType, setSelectedFilterType] = useState<string>('All'); // 'All' | 'email' | 'call' | 'popup'
  const [activeTodayTab, setActiveTodayTab] = useState<string>('All'); // 'All' | 'Morning' | 'Afternoon' | 'Evening' | 'Tonight' | 'Overdue'
  const [dashboardTab, setDashboardTab] = useState<'today' | 'all_active' | 'history' | 'templates' | 'categories'>('today');
  const [historyTab, setHistoryTab] = useState<'completed' | 'active' | 'overdue'>('completed');

  // New State variables for custom creation in dashboard sub-tabs
  const [showCreateTemplateForm, setShowCreateTemplateForm] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDesc, setNewTemplateDesc] = useState('');
  const [newTemplateCategory, setNewTemplateCategory] = useState('Work');
  const [newTemplateDefaultPriority, setNewTemplateDefaultPriority] = useState('medium');
  const [newTemplateDefaultCriticalness, setNewTemplateDefaultCriticalness] = useState('Medium');
  const [newTemplateRecurrenceType, setNewTemplateRecurrenceType] = useState<'manual' | 'daily' | 'weekdays' | 'weekly'>('manual');
  const [newTemplateItems, setNewTemplateItems] = useState<TemplateItem[]>([]);
  const [applyingTemplateIds, setApplyingTemplateIds] = useState<Set<string>>(() => new Set());
  const [templateApplyDateById, setTemplateApplyDateById] = useState<Record<string, string>>({});
  const [showCreateCategoryForm, setShowCreateCategoryForm] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Active simulated notification state
  const [activeNotification, setActiveNotification] = useState<{
    mission: Mission;
    reminder: ReminderItem;
  } | null>(null);
  const triggeredReminderIdsRef = useRef<Set<string>>(new Set());
  const manualCallInFlightRef = useRef<Set<string>>(new Set());

  // Local clock state for active countdowns
  const [currentTime, setCurrentTime] = useState<number>(Date.now());

  const hasLoggedReminderEvent = (reminderId: string | null | undefined, eventType: string) => {
    if (!reminderId) return false;
    return [...localEvents, ...cloudEvents].some((evt: any) =>
      evt?.reminderId === reminderId && evt?.type === eventType
    );
  };

  const hasLoggedTaskEvent = (missionId: string, eventType: string) => {
    return [...localEvents, ...cloudEvents].some((evt: any) =>
      evt?.missionId === missionId && evt?.type === eventType
    );
  };

  // Call Reminder Test & Execution states
  const [callReminderStatus, setCallReminderStatus] = useState<string | null>(null);
  const [callDebugInfo, setCallDebugInfo] = useState<{
    recipientPhone: string;
    callerPhone: string;
    apiResponse: any;
    callSid: string;
    errorCode: string;
    errorMessage: string;
    provider?: string;
    endpointCalled?: boolean;
    realCallAttempted?: boolean;
    status: 'idle' | 'calling' | 'success' | 'failed';
  }>({
    recipientPhone: '',
    callerPhone: '',
    apiResponse: null,
    callSid: '',
    errorCode: '',
    errorMessage: '',
    provider: 'twilio',
    endpointCalled: false,
    realCallAttempted: false,
    status: 'idle'
  });

  const isValidE164Phone = (phone: string = '') => /^\+[1-9]\d{7,14}$/.test(normalizePhoneNumber(phone));

  const getTwilioFailureMessage = (data: any, fallback: string = 'Twilio call failed.') => {
    const rawMessage = data?.failureReason || data?.errorMessage || data?.error || data?.message || fallback;
    const message = String(rawMessage || fallback);
    const code = String(data?.errorCode || data?.code || '');
    if (code === '21608' || code === '21219' || /21608|21219|unverified|trial/i.test(message)) {
      return `Twilio Trial Account Restriction: Recipient number is unverified. To resolve, go to your Twilio Console -> Phone Numbers -> Verified Caller IDs and add this recipient phone number (+916374737792 / the target contact), or upgrade to a paid Twilio account.`;
    }
    if (code === '21215' || /21215|geo|permission/i.test(message)) {
      return `Twilio rejected the call. Check verified caller ID or voice geo permissions. ${message}`;
    }
    return message;
  };

  const readCallResponseJson = async (response: Response) => {
    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      return {
        success: false,
        realCall: false,
        provider: 'twilio',
        errorMessage: text,
        failureReason: text
      };
    }
  };

  const maskCallDebugResponse = (response: any) => {
    if (!response || typeof response !== 'object' || Array.isArray(response)) return response;
    const sanitized = { ...response };
    ['to', 'from', 'phoneNumber', 'recipientPhone', 'callerPhone'].forEach(key => {
      if (sanitized[key]) sanitized[key] = maskPhoneNumber(String(sanitized[key]));
    });
    ['authToken', 'TWILIO_AUTH_TOKEN', 'token'].forEach(key => {
      if (sanitized[key]) sanitized[key] = '[hidden]';
    });
    return sanitized;
  };

  const resolveUserCallPhone = async () => {
    let recipientPhone = '';
    const isMaskedOrInvalid = (p: string) => !p || p.includes('*') || !/^\+[1-9]\d{7,14}$/.test(normalizePhoneNumber(p));

    if (fbUser) {
      try {
        const latestProfile = await getUserProfile(fbUser.uid);
        if (latestProfile) {
          setUserProfile(latestProfile);
          recipientPhone = latestProfile.phone || '';
        }
      } catch (err) {
        console.warn("Could not read user profile from Firestore:", err);
      }
    }
    if (isMaskedOrInvalid(recipientPhone) && userProfile) {
      recipientPhone = userProfile.phone || '';
    }
    if (isMaskedOrInvalid(recipientPhone) && settings && settings.contactPhone) {
      recipientPhone = settings.contactPhone;
    }
    return normalizePhoneNumber(recipientPhone);
  };

  const callTwilioReminderEndpoint = async (mission: Mission, phoneNumber: string) => {
    const response = await fetch('/api/trigger-call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: fbUser?.uid || 'anonymous',
        taskId: mission.id,
        taskName: mission.taskName,
        phoneNumber
      })
    });
    const data = await readCallResponseJson(response);
    if (!response.ok || data.success !== true || data.realCall !== true || !data.callSid) {
      throw {
        data,
        message: getTwilioFailureMessage(data, `Server returned HTTP ${response.status}`)
      };
    }
    return data;
  };

  const getCallReminderMainStatus = (
    syntheticStatus: ReminderItem['syntheticCallStatus'],
    realStatus: ReminderItem['realCallStatus']
  ): ReminderItem['status'] => {
    const syntheticShown = syntheticStatus === 'shown' || syntheticStatus === 'acknowledged' || syntheticStatus === 'dismissed';
    if (realStatus === 'completed') return 'completed';
    if (realStatus === 'failed') return syntheticShown ? 'partial_success' : 'failed';
    return syntheticShown ? 'triggered' : 'failed';
  };

  const updateCallReminderRecord = async (
    missionId: string,
    reminderId: string,
    status: ReminderItem['status'],
    extraData: Partial<ReminderItem>,
    baseReminder?: ReminderItem
  ) => {
    const updatedAt = extraData.updatedAt || new Date().toISOString();
    let missionForFirestore: Mission | null = null;

    setMissions(prev => {
      const updated = prev.map(mission => {
        if (mission.id !== missionId) return mission;
        let found = false;
        let reminderSchedule = mission.reminderSchedule.map(reminder => {
          if (reminder.id !== reminderId) return reminder;
          found = true;
          return {
            ...reminder,
            ...extraData,
            status,
            updatedAt
          };
        });

        if (!found && baseReminder) {
          reminderSchedule = [{
            ...baseReminder,
            ...extraData,
            status,
            updatedAt
          }, ...reminderSchedule];
        }

        const nextMission = {
          ...mission,
          reminderSchedule,
          reminderSummary: computeReminderSummary(reminderSchedule),
          updatedAt
        };
        missionForFirestore = nextMission;
        return nextMission;
      });
      saveMissions(updated);
      return updated;
    });

    setActiveNotification(prev => {
      if (!prev || prev.reminder.id !== reminderId) return prev;
      return {
        ...prev,
        reminder: {
          ...prev.reminder,
          ...extraData,
          status,
          updatedAt
        }
      };
    });

    if (fbUser && missionForFirestore) {
      await saveMissionToFirestore(fbUser.uid, missionForFirestore).catch(console.error);
    }
  };

  const triggerCallReminder = async (
    reminder: ReminderItem,
    task: Mission,
    profile: UserProfile | null = userProfile,
    options: { manualTest?: boolean } = {}
  ) => {
    const triggeredAt = new Date().toISOString();
    const callReminder: ReminderItem = {
      ...reminder,
      id: reminder.id || `call-rem-${Date.now()}`,
      taskId: reminder.taskId || task.id,
      userId: reminder.userId || fbUser?.uid || 'anonymous',
      type: 'call_triggered',
      channel: 'call',
      status: 'triggered',
      message: reminder.message || `Call reminder started for '${task.taskName}'.`,
      triggeredAt: reminder.triggeredAt || triggeredAt,
      completedAt: null,
      syntheticCallStatus: 'shown',
      realCallStatus: 'not_started',
      realCallProvider: 'twilio',
      provider: 'twilio',
      realCall: false,
      realCallSid: null,
      callSid: null,
      realCallFailureReason: '',
      failureReason: ''
    };

    setCallReminderStatus("Call reminder started");
    setActiveNotification({
      mission: {
        ...task,
        reminderSchedule: task.reminderSchedule.some(r => r.id === callReminder.id)
          ? task.reminderSchedule
          : [callReminder, ...task.reminderSchedule]
      },
      reminder: callReminder
    });

    await updateCallReminderRecord(task.id, callReminder.id, 'triggered', {
      syntheticCallStatus: 'shown',
      realCallStatus: 'not_started',
      realCallProvider: 'twilio',
      realCallSid: null,
      realCallFailureReason: '',
      triggeredAt: callReminder.triggeredAt,
      completedAt: null,
      failedAt: null,
      provider: 'twilio',
      realCall: false,
      callSid: null,
      failureReason: '',
      twilioStatus: ''
    }, callReminder);

    await logSystemEvent(task.id, 'synthetic_call_shown', `In-app call alert shown for '${task.taskName}'.`, callReminder.id, 'Synthetic Call Shown', {
      syntheticCallStatus: 'shown',
      manualTest: !!options.manualTest
    });

    let phoneNumber = '';
    const isMaskedOrInvalid = (p: string) => !p || p.includes('*') || !/^\+[1-9]\d{7,14}$/.test(normalizePhoneNumber(p));

    if (profile?.phone && !isMaskedOrInvalid(profile.phone)) {
      phoneNumber = normalizePhoneNumber(profile.phone);
    }
    if (!phoneNumber) {
      phoneNumber = await resolveUserCallPhone();
    }

    if (!isValidE164Phone(phoneNumber)) {
      const failedAt = new Date().toISOString();
      const failureReason = "Add a valid phone number to receive real calls.";
      await updateCallReminderRecord(task.id, callReminder.id, 'partial_success', {
        realCallStatus: 'failed',
        realCallProvider: 'twilio',
        realCallSid: null,
        realCallFailureReason: failureReason,
        provider: 'twilio',
        realCall: false,
        failureReason,
        callSid: null,
        failedAt,
        twilioStatus: 'failed'
      }, callReminder);
      await logSystemEvent(task.id, 'real_call_failed', failureReason, callReminder.id, 'Real Call Failed', {
        provider: 'twilio',
        realCall: false,
        errorCode: 'INVALID_PHONE_FORMAT'
      });
      setCallReminderStatus("Real phone call failed. Please check Twilio setup or phone number.");
      setCallDebugInfo({
        recipientPhone: phoneNumber,
        callerPhone: '',
        apiResponse: { success: false, realCall: false, provider: 'twilio', errorMessage: failureReason },
        callSid: '',
        errorCode: phoneNumber ? 'INVALID_PHONE_FORMAT' : 'MISSING_PHONE',
        errorMessage: failureReason,
        provider: 'twilio',
        endpointCalled: false,
        realCallAttempted: false,
        status: 'failed'
      });
      showToastMessage(failureReason);
      return;
    }

    await updateCallReminderRecord(task.id, callReminder.id, 'triggered', {
      realCallStatus: 'calling',
      realCallProvider: 'twilio',
      realCallSid: null,
      realCallFailureReason: '',
      provider: 'twilio',
      realCall: true,
      failureReason: '',
      twilioStatus: 'calling'
    }, callReminder);
    await logSystemEvent(task.id, 'real_call_triggered', `Real Twilio call request started for ${maskPhoneNumber(phoneNumber)}.`, callReminder.id, 'Real Call Triggered', {
      provider: 'twilio',
      realCall: true
    });
    setCallDebugInfo({
      recipientPhone: phoneNumber,
      callerPhone: '',
      apiResponse: null,
      callSid: '',
      errorCode: '',
      errorMessage: '',
      provider: 'twilio',
      endpointCalled: true,
      realCallAttempted: true,
      status: 'calling'
    });

    try {
      const data = await callTwilioReminderEndpoint(task, phoneNumber);
      const completedAt = new Date().toISOString();
      await updateCallReminderRecord(task.id, callReminder.id, 'completed', {
        realCallStatus: 'completed',
        realCallProvider: 'twilio',
        realCallSid: data.callSid,
        realCallFailureReason: '',
        provider: 'twilio',
        realCall: true,
        callSid: data.callSid,
        triggeredAt: callReminder.triggeredAt,
        completedAt,
        failureReason: '',
        twilioStatus: data.status || 'queued'
      }, callReminder);
      await logSystemEvent(task.id, 'real_call_completed', `Real Twilio call queued successfully (SID: ${data.callSid}).`, callReminder.id, 'Real Call Completed', {
        provider: 'twilio',
        realCall: true,
        callSid: data.callSid,
        twilioStatus: data.status || 'queued'
      });
      setCallReminderStatus("Real Twilio call triggered.");
      setCallDebugInfo({
        recipientPhone: phoneNumber,
        callerPhone: data.from || '',
        apiResponse: data,
        callSid: data.callSid,
        errorCode: '',
        errorMessage: '',
        provider: 'twilio',
        endpointCalled: true,
        realCallAttempted: true,
        status: 'success'
      });
      showToastMessage("Real Twilio call triggered.");
    } catch (err: any) {
      const failedAt = new Date().toISOString();
      const data = err?.data || {};
      const failureReason = err?.message || getTwilioFailureMessage(data);
      console.error("Scheduled Twilio call failed:", data || err);
      await updateCallReminderRecord(task.id, callReminder.id, 'partial_success', {
        realCallStatus: 'failed',
        realCallProvider: 'twilio',
        realCallSid: null,
        realCallFailureReason: failureReason,
        provider: 'twilio',
        realCall: false,
        failureReason,
        callSid: null,
        failedAt,
        twilioStatus: 'failed'
      }, callReminder);
      await logSystemEvent(task.id, 'real_call_failed', `Real Twilio call failed: ${failureReason}`, callReminder.id, 'Real Call Failed', {
        provider: 'twilio',
        realCall: false,
        errorCode: data.errorCode || null
      });
      setCallReminderStatus("Real phone call failed. Please check Twilio setup or phone number.");
      setCallDebugInfo({
        recipientPhone: phoneNumber,
        callerPhone: data.from || '',
        apiResponse: data || null,
        callSid: '',
        errorCode: data.errorCode || 'TWILIO_CALL_FAILED',
        errorMessage: failureReason,
        provider: 'twilio',
        endpointCalled: true,
        realCallAttempted: true,
        status: 'failed'
      });
      showToastMessage("Real phone call failed. Please check Twilio setup or phone number.");
    }
  };

  const triggerSimulatedCallReminder = async (mission: Mission) => {
    await logSystemEvent(mission.id, 'call_simulated', `Initiating explicit synthetic-only voice reminder modal.`);
    
    // Add an explicitly labelled synthetic-only call reminder to schedule and set active notification.
    const simRemId = `sim-call-${Date.now()}`;
    const simReminder: ReminderItem = {
      id: simRemId,
      type: 'call_triggered',
      channel: 'call',
      triggerTimeOffsetMinutes: 10,
      scheduledAt: new Date().toISOString(),
      message: `📞 [SIMULATED] Outbound voice escalation reminder for '${mission.taskName}'.`,
      status: 'simulated' as const,
      triggeredAt: new Date().toISOString()
    };

    let updated = missions.map(m => {
      if (m.id === mission.id) {
        return {
          ...m,
          reminderSchedule: [simReminder, ...m.reminderSchedule]
        };
      }
      return m;
    });
    setMissions(updated);
    saveMissions(updated);

    setActiveNotification({
      mission: {
        ...mission,
        reminderSchedule: [simReminder, ...mission.reminderSchedule]
      },
      reminder: simReminder
    });

    if (fbUser) {
      try {
        await saveMissionToFirestore(fbUser.uid, {
          ...mission,
          reminderSchedule: [simReminder, ...mission.reminderSchedule]
        });
      } catch (e) {
        console.warn("Could not update simulated reminder status in Firestore:", e);
      }
    }

    setTimeout(() => setCallReminderStatus(null), 4000);
  };

  const handleTrigger10MinCallReminder = async (mission: Mission, isManualTest: boolean = false) => {
    const callRequestKey = mission.id || 'manual-call';
    if (manualCallInFlightRef.current.has(callRequestKey)) return;
    manualCallInFlightRef.current.add(callRequestKey);
    try {
      await logSystemEvent(
        mission.id,
        'call_reminder_requested',
        `Starting dual call reminder for '${mission.taskName}'.`,
        null,
        isManualTest ? 'Manual Call Test Requested' : 'Call Reminder Requested',
        { provider: 'twilio', realCall: true, syntheticCall: true, manualTest: isManualTest }
      );
      setCallReminderStatus("Call reminder started");
      setCallDebugInfo({
        recipientPhone: '',
        callerPhone: '',
        apiResponse: null,
        callSid: '',
        errorCode: '',
        errorMessage: '',
        provider: 'twilio',
        endpointCalled: false,
        realCallAttempted: false,
        status: 'calling'
      });

      const requestedAt = new Date().toISOString();
      const callReminder: ReminderItem = {
        id: `call-rem-${Date.now()}`,
        taskId: mission.id,
        userId: fbUser?.uid || 'anonymous',
        type: 'call_triggered',
        channel: 'call',
        triggerTimeOffsetMinutes: 10,
        scheduledAt: requestedAt,
        message: `Call reminder started for '${mission.taskName}'.`,
        status: 'pending',
        syntheticCallStatus: 'not_started',
        realCallStatus: 'not_started',
        realCallProvider: 'twilio',
        triggeredAt: null,
        completedAt: null,
        failedAt: null
      };

      await triggerCallReminder(callReminder, mission, userProfile, { manualTest: isManualTest });
    } finally {
      manualCallInFlightRef.current.delete(callRequestKey);
    }
  };

  const renderCallDebugPanel = () => {
    if (callDebugInfo.status === 'idle') return null;
    return (
      <div className="mt-3 p-3 bg-white rounded-xl border border-rose-150 text-[11px] font-mono text-slate-700 space-y-1.5 w-full">
        <div className="font-bold text-rose-800 border-b border-rose-100 pb-1 flex items-center justify-between">
          <span>⚙️ DEPLOYED COMMUNICATION PATHWAY DEBUG PANEL</span>
          <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase ${
            callDebugInfo.status === 'calling' ? 'bg-amber-100 text-amber-800 animate-pulse' :
            callDebugInfo.status === 'success' ? 'bg-emerald-100 text-emerald-800' :
            'bg-rose-100 text-rose-800'
          }`}>
            {callDebugInfo.status}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-1 md:gap-x-4">
          <div>
            <span className="font-semibold text-slate-500">Real call attempted:</span>{' '}
            <span className="text-slate-900 font-bold">{callDebugInfo.realCallAttempted ? 'yes' : 'no'}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-500">Endpoint called:</span>{' '}
            <span className="text-slate-900 font-bold">{callDebugInfo.endpointCalled ? '/api/trigger-call' : 'not called'}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-500">Provider:</span>{' '}
            <span className="text-slate-900 font-bold">{callDebugInfo.provider || 'twilio'}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-500">Recipient (To):</span>{' '}
            <span className="text-slate-900 font-bold">{callDebugInfo.recipientPhone ? maskPhoneNumber(callDebugInfo.recipientPhone) : '(not loaded)'}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-500">Twilio Caller (From):</span>{' '}
            <span className="text-slate-900 font-bold">{callDebugInfo.callerPhone ? maskPhoneNumber(callDebugInfo.callerPhone) : '(server env)'}</span>
          </div>
          {callDebugInfo.callSid && (
            <div className="col-span-1 md:col-span-2 mt-1">
              <span className="font-semibold text-slate-500">Call SID:</span>{' '}
              <span className="text-emerald-700 font-bold bg-emerald-50 px-1 py-0.5 rounded select-all font-mono">{callDebugInfo.callSid}</span>
            </div>
          )}
          {callDebugInfo.errorCode && (
            <div className="col-span-1 md:col-span-2 text-rose-600 mt-1">
              <span className="font-semibold text-rose-700">Twilio Error Code:</span>{' '}
              <span className="bg-rose-50 px-1.5 py-0.5 rounded border border-rose-100 font-bold">{callDebugInfo.errorCode}</span>
              <p className="mt-1 text-[10.5px] leading-relaxed text-rose-700 font-sans font-medium whitespace-pre-wrap">{callDebugInfo.errorMessage}</p>
            </div>
          )}
          {callDebugInfo.apiResponse && (
            <div className="col-span-1 md:col-span-2 mt-1">
              <details className="cursor-pointer">
                <summary className="text-[9px] text-slate-400 uppercase select-none hover:text-slate-600 transition">View Raw Server Response JSON</summary>
                <pre className="mt-1 p-2 bg-slate-50 rounded text-[9.5px] overflow-auto max-h-32 text-slate-600 border border-slate-100">
                  {JSON.stringify(maskCallDebugResponse(callDebugInfo.apiResponse), null, 2)}
                </pre>
              </details>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Trigger onboarding on first login
  useEffect(() => {
    if (isLoggedIn) {
      const hasSeen = localStorage.getItem('remindly_onboarding_seen');
      if (!hasSeen) {
        setIsOnboardingOpen(true);
      }
    }
  }, [isLoggedIn]);

  // Load agent recommendation history & evaluate local proactive trigger
  useEffect(() => {
    if (!selectedMissionId) {
      setShowProactiveBadge(false);
      return;
    }

    const m = missions.find(x => x.id === selectedMissionId);
    if (!m) return;

    // Load recommendation history
    if (fbUser) {
      getAgentRecommendations(fbUser.uid, m.id)
        .then(res => setRecommendationHistory(res))
        .catch(console.error);
    }

    // Cache existing latestAgentRecommendation in the task-specific state if not present
    if (m.latestAgentRecommendation && !recommendationsByTaskId[m.id]) {
      setRecommendationsByTaskId(prev => ({
        ...prev,
        [m.id]: m.latestAgentRecommendation
      }));
    }

    // Evaluate local trigger conditions
    const schedule = m.reminderSchedule || [];
    const ignoredCount = schedule.filter((r: any) => r.status === 'ignored' || r.status === 'popup_ignored').length;
    const snoozedCount = schedule.filter((r: any) => r.status === 'snoozed').length;
    const acknowledgedCount = schedule.filter((r: any) => r.status === 'acknowledged' || r.status === 'completed').length;

    let isUrgentByRemaining = false;
    let isOverloadedBySnooze = snoozedCount >= 2;
    let isNotAcknowledgedUrgent = false;

    const createdTime = new Date(m.createdAt).getTime();
    const deadlineTime = new Date(m.deadlineTime).getTime();
    const originalWindowMs = deadlineTime - createdTime;
    const nowTime = new Date(currentTime).getTime();
    const remainingMs = deadlineTime - nowTime;
    const remainingMinutes = remainingMs / 60000;

    if (originalWindowMs > 0 && remainingMs > 0) {
      const remainingPercent = (remainingMs / originalWindowMs) * 100;
      if (remainingPercent < 20) {
        isUrgentByRemaining = true;
      }
    }

    if (remainingMinutes > 0 && remainingMinutes <= 15 && acknowledgedCount === 0) {
      isNotAcknowledgedUrgent = true;
    }

    const hasStuckEvent = m.stuckGuides && m.stuckGuides.length > 0;
    const hasIgnored = ignoredCount > 0;

    if (m.status === 'active' && (hasIgnored || isOverloadedBySnooze || isUrgentByRemaining || isNotAcknowledgedUrgent || hasStuckEvent)) {
      setShowProactiveBadge(true);
    } else {
      setShowProactiveBadge(false);
    }
  }, [selectedMissionId, missions, currentTime, fbUser]);

  // Request a new smart recommendation. Gemini is preferred; local fallback is used only when Gemini/API is unavailable.
  const handleGetSmartRecommendation = async (taskId: string) => {
    const m = missions.find(x => x.id === taskId);
    if (!m) return;

    setRecommendationLoadingByTaskId(prev => ({ ...prev, [taskId]: true }));
    setRecommendationErrorByTaskId(prev => ({ ...prev, [taskId]: '' }));

    try {
      const nowDate = new Date(currentTime);
      const taskEvents = [...localEvents, ...cloudEvents]
        .filter((evt: any) => evt && evt.missionId === taskId)
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const schedule = m.reminderSchedule || [];
      const summary = computeReminderSummary(schedule);
      const localFallback = generateLocalTaskRecommendation(
        m,
        schedule,
        summary,
        taskEvents,
        nowDate
      );
      const deadlineMs = Number(m.deadlineTime);
      const createdMs = new Date(m.createdAt).getTime();
      const elapsedMinutes = Number.isFinite(createdMs)
        ? Math.max(0, Math.floor((nowDate.getTime() - createdMs) / 60000))
        : null;
      const timeRemainingMinutes = Number.isFinite(deadlineMs)
        ? Math.floor((deadlineMs - nowDate.getTime()) / 60000)
        : null;
      const originalWindowMinutes =
        Number.isFinite(deadlineMs) && Number.isFinite(createdMs)
          ? Math.max(1, Math.floor((deadlineMs - createdMs) / 60000))
          : null;
      const completedMarkers = m.completedSteps || [];
      const actionSteps =
        m.actionPlan?.length ? m.actionPlan :
        m.rescuePlan?.length ? m.rescuePlan :
        [];
      const isStepDone = (index: number) =>
        completedMarkers[index] === true || (completedMarkers as any[]).includes(index);
      const completedStepCount = actionSteps.filter((_, index) => isStepDone(index)).length;
      const ignoredCount = schedule.filter((r: any) => r.status === 'ignored' || r.status === 'popup_ignored').length;
      const snoozedCount = schedule.filter((r: any) => r.status === 'snoozed').length;
      const acknowledgedCount = schedule.filter((r: any) =>
        r.status === 'acknowledged' || r.status === 'completed' || r.status === 'triggered'
      ).length;
      const pendingCount = schedule.filter((r: any) => r.status === 'pending').length;

      const placeholderRec = {
        ...localFallback,
        recommendationId: `rec-local-placeholder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        taskId,
        source: 'local_fallback',
        isPlaceholder: true,
        debugStatus: 'gemini_pending',
        debug: {
          endpointCalled: false,
          geminiStatus: 'pending',
          usedGemini: false,
          failureReason: '',
          generatedAt: nowDate.toISOString(),
          taskId
        }
      };
      setRecommendationsByTaskId(prev => ({ ...prev, [taskId]: placeholderRec }));

      let recommendation: any = placeholderRec;
      let recommendationSource = 'local_fallback';
      let geminiFailureReason = '';

      try {
        console.info('[AI REC] Calling /api/agent-recommendation', { taskId, userId: fbUser?.uid || 'anonymous' });
        const response = await withFirestoreTimeout(
          fetch('/api/agent-recommendation', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              taskId,
              userId: fbUser?.uid || 'anonymous',
              task: m,
              reminderSchedule: schedule,
              reminderSummary: summary,
              timelineEvents: taskEvents,
              userBehaviorSummary: {
                pendingCount,
                ignoredCount,
                snoozedCount,
                acknowledgedCount,
                completedStepCount,
                totalStepCount: actionSteps.length
              },
              timeRemainingMinutes,
              agentContext: {
                task: m,
                reminderSchedule: schedule,
                reminderSummary: summary,
                reminderTimeline: schedule.map(reminder => ({
                  id: reminder.id,
                  channel: reminder.channel,
                  type: reminder.type,
                  status: reminder.status,
                  scheduledAt: reminder.scheduledAt,
                  message: reminder.message,
                  triggeredAt: reminder.triggeredAt,
                  acknowledgedAt: reminder.acknowledgedAt,
                  ignoredAt: reminder.ignoredAt,
                  snoozedAt: reminder.snoozedAt
                })),
                timelineEvents: taskEvents,
                previousRecommendations: recommendationHistory,
                pendingCount,
                ignoredCount,
                snoozedCount,
                acknowledgedCount,
                timeRemainingMinutes,
                timing: {
                  now: nowDate.toISOString(),
                  createdAt: m.createdAt,
                  deadlineTime: m.deadlineTime,
                  elapsedMinutes,
                  timeRemainingMinutes,
                  timeRemainingText: Number.isFinite(deadlineMs)
                    ? formatCountdown(deadlineMs, nowDate)
                    : 'unknown time remaining',
                  elapsedPercent:
                    originalWindowMinutes && elapsedMinutes !== null
                      ? Math.min(100, Math.max(0, Math.round((elapsedMinutes / originalWindowMinutes) * 100)))
                      : null
                },
                progress: {
                  completedStepCount,
                  totalStepCount: actionSteps.length,
                  completedSteps: actionSteps.filter((_, index) => isStepDone(index)),
                  remainingSteps: actionSteps.filter((_, index) => !isStepDone(index))
                }
              }
            })
          }),
          120000,
          'Gemini recommendation'
        );

        if (!response.ok) {
          throw new Error(`Recommendation API returned HTTP ${response.status}`);
        }

        const data = await response.json();
        console.info('[AI REC] /api/agent-recommendation response', {
          taskId,
          success: data?.success,
          source: data?.source,
          debug: data?.debug,
          error: data?.error
        });

        if (data?.success === true && data?.source === 'gemini' && data?.recommendation) {
          recommendation = {
            ...localFallback,
            ...data.recommendation,
            source: 'gemini',
            evidence: data.recommendation.evidence || data.recommendation.reasoning || localFallback.evidence,
            reasoning: data.recommendation.reasoning || data.recommendation.evidence || localFallback.reasoning,
            debugStatus: 'gemini_success',
            debug: {
              ...(data.debug || {}),
              endpointCalled: true,
              geminiStatus: 'success',
              failureReason: '',
              generatedAt: data.debug?.generatedAt || nowDate.toISOString(),
              taskId
            },
            createdAt: nowDate.toISOString()
          };
          recommendationSource = 'gemini';
        } else {
          geminiFailureReason =
            data?.error ||
            data?.debug?.failureReason ||
            `Recommendation API returned ${data?.source || 'unknown source'} without Gemini success.`;
          throw new Error(geminiFailureReason);
        }
      } catch (apiErr: any) {
        geminiFailureReason = apiErr?.message || 'Gemini recommendation unavailable.';
        console.warn('Gemini recommendation unavailable; using improved local fallback:', geminiFailureReason, apiErr);
        recommendation = {
          ...localFallback,
          source: 'local_fallback',
          debugStatus: 'gemini_failed',
          debug: {
            endpointCalled: true,
            geminiStatus: 'failed',
            usedGemini: false,
            failureReason: geminiFailureReason,
            generatedAt: nowDate.toISOString(),
            taskId
          },
          summary: `${localFallback.summary} Gemini was unavailable, so this recommendation was generated locally from the task timeline.`
        };
        recommendationSource = 'local_fallback';
        setRecommendationErrorByTaskId(prev => ({
          ...prev,
          [taskId]: geminiFailureReason
        }));
      }

      const rec = {
        ...recommendation,
        recommendationId: `rec-${recommendationSource}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        taskId
      };

      setRecommendationsByTaskId(prev => ({ ...prev, [taskId]: rec }));

      const updatedMissions = missions.map(item =>
        item.id === taskId
          ? { ...item, latestAgentRecommendation: rec, updatedAt: new Date().toISOString() }
          : item
      );
      setMissions(updatedMissions);
      saveMissions(updatedMissions);
      setShowProactiveBadge(false);
      setRecommendationLoadingByTaskId(prev => ({ ...prev, [taskId]: false }));

      void (async () => {
        await logSystemEvent(
          taskId,
          'agent_recommendation_generated',
          `${recommendationSource === 'gemini' ? 'Gemini' : 'Local fallback'} recommendation generated from task details, reminder history, and timeline events.`,
          null,
          recommendationSource === 'gemini' ? 'Gemini Agent Recommendation' : 'Local Fallback Recommendation',
          { recommendationId: rec.recommendationId, source: recommendationSource }
        );

        if (fbUser) {
          const saveSource = recommendationSource === 'gemini' ? 'gemini' : 'local_fallback';
          await saveAgentRecommendation(fbUser.uid, taskId, rec, saveSource, false);
          const hist = await getAgentRecommendations(fbUser.uid, taskId);
          setRecommendationHistory(hist);
        }
      })().catch(err => {
        console.warn('Could not persist local recommendation history:', err);
      });
    } catch (err: any) {
      console.error('Local recommendation failed:', err);
      setRecommendationErrorByTaskId(prev => ({
        ...prev,
        [taskId]: err?.message || 'Could not generate local recommendation.'
      }));
    } finally {
      setRecommendationLoadingByTaskId(prev => ({ ...prev, [taskId]: false }));
    }
  };

  // User applies suggestion manually
  const handleApplyAgentSuggestion = async (taskId: string, rec: any) => {
    const m = missions.find(x => x.id === taskId);
    if (!m) return;

    // Apply reminder plan adjustment requested by the advice
    let schedule = [...(m.reminderSchedule || [])];
    const action = rec.reminderPlanAdvice?.action;

    if (action === 'reduce') {
      let keptPendingPopup = false;
      schedule = schedule.map(r => {
        if ((r.channel === 'in_app' || r.type === 'popup_sent') && r.status === 'pending') {
          if (!keptPendingPopup) {
            keptPendingPopup = true;
            return r;
          }
          return {
            ...r,
            status: 'cancelled' as const,
            cancelledAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
        }
        return r;
      });
    } else if (action === 'pause' || action === 'cancel') {
      schedule = schedule.map(r => {
        if (r.status === 'pending') {
          return {
            ...r,
            status: 'cancelled' as const,
            cancelledAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
        }
        return r;
      });
    }

    const updatedMissions = missions.map(item => {
      if (item.id === taskId) {
        return { ...item, reminderSchedule: schedule, reminderSummary: computeReminderSummary(schedule) };
      }
      return item;
    });

    setMissions(updatedMissions);
    saveMissions(updatedMissions);
    if (fbUser) {
      await saveMissionToFirestore(fbUser.uid, { ...m, reminderSchedule: schedule, reminderSummary: computeReminderSummary(schedule) });
    }

    await logSystemEvent(
      taskId,
      'agent_recommendation_applied',
      `Applied AI recommendation: ${rec.recommendedAction || rec.summary}`,
      null,
      'AI Recommendation Applied',
      { recommendationId: rec.recommendationId }
    );

    showToastMessage("Applied agent suggestion successfully.");
    setRecommendationsByTaskId(prev => ({ ...prev, [taskId]: null }));
  };

  // User decides to keep current plan
  const handleKeepCurrentPlan = async (taskId: string) => {
    const rec = recommendationsByTaskId[taskId];
    const recId = rec?.recommendationId || null;

    await logSystemEvent(
      taskId,
      'agent_recommendation_dismissed',
      'User chose to keep current plan and dismissed suggestion.',
      null,
      'AI Recommendation Dismissed',
      { recommendationId: recId }
    );

    showToastMessage("Maintained current reminder plan.");
    setRecommendationsByTaskId(prev => ({ ...prev, [taskId]: null }));
  };

  // Subscribe to Firebase Authentication State Changes
  useEffect(() => {
    registerQuotaExceededCallback(() => {
      setIsQuotaExceeded(true);
    });

    // Load local storage fallback categories and templates on mount
    try {
      const storedCats = localStorage.getItem('PANIC_PILOT_CATEGORIES');
      if (storedCats) {
        const parsed = JSON.parse(storedCats);
        if (Array.isArray(parsed)) setCustomCategories(parsed);
      }
      const storedTmpls = localStorage.getItem(TEMPLATE_STORAGE_KEY);
      if (storedTmpls) {
        const parsed = JSON.parse(storedTmpls);
        if (Array.isArray(parsed)) setTemplates(parsed.map(normalizeTemplateBlueprint));
      }
    } catch (e) {
      console.error(e);
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthLoading(true);
      if (user) {
        guestModeRef.current = false;
        setFbUser(user);
        setIsLoggedIn(true);
        try {
          // Check if profile exists in Firestore
          const exists = await checkUserProfileExists(user.uid);
          if (exists) {
            const profile = await getUserProfile(user.uid);
            if (profile) {
              setUserProfile(profile);
              setProfileNeedsSetup(false);

              // Update local AppSettings to match Firebase profile parameters
              const localSet = getSettings();
              const syncedSettings: AppSettings = {
                ...localSet,
                userName: profile.name,
                contactEmail: profile.email,
                contactPhone: profile.phone
              };
              setAppSettings(syncedSettings);
              saveSettings(syncedSettings);

              // Load records
              await refreshFirestoreData(user.uid);
              setCurrentView('dashboard');
            } else {
              setSetupName(user.displayName || '');
              setSetupPhone('');
              setSetupTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
              setSetupEmailEnabled(true);
              setSetupCallEscalationEnabled(false);
              setProfileNeedsSetup(true);
            }
          } else {
            // Profile does not exist, go to Profile Setup!
            setSetupName(user.displayName || '');
            setSetupPhone('');
            setSetupTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
            setSetupEmailEnabled(true);
            setSetupCallEscalationEnabled(false);
            setProfileNeedsSetup(true);
          }
        } catch (err: any) {
          console.error("Firebase startup data load failed", err);
          const errMsg = err?.message || String(err);
          if (errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exceeded')) {
            setIsQuotaExceeded(true);
          }
          setAuthError("Failed to fetch cloud credentials. Running in local fallback mode.");
          // Fallback to local storage if offline or DB failed
          setMissions(getMissions());
        }
      } else {
        setFbUser(null);
        setUserProfile(null);
        setProfileNeedsSetup(false);
        if (!guestModeRef.current) {
          setIsLoggedIn(false);
          // Load default mock/local missions if logged out
          setMissions(getMissions());
        }
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Sync with Firestore Data helper
  const refreshFirestoreData = async (uid: string) => {
    if (firestoreRefreshInFlightRef.current) return;
    firestoreRefreshInFlightRef.current = true;
    setDbLoading(true);
    try {
      const activeCloudMissions = (await withFirestoreTimeout(
        getMissionsFromFirestore(uid),
        10000,
        'Firestore task load'
      )).map(mission => ({
        ...mission,
        syncStatus: 'synced' as const
      }));
      const cloudIds = new Set(activeCloudMissions.map(mission => mission.id));
      const unsyncedLocalBackups = getMissions().filter(mission =>
        (mission.syncStatus === 'pending' || mission.syncStatus === 'failed') &&
        !cloudIds.has(mission.id)
      );
      const mergedMissions = [...activeCloudMissions, ...unsyncedLocalBackups];
      setMissions(mergedMissions);
      saveMissions(mergedMissions);

      withFirestoreTimeout(getEventsFromFirestore(uid), 7000, 'Firestore event load')
        .then(setCloudEvents)
        .catch(err => console.warn("Firestore event load skipped:", err));
      withFirestoreTimeout(getOrComputeInsightsInFirestore(uid, mergedMissions), 7000, 'Firestore insight load')
        .then(setCloudInsights)
        .catch(err => console.warn("Firestore insight load skipped:", err));
      withFirestoreTimeout(getCustomCategories(uid), 7000, 'Firestore category load')
        .then(setCustomCategories)
        .catch(err => console.warn("Firestore category load skipped:", err));
      withFirestoreTimeout(getTemplates(uid), 7000, 'Firestore template load')
        .then(cloudTemplates => {
          const normalizedTemplates = cloudTemplates.map(normalizeTemplateBlueprint);
          setTemplates(normalizedTemplates);
          saveTemplatesLocal(normalizedTemplates);
        })
        .catch(err => console.warn("Firestore template load skipped:", err));
    } catch (err) {
      console.error("Firestore sync query failed:", err);
      showToastMessage("Could not load Firestore tasks. Showing local backup only.");
      const fallback = missions.length > 0 ? missions : getMissions();
      setMissions(fallback);
    } finally {
      firestoreRefreshInFlightRef.current = false;
      setDbLoading(false);
    }
  };

  // Synchronized logger for logging both locally and to Firestore
  const logSystemEvent = async (
    missionId: string,
    type: string,
    description: string,
    reminderId?: string | null,
    title?: string | null,
    metadata?: any
  ) => {
    const finalReminderId = reminderId || null;
    const finalTitle = title || type.replace('_', ' ');
    if (finalReminderId && hasLoggedReminderEvent(finalReminderId, type)) {
      return;
    }
    if (
      !finalReminderId &&
      [
        'task_completed',
        'task_overdue',
        'accountability_configured',
        'accountability_updated',
        'accountability_call_eligible',
        'accountability_call_triggered',
        'accountability_call_completed',
        'accountability_call_failed',
        'accountability_call_skipped'
      ].includes(type) &&
      hasLoggedTaskEvent(missionId, type)
    ) {
      return;
    }
    const newEvent = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      missionId,
      taskId: missionId,
      userId: fbUser?.uid || 'anonymous',
      reminderId: finalReminderId,
      type,
      title: finalTitle,
      description,
      metadata: metadata || {},
      createdAt: new Date().toISOString()
    };
    
    setLocalEvents(prev => {
      const updated = [newEvent, ...prev];
      try {
        localStorage.setItem('PANIC_PILOT_EVENTS', JSON.stringify(updated));
      } catch (e) {
        console.warn("Storage writing disabled", e);
      }
      return updated;
    });

    if (fbUser) {
      try {
        await logCustomEvent(fbUser.uid, missionId, type, description, finalReminderId, finalTitle, metadata);
        const eventsList = await getEventsFromFirestore(fbUser.uid);
        setCloudEvents(eventsList);
      } catch (err) {
        console.warn("Could not log custom event to Firestore:", err);
      }
    }
  };

  // Update storage and Firestore whenever missions are modified locally
  const updateMissions = async (updated: Mission[]) => {
    setMissions(updated);
    saveMissions(updated);
    
    // If authenticated, make sure they are pushed to firestore too!
    if (fbUser) {
      try {
        // Iterate and save
        for (const m of updated) {
          await saveMissionToFirestore(fbUser.uid, m);
        }
      } catch (err) {
        console.warn("Could not save to firestore:", err);
      }
    }
  };

  const resetTemplateForm = (template?: Template) => {
    if (template) {
      const normalized = normalizeTemplateBlueprint(template);
      setEditingTemplateId(normalized.id);
      setNewTemplateName(getTemplateDisplayName(normalized));
      setNewTemplateDesc(normalized.description || '');
      setNewTemplateCategory(normalized.category || 'Work');
      setNewTemplateDefaultPriority(normalized.defaultPriority || 'medium');
      setNewTemplateDefaultCriticalness(normalized.defaultCriticalness || 'Medium');
      setNewTemplateRecurrenceType(normalized.recurrenceType || 'manual');
      setNewTemplateItems(normalized.steps && normalized.steps.length > 0 ? normalized.steps : [createBlankTemplateStep(0)]);
    } else {
      setEditingTemplateId(null);
      setNewTemplateName('');
      setNewTemplateDesc('');
      setNewTemplateCategory('Work');
      setNewTemplateDefaultPriority('medium');
      setNewTemplateDefaultCriticalness('Medium');
      setNewTemplateRecurrenceType('manual');
      setNewTemplateItems([createBlankTemplateStep(0)]);
    }
  };

  const persistTemplates = async (nextTemplates: Template[], templateToSave?: Template) => {
    if (fbUser && templateToSave) {
      await saveTemplate(fbUser.uid, templateToSave);
    }
    setTemplates(nextTemplates);
    saveTemplatesLocal(nextTemplates);
  };

  const handleTemplateFormSubmit = async () => {
    const cleanName = newTemplateName.trim();
    if (!cleanName) {
      showToastMessage("Template name is required.");
      return;
    }

    const cleanedSteps = newTemplateItems.map((step, index) => ({
      ...step,
      stepId: step.stepId || `step-${Date.now()}-${index}`,
      title: (step.title || '').trim(),
      description: (step.description || '').trim(),
      timeMode: step.timeMode || 'fixed_time',
      fixedTime: step.fixedTime || step.dueTime || '',
      dayOffset: Number.isFinite(Number(step.dayOffset)) ? Number(step.dayOffset) : 0,
      priority: step.priority || '',
      criticalness: step.criticalness || '',
      reminderProfile: step.reminderProfile || 'normal',
      order: index
    }));

    if (cleanedSteps.length === 0 || cleanedSteps.some(step => !step.title)) {
      showToastMessage("Add at least one step with a title before saving.");
      return;
    }

    const invalidStep = cleanedSteps.find(step =>
      step.timeMode === 'fixed_time'
        ? !/^([01]\d|2[0-3]):[0-5]\d$/.test(step.fixedTime || '')
        : !Number.isFinite(Number(step.dayOffset))
    );
    if (invalidStep) {
      showToastMessage("Each step needs a valid fixed time or day offset.");
      return;
    }

    const nowIso = new Date().toISOString();
    const existingTemplate = editingTemplateId
      ? templates.find(template => template.id === editingTemplateId)
      : null;
    const templateId = existingTemplate?.id || `template-${Date.now()}`;
    const completeTemplate = normalizeTemplateBlueprint({
      id: templateId,
      templateId,
      userId: fbUser?.uid,
      name: cleanName,
      templateName: cleanName,
      category: newTemplateCategory,
      description: newTemplateDesc.trim(),
      defaultPriority: newTemplateDefaultPriority,
      defaultCriticalness: newTemplateDefaultCriticalness,
      recurrenceType: newTemplateRecurrenceType,
      steps: cleanedSteps,
      items: cleanedSteps,
      createdAt: existingTemplate?.createdAt || nowIso,
      updatedAt: nowIso,
      lastAppliedAt: existingTemplate?.lastAppliedAt || null,
      lastAppliedTargetDate: existingTemplate?.lastAppliedTargetDate || null,
      isActive: true
    });

    const nextTemplates = editingTemplateId
      ? templates.map(template => template.id === editingTemplateId ? completeTemplate : template)
      : [completeTemplate, ...templates];

    try {
      await persistTemplates(nextTemplates, completeTemplate);
      setShowCreateTemplateForm(false);
      resetTemplateForm();
      showToastMessage(editingTemplateId ? "Template updated. Future tasks will use the new blueprint." : "Template saved successfully.");
    } catch (err) {
      console.error("Template save failure:", err);
      showToastMessage("Could not save template. Please try again.");
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    const template = templates.find(item => item.id === templateId);
    if (!template) return;
    const confirmDelete = window.confirm(`Delete template "${getTemplateDisplayName(template)}"? Tasks already created from it will stay.`);
    if (!confirmDelete) return;

    if (fbUser) {
      try {
        await deleteTemplate(fbUser.uid, templateId);
      } catch (err) {
        console.error("Template delete failure:", err);
        showToastMessage("Could not delete template in Firestore. Please try again.");
        return;
      }
    }

    const updated = templates.filter(item => item.id !== templateId);
    setTemplates(updated);
    saveTemplatesLocal(updated);
    showToastMessage("Template deleted. Existing generated tasks were not changed.");
  };

  const addDaysToLocalDate = (dateStr: string, dayOffset: number) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + dayOffset);
    return formatLocalDate(date);
  };

  const getTimeBlockForTemplateTime = (time: string) => {
    const hour = Number((time || '').split(':')[0]);
    if (!Number.isFinite(hour)) return 'Anytime Today';
    if (hour >= 5 && hour < 12) return 'Morning';
    if (hour >= 12 && hour < 17) return 'Afternoon';
    if (hour >= 17 && hour < 20) return 'Evening';
    return 'Tonight';
  };

  const createMissionFromTemplateStep = (
    template: Template,
    step: TemplateItem,
    targetDate: string,
    index: number
  ): Mission => {
    const now = new Date();
    const createdAt = now.toISOString();
    const dayOffset = Number.isFinite(Number(step.dayOffset)) ? Number(step.dayOffset) : 0;
    const dueDate = addDaysToLocalDate(targetDate, dayOffset);
    const dueTime = step.timeMode === 'day_offset' ? (step.fixedTime || '') : (step.fixedTime || step.dueTime || '09:00');
    const timeBlock = dueTime ? getTimeBlockForTemplateTime(dueTime) : 'Anytime Today';
    const deadlineTime = calculateDeadlineTime(dueDate, dueTime, timeBlock, now);
    const id = `task-template-${template.id}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
    const taskPriority = (step.priority || template.defaultPriority || 'medium') as Mission['priority'];
    const taskCriticalness = (step.criticalness || template.defaultCriticalness || 'Medium') as Mission['criticalness'];
    const reminderPriority = step.reminderProfile === 'gentle'
      ? 'low'
      : step.reminderProfile === 'strong'
        ? 'high'
        : taskPriority;
    const reminderCriticalness = step.reminderProfile === 'strong'
      ? 'High'
      : step.reminderProfile === 'gentle'
        ? 'Low'
        : taskCriticalness;

    const reminderSchedule = buildReminderPlan(
      {
        id,
        taskName: step.title || `${getTemplateDisplayName(template)} Step`,
        dueDate,
        dueTime,
        deadlineTime,
        reminderType: 'popup' as any,
        priority: reminderPriority as any,
        createdAt,
        riskScore: 50,
        criticalness: reminderCriticalness as any,
        criticalnessLocked: true
      },
      settings,
      now
    );

    return {
      id,
      taskName: step.title || `${getTemplateDisplayName(template)} Step`,
      description: step.description || template.description || '',
      intent: step.description || template.description || `Task generated from ${getTemplateDisplayName(template)} template.`,
      category: template.category || 'Other',
      subCategory: '',
      priority: taskPriority,
      riskScore: 50,
      dueDate,
      dueTime,
      timeBlock,
      recurrence: 'None',
      templateId: template.id,
      reminderType: 'popup',
      blockers: [],
      rescuePlan: [step.title || `${getTemplateDisplayName(template)} Step`],
      actionPlan: [step.title || `${getTemplateDisplayName(template)} Step`],
      reminderSchedule,
      reminderSummary: computeReminderSummary(reminderSchedule),
      status: 'active',
      createdAt,
      updatedAt: createdAt,
      completedAt: null,
      missedAt: null,
      stuckGuides: [],
      currentSnoozesCount: 0,
      deadline: `By ${dueTime || 'end of day'} on ${dueDate}`,
      deadlineTime,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      hasExactTime: !!dueTime,
      timeWasInferred: !dueTime,
      criticalness: taskCriticalness,
      criticalnessReason: `Created from reusable template "${getTemplateDisplayName(template)}".`,
      criticalnessSource: 'template',
      criticalnessLocked: true,
      source: 'template',
      sourceTemplateId: template.id,
      sourceTemplateName: getTemplateDisplayName(template),
      accountability: createDefaultAccountability(createdAt),
      syncStatus: 'pending'
    };
  };

  const applyTemplate = async (templateId: string, targetDate: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate || '')) {
      showToastMessage("Choose a valid date before applying this template.");
      return;
    }

    const template = templates.find(item => item.id === templateId);
    if (!template) {
      showToastMessage("Template not found.");
      return;
    }
    const normalizedTemplate = normalizeTemplateBlueprint(template);
    const applyKey = `${templateId}:${targetDate}`;
    if (applyingTemplateIdsRef.current.has(applyKey)) return;

    if (normalizedTemplate.lastAppliedTargetDate === targetDate) {
      const confirmAgain = window.confirm("This template was already applied for this date. Apply again?");
      if (!confirmAgain) return;
    }

    applyingTemplateIdsRef.current.add(applyKey);
    setApplyingTemplateIds(prev => {
      const next = new Set(prev);
      next.add(applyKey);
      return next;
    });
    showToastMessage("Creating tasks from template...");

    try {
      const steps = (normalizedTemplate.steps || []).sort((a, b) => (a.order || 0) - (b.order || 0));
      if (steps.length === 0) {
        showToastMessage("This template has no steps to apply.");
        return;
      }

      const createdTasks: Mission[] = [];
      let failedCount = 0;
      for (let index = 0; index < steps.length; index++) {
        const mission = createMissionFromTemplateStep(normalizedTemplate, steps[index], targetDate, index);
        const savedMission = await saveNewMissionWithDbVerification(mission);
        if (savedMission.syncStatus === 'failed') {
          failedCount += 1;
          continue;
        }

        createdTasks.push(savedMission);
        await logSystemEvent(
          savedMission.id,
          'template_task_created',
          `Task created from reusable template "${getTemplateDisplayName(normalizedTemplate)}".`,
          null,
          'Template task created',
          {
            templateId: normalizedTemplate.id,
            templateName: getTemplateDisplayName(normalizedTemplate),
            targetDate
          }
        );
      }

      if (createdTasks.length > 0) {
        setMissions(prev => mergeUniqueById(prev, createdTasks));
      }

      const nowIso = new Date().toISOString();
      const updatedTemplate = {
        ...normalizedTemplate,
        lastAppliedAt: nowIso,
        lastAppliedTargetDate: targetDate,
        updatedAt: nowIso
      };
      const updatedTemplates = templates.map(item => item.id === templateId ? updatedTemplate : item);
      let templateMetadataSaved = true;
      try {
        await persistTemplates(updatedTemplates, updatedTemplate);
      } catch (err) {
        templateMetadataSaved = false;
        console.warn("Template last-applied metadata could not be saved:", err);
        setTemplates(updatedTemplates);
        saveTemplatesLocal(updatedTemplates);
      }

      if (createdTasks.length > 0) {
        setDashboardTab('today');
        setCurrentView('dashboard');
      }

      if (failedCount > 0) {
        showToastMessage(`Template partially applied. ${createdTasks.length} tasks created, ${failedCount} failed.`);
      } else if (!templateMetadataSaved) {
        showToastMessage(`Template applied. ${createdTasks.length} tasks created. Last-applied timestamp saved locally only.`);
      } else {
        showToastMessage(`Template applied. ${createdTasks.length} tasks created.`);
      }
    } catch (err) {
      console.error("Template apply failed:", err);
      showToastMessage("Could not apply template. Please try again.");
    } finally {
      applyingTemplateIdsRef.current.delete(applyKey);
      setApplyingTemplateIds(prev => {
        const next = new Set(prev);
        next.delete(applyKey);
        return next;
      });
    }
  };

  const updateMissionAccountabilityDraft = (taskId: string, updates: Partial<AccountabilityConfig>) => {
    const nowIso = new Date().toISOString();
    const updated = missions.map(mission => {
      if (mission.id !== taskId) return mission;
      const current = normalizeAccountability(mission.accountability, mission.createdAt);
      const next = normalizeAccountability(
        {
          ...current,
          ...updates,
          status: updates.enabled === false
            ? 'not_configured'
            : updates.enabled === true && current.status === 'not_configured'
              ? 'configured'
              : current.status,
          updatedAt: nowIso
        },
        current.createdAt
      );
      return {
        ...mission,
        accountability: next,
        updatedAt: nowIso
      };
    });
    setMissions(updated);
    saveMissions(updated);
  };

  const handleSaveAccountabilitySettings = async (taskId: string) => {
    const target = missions.find(mission => mission.id === taskId);
    if (!target) return;

    const error = getAccountabilityValidationError(target.accountability);
    if (error) {
      alert(error);
      return;
    }

    const nowIso = new Date().toISOString();
    const normalized = normalizeAccountability(target.accountability, target.createdAt);
    const terminalAccountabilityStatuses: AccountabilityConfig['status'][] = ['called', 'calling', 'failed'];
    const preservedStatus: AccountabilityConfig['status'] = terminalAccountabilityStatuses.includes(normalized.status)
      ? normalized.status
      : 'configured';
    const finalAccountability: AccountabilityConfig = {
      ...normalized,
      status: normalized.enabled ? preservedStatus : 'not_configured',
      contactPhone: normalizePhoneNumber(normalized.contactPhone),
      updatedAt: nowIso
    };
    const updatedTask: Mission = {
      ...target,
      accountability: finalAccountability,
      updatedAt: nowIso
    };
    const updated = missions.map(mission => mission.id === taskId ? updatedTask : mission);
    setMissions(updated);
    saveMissions(updated);

    if (fbUser) {
      try {
        await saveMissionToFirestore(fbUser.uid, updatedTask);
        const accountEventType = finalAccountability.enabled
          ? hasLoggedTaskEvent(taskId, 'accountability_configured')
            ? 'accountability_updated'
            : 'accountability_configured'
          : 'accountability_call_skipped';
        await logSystemEvent(
          taskId,
          accountEventType,
          finalAccountability.enabled
            ? `Accountability escalation configured for ${finalAccountability.contactName}.`
            : 'Accountability escalation disabled for this task.',
          null,
          accountEventType === 'accountability_updated'
            ? 'Accountability Updated'
            : finalAccountability.enabled
              ? 'Accountability Configured'
              : 'Accountability Disabled',
          {
            contactName: finalAccountability.contactName,
            phoneMasked: maskPhoneNumber(finalAccountability.contactPhone),
            ignoredReminderThreshold: finalAccountability.ignoredReminderThreshold,
            finalCallMinutesBeforeDeadline: finalAccountability.finalCallMinutesBeforeDeadline
          }
        );
      } catch (err) {
        console.error("Failed to save accountability settings:", err);
        showToastMessage("Could not save accountability settings to Firestore.");
        return;
      }
    }

    showToastMessage(finalAccountability.enabled
      ? "Accountability contact saved for this task."
      : "Accountability escalation disabled for this task."
    );
  };

  const triggerAccountabilityEscalation = async (
    mission: Mission,
    decision: ReturnType<typeof shouldTriggerAccountabilityCall>
  ) => {
    if (!fbUser || !decision.shouldTrigger || accountabilityCallInFlightRef.current.has(mission.id)) return;

    accountabilityCallInFlightRef.current.add(mission.id);
    const nowIso = new Date().toISOString();
    const accountability = normalizeAccountability(mission.accountability, mission.createdAt);

    try {
      const existingEscalations = await getAccountabilityEscalationsForTask(fbUser.uid, mission.id);
      const activeOrCompletedEscalation = existingEscalations.find(
        esc => esc.status === 'completed' || esc.status === 'triggered'
      );
      if (activeOrCompletedEscalation) {
        const reconciledStatus = 'called';
        const reconciledAccountability: AccountabilityConfig = {
          ...accountability,
          status: reconciledStatus,
          escalatedAt: activeOrCompletedEscalation.completedAt || activeOrCompletedEscalation.createdAt || accountability.escalatedAt,
          escalationCallSid: activeOrCompletedEscalation.callSid || accountability.escalationCallSid,
          escalationReason: activeOrCompletedEscalation.reason || accountability.escalationReason,
          updatedAt: new Date().toISOString()
        };
        const reconciledMission = {
          ...mission,
          accountability: reconciledAccountability,
          updatedAt: reconciledAccountability.updatedAt
        };
        const reconciledMissions = missions.map(item => item.id === mission.id ? reconciledMission : item);
        setMissions(reconciledMissions);
        saveMissions(reconciledMissions);
        await saveMissionToFirestore(fbUser.uid, reconciledMission).catch(console.error);
        return;
      }

      let contactPhone = accountability.contactPhone || '';
      if (contactPhone.includes('*')) {
        // Find an unmasked phone number for this same contact name in other tasks
        const match = missions.find(m => {
          const acc = normalizeAccountability(m.accountability, m.createdAt);
          return acc.contactName === accountability.contactName && acc.contactPhone && !acc.contactPhone.includes('*');
        });
        if (match) {
          const acc = normalizeAccountability(match.accountability, match.createdAt);
          contactPhone = acc.contactPhone;
        }
      }

      const lockedAccountability: AccountabilityConfig = {
        ...accountability,
        status: 'calling',
        contactPhone,
        lastCheckedAt: nowIso,
        escalationReason: decision.reason,
        updatedAt: nowIso
      };
      const lockedMission: Mission = {
        ...mission,
        accountability: lockedAccountability,
        updatedAt: nowIso
      };
      const lockedMissions = missions.map(item => item.id === mission.id ? lockedMission : item);
      setMissions(lockedMissions);
      saveMissions(lockedMissions);
      await saveMissionToFirestore(fbUser.uid, lockedMission);

      const escalationId = `acct-${mission.id}-${Date.now()}`;
      const baseEscalation = {
        escalationId,
        userId: fbUser.uid,
        taskId: mission.id,
        contactName: lockedAccountability.contactName,
        contactPhone: contactPhone,
        channel: 'call' as const,
        reason: decision.reason,
        ignoredReminderCount: decision.ignoredReminderCount,
        timeRemainingMinutes: decision.timeRemainingMinutes,
        status: 'triggered' as const,
        callSid: null,
        createdAt: nowIso,
        completedAt: null,
        failedAt: null
      };
      await saveAccountabilityEscalationToFirestore(baseEscalation);
      await logSystemEvent(mission.id, 'accountability_call_eligible', decision.reason, null, 'Accountability Call Eligible', {
        ignoredReminderCount: decision.ignoredReminderCount,
        timeRemainingMinutes: decision.timeRemainingMinutes
      });
      await logSystemEvent(mission.id, 'accountability_call_triggered', `Calling accountability contact ${lockedAccountability.contactName}.`, null, 'Accountability Call Triggered', {
        escalationId,
        phoneMasked: maskPhoneNumber(contactPhone)
      });

      const response = await fetch('/api/trigger-accountability-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: fbUser.uid,
          taskId: mission.id,
          userName: userProfile?.name || settings.userName,
          taskName: mission.taskName,
          contactName: lockedAccountability.contactName,
          phoneNumber: contactPhone,
          shareTaskName: !!lockedAccountability.shareTaskName
        })
      });
      const data = await response.json().catch(() => ({}));
      const completedAt = new Date().toISOString();
      const success = response.ok && data.success === true && data.realCall === true && !!data.callSid;
      const callSid = data.callSid || null;
      const failureReason = getTwilioFailureMessage(data, 'Unknown Twilio error');

      await saveAccountabilityEscalationToFirestore({
        ...baseEscalation,
        status: success ? 'completed' : 'failed',
        callSid,
        completedAt: success ? completedAt : null,
        failedAt: success ? null : completedAt
      });

      const finalAccountability: AccountabilityConfig = {
        ...lockedAccountability,
        status: success ? 'called' : 'failed',
        escalatedAt: completedAt,
        escalationCallSid: callSid,
        escalationReason: success ? decision.reason : failureReason,
        updatedAt: completedAt
      };
      const finalMission: Mission = {
        ...lockedMission,
        accountability: finalAccountability,
        updatedAt: completedAt
      };
      const finalMissions = missions.map(item => item.id === mission.id ? finalMission : item);
      setMissions(finalMissions);
      saveMissions(finalMissions);
      await saveMissionToFirestore(fbUser.uid, finalMission);

      await logSystemEvent(
        mission.id,
        success ? 'accountability_call_completed' : 'accountability_call_failed',
        success
          ? `Accountability call completed for ${finalAccountability.contactName}.`
          : `Accountability call failed for ${finalAccountability.contactName}: ${failureReason}.`,
        null,
        success ? 'Accountability Call Completed' : 'Accountability Call Failed',
        { escalationId, callSid, errorCode: data.errorCode || null, realCall: success, provider: 'twilio' }
      );
      showToastMessage(success
        ? `Accountability call placed to ${finalAccountability.contactName}.`
        : `Accountability call failed for ${finalAccountability.contactName}.`
      );
    } catch (err: any) {
      console.error("Accountability escalation failed:", err);
      const failedAt = new Date().toISOString();
      const failedAccountability: AccountabilityConfig = {
        ...accountability,
        status: 'failed',
        lastCheckedAt: failedAt,
        escalatedAt: failedAt,
        escalationReason: err?.message || decision.reason,
        updatedAt: failedAt
      };
      const failedMission: Mission = {
        ...mission,
        accountability: failedAccountability,
        updatedAt: failedAt
      };
      const failedMissions = missions.map(item => item.id === mission.id ? failedMission : item);
      setMissions(failedMissions);
      saveMissions(failedMissions);
      if (fbUser) {
        await saveMissionToFirestore(fbUser.uid, failedMission).catch(console.error);
        await logSystemEvent(
          mission.id,
          'accountability_call_failed',
          `Accountability call failed before Twilio request: ${err?.message || 'unknown error'}.`,
          null,
          'Accountability Call Failed'
        );
      }
    } finally {
      accountabilityCallInFlightRef.current.delete(mission.id);
    }
  };

  // Reconcile reminder data created by older builds or returned by AI without
  // explicit channel/status fields. This never regenerates default reminders
  // for existing tasks; it only preserves history and skips/cancels stale
  // pending reminders that should not pop again after refresh.
  useEffect(() => {
    if (missions.length === 0) return;

    const repairNow = new Date();
    const changedMissionIds = new Set<string>();
    const migrated = missions.map(mission => {
      let isMigrated = false;
      let criticalness = mission.criticalness;
      let criticalnessReason = mission.criticalnessReason;
      let criticalnessSource = mission.criticalnessSource;
      let criticalnessLocked = mission.criticalnessLocked;

      if (!criticalness) {
        criticalness = "Medium";
        criticalnessReason = "Standard importance assigned for general tasks.";
        criticalnessSource = "default";
        criticalnessLocked = true;
        isMigrated = true;
      }

      if (isMigrated) {
        changedMissionIds.add(mission.id);
        return {
          ...mission,
          criticalness,
          criticalnessReason,
          criticalnessSource,
          criticalnessLocked
        };
      }
      return mission;
    });

    const reconciliation = reconcileOverdueTasks(migrated, repairNow, settings.fastMode);
    reconciliation.changedMissionIds.forEach(id => changedMissionIds.add(id));

    if (changedMissionIds.size === 0) return;
    setMissions(reconciliation.missions);
    saveMissions(reconciliation.missions);

    if (fbUser) {
      reconciliation.missions
        .filter(mission => changedMissionIds.has(mission.id))
        .forEach(mission => {
          saveMissionToFirestore(fbUser.uid, mission).catch(err => {
            console.warn("Could not persist reconciled reminder schedule:", err);
          });
          if (mission.status === 'overdue') {
            logSystemEvent(
              mission.id,
              'task_overdue',
              'Task deadline passed before completion. Pending reminders were skipped so old alerts do not repeat.',
              null,
              'Task overdue'
            ).catch(console.warn);
          }
        });
    }
  }, [missions, settings.fastMode, fbUser?.uid]);

  const updateSettings = async (updated: AppSettings) => {
    setAppSettings(updated);
    saveSettings(updated);

    // If authenticated, update user profile parameters in Firestore!
    if (fbUser && userProfile) {
      try {
        const updatedProfile = {
          name: updated.userName,
          phone: updated.contactPhone,
          email: updated.contactEmail
        };
        await updateUserProfile(fbUser.uid, updatedProfile);
        setUserProfile({
          ...userProfile,
          ...updatedProfile
        });
      } catch (err) {
        console.warn("Could not save profile to firestore:", err);
      }
    }
  };

  // 1-Second Ticker for Countdown & Simulated Reminder triggers
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setCurrentTime(now);

      let changed = false;
      let missionsList = [...missions];

      // 1. Evaluate active notification popup timeout (15s limit)
      if (activeNotification && activeNotification.reminder.status === 'triggered' && activeNotification.reminder.type !== 'call_triggered') {
        const triggeredAt = activeNotification.reminder.triggeredAt;
        if (triggeredAt) {
          const triggeredMs = new Date(triggeredAt).getTime();
          if (now - triggeredMs >= 15 * 1000) {
            const ignoredReminderId = activeNotification.reminder.id;
            const targetMissionId = activeNotification.mission.id;
            const urgencyWindowMs = settings.fastMode ? 15 * 1000 : 30 * 60 * 1000;
            const remainingMs = activeNotification.mission.deadlineTime - now;
            const isCritical = activeNotification.mission.priority.toString().toLowerCase() === 'critical';
            const shouldEscalate = isCritical && remainingMs > 0 && remainingMs <= urgencyWindowMs;

            if (!shouldEscalate) {
              missionsList = missionsList.map(m => {
                if (m.id !== targetMissionId) return m;
                return {
                  ...m,
                  reminderSchedule: m.reminderSchedule.map(remItem =>
                    remItem.id === ignoredReminderId
                      ? { ...remItem, status: 'popup_ignored' as const }
                      : remItem
                  )
                };
              });
              setActiveNotification(null);
              if (fbUser) {
                updateReminderStatusInFirestore(ignoredReminderId, 'popup_ignored', {}, targetMissionId).catch(console.error);
              }
              logSystemEvent(targetMissionId, 'popup_ignored', `Reminder popup timed out after 15 seconds. The remaining escalation schedule was preserved.`);
              changed = true;
            } else {

            const emailRemId = `escalate-email-${now}`;
            const callRemId = `escalate-call-${now}`;

            const emailEscalation: ReminderItem = {
              id: emailRemId,
              type: 'email_sent',
              channel: 'email',
              triggerTimeOffsetMinutes: 0,
              scheduledAt: new Date().toISOString(),
              message: `✉️ [EMAIL DISPATCHED] To: ${settings.contactEmail || 'user@remindly.com'} | Escalating critical action levels.`,
              status: 'triggered',
              triggeredAt: new Date().toISOString()
            };

            const callEscalation: ReminderItem = {
              id: callRemId,
              type: 'call_triggered',
              channel: 'call',
              triggerTimeOffsetMinutes: 0,
              scheduledAt: new Date().toISOString(),
              message: `Real Twilio voice escalation call for '${activeNotification.mission.taskName}'.`,
              status: 'pending',
              syntheticCallStatus: 'not_started',
              realCallStatus: 'not_started',
              realCallProvider: 'twilio',
              realCallSid: null,
              realCallFailureReason: ''
            };

            missionsList = missionsList.map(m => {
              if (m.id !== targetMissionId) return m;

              const updatedSchedule = m.reminderSchedule.map(remItem => {
                if (remItem.id === ignoredReminderId) {
                  return { ...remItem, status: 'popup_ignored' as const };
                }
                return remItem;
              });

              // Push the email and real-call reminder to the schedule immediately.
              updatedSchedule.push(emailEscalation, callEscalation);

              return {
                ...m,
                reminderSchedule: updatedSchedule
              };
            });

            // Trigger the email sending API
            fetch('/api/send-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                to: settings.contactEmail || 'user@remindly.com',
                subject: `🚨 CRITICAL ACTION ACTION PROTOCOL: ${activeNotification.mission.taskName}`,
                message: `Action deadline near-collapse for '${activeNotification.mission.taskName}'. Resume activity immediately.`
              })
            })
            .then(res => res.json())
            .then(data => {
              const finalType = data.status === 'simulated' ? 'email_simulated' : 'email_sent';
              const isSim = data.status === 'simulated';
              const sentAt = new Date().toISOString();
              const finalMessage = isSim
                ? `✉️ [EMAIL SIMULATED] To: ${settings.contactEmail || 'user@remindly.com'} | Simulated email notification successfully dispatched (Simulation Mode).`
                : `✉️ [EMAIL SENT VIA RESEND] To: ${settings.contactEmail || 'user@remindly.com'} | Email notification successfully delivered via Resend API.`;
              
              setMissions(prevMissions => {
                const updated = prevMissions.map(m => {
                  if (m.id !== targetMissionId) return m;
                  return {
                    ...m,
                    reminderSchedule: m.reminderSchedule.map(r => 
                      r.id === emailRemId ? { 
                        ...r, 
                        type: finalType as any,
                        message: isSim 
                          ? `✉️ [EMAIL SIMULATED] To: ${settings.contactEmail || 'user@remindly.com'} | Simulated email notification successfully dispatched (Simulation Mode).`
                          : `✉️ [EMAIL SENT VIA RESEND] To: ${settings.contactEmail || 'user@remindly.com'} | Email notification successfully delivered via Resend API.`
                      } : r
                    )
                  };
                });
                saveMissions(updated);
                return updated;
              });

              if (fbUser) {
                updateReminderStatusInFirestore(emailRemId, 'triggered', {
                  type: finalType as any,
                  message: finalMessage,
                  sentAt,
                  completedAt: sentAt,
                  triggeredAt: sentAt,
                  updatedAt: sentAt
                }, targetMissionId).catch(console.error);
              }
              
              logSystemEvent(targetMissionId, finalType, `Escalation email dispatched (${data.status}): Rescue deadline near collapse.`);
            })
            .catch(err => {
              console.error("Escalation email send failed:", err);
            });

            if (fbUser) {
              updateReminderStatusInFirestore(ignoredReminderId, 'popup_ignored', {}, targetMissionId).catch(console.error);
            }

            logSystemEvent(targetMissionId, 'popup_ignored', `Popup ignored for 15 seconds: ${activeNotification.reminder.message}`);

            changed = true;
            }
          }
        }
      }

      // 2. Evaluate active missions for deadlines or pending triggers
      const updatedMissions = missionsList.map(m => {
        if (m.status !== 'active') return m;

        let missionCopy = { ...m };

        // Check if deadline has passed (deadlineTime <= now). Do not show
        // stale overdue popups here; preserve history and skip pending reminders.
        if (missionCopy.deadlineTime <= now) {
          const overdueAt = new Date().toISOString();
          missionCopy.status = 'overdue';
          missionCopy.overdueAt = missionCopy.overdueAt || missionCopy.missedAt || overdueAt;
          missionCopy.missedAt = missionCopy.overdueAt;
          missionCopy.reminderSchedule = missionCopy.reminderSchedule.map(reminder => {
            if (reminder.status !== 'pending') return reminder;
            return {
              ...reminder,
              status: 'skipped' as const,
              cancellationReason: 'task_overdue',
              updatedAt: new Date().toISOString()
            };
          });
          missionCopy.reminderSummary = computeReminderSummary(missionCopy.reminderSchedule);
          if (fbUser) {
            saveMissionToFirestore(fbUser.uid, missionCopy).catch(console.error);
          }
          logSystemEvent(
            m.id,
            'task_overdue',
            'Task deadline passed before completion. Pending reminders were skipped so old alerts do not repeat.',
            null,
            'Task overdue'
          );
          changed = true;
          return missionCopy;
        }

        // Check each reminder in the schedule
        const newSchedule = missionCopy.reminderSchedule.map(rem => {
          if (rem.status !== 'pending') return rem;

          const triggerTimeMs = getReminderScheduledTimeMs(missionCopy, rem, settings.fastMode);

          if (now >= triggerTimeMs) {
            const graceMs = getReminderTriggerGraceMs(settings.fastMode);
            const isOutsideTriggerWindow = now - triggerTimeMs > graceMs;
            const alreadyHandled =
              triggeredReminderIdsRef.current.has(rem.id) ||
              hasLoggedReminderEvent(rem.id, 'reminder_triggered') ||
              hasLoggedReminderEvent(rem.id, rem.type || '');

            if (isOutsideTriggerWindow || alreadyHandled) {
              changed = true;
              return {
                ...rem,
                status: 'skipped' as const,
                updatedAt: new Date().toISOString()
              };
            }

            triggeredReminderIdsRef.current.add(rem.id);
            const triggeredAt = new Date().toISOString();
            const remCopy = {
              ...rem,
              status: 'triggered' as const,
              triggeredAt,
              completedAt: triggeredAt,
              updatedAt: triggeredAt
            };

            if (resolveReminderChannel(rem) === 'call' || rem.type === 'call_triggered') {
              const callReminder: ReminderItem = {
                ...remCopy,
                provider: 'twilio',
                syntheticCallStatus: 'shown',
                realCallStatus: 'calling',
                realCallProvider: 'twilio',
                realCallSid: null,
                realCallFailureReason: '',
                realCall: true,
                completedAt: null,
                twilioStatus: 'calling'
              };
              triggerCallReminder(callReminder, missionCopy, userProfile).catch(console.error);
              changed = true;
              return callReminder;
            }
            
            if (rem.type === 'email_sent') {
              fetch('/api/send-email', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  to: settings.contactEmail || 'user@remindly.com',
                  subject: `🚨 Remindly Alert: ${missionCopy.taskName}`,
                  message: rem.message
                })
              })
              .then(res => res.json())
              .then(data => {
                const finalType = data.status === 'simulated' ? 'email_simulated' : 'email_sent';
                const isSim = data.status === 'simulated';
                const sentAt = new Date().toISOString();
                const finalMessage = isSim
                  ? `✉️ [EMAIL SIMULATED] To: ${settings.contactEmail || 'user@remindly.com'} | Simulated email notification successfully dispatched (Simulation Mode).`
                  : `✉️ [EMAIL SENT VIA RESEND] To: ${settings.contactEmail || 'user@remindly.com'} | Email notification successfully delivered via Resend API.`;
                
                // Update local state and persistence
                setMissions(prevMissions => {
                  const updated = prevMissions.map(prevM => {
                    if (prevM.id !== m.id) return prevM;
                    return {
                      ...prevM,
                      reminderSchedule: prevM.reminderSchedule.map(r => 
                        r.id === rem.id ? { 
                          ...r, 
                          type: finalType as any,
                          message: isSim 
                            ? `✉️ [EMAIL SIMULATED] To: ${settings.contactEmail || 'user@remindly.com'} | Simulated email notification successfully dispatched (Simulation Mode).`
                            : `✉️ [EMAIL SENT VIA RESEND] To: ${settings.contactEmail || 'user@remindly.com'} | Email notification successfully delivered via Resend API.`
                        } : r
                      )
                    };
                  });
                  saveMissions(updated);
                  return updated;
                });

                if (fbUser) {
                  updateReminderStatusInFirestore(rem.id, 'triggered', {
                    type: finalType as any,
                    message: finalMessage,
                    sentAt,
                    completedAt: sentAt,
                    triggeredAt: sentAt,
                    updatedAt: sentAt
                  }, m.id).catch(console.error);
                }

                setActiveNotification(prev => {
                  if (prev && prev.reminder.id === rem.id) {
                    return {
                      ...prev,
                      reminder: { 
                        ...prev.reminder, 
                        type: finalType as any,
                        message: isSim 
                          ? `✉️ [EMAIL SIMULATED] To: ${settings.contactEmail || 'pilot@panicpilot.ai'} | Simulated email notification successfully dispatched (Simulation Mode).`
                          : `✉️ [EMAIL SENT VIA RESEND] To: ${settings.contactEmail || 'pilot@panicpilot.ai'} | Email notification successfully delivered via Resend API.`
                      }
                    };
                  }
                  return prev;
                });

                logSystemEvent(m.id, finalType, `Escalation email dispatched (${data.status}).`);
              })
              .catch(err => {
                console.error("Email send API failed:", err);
              });
            }

            // Fire the notification modal to the user immediately
            setActiveNotification({
              mission: missionCopy,
              reminder: remCopy
            });
            if (fbUser) {
              updateReminderStatusInFirestore(rem.id, 'triggered', {
                triggeredAt,
                completedAt: triggeredAt,
                updatedAt: triggeredAt
              }, m.id).catch(console.error);
            }
            logSystemEvent(m.id, 'reminder_triggered', `Alert triggered: ${rem.message}`);
            changed = true;
            return remCopy;
          }
          return rem;
        });

        if (changed || JSON.stringify(m.reminderSchedule) !== JSON.stringify(newSchedule)) {
          missionCopy.reminderSchedule = newSchedule;
          missionCopy.reminderSummary = computeReminderSummary(newSchedule);
          changed = true;
        }

        return missionCopy;
      });

      if (fbUser) {
        const combinedEvents = [...localEvents, ...cloudEvents];
        updatedMissions.forEach(mission => {
          const missionEvents = combinedEvents.filter((evt: any) =>
            evt?.missionId === mission.id || evt?.taskId === mission.id
          );
          const decision = shouldTriggerAccountabilityCall(
            mission,
            mission.reminderSchedule || [],
            mission.reminderSummary,
            missionEvents,
            new Date(now)
          );
          if (decision.shouldTrigger) {
            triggerAccountabilityEscalation(mission, decision).catch(console.error);
          }
        });
      }

      if (changed) {
        updateMissions(updatedMissions);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [missions, settings.fastMode, fbUser, activeNotification, settings.contactEmail, settings.contactPhone, userProfile, localEvents, cloudEvents]);

  // Handle Google Sign In
  const handleEmailSignIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setAuthSuccessMsg(null);
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, signInEmail.trim(), signInPassword);
    } catch (error: any) {
      setAuthError(getFriendlyAuthError(error));
      setAuthLoading(false);
    }
  };

  const handleEmailRegistration = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setAuthSuccessMsg(null);
    setAuthLoading(true);
    setSetupName(signUpName.trim());
    setSetupPhone(signUpPhone.trim());
    try {
      await createUserWithEmailAndPassword(auth, signUpEmail.trim(), signUpPassword);
      setAuthSuccessMsg("Account created. Complete your reminder profile to continue.");
      setProfileNeedsSetup(true);
    } catch (error: any) {
      setAuthError(getFriendlyAuthError(error));
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthSuccessMsg(null);
    setAuthLoading(true);
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      setFbUser(result.user);
      setIsLoggedIn(true);
    } catch (err: any) {
      if (err?.code === "auth/popup-blocked") {
        console.warn("Google sign-in popup was blocked; using redirect flow.", err);
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: any) {
          console.error("Redirect sign-in failed:", redirectErr);
          setAuthError(getFriendlyAuthError(redirectErr));
        }
      } else {
        console.error("Google sign-in failed:", err);
        setAuthError(getFriendlyAuthError(err));
      }
      setAuthLoading(false);
    }
  };

  // Handle Save Profile from Setup View
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser) return;

    setAuthError(null);
    setAuthSuccessMsg(null);
    setAuthLoading(true);

    try {
      const profile: UserProfile = {
        uid: fbUser.uid,
        name: setupName || fbUser.displayName || fbUser.email?.split('@')[0] || 'Pilot Officer',
        email: fbUser.email || '',
        phone: setupPhone,
        pushEnabled: true,
        emailEnabled: setupEmailEnabled,
        callEscalationEnabled: setupCallEscalationEnabled,
        timezone: setupTimezone,
        createdAt: new Date().toISOString()
      };

      await createUserProfile(profile);

      setUserProfile(profile);
      setProfileNeedsSetup(false);

      // Sync local settings to match the completed profile
      const localSet = getSettings();
      const syncedSettings: AppSettings = {
        ...localSet,
        userName: profile.name,
        contactEmail: profile.email,
        contactPhone: profile.phone
      };
      setAppSettings(syncedSettings);
      saveSettings(syncedSettings);

      // Load/refresh records
      await refreshFirestoreData(fbUser.uid);
      
      setAuthSuccessMsg("Tactical pilot profile established!");
      setCurrentView('dashboard');
    } catch (err: any) {
      console.error(err);
      setAuthError(err.message || "Failed to save profile. Please verify your connection.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Logouts
  const handleFirebaseLogout = async () => {
    setAuthLoading(true);
    try {
      guestModeRef.current = false;
      await signOut(auth);
      setFbUser(null);
      setIsLoggedIn(false);
      setUserProfile(null);
      setProfileNeedsSetup(false);
      setMissions(getMissions()); // default back to local Storage
      setCurrentView('dashboard');
    } catch (err) {
      console.error(err);
    } finally {
      setAuthLoading(false);
    }
  };

  // Save the custom Firebase config text
  const handleSaveCustomFirebaseConfig = () => {
    setConfigSaveSuccess(false);
    if (!customConfigText) return;
    try {
      const parsed = JSON.parse(customConfigText);
      if (!parsed.apiKey || !parsed.projectId) {
        alert("Config format unrecognized. Must be a valid Firebase Config JSON object containing apiKey and projectId.");
        return;
      }
      localStorage.setItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(parsed));
      setConfigSaveSuccess(true);
      alert("Custom Firebase Configuration saved successfully! Reloading console to apply credentials.");
      window.location.reload();
    } catch (e: any) {
      alert("Invalid JSON format. Please verify the copied string from your Firebase console.");
    }
  };

  // Local fallback generators to guarantee smooth hackathon operations even without Gemini keys
  
  const generateLocalFallbackGuide = (taskName: string, blockers: string[], nextAction: string) => {
    return `### 🧘 1. AMYGDALA CALMDOWN (Grounding)
Close your eyes and take a single, deep Box Breath right now. 
- **Inhale** for 4 seconds.
- **Hold** for 4 seconds.
- **Exhale** for 4 seconds.
- **Hold** for 4 seconds.

Your survival is not dependent on perfection. You are entirely safe, and you only need to complete one microscopic step. Let's bypass the anxiety.

### 🔬 2. MICROSCOPIC ACTION (Start under 2 minutes)
Let's neutralize your blockers:
${blockers.map(b => `- *Blocker:* ${b}`).join('\n')}

*Current Action Target:* **"${nextAction}"**

To bypass starting friction, your only job is to spend **60 seconds** on this action. 
**Do not try to make it good.** Make it laughably bad. 
- If you need to write, write 3 random bullet points or silly words.
- If you need to compile/code, write a comment explaining what the code should do in plain English.
- If you need to search, open exactly 1 browser tab and close the other distracting ones.

### ⚡ 3. 15-MINUTE HIGH-MOMENTUM RAPID ROADMAP
1. **Minutes 1-5**: Set a timer and do *only* the microscopic action above.
2. **Minutes 5-10**: Expand on that action with zero editing. Write or do the next immediate step with the lowest possible effort.
3. **Minutes 10-15**: Stop. Take a sip of water, stretch your arms, and look at what you started. The barrier is broken.
`;
  };

  // Post Panic Dump to Gemini server-side AI extraction proxy
  const handlePanicDumpSubmit = async (text: string, extractor: 'local' | 'gemini' = 'local') => {
  setRawDumpInput(text);
  setExtractionLoading(true);
  setExtractionError(null);
  setShowFullError(false);

  const todayStr = formatLocalDate(new Date());

  const isValidDate = (value: any) => {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  };

  const isValidTime = (value: any) => {
    return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  };

  const hasRealBlockerLanguage = (value: string) => {
    return /\b(blocked|stuck|waiting|cannot|can't|issue|problem|dependency|no access|confused|not working|because)\b/i.test(value);
  };

  
const buildProvisionalMission = (rawTask: any, idx: number): Partial<Mission> => {
  const t = normalizeWithLocalIntelligence(rawTask, text, settings.fastMode);

  const now = new Date();
  const timing = normalizeTaskTiming(t, text, now);

  const cleanPriority = (t.priority || "Medium").toString().toLowerCase();

  const provisionalId = `provisional-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 4)}`;

  return {
    id: provisionalId,
    taskName: t.taskName || "Untitled Task",
    description: t.description || "",
    category: t.category || "Other",
    subCategory: t.subCategory || "",
    priority: cleanPriority as any,
    riskScore: t.riskScore || 50,
    dueDate: timing.dueDate,
    dueTime: timing.dueTime,
    timeBlock: timing.timeBlock as any,
    timezone: timing.timezone,
    hasExactTime: timing.hasExactTime,
    timeWasInferred: timing.timeWasInferred,
    criticalness: t.criticalness || "Medium",
    criticalnessReason: t.criticalnessReason || "Standard importance assigned for general tasks.",
    criticalnessSource: t.criticalnessSource || "default",
    criticalnessLocked: t.criticalnessLocked || false,

    // If extractor says reminderRecurrence = UntilDue,
    // show Custom in existing UI because UI does not have reminderRecurrence field.
    recurrence:
      (t as any).reminderRecurrence === "UntilDue"
        ? "Custom"
        : t.recurrence || "None",

    reminderType: t.reminderType || "popup",
    blockers: Array.isArray(t.blockers) ? t.blockers : [],
    rescuePlan: Array.isArray(t.actionPlan) ? t.actionPlan : [],
    actionPlan: Array.isArray(t.actionPlan) ? t.actionPlan : [],
    status: "active" as const,
    createdAt: now.toISOString(),
    completedAt: null,
    missedAt: null,
    stuckGuides: [],
    currentSnoozesCount: 0,
    deadline: `By ${timing.dueTime || "end of day"} on ${timing.dueDate}`,
    deadlineTime: timing.deadlineTime,
    intent: t.description || t.taskName || "Complete task",
    accountability: createDefaultAccountability(now.toISOString()),
    reminderSchedule: buildReminderPlan(
      {
        id: provisionalId,
        taskName: t.taskName,
        dueDate: timing.dueDate,
        dueTime: timing.dueTime,
        deadlineTime: timing.deadlineTime,
        priority: t.priority as any,
        createdAt: now.toISOString(),
        riskScore: t.riskScore,
        criticalness: t.criticalness as any,
        criticalnessLocked: t.criticalnessLocked
      },
      settings,
      now
    )
  };
};

  if (extractor === 'local') {
    setUsedLocalExtractor(true);
    const fallbackNow = new Date();
    const fallbackData = generateLocalFallbackExtraction(text, settings.fastMode, fallbackNow);
    const extractedTasks = Array.isArray(fallbackData.tasks) ? fallbackData.tasks : [];

    const timedExtractedTasks = assignSharedTimingToExtractedTasks(text, extractedTasks, fallbackNow);
    const provs = timedExtractedTasks.map((t: any, idx: number) => buildProvisionalMission(t, idx));

    setProvisionalMissions(provs);
    if (provs.length > 0) setProvisionalMission(provs[0]);
    setCurrentView("extraction_review");
    setExtractionLoading(false);
    return;
  }

  setUsedLocalExtractor(false);
  try {
    const catNames = customCategories.map(c => c.name);

    const requestNow = new Date();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const timezoneOffsetMinutes = requestNow.getTimezoneOffset();

    console.log("[EXTRACT] Calling Gemini /api/extract with:", {
      text,
      currentTime: requestNow.toISOString(),
      customCategories: catNames
    });

    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dump: text,
        currentTime: requestNow.toISOString(),
        localDate: formatLocalDate(requestNow),
        localTime: formatLocalTime(requestNow),
        timeZone,
        timezoneOffsetMinutes,
        customCategories: catNames
      })
    });

    const rawResponseText = await response.text();

    console.log("[EXTRACT] /api/extract status:", response.status);
    console.log("[EXTRACT] /api/extract raw response:", rawResponseText);

    if (!response.ok) {
      let errorMessage = `Gemini extraction failed with HTTP ${response.status}`;
      try {
        const errorPayload = JSON.parse(rawResponseText);
        errorMessage = errorPayload.error || errorMessage;
      } catch {
        if (rawResponseText) errorMessage = rawResponseText;
      }
      throw new Error(errorMessage);
    }

    let data: any;

    try {
      data = JSON.parse(rawResponseText);
    } catch {
      throw new Error("Gemini returned non-JSON response.");
    }

    const extractedTasks = Array.isArray(data.tasks) ? data.tasks : [];

    if (extractedTasks.length === 0) {
      throw new Error("Gemini returned zero tasks.");
    }

    const timedExtractedTasks = assignSharedTimingToExtractedTasks(text, extractedTasks, requestNow);
    const provs = timedExtractedTasks.map((t: any, idx: number) => buildProvisionalMission(t, idx));

    setProvisionalMissions(provs);
    if (provs.length > 0) setProvisionalMission(provs[0]);
    setCurrentView("extraction_review");
  } catch (err: any) {
    console.warn("[EXTRACT] Gemini failed. Local fallback used:", err.message);

    const fallbackReason = /API key is missing/i.test(err.message)
      ? "Gemini is not configured locally yet. The built-in smart parser handled this task."
      : `Gemini was unavailable, so the built-in smart parser was used. Reason: ${err.message}`;
    setExtractionError(fallbackReason);
    setUsedLocalExtractor(true);

    const fallbackNow = new Date();
    const fallbackData = generateLocalFallbackExtraction(text, settings.fastMode, fallbackNow);
    const extractedTasks = Array.isArray(fallbackData.tasks) ? fallbackData.tasks : [];

    const timedExtractedTasks = assignSharedTimingToExtractedTasks(text, extractedTasks, fallbackNow);
    const provs = timedExtractedTasks.map((t: any, idx: number) => buildProvisionalMission(t, idx));

    setProvisionalMissions(provs);
    if (provs.length > 0) setProvisionalMission(provs[0]);
    setCurrentView("extraction_review");
  } finally {
    setExtractionLoading(false);
  }
};

  const markProvisionalActivationError = (taskId: string | undefined, message: string) => {
    if (!taskId) return;
    setActivationErrorByTaskId(prev => ({ ...prev, [taskId]: message }));
    setProvisionalMissions(prev => prev.map(task =>
      task.id === taskId ? ({ ...task, activationError: message } as Partial<Mission>) : task
    ));
  };

  const clearProvisionalActivationError = (taskId: string | undefined) => {
    if (!taskId) return;
    setActivationErrorByTaskId(prev => {
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setProvisionalMissions(prev => prev.map(task => {
      if (task.id !== taskId) return task;
      const nextTask = { ...task } as Partial<Mission> & { activationError?: string };
      delete nextTask.activationError;
      return nextTask;
    }));
  };

  const handleActivateSingleTask = async (provisionalTaskId: string) => {
    if (isActivatingAll || activateAllInFlightRef.current || activationInFlightRef.current.has(provisionalTaskId)) {
      return;
    }

    const index = provisionalMissions.findIndex(task => task.id === provisionalTaskId);
    if (index < 0) {
      showToastMessage("Task not found in review list.");
      return;
    }

    const prov = provisionalMissions[index];
    const activeMatch = missions.find(task => {
      const activeKey = task.id || (task as any).taskId;
      const provisionalKey = prov.id || (prov as any).taskId;
      return activeKey === provisionalKey;
    });
    if (activeMatch) {
      const remaining = provisionalMissions.filter(task => task.id !== provisionalTaskId);
      setProvisionalMissions(remaining);
      setProvisionalMission(remaining[0] || null);
      setSelectedMissionId(activeMatch.id);
      showToastMessage(`"${activeMatch.taskName}" is already active.`);
      setDashboardTab('today');
      setCurrentView('dashboard');
      return;
    }

    const accountabilityError = getAccountabilityValidationError(prov.accountability);
    if (accountabilityError) {
      markProvisionalActivationError(prov.id, accountabilityError);
      showToastMessage(`Could not activate this task. ${accountabilityError}`);
      return;
    }

    activationInFlightRef.current.add(provisionalTaskId);
    setActivatingTaskIds(prev => {
      const next = new Set(prev);
      next.add(provisionalTaskId);
      return next;
    });
    clearProvisionalActivationError(provisionalTaskId);

    try {
      const completeMission = createMissionFromProvisional(prov, index);
      const savedMission = await saveNewMissionWithDbVerification(completeMission);

      if (savedMission.syncStatus === 'failed') {
        setMissions(prev => {
          const updated = prev.filter(task => task.id !== savedMission.id);
          saveMissions(updated);
          return updated;
        });
        markProvisionalActivationError(prov.id, "Could not activate this task. Please try again.");
        showToastMessage(`"${completeMission.taskName}" could not be saved. Please try again.`);
        return;
      }

      setMissions(prev => mergeUniqueById(prev, [savedMission]));
      const remaining = provisionalMissions.filter(task => task.id !== provisionalTaskId);
      setProvisionalMissions(remaining);
      setProvisionalMission(remaining[0] || null);
      setSelectedMissionId(savedMission.id);
      clearProvisionalActivationError(provisionalTaskId);
      showToastMessage("Task activated successfully");
      setDashboardTab('today');
      setCurrentView('dashboard');
    } catch (err) {
      console.error("Single task activation failed:", err);
      markProvisionalActivationError(prov.id, "Could not activate this task. Please try again.");
      showToastMessage("Could not activate this task. Please try again.");
    } finally {
      activationInFlightRef.current.delete(provisionalTaskId);
      setActivatingTaskIds(prev => {
        const next = new Set(prev);
        next.delete(provisionalTaskId);
        return next;
      });
    }
  };

  const handleActivateAllTasks = async () => {
    if (isActivatingAll || activateAllInFlightRef.current || activationInFlightRef.current.size > 0) return;

    const snapshot = [...provisionalMissions];
    if (snapshot.length === 0) return;

    const snapshotIds = snapshot
      .map((task, index) => task.id || `provisional-index-${index}`)
      .filter(Boolean);
    const savedResults: Mission[] = [];
    const failedIds = new Set<string>();
    const failedMessages = new Map<string, string>();

    activateAllInFlightRef.current = true;
    snapshotIds.forEach(id => activationInFlightRef.current.add(id));
    setIsActivatingAll(true);
    setActivationProgressText(`Activating 0 of ${snapshot.length} tasks...`);
    setActivatingTaskIds(prev => {
      const next = new Set(prev);
      snapshotIds.forEach(id => next.add(id));
      return next;
    });
    setActivationErrorByTaskId({});
    setProvisionalMissions(prev => prev.map(task => {
      const nextTask = { ...task } as Partial<Mission> & { activationError?: string };
      delete nextTask.activationError;
      return nextTask;
    }));

    try {
      for (let i = 0; i < snapshot.length; i++) {
        const prov = snapshot[i];
        const provisionalId = prov.id || `provisional-index-${i}`;
        setActivationProgressText(`Activating ${i + 1} of ${snapshot.length} tasks...`);

        const alreadyActive = missions.some(task => {
          const activeKey = task.id || (task as any).taskId;
          const provisionalKey = prov.id || (prov as any).taskId;
          return activeKey === provisionalKey;
        });
        if (alreadyActive) {
          continue;
        }

        const accountabilityError = getAccountabilityValidationError(prov.accountability);
        if (accountabilityError) {
          failedIds.add(provisionalId);
          failedMessages.set(provisionalId, accountabilityError);
          continue;
        }

        const completeMission = createMissionFromProvisional(prov, i);
        const savedMission = await saveNewMissionWithDbVerification(completeMission);
        if (savedMission.syncStatus === 'failed') {
          setMissions(prev => {
            const updated = prev.filter(task => task.id !== savedMission.id);
            saveMissions(updated);
            return updated;
          });
          failedIds.add(provisionalId);
          failedMessages.set(provisionalId, "Could not activate this task. Please try again.");
        } else {
          savedResults.push(savedMission);
        }
      }

      if (savedResults.length > 0) {
        setMissions(prev => mergeUniqueById(prev, savedResults));
      }

      const nextActivationErrors: Record<string, string> = {};
      const remaining = snapshot
        .filter((task, index) => failedIds.has(task.id || `provisional-index-${index}`))
        .map((task, index) => {
          const taskKey = task.id || `provisional-index-${index}`;
          const message = failedMessages.get(taskKey) || 'Could not activate this task. Please try again.';
          nextActivationErrors[taskKey] = message;
          return {
            ...task,
            activationError: message
          };
        }) as Partial<Mission>[];

      setActivationErrorByTaskId(nextActivationErrors);
      setProvisionalMissions(remaining);
      setProvisionalMission(remaining[0] || null);

      if (remaining.length === 0) {
        setDashboardTab('today');
        setCurrentView('dashboard');
        showToastMessage("All tasks activated successfully");
      } else {
        setCurrentView('extraction_review');
        showToastMessage("Some tasks could not be activated. Please retry the remaining tasks.");
      }
    } catch (err) {
      console.error("Activate all tasks failed:", err);
      const nextActivationErrors: Record<string, string> = {};
      snapshot.forEach((task, index) => {
        const taskKey = task.id || `provisional-index-${index}`;
        nextActivationErrors[taskKey] = 'Could not activate this task. Please try again.';
      });
      setActivationErrorByTaskId(nextActivationErrors);
      setProvisionalMissions(snapshot.map((task, index) => ({
        ...task,
        activationError: nextActivationErrors[task.id || `provisional-index-${index}`]
      })) as Partial<Mission>[]);
      setProvisionalMission(snapshot[0] || null);
      setCurrentView('extraction_review');
      showToastMessage("Some tasks could not be activated. Please retry the remaining tasks.");
    } finally {
      activateAllInFlightRef.current = false;
      snapshotIds.forEach(id => activationInFlightRef.current.delete(id));
      setIsActivatingAll(false);
      setActivationProgressText(null);
      setActivatingTaskIds(prev => {
        const next = new Set(prev);
        snapshotIds.forEach(id => next.delete(id));
        return next;
      });
    }
  };

  // Save the verified mission from the AI extraction review page
  const handleSaveMission = async (reviewedMission: Mission) => {
    const accountabilityError = getAccountabilityValidationError(reviewedMission.accountability);
    if (accountabilityError) {
      alert(`Accountability setup is incomplete: ${accountabilityError}`);
      return reviewedMission;
    }
    const savePromise = saveNewMissionWithDbVerification(reviewedMission);
    setSelectedMissionId(reviewedMission.id);
    setProvisionalMission(null);
    setCurrentView('mission_details');
    showToastMessage(fbUser
      ? `"${reviewedMission.taskName}" added. Syncing to Firestore...`
      : `"${reviewedMission.taskName}" added locally.`
    );

    const savedMission = await savePromise;

    if (fbUser && savedMission.syncStatus === 'synced') {
      showToastMessage(`"${savedMission.taskName}" saved to Firestore.`);
    }
    return savedMission;
  };

  const handleLaunchGuestDemo = () => {
    guestModeRef.current = true;
    setIsLoggedIn(true);
    setFbUser(null);
    const guestSettings: AppSettings = {
      userName: "Guest User",
      voiceGender: 'synthetic',
      fastMode: false,
      alarmTone: 'tactical_alarm',
      enableHaptic: true,
      contactEmail: '',
      contactPhone: ''
    };
    setAppSettings(guestSettings);
    saveSettings(guestSettings);
    const guestMissions = getMissions().filter(mission => !mission.id.startsWith('demo-mission-'));
    setMissions(guestMissions);
    saveMissions(guestMissions);
    setCurrentView('panic_dump');
  };

  const handleRunDemoReminderEngine = async (baseSettings: AppSettings = settings) => {
    // 1. Force settings.fastMode = true
    const updatedSets = { ...baseSettings, fastMode: true };
    updateSettings(updatedSets);

    // 2. Create the custom demo mission
    const nowTimestamp = Date.now();
    const demoMission: Mission = {
      id: `demo-mission-${nowTimestamp}`,
      taskName: "🚨 Hackathon Live: Emergency Deployment",
      deadline: "Collapse in 45 Seconds",
      deadlineTime: nowTimestamp + 45 * 1000, // 45 seconds from now
      intent: "Secure the cloud architecture and resolve compiler errors under pressure",
      priority: 'critical',
      riskScore: 99,
      blockers: ["Webpack caching", "Broken env variables", "Judge checking clock"],
      rescuePlan: [
        "Enable Fast Mode (1m = 1s)",
        "Check system.example.env values",
        "Initiate hot patch compilation",
        "Confirm successful deployment"
      ],
      reminderSchedule: [
        {
          id: `demo-rem-1-${nowTimestamp}`,
          type: 'popup_sent',
          channel: 'in_app',
          triggerTimeOffsetMinutes: 10, // 10 seconds in fast mode
          scheduledAt: new Date(nowTimestamp + 10 * 1000).toISOString(),
          message: "🔵 [High Priority] Action Plan: Are you currently executing Step 1?",
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `demo-rem-2-${nowTimestamp}`,
          type: 'popup_sent',
          channel: 'in_app',
          triggerTimeOffsetMinutes: 20, // 20 seconds in fast mode
          scheduledAt: new Date(nowTimestamp + 20 * 1000).toISOString(),
          message: "⚠️ [High Priority] Milestone Status check: Click 'Generate AI Recommendation' if you need guidance!",
          status: 'pending',
          triggeredAt: null
        },
        {
          id: `demo-rem-3-${nowTimestamp}`,
          type: 'popup_sent',
          channel: 'in_app',
          triggerTimeOffsetMinutes: 30, // 30 seconds in fast mode
          scheduledAt: new Date(nowTimestamp + 30 * 1000).toISOString(),
          message: "🔔 [Critical Priority] Action Plan Escalation: Task schedule is exceeding set timeline threshold.",
          status: 'pending',
          triggeredAt: null
        }
      ],
      status: 'active',
      createdAt: new Date().toISOString(),
      completedAt: null,
      missedAt: null,
      stuckGuides: [],
      currentSnoozesCount: 0
    };

    // 3. Update missions local state and persistence
    const newMissions = [demoMission, ...missions.filter(m => !m.id.startsWith('demo-mission-'))];
    setMissions(newMissions);
    saveMissions(newMissions);
    setSelectedMissionId(demoMission.id);

    // 4. Save to Firestore if authenticated
    if (fbUser) {
      try {
        await saveMissionToFirestore(fbUser.uid, demoMission);
        await logCustomEvent(fbUser.uid, demoMission.id, 'mission_created', "Hackathon Demo Reminder Engine launched successfully");
        await refreshFirestoreData(fbUser.uid);
      } catch (err) {
        console.warn("Could not save demo mission to Firestore:", err);
      }
    }

    // 5. Navigate directly to the timeline view of this mission!
    setCurrentView('timeline');
  };

  const handleRetryTaskSync = async (taskId: string) => {
    const mission = missions.find(m => m.id === taskId);
    if (!mission || !fbUser) return;

    try {
      await saveMissionToFirestore(fbUser.uid, { ...mission, syncStatus: 'pending' });
      const synced = missions.map(item =>
        item.id === taskId ? { ...item, syncStatus: 'synced' as const, updatedAt: new Date().toISOString() } : item
      );
      setMissions(synced);
      saveMissions(synced);
      showToastMessage(`"${mission.taskName}" saved successfully.`);
    } catch (err) {
      console.error("Retry task sync failed:", err);
      const failed = missions.map(item =>
        item.id === taskId ? { ...item, syncStatus: 'failed' as const, updatedAt: new Date().toISOString() } : item
      );
      setMissions(failed);
      saveMissions(failed);
      showToastMessage(`Save failed for "${mission.taskName}". Please try again.`);
    }
  };

  const handleMarkTaskDone = async (taskId: string) => {
    const nowIso = new Date().toISOString();
    let completedTask: Mission | null = null;
    let nextRecurringMission: Mission | null = null;

    const updated = missions.map(mission => {
      if (mission.id !== taskId) return mission;

      const reminderSchedule = (mission.reminderSchedule || []).map(reminder => {
        if (reminder.status !== 'pending') return reminder;
        return {
          ...reminder,
          status: 'cancelled' as const,
          cancelledAt: nowIso,
          cancellationReason: 'task_completed',
          updatedAt: nowIso
        };
      });

      completedTask = {
        ...mission,
        status: 'completed',
        completedAt: nowIso,
        updatedAt: nowIso,
        reminderSchedule,
        reminderSummary: computeReminderSummary(reminderSchedule),
        syncStatus: fbUser ? 'pending' : 'synced'
      };

      return completedTask;
    });

    if (!completedTask) return;

    nextRecurringMission = createNextRecurringMission(completedTask);
    const withRecurring = nextRecurringMission
      ? [nextRecurringMission, ...updated]
      : updated;

    setMissions(withRecurring);
    saveMissions(withRecurring);
    setActiveNotification(null);

    if (fbUser) {
      try {
        await saveMissionToFirestore(fbUser.uid, completedTask);
        if (nextRecurringMission) {
          await saveMissionToFirestore(fbUser.uid, nextRecurringMission);
        }

        await logSystemEvent(
          taskId,
          'task_completed',
          'User completed the task. Pending reminders were cancelled.',
          null,
          'Task marked as done'
        );

        const synced = withRecurring.map(item =>
          item.id === taskId || item.id === nextRecurringMission?.id
            ? { ...item, syncStatus: 'synced' as const }
            : item
        );
        setMissions(synced);
        saveMissions(synced);
        showToastMessage(`"${completedTask.taskName}" marked as done.`);
      } catch (err) {
        console.error("Failed to mark task done in Firestore:", err);
        const failed = withRecurring.map(item =>
          item.id === taskId ? { ...item, syncStatus: 'failed' as const } : item
        );
        setMissions(failed);
        saveMissions(failed);
        showToastMessage(`Save failed for "${completedTask.taskName}" - retry from the task card.`);
      }
    } else {
      await logSystemEvent(
        taskId,
        'task_completed',
        'User completed the task. Pending reminders were cancelled.',
        null,
        'Task marked as done'
      );
      showToastMessage(`"${completedTask.taskName}" marked as done locally.`);
    }
  };

  // Interactive controls for Mission details
  const handleMissionAction = async (missionId: string, action: 'doing_it' | 'stuck' | 'done' | 'snooze', extraGuide?: string) => {
    if (action === 'done') {
      await handleMarkTaskDone(missionId);
      return;
    }

    let snoozeReminder: ReminderItem | null = null;
    let targetReminderId: string | null = activeNotification?.reminder.id || null;

    let updated = missions.map(m => {
      if (m.id !== missionId) return m;

      let mCopy = { ...m };

      if (action === 'doing_it') {
        // Log positive action, create simulated log, snooze recent alarms slightly
        mCopy.currentSnoozesCount = 0;
        // Mark all triggered reminders of this mission as acknowledged
        mCopy.reminderSchedule = mCopy.reminderSchedule.map(r => {
          if (r.status === 'triggered' || r.id === targetReminderId) {
            if (resolveReminderChannel(r) === 'call' || r.type === 'call_triggered') {
              const realCallStatus = r.realCallStatus || 'not_started';
              return {
                ...r,
                status: getCallReminderMainStatus('acknowledged', realCallStatus),
                syntheticCallStatus: 'acknowledged',
                acknowledgedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
            }
            return {
              ...r,
              status: 'acknowledged' as const,
              acknowledgedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
          }
          return r;
        });
      } else if (action === 'stuck' && extraGuide) {
        // Appends custom guide
        const newGuide: StuckGuide = {
          id: `guide-${Date.now()}`,
          generatedAt: new Date().toISOString(),
          guideText: extraGuide
        };
        mCopy.stuckGuides = [newGuide, ...mCopy.stuckGuides];
        mCopy.reminderSchedule = mCopy.reminderSchedule.map(r => {
          if (r.id === targetReminderId || r.status === 'triggered') {
            if (resolveReminderChannel(r) === 'call' || r.type === 'call_triggered') {
              const realCallStatus = r.realCallStatus || 'not_started';
              return {
                ...r,
                status: getCallReminderMainStatus('acknowledged', realCallStatus),
                syntheticCallStatus: 'acknowledged',
                acknowledgedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
            }
            return {
              ...r,
              status: 'acknowledged' as const,
              acknowledgedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
          }
          return r;
        });
      } else if (action === 'snooze') {
        mCopy.currentSnoozesCount += 1;
        const createdTimestamp = new Date(mCopy.createdAt).getTime();
        const nowMs = Date.now();
        const snoozeDelayMs = settings.fastMode ? 10 * 1000 : 5 * 60 * 1000;

        mCopy.reminderSchedule = mCopy.reminderSchedule.map(r => {
          if (r.status === 'triggered' || r.id === targetReminderId) {
            if (resolveReminderChannel(r) === 'call' || r.type === 'call_triggered') {
              const realCallStatus = r.realCallStatus || 'not_started';
              return {
                ...r,
                status: getCallReminderMainStatus('dismissed', realCallStatus),
                syntheticCallStatus: 'dismissed',
                snoozedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
            }
            // Mark this one as snoozed
            const updatedR = {
              ...r,
              status: 'snoozed' as const,
              snoozedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };

            const factor = settings.fastMode ? 1000 : 60 * 1000;
            const newOffset = Math.ceil(((nowMs + snoozeDelayMs) - createdTimestamp) / factor);

            snoozeReminder = {
              id: `rem-snooze-${r.id}-${Date.now()}`,
              taskId: mCopy.id,
              userId: fbUser?.uid || 'anonymous',
              channel: r.channel || 'in_app',
              scheduledAt: new Date(nowMs + snoozeDelayMs).toISOString(),
              triggerTimeOffsetMinutes: newOffset,
              status: 'pending' as const,
              message: `[Snoozed] ${r.message}`,
              reminderReason: 'Snoozed alert reminder',
              editable: true,
              triggeredAt: null,
              sentAt: null,
              completedAt: null,
              failedAt: null,
              acknowledgedAt: null,
              ignoredAt: null,
              snoozedAt: null,
              cancelledAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };

            return updatedR;
          } else if (r.status === 'pending') {
            // Postpone future pending reminders as well so they don't crowd
            const postponeOffset = r.triggerTimeOffsetMinutes + (settings.fastMode ? 10 : 5);
            return {
              ...r,
              triggerTimeOffsetMinutes: postponeOffset,
              scheduledAt: new Date(new Date(r.scheduledAt).getTime() + (settings.fastMode ? 10 : 5 * 60) * 1000).toISOString(),
              updatedAt: new Date().toISOString()
            };
          }
          return r;
        });

        if (snoozeReminder) {
          mCopy.reminderSchedule.push(snoozeReminder);
        }
      }

      return mCopy;
    });

    setMissions(updated);
    saveMissions(updated);
    const shouldKeepRecoveryGuideOpen =
      action === 'stuck' &&
      !!extraGuide &&
      activeNotification?.mission.id === missionId;
    if (!shouldKeepRecoveryGuideOpen) {
      setActiveNotification(null);
    } else {
      setActiveNotification(prev => prev ? {
        ...prev,
        reminder: { ...prev.reminder, status: 'acknowledged' as const, acknowledgedAt: new Date().toISOString() }
      } : prev);
    }

    const target = updated.find(m => m.id === missionId);
    if (target) {
      if (fbUser) {
        try {
          await saveMissionToFirestore(fbUser.uid, target);
        } catch (err) {
          console.error("Failed to update status on Firestore", err);
        }
      }

      // Log events (local array + Firestore) with professional non-panic wording
      if (action === 'snooze') {
        await logSystemEvent(
          missionId,
          'reminder_snoozed',
          `Reminder snoozed. Current count: ${target.currentSnoozesCount}`,
          targetReminderId,
          'Reminder Snoozed'
        );
      } else if (action === 'doing_it') {
        await logSystemEvent(
          missionId,
          'reminder_acknowledged',
          `User clicked "I'm working on it"`,
          targetReminderId,
          'Task Acknowledged'
        );
      } else if (action === 'stuck') {
        await logSystemEvent(
          missionId,
          'user_stuck',
          `User clicked "I'm stuck" and generated rescue suggestions.`,
          targetReminderId,
          'User Clicked I\'m Stuck'
        );
      }
      
      if (fbUser) {
        refreshFirestoreData(fbUser.uid).catch(console.error);
      }
    }
  };

  // Toggle individual micro-action steps within a mission
  const handleToggleStepCompletion = async (missionId: string, stepIndex: number) => {
    const updated = missions.map(m => {
      if (m.id === missionId) {
        const completedSteps = m.completedSteps ? [...m.completedSteps] : Array(m.rescuePlan.length).fill(false);
        completedSteps[stepIndex] = !completedSteps[stepIndex];
        return {
          ...m,
          completedSteps
        };
      }
      return m;
    });
    setMissions(updated);
    saveMissions(updated);
    
    const targetMission = updated.find(m => m.id === missionId);
    if (targetMission) {
      const isDoneNow = targetMission.completedSteps?.[stepIndex];
      const stepName = targetMission.rescuePlan[stepIndex];
      logSystemEvent(
        missionId, 
        'mission_active_checkpoint', 
        isDoneNow 
          ? `Tactical step checked off: "${stepName}"` 
          : `Tactical step unchecked: "${stepName}"`
      );
      
      if (fbUser) {
        try {
          await saveMissionToFirestore(fbUser.uid, targetMission);
          await refreshFirestoreData(fbUser.uid);
        } catch (err) {
          console.error("Failed to update step on Firestore:", err);
        }
      }
    }
  };

  // Navigation Helper
  const navigateToMission = (id: string, targetView: 'mission_details' | 'timeline') => {
    setSelectedMissionId(id);
    setCurrentView(targetView);
  };

  // Computed Values
  const activeMissions = missions.filter(m => m.status === 'active');
  const selectedMission = selectedMissionId
    ? missions.find(m => m.id === selectedMissionId) || null
    : missions[0] || null;
  const insights = computeInsights(missions);
  const advancedInsights = computeAdvancedInsights(missions);
  const localSummaryFallback = getLocalFallbackSummary(advancedInsights);

  // Blocker processing logic for command center visual analytics
  const blockerList = advancedInsights.blockerIntelligence || [];

  // A. Top Blockers by Current Week Occurrence Count (up to 5)
  const topBlockersForChart = [...blockerList]
    .sort((a, b) => b.currentWeekCount - a.currentWeekCount)
    .slice(0, 5);

  const maxCurrentWeekCount = Math.max(...topBlockersForChart.map(b => b.currentWeekCount), 1);

  // B. Category Distribution Chart data
  const categoryChartMap: Record<string, number> = {};
  blockerList.forEach(b => {
    categoryChartMap[b.category] = (categoryChartMap[b.category] || 0) + b.currentWeekCount;
  });

  const categoryColors: Record<string, string> = {
    'Work': '#4f46e5', // indigo-600
    'Personal': '#10b981', // emerald-500
    'Chores': '#f59e0b', // amber-500
    'Social': '#f43f5e', // rose-500
    'Other': '#64748b', // slate-500
    'School': '#8b5cf6', // violet-500
  };

  const categoryDistributionData = Object.entries(categoryChartMap)
    .map(([name, value]) => ({
      name,
      value,
      color: categoryColors[name] || categoryColors[name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()] || '#8b5cf6'
    }))
    .sort((a, b) => b.value - a.value);

  const totalCategoryBlockers = categoryDistributionData.reduce((sum, item) => sum + item.value, 0);

  // C. Confidence Summary Breakdown Counts
  let confidenceHighCount = 0;
  let confidenceMedCount = 0;
  let confidenceLowCount = 0;
  let confidenceInsufficientCount = 0;

  blockerList.forEach(b => {
    if (b.confidence === 'High') confidenceHighCount++;
    else if (b.confidence === 'Medium') confidenceMedCount++;
    else if (b.confidence === 'Low') confidenceLowCount++;
    else confidenceInsufficientCount++;
  });

  // D. Prioritized Top Actionable Blockers (Top 3-5 cards)
  const sortedActionableBlockers = [...blockerList].sort((a, b) => {
    if (b.currentWeekCount !== a.currentWeekCount) {
      return b.currentWeekCount - a.currentWeekCount;
    }
    if (b.trend !== a.trend) {
      return b.trend - a.trend; // higher trend first
    }
    const confWeights: Record<string, number> = { 'High': 3, 'Medium': 2, 'Low': 1, 'Insufficient data': 0 };
    const confA = confWeights[a.confidence] ?? 0;
    const confB = confWeights[b.confidence] ?? 0;
    if (confB !== confA) {
      return confB - confA;
    }
    if (a.category === 'Work' && b.category !== 'Work') return -1;
    if (b.category === 'Work' && a.category !== 'Work') return 1;
    return 0;
  });

  const topActionableCards = sortedActionableBlockers.slice(0, 3); // Top 3 as rich cards
  const remainingBlockersForCollapse = sortedActionableBlockers.slice(3);

  const getRefinedAdvice = (blockerName: string, category: string): string => {
    const nameLower = blockerName.toLowerCase();
    if (nameLower.includes("env") || nameLower.includes("environment") || nameLower.includes("variable") || nameLower.includes("secret") || nameLower.includes("credential") || nameLower.includes("key") || nameLower.includes("token") || nameLower.includes("auth") || nameLower.includes("login") || nameLower.includes("password")) {
      return "Use a local secrets file or secondary developer profile for quick testing.";
    }
    if (nameLower.includes("cache") || nameLower.includes("caching") || nameLower.includes("webpack")) {
      return "Add a cache-clear verification step before testing frontend changes.";
    }
    if (nameLower.includes("clock") || nameLower.includes("judge") || nameLower.includes("timer") || nameLower.includes("deadline")) {
      return "Use a countdown-safe submission checklist before deadline-sensitive work.";
    }
    if (nameLower.includes("network") || nameLower.includes("internet") || nameLower.includes("wifi") || nameLower.includes("online")) {
      return "Draft a simple offline workspace backup before starting.";
    }
    if (nameLower.includes("db") || nameLower.includes("database") || nameLower.includes("sql") || nameLower.includes("firestore") || nameLower.includes("postgres")) {
      return "Make sure your query handles offline states or database caching.";
    }
    if (nameLower.includes("api") || nameLower.includes("service") || nameLower.includes("endpoint")) {
      return "Check official service status pages and run a lightweight ping-test script before initiating integration work.";
    }
    return `Add this blocker to your pre-start checklist for similar ${category.toLowerCase()} tasks to minimize interruptions.`;
  };

  // Insights Actions
  const handleReAnalyze = async () => {
    setIsAnalyzing(true);
    await new Promise((resolve) => setTimeout(resolve, 800));
    setLastAnalyzedTime(Date.now());
    localStorage.setItem('remindly_insights_last_analyzed', Date.now().toString());
    setIsAnalyzing(false);
  };

  const handlePolishWithAI = async () => {
    const now = Date.now();
    if (now - lastPolishedTime < 3600 * 1000) {
      const remainingMin = Math.ceil((3600 * 1000 - (now - lastPolishedTime)) / 60000);
      setPolishError(`AI Cooldown Active: Manual polishing is rate-limited to once per hour. Please wait ${remainingMin} minutes.`);
      return;
    }

    setIsPolishing(true);
    setPolishError(null);
    try {
      const response = await fetch('/api/polish-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ localInsights: advancedInsights })
      });
      
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Service returned status ${response.status}`);
      }

      const data = await response.json();
      if (data.success && data.polishedSummary) {
        setPolishedSummary(data.polishedSummary);
        setLastPolishedTime(now);
        localStorage.setItem('remindly_insights_polished_summary', data.polishedSummary);
        localStorage.setItem('remindly_insights_last_polished_time', now.toString());
      } else {
        throw new Error("Could not parse AI response.");
      }
    } catch (err: any) {
      console.warn("AI polish failed:", err);
      setPolishError(err?.message || "Service temporarily unavailable. Local summary displayed below.");
    } finally {
      setIsPolishing(false);
    }
  };
  const popupReminderStats = getReminderStatsByChannel(selectedMission?.reminderSchedule, 'in_app');
  const emailReminderStats = getReminderStatsByChannel(selectedMission?.reminderSchedule, 'email');
  const callReminderStats = getReminderStatsByChannel(selectedMission?.reminderSchedule, 'call');

  // Merge, de-duplicate, and filter events for the current mission
  const getMissionEvents = () => {
    if (!selectedMission) return [];
    
    // Combine localEvents and cloudEvents
    const combined = [...localEvents, ...cloudEvents];
    
    // De-duplicate by eventId OR by (type + description + approximate 5s time bucket)
    const uniqueMap = new Map();
    const seenSigs = new Set();
    
    combined.forEach(evt => {
      if (!evt || !evt.eventId) return;
      
      const timeMs = new Date(evt.createdAt).getTime();
      const timeBucket = Math.floor(timeMs / 5000); // 5-second bucket
      const sig = `${evt.type}_${evt.description || ''}_${timeBucket}`;
      
      if (seenSigs.has(sig)) {
        return;
      }
      
      seenSigs.add(sig);
      uniqueMap.set(evt.eventId, evt);
    });
    
    return Array.from(uniqueMap.values())
      .filter((evt: any) => evt.missionId === selectedMission.id)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  };

  return (
    <div className="flex h-screen w-full bg-slate-50 font-sans overflow-hidden text-slate-900">
      
      {/* 1. Landing / Login view */}
      {!isLoggedIn && (
        <div id="landing-container" className="w-full h-full flex flex-col lg:flex-row bg-slate-950 text-white overflow-y-auto">
          
          {/* Landing Copy Hero Section */}
          <div className="flex-1 p-8 md:p-16 lg:p-20 flex flex-col justify-between max-w-4xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 border-b lg:border-b-0 lg:border-r border-slate-800 relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,#6366f1,transparent_40%)] opacity-15"></div>
            
            <div className="relative z-10">
              {/* Brand Header */}
              <div className="flex items-center gap-3.5 mb-14">
                <Logo iconClassName="w-12 h-12" textClassName="text-3xl font-black tracking-tight text-white" />
                <div className="hidden sm:block border-l border-slate-800 pl-4 py-1">
                  <span className="text-[10px] font-mono tracking-widest text-purple-400 uppercase font-bold block">Remindly</span>
                  <span className="text-[10px] text-slate-400 block font-semibold leading-none mt-1">reminders handled smartly.</span>
                </div>
              </div>
              
              {/* Tagline & Hero Copy */}
              <div className="space-y-8 max-w-2xl">
                <div className="inline-flex items-center gap-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 px-4 py-1.5 rounded-full text-[11px] font-semibold uppercase tracking-widest">
                  <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                  Professional Workflow Optimization
                </div>
                
                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.05] text-slate-100">
                  Turn urgent tasks <br />
                  <span className="text-indigo-400 bg-gradient-to-r from-indigo-400 via-sky-400 to-indigo-200 bg-clip-text text-transparent">into a clear action plan.</span>
                </h1>
                
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed font-sans font-normal">
                  Our professional task manager helps you dismantle task friction and anxiety. Enter or record complex tasks, and our AI-powered analyzer breaks them down into clear, structured plans with priority ratings, risk scores, reminder schedules, and proactive voice escalation calls.
                </p>
              </div>

              {/* Professional Features Guide */}
              <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-3xl">
                <div className="bg-slate-900/60 p-5 rounded-2xl border border-slate-800/80 hover:border-slate-700/60 transition group">
                  <div className="p-2 bg-indigo-500/10 rounded-xl w-10 h-10 flex items-center justify-center border border-indigo-500/20 mb-4 text-indigo-400">
                    <Sparkles className="w-5 h-5 group-hover:scale-110 transition" />
                  </div>
                  <h3 className="font-semibold text-sm text-slate-100 uppercase tracking-wider">AI Action Plan Extraction</h3>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                    Gemini analyzes your tasks to outline priority levels, key blockers, and custom timeline steps automatically.
                  </p>
                </div>

                <div className="bg-slate-900/60 p-5 rounded-2xl border border-slate-800/80 hover:border-slate-700/60 transition group">
                  <div className="p-2 bg-indigo-500/10 rounded-xl w-10 h-10 flex items-center justify-center border border-indigo-500/20 mb-4 text-indigo-400">
                    <Zap className="w-5 h-5 group-hover:scale-110 transition" />
                  </div>
                  <h3 className="font-semibold text-sm text-slate-100 uppercase tracking-wider">Active Reminder Escalations</h3>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                    Set up structured reminder frequencies, and receive direct email notices or simulated phone call check-ins to stay on track.
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom metadata */}
            <div className="mt-14 pt-8 border-t border-slate-800/80 flex flex-wrap items-center gap-6 justify-between text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="font-mono text-slate-400 font-bold uppercase tracking-wider">SECURE DESKTOP ENGINE v1.0</span>
              </div>
              <p className="text-[11px]">Firebase Cloud Firestore Enabled</p>
            </div>
          </div>

          {/* Landing Forms & Fast Action Section */}
          <div className="flex-1 flex flex-col items-center justify-center p-6 md:p-12 lg:p-16 bg-slate-950 relative min-h-[600px]">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_80%,#6366f1,transparent_50%)] opacity-10"></div>
            
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-[2.5rem] p-8 md:p-10 shadow-2xl relative z-10 space-y-8 my-8">
              
              {/* Primary Launch Demo Trigger Card */}
              <div className="bg-gradient-to-b from-indigo-950/40 to-slate-900 p-6 rounded-[2rem] border border-indigo-500/30 text-center space-y-4 shadow-xl shadow-indigo-950/10">
                <div className="mx-auto w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-900/40">
                  <Play className="w-6 h-6 fill-white text-white ml-0.5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-bold uppercase tracking-wider text-white">Instant Sandbox Plan</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Bypass authentication setup and start creating task plans instantly in local-offline sandbox mode.
                  </p>
                </div>
                
                <button
                  type="button"
                  onClick={handleLaunchGuestDemo}
                  className="w-full py-4 px-6 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold text-xs tracking-wider uppercase transition-all shadow-lg shadow-indigo-950/50 hover:shadow-indigo-500/20 active:scale-95 flex items-center justify-center gap-2.5 cursor-pointer border-0"
                >
                  Create Task Plan
                  <ArrowRight className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Divider */}
              <div className="flex items-center gap-4 text-slate-500 text-xs font-mono font-bold uppercase tracking-widest my-2 select-none">
                <div className="flex-1 h-[1px] bg-slate-800"></div>
                <span>OR SIGN IN TO CLOUD</span>
                <div className="flex-1 h-[1px] bg-slate-800"></div>
              </div>

              {/* Split Auth Tabs */}
              <div className="flex bg-slate-950 p-1.5 rounded-2xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsSignUp(false);
                    setAuthError(null);
                    setAuthSuccessMsg(null);
                  }}
                  className={`flex-1 py-3 rounded-xl text-xs font-bold transition-all cursor-pointer uppercase border-0 ${
                    !isSignUp ? 'bg-indigo-600 text-white shadow' : 'bg-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSignUp(true);
                    setAuthError(null);
                    setAuthSuccessMsg(null);
                  }}
                  className={`flex-1 py-3 rounded-xl text-xs font-bold transition-all cursor-pointer uppercase border-0 ${
                    isSignUp ? 'bg-indigo-600 text-white shadow' : 'bg-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  Register
                </button>
              </div>

              {/* Status and Notifications */}
              {authLoading && (
                <div className="p-3 bg-slate-950/50 rounded-xl border border-slate-800 text-xs text-slate-300 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 text-indigo-500 animate-spin" />
                  <span>Connecting securely to database...</span>
                </div>
              )}

              {authError && (
                <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4.5 h-4.5 text-rose-500 shrink-0" />
                  <p>{authError}</p>
                </div>
              )}

              {authSuccessMsg && (
                <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs flex items-start gap-2.5">
                  <CheckCircle2 className="w-4.5 h-4.5 text-emerald-500 shrink-0" />
                  <p>{authSuccessMsg}</p>
                </div>
              )}

              {/* Login Form */}
              {!isSignUp ? (
                <div className="space-y-6">
                  {/* Google Sign-In */}
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={authLoading}
                      className="w-full bg-white hover:bg-slate-100 disabled:bg-slate-800 text-slate-900 font-bold py-3.5 px-4 rounded-xl text-xs shadow-lg flex items-center justify-center gap-3 transition cursor-pointer border-0"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.85z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.85c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                      Continue with Google
                    </button>
                  </div>

                  {/* Divider */}
                  <div className="flex items-center gap-4 text-slate-600 text-[10px] font-mono font-bold tracking-widest uppercase">
                    <div className="flex-1 h-[1px] bg-slate-800"></div>
                    <span>Traditional Login</span>
                    <div className="flex-1 h-[1px] bg-slate-800"></div>
                  </div>

                  <form onSubmit={handleEmailSignIn} className="space-y-4">
                    <div className="space-y-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Email Address</label>
                      <div className="relative">
                        <Mail className="absolute left-4 top-3.5 w-4 h-4 text-slate-600" />
                        <input
                          type="email"
                          value={signInEmail}
                          onChange={(event) => setSignInEmail(event.target.value)}
                          required
                          placeholder="e.g. user@example.com"
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Password</label>
                      <div className="relative">
                        <KeyRound className="absolute left-4 top-3.5 w-4 h-4 text-slate-600" />
                        <input
                          type="password"
                          value={signInPassword}
                          onChange={(event) => setSignInPassword(event.target.value)}
                          required
                          placeholder="••••••••••••"
                          className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white py-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border-0 cursor-pointer"
                    >
                      Sign In to Account
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>

                  <div className="p-3.5 bg-slate-950/50 border border-slate-800 text-slate-400 rounded-xl text-xs flex items-start gap-2.5">
                    <ShieldAlert className="w-4.5 h-4.5 text-indigo-400 shrink-0" />
                    <p>
                      Email/password access works when that provider is enabled in Firebase Authentication. Google sign-in remains available above.
                    </p>
                  </div>
                </div>
              ) : (
                /* Register View: Continue with Google -> Profile Setup */
                <div className="space-y-6">
                  <div className="text-center space-y-2 p-4 bg-slate-950/40 rounded-2xl border border-slate-800">
                    <p className="text-xs text-indigo-400 font-bold uppercase tracking-widest font-mono">Registration Protocol</p>
                    <div className="flex items-center justify-center gap-3.5 py-1 text-slate-300">
                      <span className="font-semibold text-slate-200">Continue with Google</span>
                      <ChevronRight className="w-4 h-4 text-slate-600" />
                      <span className="text-indigo-400 font-semibold">Profile Setup</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-normal">
                      Registering with your Google account connects your credentials and prompts you to configure personal reminders, escalation numbers, and timezone preferences.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={authLoading}
                    className="w-full bg-white hover:bg-slate-100 disabled:bg-slate-800 text-slate-900 font-bold py-3.5 px-4 rounded-xl text-xs shadow-lg flex items-center justify-center gap-3 transition cursor-pointer border-0"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.85z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.85c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                    Continue with Google
                  </button>

                  <div className="flex items-center gap-4 text-slate-600 text-[10px] font-mono font-bold tracking-widest uppercase">
                    <div className="flex-1 h-[1px] bg-slate-800"></div>
                    <span>Or create with email</span>
                    <div className="flex-1 h-[1px] bg-slate-800"></div>
                  </div>

                  <form onSubmit={handleEmailRegistration} className="space-y-3">
                    <input
                      type="text"
                      value={signUpName}
                      onChange={(event) => setSignUpName(event.target.value)}
                      required
                      placeholder="Your name"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <input
                      type="email"
                      value={signUpEmail}
                      onChange={(event) => setSignUpEmail(event.target.value)}
                      required
                      placeholder="Email address"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <input
                      type="password"
                      value={signUpPassword}
                      onChange={(event) => setSignUpPassword(event.target.value)}
                      minLength={6}
                      required
                      placeholder="Password (minimum 6 characters)"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <input
                      type="tel"
                      value={signUpPhone}
                      onChange={(event) => setSignUpPhone(event.target.value)}
                      placeholder="Phone number (optional)"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 px-4 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white py-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border-0 cursor-pointer"
                    >
                      Create Account
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}

              {/* Custom Firebase Override Setup instructions block */}
              <div className="border-t border-slate-800 pt-5 space-y-3.5">
                <details className="group">
                  <summary className="text-slate-500 group-hover:text-slate-400 cursor-pointer text-center text-xs font-semibold select-none flex items-center justify-center gap-1.5 list-none">
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Want to customize your Firebase config?</span>
                  </summary>
                  
                  <div className="mt-4 p-4 bg-slate-950 rounded-2xl border border-slate-800/80 text-left space-y-3 text-xs leading-relaxed text-slate-400">
                    <p className="font-bold text-slate-200">Instructions to Paste Custom Config:</p>
                    <ol className="list-decimal pl-4 space-y-1 text-slate-400 text-[11px]">
                      <li>Go to your Firebase console project settings.</li>
                      <li>Copy your **Web App Configuration** JSON block.</li>
                      <li>Paste the valid JSON block containing `apiKey`, `authDomain`, `projectId`, etc., in the input field below.</li>
                    </ol>
                    
                    <textarea
                      rows={4}
                      value={customConfigText}
                      onChange={(e) => setCustomConfigText(e.target.value)}
                      placeholder='{\n  "apiKey": "AIzaSy...",\n  "authDomain": "...",\n  "projectId": "..."\n}'
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-[10px] text-slate-300 font-mono focus:outline-none focus:border-indigo-500/50"
                    />
                    
                    <button
                      type="button"
                      onClick={handleSaveCustomFirebaseConfig}
                      className="w-full bg-slate-800 hover:bg-slate-700 text-white py-2 rounded-xl text-[10px] font-bold tracking-wider uppercase transition border-0 cursor-pointer"
                    >
                      Apply Custom Credentials
                    </button>
                  </div>
                </details>
              </div>

              <div className="pt-2 text-center text-[10px] text-slate-600 leading-relaxed">
                <p>This task assistant includes dynamic fallback mechanisms. If external database connections are not fully established, data persists locally inside secure browser scopes.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Setup Screen */}
      {isLoggedIn && profileNeedsSetup && (
        <div id="profile-setup-container" className="w-full h-full flex flex-col items-center justify-center bg-slate-950 text-white overflow-y-auto p-6 md:p-12 relative">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,#6366f1,transparent_50%)] opacity-15"></div>
          
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-[2.5rem] p-8 md:p-10 shadow-2xl relative z-10 space-y-6">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 px-3 py-1 rounded-full text-[10px] font-semibold uppercase tracking-widest">
                Step 2: Account Telemetry
              </div>
              <h2 className="text-2xl font-black uppercase tracking-wider text-white">Pilot Profile Setup</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Complete your profile coordinates to enable real-time reminder pipelines, priority alert escalation calls, and localized timezone mappings.
              </p>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4 border-0">
              {/* Full Name */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Full Name</label>
                <div className="relative">
                  <User className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>
              </div>

              {/* Email (Read Only from Google) */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Google Account Email (Read-Only)</label>
                <div className="relative opacity-60">
                  <Mail className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="email"
                    readOnly
                    value={fbUser?.email || ''}
                    className="w-full bg-slate-950 border border-slate-900 rounded-xl py-3 pl-11 pr-4 text-slate-400 text-xs focus:outline-none cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Phone Number with helper text */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Personal Phone Number</label>
                <div className="relative">
                  <Phone className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    value={setupPhone}
                    onChange={(e) => setSetupPhone(e.target.value)}
                    placeholder="e.g. +919876543210"
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                </div>
                <p className="text-[10px] text-slate-400 leading-normal italic px-1">
                  Enter your personal phone number in E.164 format, for example +919876543210. This is where reminder escalation calls will be sent.
                </p>
              </div>

              {/* Timezone Selection */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Timezone Coordinates</label>
                <div className="relative">
                  <Clock className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                  <select
                    value={setupTimezone}
                    onChange={(e) => setSetupTimezone(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent appearance-none cursor-pointer text-slate-300"
                  >
                    <option value="UTC" className="bg-slate-900">UTC (Coordinated Universal Time)</option>
                    <option value="America/New_York" className="bg-slate-900">America/New_York (EST/EDT)</option>
                    <option value="America/Chicago" className="bg-slate-900">America/Chicago (CST/CDT)</option>
                    <option value="America/Denver" className="bg-slate-900">America/Denver (MST/MDT)</option>
                    <option value="America/Los_Angeles" className="bg-slate-900">America/Los_Angeles (PST/PDT)</option>
                    <option value="Europe/London" className="bg-slate-900">Europe/London (GMT/BST)</option>
                    <option value="Europe/Paris" className="bg-slate-900">Europe/Paris (CET/CEST)</option>
                    <option value="Asia/Kolkata" className="bg-slate-900">Asia/Kolkata (IST)</option>
                    <option value="Asia/Singapore" className="bg-slate-900">Asia/Singapore (SGT)</option>
                    <option value="Asia/Tokyo" className="bg-slate-900">Asia/Tokyo (JST)</option>
                    <option value="Australia/Sydney" className="bg-slate-900">Australia/Sydney (AEST/AEDT)</option>
                  </select>
                </div>
              </div>

              {/* Toggles for notifications */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <label className="flex items-start gap-3 p-3 bg-slate-950/50 rounded-xl border border-slate-800 hover:border-slate-700/60 transition cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={setupEmailEnabled}
                    onChange={(e) => setSetupEmailEnabled(e.target.checked)}
                    className="mt-1 accent-indigo-600 rounded"
                  />
                  <div>
                    <span className="block text-xs font-bold text-slate-200">Email Reminders</span>
                    <span className="text-[10px] text-slate-400">Receive mission schedule notifications.</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 bg-slate-950/50 rounded-xl border border-slate-800 hover:border-slate-700/60 transition cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={setupCallEscalationEnabled}
                    onChange={(e) => setSetupCallEscalationEnabled(e.target.checked)}
                    className="mt-1 accent-indigo-600 rounded"
                  />
                  <div>
                    <span className="block text-xs font-bold text-slate-200">Call Escalation</span>
                    <span className="text-[10px] text-slate-400">Trigger active phone calls on overdue check-ins.</span>
                  </div>
                </label>
              </div>

              {/* Submit Buttons */}
              <div className="pt-4 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleFirebaseLogout}
                  className="flex-1 py-3 px-4 bg-slate-800 hover:bg-slate-750 text-slate-300 rounded-xl font-bold text-xs tracking-wider uppercase transition cursor-pointer border-0"
                >
                  Cancel & Sign Out
                </button>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="flex-1 py-3 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white rounded-xl font-bold text-xs tracking-wider uppercase transition cursor-pointer border-0 flex items-center justify-center gap-2"
                >
                  {authLoading ? 'Establishing...' : 'Complete Profile'}
                  <Check className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main Workspace (Logged In) */}
      {isLoggedIn && !profileNeedsSetup && (
        <>
          {/* Sidebar Navigation */}
          <aside className="w-64 bg-slate-900 text-white flex flex-col shrink-0 hidden md:flex">
            <div className="p-6 border-b border-slate-800 flex items-center">
              <Logo iconClassName="w-8 h-8" textClassName="text-xl font-extrabold tracking-tight text-white" />
            </div>

            <nav className="flex-1 px-4 space-y-1.5 mt-6">
              <button 
                onClick={() => setCurrentView('dashboard')}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer ${
                  currentView === 'dashboard' 
                    ? 'bg-slate-800 text-indigo-400 border-l-4 border-indigo-500' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>Dashboard</span>
              </button>

              <button 
                onClick={() => {
                  if (activeMissions.length > 0) {
                    navigateToMission(activeMissions[0].id, 'mission_details');
                  } else {
                    setCurrentView('panic_dump');
                  }
                }}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer ${
                  currentView === 'mission_details' 
                    ? 'bg-slate-800 text-indigo-400 border-l-4 border-indigo-500' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <ListTodo className="w-4 h-4" />
                <span>Active Task</span>
              </button>

              <button 
                onClick={() => {
                  if (activeMissions.length > 0) {
                    navigateToMission(activeMissions[0].id, 'timeline');
                  } else {
                    setCurrentView('panic_dump');
                  }
                }}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer ${
                  currentView === 'timeline' 
                    ? 'bg-slate-800 text-indigo-400 border-l-4 border-indigo-500' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Calendar className="w-4 h-4" />
                <span>Reminder Timeline</span>
              </button>

              <button 
                onClick={() => setCurrentView('insights')}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer ${
                  currentView === 'insights' 
                    ? 'bg-slate-800 text-indigo-400 border-l-4 border-indigo-500' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                <span>Insights Dashboard</span>
              </button>

              <button 
                onClick={() => setCurrentView('settings')}
                className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer ${
                  currentView === 'settings' 
                    ? 'bg-slate-800 text-indigo-400 border-l-4 border-indigo-500' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <SettingsIcon className="w-4 h-4" />
                <span>Console Settings</span>
              </button>

              <button 
                onClick={() => setIsOnboardingOpen(true)}
                className="w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-medium transition text-left text-sm border-0 cursor-pointer text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <HelpCircle className="w-4 h-4 text-purple-400" />
                <span>How It Works</span>
              </button>
            </nav>

            <div className="p-4 border-t border-slate-800 space-y-3">
              <button 
                onClick={() => setCurrentView('panic_dump')}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white py-3.5 rounded-xl font-bold shadow-lg shadow-indigo-950/40 flex flex-col items-center justify-center transition border-0 cursor-pointer"
              >
                <span className="text-xs uppercase tracking-widest font-bold">Create Task Plan</span>
                <span className="opacity-60 text-[10px] font-normal font-mono">RECORD OR TYPE DETAILS</span>
              </button>

              <button 
                onClick={handleFirebaseLogout}
                className="w-full hover:bg-slate-800 text-slate-400 hover:text-white py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition border-0 cursor-pointer bg-transparent"
              >
                <LogOut className="w-3.5 h-3.5" />
                Log out
              </button>
            </div>
          </aside>

          {/* Main Space Container */}
          <main className="flex-1 flex flex-col overflow-hidden bg-slate-50">
            
            {/* Top Workspace Header */}
            <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 shrink-0 z-10">
              <div className="flex items-center space-x-2">
                <span className="text-slate-400 text-xs hidden md:inline">Workspace /</span>
                <span className="font-bold text-sm text-slate-800 uppercase tracking-wider">
                  {currentView === 'dashboard' && 'DASHBOARD MONITOR'}
                  {currentView === 'panic_dump' && 'TASK INTAKE CONSOLE'}
                  {currentView === 'extraction_review' && 'AI ANALYSIS REVIEW'}
                  {currentView === 'mission_details' && 'ACTIVE TASK VIEW'}
                  {currentView === 'timeline' && 'REMINDER CHRONO-LINE'}
                  {currentView === 'insights' && 'AI PRODUCTIVITY REPORT'}
                  {currentView === 'settings' && 'SYSTEM SETTINGS'}
                </span>
              </div>

              {/* Status Bar */}
              <div className="flex items-center space-x-3 md:space-x-4">
                <button
                  type="button"
                  onClick={() => setIsOnboardingOpen(true)}
                  className="flex items-center space-x-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 px-2.5 py-1 rounded-full border border-purple-200 transition text-[10px] md:text-xs font-bold cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">How It Works</span>
                  <span className="xs:hidden">Help</span>
                </button>

                {settings.fastMode ? (
                  <button 
                    onClick={() => updateSettings({ ...settings, fastMode: false })}
                    className="flex items-center space-x-2 bg-amber-50 px-3 py-1 rounded-full border border-amber-200 hover:bg-amber-100 transition"
                  >
                    <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></div>
                    <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Demo Fast Mode Active (Seconds)</span>
                  </button>
                ) : (
                  <button 
                    onClick={() => updateSettings({ ...settings, fastMode: true })}
                    className="flex items-center space-x-2 bg-slate-100 hover:bg-slate-200 px-3 py-1 rounded-full transition"
                  >
                    <span className="text-[10px] font-semibold text-slate-600 uppercase tracking-wider">Normal Mode (Minutes)</span>
                  </button>
                )}

                <div className="flex items-center space-x-2.5">
                  <div className="text-right hidden sm:block">
                    <span className="text-xs font-bold block text-slate-700">{settings.userName}</span>
                    <span className="text-[9px] font-mono text-slate-400">System Active</span>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-indigo-400 font-bold text-xs uppercase shadow">
                    {settings.userName.slice(0, 2)}
                  </div>
                </div>
              </div>
            </header>

            {/* View Layout Router */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 pb-28 md:pb-6 space-y-6">
              {isQuotaExceeded && (
                <div id="quota-exceeded-banner" className="bg-amber-50 border border-amber-300 rounded-2xl p-4 md:p-5 text-xs text-amber-800 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-sm text-amber-900">Firestore Database Quota Exceeded (Local Fallback Engaged)</p>
                      <p className="text-slate-600 leading-relaxed max-w-3xl">
                        Your Cloud Firestore free daily read/write quota has been exceeded. The application is running smoothly in <strong>local-first fallback mode</strong>. All your task plans, check-ins, and reminders are saved in local storage and will sync automatically once the cloud database quota resets tomorrow.
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center">
                    <a
                      href="https://console.firebase.google.com/project/luminous-idea-bgxqk/firestore/databases/ai-studio-ae1d65b0-3b9f-4a4a-9d92-cc7a85ebfaa1/data?openUpgradeDialog=true"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition no-underline border-0 shadow-sm hover:shadow"
                    >
                      <span>Manage Database</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}

              {dbLoading && fbUser && missions.length === 0 && (
                <div className="bg-indigo-50 border border-indigo-100 text-indigo-800 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs font-bold">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Loading saved tasks from Firestore...</span>
                </div>
              )}
              
              {/* Dashboard View */}
              {currentView === 'dashboard' && (
                <div id="view-dashboard" className="space-y-6">
                  {/* Summary row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
                      <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Active Tasks</p>
                      <p className="text-2xl font-extrabold text-slate-900 mt-1">{activeMissions.length}</p>
                      <p className="text-[10px] text-slate-500 mt-1">In progress status</p>
                    </div>

                    <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
                      <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Completion Rate</p>
                      <p className="text-2xl font-extrabold text-emerald-600 mt-1">
                        {missions.length > 0 
                          ? `${Math.round((insights.completedCount / (missions.length)) * 100)}%` 
                          : "100%"
                        }
                      </p>
                      <p className="text-[10px] text-slate-500 mt-1">Completed / Total ratio</p>
                    </div>

                    <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
                      <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Overdue Deadlines</p>
                      <p className="text-2xl font-extrabold text-rose-600 mt-1">{insights.missedCount}</p>
                      <p className="text-[10px] text-rose-500 mt-1">Overdue tasks count</p>
                    </div>

                    <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
                      <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Ignored Reminders</p>
                      <p className="text-2xl font-extrabold text-amber-600 mt-1">{insights.ignoredRemindersCount}</p>
                      <p className="text-[10px] text-slate-500 mt-1">Requires action</p>
                    </div>
                  </div>

                  {/* Sandbox Demo Reminder Engine Launcher */}
                  <div className="bg-gradient-to-r from-slate-900 to-indigo-950 border border-slate-800 text-white p-5 rounded-2xl shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-xl animate-pulse">
                        <Flame className="w-5 h-5 text-indigo-400 animate-pulse" />
                      </div>
                      <div>
                        <p className="font-extrabold text-xs uppercase tracking-wider text-indigo-400">⚡ SANDBOX DEMO: LAUNCH TASK REMINDER SIMULATION</p>
                        <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                          Sets **Fast Mode (1m = 1s)**, initializes a sandbox high-priority task, and schedules alerts at 10s, 20s, and 30s to demonstrate call & email escalations.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleRunDemoReminderEngine()}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-3 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap self-stretch md:self-auto text-center justify-center shadow-lg border-0 cursor-pointer"
                    >
                      Run Demo Simulation
                      <ChevronRight className="w-4 h-4 text-indigo-300" />
                    </button>
                  </div>

                  {/* Alert Banner if active critical exists */}
                  {activeMissions.some(m => m.priority === 'critical' || m.priority === 'high') && (
                    <div className="bg-indigo-600 text-white p-5 rounded-2xl shadow-lg shadow-indigo-950/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="p-2 bg-white/20 rounded-xl animate-bounce">
                          <ShieldAlert className="w-6 h-6 text-white" />
                        </div>
                        <div>
                          <p className="font-extrabold text-sm uppercase tracking-wider">HIGH RISK DEADLINES</p>
                          <p className="text-xs text-indigo-100 mt-0.5 leading-relaxed">
                            You have high priority active tasks requiring attention. Take prompt action on recommended steps to maintain progress.
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          const highPr = activeMissions.find(m => m.priority === 'critical' || m.priority === 'high');
                          if (highPr) navigateToMission(highPr.id, 'mission_details');
                        }}
                        className="bg-white text-indigo-700 hover:bg-indigo-50 px-5 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap self-stretch md:self-auto text-center justify-center border-0 cursor-pointer"
                      >
                        View Urgent Tasks
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Sub-tabs Selection Bar */}
                  <div className="flex items-center gap-1.5 border-b border-slate-200 pb-1 flex-wrap">
                    <button
                      onClick={() => setDashboardTab('today')}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 cursor-pointer ${
                        dashboardTab === 'today'
                          ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                          : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      Today's Priorities
                    </button>

                    <button
                      onClick={() => setDashboardTab('all_active')}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 cursor-pointer ${
                        dashboardTab === 'all_active'
                          ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                          : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5" />
                      All Active & Filters
                    </button>

                    <button
                      onClick={() => setDashboardTab('history')}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 cursor-pointer ${
                        dashboardTab === 'history'
                          ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                          : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <FileCheck className="w-3.5 h-3.5" />
                      Task History
                    </button>

                    <button
                      onClick={() => setDashboardTab('templates')}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 cursor-pointer ${
                        dashboardTab === 'templates'
                          ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                          : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <LayoutTemplate className="w-3.5 h-3.5" />
                      Reusable Templates
                    </button>

                    <button
                      onClick={() => setDashboardTab('categories')}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 cursor-pointer ${
                        dashboardTab === 'categories'
                          ? 'bg-indigo-600 text-white shadow-sm font-extrabold'
                          : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Custom Categories
                    </button>
                  </div>

                  {/* Today's Priorities View */}
                  {dashboardTab === 'today' && (
                    <div className="space-y-6">
                      {(() => {
                        const todayStr = formatLocalDate(new Date(currentTime));
                        const todayMissions = sortTodayPriorities(activeMissions, new Date(currentTime));

                        if (todayMissions.length === 0) {
                          return (
                            <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-4 shadow-sm">
                              <div className="w-16 h-16 bg-slate-50 border border-slate-200 rounded-full flex items-center justify-center mx-auto text-slate-400">
                                <CheckSquare className="w-8 h-8 text-emerald-500" />
                              </div>
                              <div className="max-w-md mx-auto space-y-1">
                                <p className="font-bold text-slate-800">Your Agenda is Clean Today!</p>
                                <p className="text-slate-400 text-xs">No pending action plans or overdue reminders found. You're doing amazing.</p>
                              </div>
                              <button
                                onClick={() => setCurrentView('panic_dump')}
                                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                              >
                                Create Task Plan
                              </button>
                            </div>
                          );
                        }

                        // Keep the visible Today list ordered by the deadline sort above.
                        const overdue: Mission[] = [];
                        const upcoming = todayMissions.filter(m => m.deadlineTime > currentTime && m.dueDate >= todayStr);
                        const effectiveTimeBlock = (mission: Mission) => {
                          if (['Morning', 'Afternoon', 'Evening', 'Tonight', 'Anytime Today'].includes(mission.timeBlock || '')) {
                            return mission.timeBlock || 'Anytime Today';
                          }

                          const deadlineHour = new Date(mission.deadlineTime).getHours();
                          if (deadlineHour >= 5 && deadlineHour < 12) return 'Morning';
                          if (deadlineHour >= 12 && deadlineHour < 17) return 'Afternoon';
                          if (deadlineHour >= 17 && deadlineHour < 20) return 'Evening';
                          return 'Tonight';
                        };
                        const morning = upcoming.filter(m => effectiveTimeBlock(m) === 'Morning');
                        const afternoon = upcoming.filter(m => effectiveTimeBlock(m) === 'Afternoon');
                        const evening = upcoming.filter(m => effectiveTimeBlock(m) === 'Evening');
                        const tonight = upcoming.filter(m => effectiveTimeBlock(m) === 'Tonight');
                        const anytime = upcoming.filter(m => effectiveTimeBlock(m) === 'Anytime Today');

                        const renderTimeBlockSection = (title: string, list: Mission[], themeClass: string, iconComponent: any) => {
                          if (list.length === 0) return null;
                          return (
                            <div className="space-y-3">
                              <div className={`bg-white border rounded-2xl shadow-sm p-4 flex items-center justify-between ${themeClass}`}>
                                <div className="flex items-center gap-2">
                                  {iconComponent}
                                  <h3 className="font-extrabold text-xs uppercase tracking-wider">{title} ({list.length})</h3>
                                </div>
                              </div>
                              <div className="space-y-3">
                                {list.map(m => {
                                  const sortDeadline = getTaskSortDeadline(m);
                                  const isOverdue = sortDeadline !== SORT_DEADLINE_FALLBACK && sortDeadline <= currentTime;
                                  const steps = m.actionPlan || m.rescuePlan || [];
                                  const compSteps = (m as any).completedSteps || [];

                                  return (
                                    <div 
                                      key={m.id} 
                                      className={`bg-white border border-slate-200 rounded-2xl shadow-sm p-5 hover:bg-slate-50/50 transition space-y-4 border-l-4 ${
                                        isOverdue ? 'border-l-red-500' :
                                        m.priority === 'critical' ? 'border-l-red-500' :
                                        m.priority === 'high' ? 'border-l-orange-500' :
                                        m.priority === 'medium' ? 'border-l-blue-500' :
                                        'border-l-slate-300'
                                      }`}
                                    >
                                      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                        <div className="space-y-1 flex-1">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-bold text-sm text-slate-900">{m.taskName}</span>
                                            {isOverdue && (
                                              <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase">
                                                Overdue
                                              </span>
                                            )}
                                            <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded text-[9px] font-bold">
                                              {m.category || 'Other'}
                                            </span>
                                            {m.syncStatus === 'failed' && (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleRetryTaskSync(m.id);
                                                }}
                                                className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase cursor-pointer"
                                              >
                                                Save failed - retry
                                              </button>
                                            )}
                                            {m.priority === 'critical' && (
                                              <span className="bg-red-50 text-red-700 border border-red-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase">
                                                P0 Critical
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-xs text-slate-500 italic">"{m.description || m.intent}"</p>
                                        </div>

                                        <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end shrink-0">
                                          <div className="bg-slate-900 text-white px-3 py-1.5 rounded-xl text-center min-w-[90px] font-mono">
                                            <p className="text-[8px] text-slate-400 uppercase font-bold">Remaining</p>
                                            <p className={`text-xs font-bold ${isOverdue ? 'text-rose-300' : 'text-indigo-400'}`}>
                                              {sortDeadline === SORT_DEADLINE_FALLBACK ? 'No deadline' : formatCountdown(sortDeadline, new Date(currentTime))}
                                            </p>
                                          </div>

                                          <div className="flex items-center gap-2">
                                            <button
                                              onClick={() => navigateToMission(m.id, 'mission_details')}
                                              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-3 py-2 rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                                            >
                                              Check Checklist
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Checklist progress tracker */}
                                      {steps.length > 0 && (
                                        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100/50 space-y-2">
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Milestone Progress Tracker</span>
                                            <span className="font-mono text-[10px] font-extrabold text-slate-500">
                                              {compSteps.length} / {steps.length} completed
                                            </span>
                                          </div>
                                          
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {steps.map((step, sIdx) => {
                                              const stepDone = compSteps.includes(sIdx);
                                              return (
                                                <button
                                                  key={sIdx}
                                                  onClick={async () => {
                                                    const nextCompleted = stepDone
                                                      ? compSteps.filter((x: number) => x !== sIdx)
                                                      : [...compSteps, sIdx];
                                                    
                                                    const updatedMissions = missions.map(item => {
                                                      if (item.id !== m.id) return item;
                                                      return { ...item, completedSteps: nextCompleted };
                                                    });
                                                    setMissions(updatedMissions);
                                                    saveMissions(updatedMissions);
                                                    if (fbUser) {
                                                      const found = updatedMissions.find(x => x.id === m.id);
                                                      if (found) await saveMissionToFirestore(fbUser.uid, found);
                                                    }
                                                  }}
                                                  className={`flex items-start text-left gap-2 p-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                                                    stepDone
                                                      ? 'bg-emerald-50 border-emerald-200/50 text-emerald-800'
                                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                                  }`}
                                                >
                                                  {stepDone ? (
                                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                                  ) : (
                                                    <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                                                  )}
                                                  <span className={stepDone ? 'line-through text-slate-400 font-normal' : ''}>
                                                    {step}
                                                  </span>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        };

                        return (
                          <div className="space-y-6">
                            {renderTimeBlockSection("TODAY'S PRIORITIES - NEAREST DEADLINE FIRST", todayMissions, "border-indigo-100 text-indigo-900", <Clock className="w-4 h-4 text-indigo-600" />)}
                          </div>
                        );

                        /*
                        return (
                          <div className="space-y-6">
                            {renderTimeBlockSection("⚠️ OVERDUE ALERTS", overdue, "border-red-100 bg-red-50/5 text-red-900", <AlertTriangle className="w-4 h-4 text-red-600" />)}
                            {renderTimeBlockSection("🌅 MORNING SHIFT (05:00 - 12:00)", morning, "border-amber-100 text-amber-900", <Sun className="w-4 h-4 text-amber-600" />)}
                            {renderTimeBlockSection("☀️ AFTERNOON EXECUTION (12:00 - 17:00)", afternoon, "border-blue-100 text-blue-900", <Compass className="w-4 h-4 text-blue-600" />)}
                            {renderTimeBlockSection("🌇 EVENING RETREAT (17:00 - 20:00)", evening, "border-orange-100 text-orange-900", <Sunset className="w-4 h-4 text-orange-600" />)}
                            {renderTimeBlockSection("🌃 NIGHT WATCH (20:00 - 05:00)", tonight, "border-purple-100 text-purple-900", <Moon className="w-4 h-4 text-purple-600" />)}
                            {renderTimeBlockSection("📂 ANYTIME TODAY / UNASSIGNED", anytime, "border-slate-200 text-slate-700", <Calendar className="w-4 h-4 text-slate-500" />)}
                          </div>
                        );
                        */
                      })()}
                    </div>
                  )}

                  {/* All Active with Smart Filters View */}
                  {dashboardTab === 'all_active' && (
                    <div className="space-y-6">
                      {/* Interactive smart filters header */}
                      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
                        <div className="flex items-center gap-2">
                          <Filter className="w-4 h-4 text-indigo-600" />
                          <h3 className="font-extrabold text-xs uppercase tracking-wider text-slate-800">Intelligent Query Filters</h3>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Category</label>
                            <select
                              value={selectedFilterCategory}
                              onChange={(e) => setSelectedFilterCategory(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                            >
                              <option value="All">All Categories</option>
                              <option value="Work">Work</option>
                              <option value="Home">Home</option>
                              <option value="Health">Health</option>
                              <option value="Finance">Finance</option>
                              <option value="Learning">Learning</option>
                              <option value="Travel">Travel</option>
                              <option value="Shopping">Shopping</option>
                              <option value="Family">Family</option>
                              <option value="Social">Social</option>
                              <option value="Entertainment">Entertainment</option>
                              <option value="Content Creation">Content Creation</option>
                              <option value="Personal Admin">Personal Admin</option>
                              <option value="Chores">Chores</option>
                              <option value="Appointments">Appointments</option>
                              <option value="Habits">Habits</option>
                              <option value="Urgent Deadlines">Urgent Deadlines</option>
                              <option value="Other">Other</option>
                              {customCategories.map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Priority</label>
                            <select
                              value={selectedFilterPriority}
                              onChange={(e) => setSelectedFilterPriority(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                            >
                              <option value="All">All Priorities</option>
                              <option value="Critical">Critical (P0)</option>
                              <option value="High">High (P1)</option>
                              <option value="Medium">Medium (P2)</option>
                              <option value="Low">Low (P3)</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Time Block</label>
                            <select
                              value={selectedFilterTimeBlock}
                              onChange={(e) => setSelectedFilterTimeBlock(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                            >
                              <option value="All">All Timeblocks</option>
                              <option value="Morning">Morning</option>
                              <option value="Afternoon">Afternoon</option>
                              <option value="Evening">Evening</option>
                              <option value="Tonight">Tonight</option>
                              <option value="Anytime Today">Anytime Today</option>
                              <option value="This Week">This Week</option>
                              <option value="Future">Future</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Recurrence</label>
                            <select
                              value={selectedFilterRecurrence}
                              onChange={(e) => setSelectedFilterRecurrence(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                            >
                              <option value="All">All Recurrences</option>
                              <option value="None">Once Off</option>
                              <option value="Daily">Daily</option>
                              <option value="Weekly">Weekly</option>
                              <option value="Monthly">Monthly</option>
                              <option value="Custom">Custom</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Channel</label>
                            <select
                              value={selectedFilterType}
                              onChange={(e) => setSelectedFilterType(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                            >
                              <option value="All">All Channels</option>
                              <option value="popup">Popup Alerts</option>
                              <option value="email">Emails</option>
                              <option value="call">Voice Call</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Active Task Plan Grid */}
                      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
                        {(() => {
                          const list = activeMissions.filter(m => {
                            const matchesCat = selectedFilterCategory === 'All' || m.category === selectedFilterCategory;
                            const matchesPr = selectedFilterPriority === 'All' || m.priority?.toLowerCase() === selectedFilterPriority.toLowerCase();
                            const matchesBlock = selectedFilterTimeBlock === 'All' || m.timeBlock === selectedFilterTimeBlock;
                            const matchesRecur = selectedFilterRecurrence === 'All' || m.recurrence === selectedFilterRecurrence;
                            const matchesType = selectedFilterType === 'All' || m.reminderType === selectedFilterType;
                            return matchesCat && matchesPr && matchesBlock && matchesRecur && matchesType;
                          });

                          if (list.length === 0) {
                            return (
                              <div className="p-12 text-center text-slate-400 italic text-xs">
                                No active task blueprints match your filter combination.
                              </div>
                            );
                          }

                          return (
                            <div className="divide-y divide-slate-100">
                              {list.map(m => (
                                <div 
                                  key={m.id} 
                                  className={`p-5 hover:bg-slate-50 transition flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border border-l-4 ${
                                    m.priority?.toLowerCase() === 'critical' ? 'border-l-red-500 border-red-100' :
                                    m.priority?.toLowerCase() === 'high' ? 'border-l-orange-500 border-orange-100' :
                                    m.priority?.toLowerCase() === 'medium' ? 'border-l-blue-500 border-blue-100' :
                                    'border-l-slate-300 border-slate-200'
                                  }`}
                                >
                                  <div className="space-y-1 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-bold text-sm text-slate-900">{m.taskName}</span>
                                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${
                                        m.priority === 'critical' ? 'bg-red-50 text-red-700 border-red-200' :
                                        m.priority === 'high' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                        m.priority === 'medium' ? 'bg-indigo-50 text-indigo-700 border-indigo-200' :
                                        'bg-slate-100 text-slate-700 border-slate-200'
                                      }`}>
                                        {m.priority}
                                      </span>
                                      <span className="bg-indigo-50 border border-indigo-100 text-indigo-700 px-2.5 py-0.5 rounded text-[9px] font-bold">
                                        {m.category}
                                      </span>
                                      {m.syncStatus === 'failed' && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleRetryTaskSync(m.id);
                                          }}
                                          className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase cursor-pointer"
                                        >
                                          Save failed - retry
                                        </button>
                                      )}
                                      <span className="bg-slate-50 border border-slate-200 text-slate-600 px-2 py-0.5 rounded text-[9px] font-semibold">
                                        Risk: {m.riskScore}%
                                      </span>
                                      {m.recurrence && m.recurrence !== 'None' && (
                                        <span className="bg-emerald-50 border border-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-[9px] font-bold">
                                          🔄 {m.recurrence}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500 italic">"{m.description || m.intent}"</p>
                                  </div>

                                  <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end shrink-0">
                                    <div className="bg-slate-900 text-white px-3 py-1.5 rounded-xl text-center min-w-[95px] font-mono">
                                      <p className="text-[8px] text-slate-400 uppercase font-bold">Remaining</p>
                                      <p className="text-xs font-bold text-indigo-400">
                                        {formatCountdown(m.deadlineTime, new Date(currentTime))}
                                      </p>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                      <button
                                        onClick={() => navigateToMission(m.id, 'mission_details')}
                                        className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-2 rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                                      >
                                        Details
                                      </button>
                                      <button
                                        onClick={() => navigateToMission(m.id, 'timeline')}
                                        className="bg-slate-100 hover:bg-slate-200 text-slate-800 p-2 rounded-xl text-xs transition border-0 cursor-pointer"
                                        title="Timeline"
                                      >
                                        <Calendar className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  {/* Task History View */}
                  {dashboardTab === 'history' && (
                    <div className="space-y-6">
                      {(() => {
                        const completedTasks = missions
                          .filter(m => m.status === 'completed')
                          .sort((a, b) => new Date(b.completedAt || b.updatedAt || b.createdAt).getTime() - new Date(a.completedAt || a.updatedAt || a.createdAt).getTime());
                        const incompleteTasks = missions
                          .filter(m => m.status === 'active')
                          .sort((a, b) => a.deadlineTime - b.deadlineTime);
                        const overdueTasks = missions
                          .filter(m => m.status === 'overdue' || (m.status as any) === 'missed')
                          .sort((a, b) => new Date(b.overdueAt || b.missedAt || b.updatedAt || b.createdAt).getTime() - new Date(a.overdueAt || a.missedAt || a.updatedAt || a.createdAt).getTime());
                        const selectedHistoryTasks =
                          historyTab === 'completed'
                            ? completedTasks
                            : historyTab === 'overdue'
                              ? overdueTasks
                              : incompleteTasks;

                        const historyStats = [
                          { label: 'Total Tasks So Far', value: missions.length, tone: 'text-slate-900', bg: 'bg-slate-50', border: 'border-slate-200' },
                          { label: 'Completed Tasks', value: completedTasks.length, tone: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-100' },
                          { label: 'Incomplete / Active Tasks', value: incompleteTasks.length, tone: 'text-indigo-700', bg: 'bg-indigo-50', border: 'border-indigo-100' },
                          { label: 'Overdue Tasks', value: overdueTasks.length, tone: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-100' }
                        ];

                        const getStatusBadge = (status: Mission['status'] | 'missed') => {
                          const normalizedStatus = status === 'missed' ? 'overdue' : status;
                          if (normalizedStatus === 'completed') {
                            return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                          }
                          if (normalizedStatus === 'overdue') {
                            return 'bg-rose-50 text-rose-700 border-rose-200';
                          }
                          if (normalizedStatus === 'cancelled') {
                            return 'bg-slate-100 text-slate-600 border-slate-200';
                          }
                          return 'bg-indigo-50 text-indigo-700 border-indigo-200';
                        };

                        const renderHistoryCard = (task: Mission) => {
                          const normalizedStatus = ((task.status as any) === 'missed' ? 'overdue' : task.status) as Mission['status'];
                          const statusTime =
                            normalizedStatus === 'completed'
                              ? task.completedAt
                              : normalizedStatus === 'overdue'
                                ? task.overdueAt || task.missedAt
                                : null;
                          const dueLabel = `${task.dueDate || formatLocalDate(new Date(task.deadlineTime))} ${task.dueTime || formatLocalTime(new Date(task.deadlineTime))}`;

                          return (
                            <div
                              key={task.id}
                              className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4"
                            >
                              <div className="space-y-2 flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="font-extrabold text-sm text-slate-950 truncate max-w-full">{task.taskName}</h3>
                                  <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${getStatusBadge(normalizedStatus)}`}>
                                    {normalizedStatus}
                                  </span>
                                  <span className="bg-slate-50 text-slate-600 border border-slate-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase">
                                    {task.priority || 'medium'}
                                  </span>
                                  <span className="bg-amber-50 text-amber-700 border border-amber-100 px-2 py-0.5 rounded text-[9px] font-bold uppercase">
                                    {task.criticalness || task.priority || 'medium'}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                                  <span className="font-semibold">Due: {dueLabel}</span>
                                  {statusTime && (
                                    <span>
                                      {normalizedStatus === 'completed' ? 'Completed' : 'Overdue'}: {new Date(statusTime).toLocaleString()}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => navigateToMission(task.id, 'timeline')}
                                className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition border-0 cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
                              >
                                <Calendar className="w-4 h-4 text-indigo-300" />
                                Open Timeline
                              </button>
                            </div>
                          );
                        };

                        return (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                              {historyStats.map(stat => (
                                <div key={stat.label} className={`${stat.bg} ${stat.border} border rounded-2xl p-5 shadow-sm`}>
                                  <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">{stat.label}</p>
                                  <p className={`text-3xl font-black mt-2 ${stat.tone}`}>{stat.value}</p>
                                </div>
                              ))}
                            </div>

                            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-5">
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                                <div>
                                  <h3 className="text-sm font-extrabold text-slate-950">Previous Tasks</h3>
                                  <p className="text-xs text-slate-400 mt-1">All tasks are loaded from Firestore, then grouped by lifecycle status.</p>
                                </div>

                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                                  {[
                                    { id: 'completed', label: `Completed (${completedTasks.length})` },
                                    { id: 'active', label: `Incomplete (${incompleteTasks.length})` },
                                    { id: 'overdue', label: `Overdue (${overdueTasks.length})` }
                                  ].map(tab => (
                                    <button
                                      key={tab.id}
                                      type="button"
                                      onClick={() => setHistoryTab(tab.id as 'completed' | 'active' | 'overdue')}
                                      className={`px-3 py-2 rounded-lg text-[11px] font-bold transition border-0 cursor-pointer ${
                                        historyTab === tab.id
                                          ? 'bg-white text-indigo-700 shadow-sm'
                                          : 'bg-transparent text-slate-500 hover:text-slate-800'
                                      }`}
                                    >
                                      {tab.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {selectedHistoryTasks.length === 0 ? (
                                <div className="p-10 text-center bg-slate-50 border border-slate-100 rounded-2xl text-xs text-slate-400 italic">
                                  No tasks in this history group yet.
                                </div>
                              ) : (
                                <div className="space-y-3">
                                  {selectedHistoryTasks.map(renderHistoryCard)}
                                </div>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Reusable Templates View */}
                  {dashboardTab === 'templates' && (
                    <div className="space-y-6">
                      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                          <div className="space-y-1">
                            <h3 className="text-sm font-bold text-slate-950">Reusable Templates</h3>
                            <p className="text-xs text-slate-400">Save routines and repeated task patterns once. Apply them anytime to create real scheduled tasks instantly.</p>
                          </div>
                          <button
                            onClick={() => {
                              if (showCreateTemplateForm) {
                                setShowCreateTemplateForm(false);
                                resetTemplateForm();
                              } else {
                                resetTemplateForm();
                                setShowCreateTemplateForm(true);
                              }
                            }}
                            className="bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer border-0"
                          >
                            <Plus className="w-4 h-4 text-indigo-400" />
                            {showCreateTemplateForm ? 'Close Editor' : 'New Template'}
                          </button>
                        </div>

                        {showCreateTemplateForm && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              await handleTemplateFormSubmit();
                            }}
                            className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-4 text-xs"
                          >
                            {editingTemplateId && (
                              <div className="bg-amber-50 border border-amber-100 text-amber-800 rounded-2xl p-3 text-xs font-semibold">
                                Editing a template affects future tasks only. Already-created tasks will not be changed.
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Template name</label>
                                <input
                                  type="text"
                                  placeholder="e.g. Morning Routine"
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 font-semibold"
                                  value={newTemplateName}
                                  onChange={(e) => setNewTemplateName(e.target.value)}
                                  required
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Category</label>
                                <select
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5"
                                  value={newTemplateCategory}
                                  onChange={(e) => setNewTemplateCategory(e.target.value)}
                                >
                                  <option value="Work">Work</option>
                                  <option value="Home">Home</option>
                                  <option value="Health">Health</option>
                                  <option value="Learning">Learning</option>
                                  <option value="Personal Admin">Personal Admin</option>
                                  <option value="Other">Other</option>
                                  {customCategories.map(category => (
                                    <option key={category.id} value={category.name}>{category.name}</option>
                                  ))}
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Recurrence type</label>
                                <select
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5"
                                  value={newTemplateRecurrenceType}
                                  onChange={(e) => setNewTemplateRecurrenceType(e.target.value as any)}
                                >
                                  <option value="manual">Manual</option>
                                  <option value="daily">Daily</option>
                                  <option value="weekdays">Weekdays</option>
                                  <option value="weekly">Weekly</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Default priority</label>
                                <select
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5"
                                  value={newTemplateDefaultPriority}
                                  onChange={(e) => setNewTemplateDefaultPriority(e.target.value)}
                                >
                                  <option value="low">Low</option>
                                  <option value="medium">Medium</option>
                                  <option value="high">High</option>
                                  <option value="critical">Critical</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Default criticalness</label>
                                <select
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5"
                                  value={newTemplateDefaultCriticalness}
                                  onChange={(e) => setNewTemplateDefaultCriticalness(e.target.value)}
                                >
                                  <option value="Low">Low</option>
                                  <option value="Medium">Medium</option>
                                  <option value="High">High</option>
                                  <option value="Critical">Critical</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="block text-xs font-bold text-slate-500">Description</label>
                                <input
                                  type="text"
                                  placeholder="Summary of this reusable routine"
                                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5"
                                  value={newTemplateDesc}
                                  onChange={(e) => setNewTemplateDesc(e.target.value)}
                                />
                              </div>
                            </div>

                            <div className="space-y-3">
                              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                                <label className="font-bold text-[10px] text-slate-500 uppercase">Template Steps ({newTemplateItems.length})</label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewTemplateItems([...newTemplateItems, createBlankTemplateStep(newTemplateItems.length)]);
                                  }}
                                  className="text-[10.5px] text-indigo-600 font-bold hover:underline bg-transparent border-0 cursor-pointer"
                                >
                                  + Add Step
                                </button>
                              </div>

                              <div className="space-y-2">
                                {newTemplateItems.map((item, itemIdx) => (
                                  <div key={item.stepId || itemIdx} className="bg-white p-3 rounded-xl border border-slate-200 space-y-3">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Step title</label>
                                        <input
                                          type="text"
                                          placeholder="e.g. Drink water"
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs font-semibold"
                                          value={item.title}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], title: e.target.value };
                                            setNewTemplateItems(next);
                                          }}
                                          required
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Step description</label>
                                        <input
                                          type="text"
                                          placeholder="Optional context"
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.description || ''}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], description: e.target.value };
                                            setNewTemplateItems(next);
                                          }}
                                        />
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end">
                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Timing</label>
                                        <select
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.timeMode || 'fixed_time'}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], timeMode: e.target.value as any };
                                            setNewTemplateItems(next);
                                          }}
                                        >
                                          <option value="fixed_time">Fixed time</option>
                                          <option value="day_offset">Day offset</option>
                                        </select>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Fixed time</label>
                                        <input
                                          type="time"
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.fixedTime || item.dueTime || ''}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], fixedTime: e.target.value, dueTime: e.target.value };
                                            setNewTemplateItems(next);
                                          }}
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Day offset</label>
                                        <input
                                          type="number"
                                          min="0"
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.dayOffset ?? 0}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], dayOffset: Number(e.target.value) };
                                            setNewTemplateItems(next);
                                          }}
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Priority</label>
                                        <select
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.priority || ''}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], priority: e.target.value };
                                            setNewTemplateItems(next);
                                          }}
                                        >
                                          <option value="">Default</option>
                                          <option value="low">Low</option>
                                          <option value="medium">Medium</option>
                                          <option value="high">High</option>
                                          <option value="critical">Critical</option>
                                        </select>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] text-slate-400 font-bold uppercase">Criticalness</label>
                                        <select
                                          className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                          value={item.criticalness || ''}
                                          onChange={(e) => {
                                            const next = [...newTemplateItems];
                                            next[itemIdx] = { ...next[itemIdx], criticalness: e.target.value };
                                            setNewTemplateItems(next);
                                          }}
                                        >
                                          <option value="">Default</option>
                                          <option value="Low">Low</option>
                                          <option value="Medium">Medium</option>
                                          <option value="High">High</option>
                                          <option value="Critical">Critical</option>
                                        </select>
                                      </div>

                                      <div className="flex items-end gap-2">
                                        <div className="flex-1 space-y-1">
                                          <label className="text-[9px] text-slate-400 font-bold uppercase">Reminder</label>
                                          <select
                                            className="w-full border border-slate-150 rounded-lg p-2 text-xs"
                                            value={item.reminderProfile || 'normal'}
                                            onChange={(e) => {
                                              const next = [...newTemplateItems];
                                              next[itemIdx] = { ...next[itemIdx], reminderProfile: e.target.value as any };
                                              setNewTemplateItems(next);
                                            }}
                                          >
                                            <option value="gentle">Gentle</option>
                                            <option value="normal">Normal</option>
                                            <option value="strong">Strong</option>
                                          </select>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setNewTemplateItems(newTemplateItems.filter((_, i) => i !== itemIdx));
                                          }}
                                          className="text-red-500 hover:text-red-700 p-2 bg-slate-50 border-0 rounded cursor-pointer"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCreateTemplateForm(false);
                                  resetTemplateForm();
                                }}
                                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl transition font-bold cursor-pointer border-0"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition font-bold cursor-pointer border-0"
                              >
                                {editingTemplateId ? 'Update Template' : 'Save Template'}
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Templates List */}
                        {templates.length === 0 ? (
                          <div className="p-8 text-center text-slate-400 italic text-xs">
                            No templates yet. Create one reusable routine like Morning Routine, Weekly Review, or Trip Packing Checklist.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {templates.map(rawTemplate => {
                              const tmpl = normalizeTemplateBlueprint(rawTemplate);
                              const steps = tmpl.steps || [];
                              const todayDate = formatLocalDate(new Date());
                              const selectedDate = templateApplyDateById[tmpl.id] || todayDate;
                              const todayApplyKey = `${tmpl.id}:${todayDate}`;
                              const selectedApplyKey = `${tmpl.id}:${selectedDate}`;
                              const isApplyingToday = applyingTemplateIds.has(todayApplyKey);
                              const isApplyingSelectedDate = applyingTemplateIds.has(selectedApplyKey);

                              return (
                                <div key={tmpl.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100/50 transition flex flex-col justify-between gap-4 shadow-xs">
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <span className="font-extrabold text-sm text-slate-900 leading-snug break-words block">{getTemplateDisplayName(tmpl)}</span>
                                        <p className="text-slate-500 text-xs mt-0.5 italic leading-relaxed">{tmpl.description || 'No description added.'}</p>
                                      </div>
                                      <span className="bg-slate-200 text-slate-700 text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase shrink-0">
                                        {tmpl.category}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap gap-2 text-[9px] font-extrabold uppercase">
                                      <span className="bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-lg px-2 py-1">{steps.length} steps</span>
                                      <span className="bg-white text-slate-600 border border-slate-200 rounded-lg px-2 py-1">{tmpl.recurrenceType || 'manual'}</span>
                                      <span className="bg-amber-50 text-amber-700 border border-amber-100 rounded-lg px-2 py-1">Priority: {tmpl.defaultPriority || 'medium'}</span>
                                    </div>

                                    <p className="text-[10px] text-slate-400 font-semibold">
                                      Last applied: {tmpl.lastAppliedAt ? new Date(tmpl.lastAppliedAt).toLocaleString() : 'Never'}
                                    </p>

                                    <div className="pt-1">
                                      <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wide">Steps preview:</span>
                                      <ul className="list-disc pl-4 mt-1 text-[11px] text-slate-600 space-y-0.5 font-medium">
                                        {steps.slice(0, 3).map((item, iIdx) => (
                                          <li key={item.stepId || iIdx}>
                                            {item.title} {item.timeMode === 'day_offset' ? `(day +${item.dayOffset || 0})` : `(${item.fixedTime || item.dueTime || 'time not set'})`}
                                          </li>
                                        ))}
                                        {steps.length > 3 && (
                                          <li className="text-slate-400 list-none font-bold">+ {steps.length - 3} more steps</li>
                                        )}
                                      </ul>
                                    </div>
                                  </div>

                                  <div className="space-y-3 pt-3 border-t border-slate-200/50">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <button
                                        onClick={() => applyTemplate(tmpl.id, todayDate)}
                                        disabled={isApplyingToday}
                                        className={`bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border-0 shadow-sm ${
                                          isApplyingToday ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                                        }`}
                                      >
                                        {isApplyingToday ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5 text-white" />}
                                        {isApplyingToday ? 'Creating tasks...' : 'Apply Today'}
                                      </button>

                                      <button
                                        onClick={() => {
                                          resetTemplateForm(tmpl);
                                          setShowCreateTemplateForm(true);
                                        }}
                                        className="bg-white hover:bg-slate-100 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-bold transition border border-slate-200 cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                                      <input
                                        type="date"
                                        value={selectedDate}
                                        onChange={(e) => setTemplateApplyDateById(prev => ({ ...prev, [tmpl.id]: e.target.value }))}
                                        className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700"
                                      />
                                      <button
                                        onClick={() => applyTemplate(tmpl.id, selectedDate)}
                                        disabled={isApplyingSelectedDate}
                                        className={`bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border-0 ${
                                          isApplyingSelectedDate ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                                        }`}
                                      >
                                        {isApplyingSelectedDate && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                                        Apply for Date
                                      </button>
                                    </div>

                                    <div className="flex items-center justify-end">
                                      <button
                                        onClick={() => handleDeleteTemplate(tmpl.id)}
                                        className="text-slate-400 hover:text-red-500 transition border-0 bg-transparent cursor-pointer p-1 flex items-center gap-1 text-[10px] font-bold"
                                        title="Delete Template"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Custom Categories View */}
                  {dashboardTab === 'categories' && (
                    <div className="space-y-6">
                      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                          <div className="space-y-1">
                            <h3 className="text-sm font-bold text-slate-950">Custom Organized Categories</h3>
                            <p className="text-xs text-slate-400">Add custom taxonomy categories to specialize your Gemini task classification.</p>
                          </div>
                          <button
                            onClick={() => {
                              setNewCategoryName('');
                              setShowCreateCategoryForm(!showCreateCategoryForm);
                            }}
                            className="bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer border-0"
                          >
                            <Plus className="w-4 h-4 text-indigo-400" />
                            {showCreateCategoryForm ? 'Close Input' : 'New Category'}
                          </button>
                        </div>

                        {showCreateCategoryForm && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!newCategoryName.trim()) {
                                alert("Please enter a valid Category Name.");
                                return;
                              }
                              const completeCat: CustomCategory = {
                                id: `cat-${Date.now()}`,
                                name: newCategoryName.trim(),
                                type: 'custom',
                                createdAt: new Date().toISOString(),
                                updatedAt: new Date().toISOString()
                              };

                              const updated = [completeCat, ...customCategories];
                              setCustomCategories(updated);
                              try {
                                localStorage.setItem('PANIC_PILOT_CATEGORIES', JSON.stringify(updated));
                              } catch (e) {
                                console.warn("Storage writing disabled", e);
                              }

                              if (fbUser) {
                                try {
                                  await saveCustomCategory(fbUser.uid, completeCat);
                                  await refreshFirestoreData(fbUser.uid);
                                } catch (err) {
                                  console.error("Firestore custom category save failure:", err);
                                }
                              }

                              setShowCreateCategoryForm(false);
                              alert(`Category "${newCategoryName}" saved successfully!`);
                            }}
                            className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-3 text-xs flex flex-col sm:flex-row items-end gap-3"
                          >
                            <div className="flex-1 space-y-1 w-full">
                              <label className="block text-xs font-bold text-slate-500">Category Name</label>
                              <input
                                type="text"
                                placeholder="e.g. Household Maintenance"
                                className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 font-semibold"
                                value={newCategoryName}
                                onChange={(e) => setNewCategoryName(e.target.value)}
                                required
                              />
                            </div>

                            <div className="flex items-center gap-2 w-full sm:w-auto">
                              <button
                                type="button"
                                onClick={() => setShowCreateCategoryForm(false)}
                                className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl transition font-bold cursor-pointer border-0 w-full sm:w-auto text-center"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition font-bold cursor-pointer border-0 w-full sm:w-auto text-center"
                              >
                                Save Category
                              </button>
                            </div>
                          </form>
                        )}

                        <div className="space-y-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">System Standard Categories</span>
                          <div className="flex flex-wrap gap-2">
                            {["Work", "Home", "Health", "Finance", "Learning", "Travel", "Shopping", "Family", "Social", "Entertainment", "Other"].map(c => (
                              <span key={c} className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600">
                                {c}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2 pt-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Your Custom Categories ({customCategories.length})</span>
                          {customCategories.length === 0 ? (
                            <p className="text-xs text-slate-400 italic">No custom categories registered yet. Create one to customize classification taxonomies.</p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {customCategories.map(cat => (
                                <div key={cat.id} className="flex items-center gap-2 px-3 py-1 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-700">
                                  <span>{cat.name}</span>
                                  <button
                                    onClick={() => {
                                      const confirmDelete = window.confirm(`Are you sure you want to delete custom category "${cat.name}"?`);
                                      if (!confirmDelete) return;

                                      const updated = customCategories.filter(x => x.id !== cat.id);
                                      setCustomCategories(updated);
                                      try {
                                        localStorage.setItem('PANIC_PILOT_CATEGORIES', JSON.stringify(updated));
                                      } catch (e) {
                                        console.warn("Storage writing disabled", e);
                                      }

                                      if (fbUser) {
                                        deleteCustomCategory(fbUser.uid, cat.id).catch(console.error);
                                      }
                                      alert("Category deleted.");
                                    }}
                                    className="text-indigo-400 hover:text-red-500 cursor-pointer p-0 border-0 bg-transparent font-black leading-none"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Task Intake Page */}
              {currentView === 'panic_dump' && (
                <div id="view-panic-dump" className="space-y-6 max-w-3xl mx-auto">
                  <div className="space-y-2 text-center">
                    <h2 className="text-2xl font-black text-slate-900 tracking-tight">Create New Task Plan</h2>
                    <p className="text-slate-500 text-sm max-w-xl mx-auto">
                      Enter or record your tasks to let Gemini analyze the priorities, highlight risks, and generate an actionable project blueprint.
                    </p>
                  </div>

                  {extractionLoading ? (
                    <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-6 shadow-md animate-pulse">
                      <RefreshCw className="w-12 h-12 mx-auto text-indigo-500 animate-spin" />
                      <div className="space-y-2">
                        <p className="text-base font-bold text-slate-800">Gemini Analyzing Task Details...</p>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto">
                          Extracting key milestones, calculating priority levels, scoring potential risks, and organizing proactive reminder intervals. Please wait.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {extractionError && (() => {
                        let cleanMsg = extractionError;
                        try {
                          if (extractionError.trim().startsWith('{') || extractionError.trim().startsWith('[')) {
                            const parsed = JSON.parse(extractionError);
                            if (parsed.error) {
                              cleanMsg = typeof parsed.error === 'string' ? parsed.error : JSON.stringify(parsed.error);
                            } else if (parsed.message) {
                              cleanMsg = parsed.message;
                            }
                          }
                        } catch (e) {}

                        const isQuota = cleanMsg.toLowerCase().includes('quota') || 
                                        cleanMsg.toLowerCase().includes('exceeded') || 
                                        cleanMsg.toLowerCase().includes('exhausted') || 
                                        cleanMsg.toLowerCase().includes('resource-exhausted') ||
                                        cleanMsg.toLowerCase().includes('billing');

                        let displayTitle = "Smart Local Extraction Used";
                        let displaySummary = cleanMsg;

                        if (isQuota) {
                          displayTitle = "Daily Quota Exceeded (Smart Local Extraction Used)";
                          if (cleanMsg.toLowerCase().includes('firestore')) {
                            displaySummary = "Firestore Database daily quota has been exceeded. The cloud database has reached its free tier daily read/write limits.";
                          } else {
                            displaySummary = "Gemini API daily limit has been exceeded. The system's cloud AI has run out of daily free usage units.";
                          }
                        }

                        const isVeryLong = cleanMsg.length > 120 || isQuota;
                        
                        return (
                          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-800 text-xs flex items-start gap-2.5">
                            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                            <div className="w-full text-left">
                              <p className="font-bold text-red-900">{displayTitle}</p>
                              
                              <p className="mt-1 text-red-700 font-medium">
                                {displaySummary}
                              </p>

                              {isVeryLong && (
                                <div className="mt-2 pt-2 border-t border-red-100/60">
                                  <button
                                    type="button"
                                    onClick={() => setShowFullError(!showFullError)}
                                    className="text-[10px] text-red-600 hover:text-red-800 font-bold underline bg-transparent border-0 cursor-pointer p-0 block text-left"
                                  >
                                    {showFullError ? "Hide Full Technical Details" : "Show Full Technical Details"}
                                  </button>
                                  
                                  {showFullError && (
                                    <div className="mt-2 p-2 bg-red-100/50 rounded-lg text-[10px] font-mono text-red-900 break-words leading-relaxed max-h-40 overflow-y-auto block text-left">
                                      {cleanMsg}
                                    </div>
                                  )}
                                </div>
                              )}
                              
                              <p className="mt-1.5 text-[10px] text-red-500 italic">Gemini may be unavailable or busy. Smart Local Extraction was used safely so you can continue your work offline.</p>
                            </div>
                          </div>
                        );
                      })()}

                      <AudioRecorder onTranscriptComplete={handlePanicDumpSubmit} />
                    </>
                  )}
                </div>
              )}

              {/* AI Extraction Review Page */}
              {currentView === 'extraction_review' && provisionalMissions && provisionalMissions.length > 0 && (
                <div id="view-extraction-review" className="max-w-4xl mx-auto space-y-6">
                  {usedLocalExtractor && (
                    <div id="improve-with-ai-banner" className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-100 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-indigo-900 shadow-sm animate-fade-in">
                      <div className="flex items-center gap-3">
                        <Sparkles className="w-5 h-5 text-indigo-600 shrink-0 animate-pulse" />
                        <div>
                          <p className="font-bold text-sm">Want richer details and proactive planning?</p>
                          <p className="text-xs text-indigo-700">You used Local Extraction. Upgrade these tasks with cloud-based Gemini language intelligence!</p>
                        </div>
                      </div>
                      <button
                        onClick={() => handlePanicDumpSubmit(rawDumpInput, 'gemini')}
                        className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 shadow cursor-pointer whitespace-nowrap shrink-0 hover:scale-105 duration-200"
                      >
                        <Sparkles className="w-4 h-4 text-white" />
                        Improve with AI
                      </button>
                    </div>
                  )}

                  <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 flex items-center justify-between gap-3 text-emerald-800">
                    <div className="flex items-center gap-3">
                      <Sparkles className="w-5 h-5 text-emerald-600 shrink-0 animate-bounce" />
                      <div>
                        <p className="font-bold text-sm">Smart Task Intelligence Extracted {provisionalMissions.length} Tasks!</p>
                        <p className="text-xs text-emerald-700">Review, edit date/time, select time blocks, and set recurrence for each task below before activating.</p>
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        if (isActivatingAll || activatingTaskIds.size > 0) return;
                        const confirmSave = window.confirm(`Are you sure you want to save and activate all ${provisionalMissions.length} tasks?`);
                        if (!confirmSave) return;
                        await handleActivateAllTasks();
                      }}
                      disabled={isActivatingAll || activatingTaskIds.size > 0 || provisionalMissions.length === 0}
                      className={`bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border-0 shadow ${
                        isActivatingAll || activatingTaskIds.size > 0 ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      {isActivatingAll ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      {isActivatingAll
                        ? activationProgressText || 'Activating all tasks...'
                        : `Activate All ${provisionalMissions.length} Tasks`}
                    </button>
                  </div>

                  <div className="space-y-6">
                    {provisionalMissions.map((prov, idx) => {
                      const availableCats = [
                        "Work", "Home", "Health", "Finance", "Learning", "Travel", "Shopping",
                        "Family", "Social", "Entertainment", "Content Creation", "Personal Admin",
                        "Chores", "Appointments", "Habits", "Urgent Deadlines", "Other",
                        ...customCategories.map(c => c.name)
                      ];
                      const accountability = normalizeAccountability(prov.accountability, prov.createdAt || new Date().toISOString());
                      const accountabilityError = getAccountabilityValidationError(accountability);
                      const provisionalKey = prov.id || `provisional-index-${idx}`;
                      const isActivatingTask = activatingTaskIds.has(provisionalKey);
                      const activationError = activationErrorByTaskId[provisionalKey] || (prov as any).activationError;

                      return (
                        <div key={prov.id} className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6 relative">
                          {activationError && (
                            <div className="bg-rose-50 border border-rose-100 text-rose-700 rounded-2xl p-3 text-xs font-bold">
                              {activationError}
                            </div>
                          )}
                          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <span className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                              #{idx + 1}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isActivatingTask || isActivatingAll) return;
                                  const filtered = provisionalMissions.filter((_, i) => i !== idx);
                                  setProvisionalMissions(filtered);
                                }}
                                disabled={isActivatingTask || isActivatingAll}
                                className={`text-slate-400 hover:text-red-500 p-2 rounded-lg transition border-0 bg-transparent ${
                                  isActivatingTask || isActivatingAll ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                                }`}
                                title="Discard Task"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Core Task Title</label>
                              <input
                                type="text"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.taskName || ''}
                                onChange={(e) => {
                                  const updated = [...provisionalMissions];
                                  updated[idx] = { ...prov, taskName: e.target.value };
                                  setProvisionalMissions(updated);
                                }}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Category</label>
                              <select
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.category || 'Other'}
                                onChange={(e) => {
                                  const updated = [...provisionalMissions];
                                  updated[idx] = { ...prov, category: e.target.value };
                                  setProvisionalMissions(updated);
                                }}
                              >
                                {availableCats.map(c => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Sub-Category</label>
                              <input
                                type="text"
                                placeholder="e.g. Invoicing, Gardening"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.subCategory || ''}
                                onChange={(e) => {
                                  const updated = [...provisionalMissions];
                                  updated[idx] = { ...prov, subCategory: e.target.value };
                                  setProvisionalMissions(updated);
                                }}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Due Date</label>
                              <input
                                type="date"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs font-mono"
                                value={prov.dueDate || ''}
                                onChange={(e) => handleProvisionalTimingChange(prov, idx, 'dueDate', e.target.value)}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Due Time</label>
                              <input
                                type="time"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs font-mono"
                                value={prov.dueTime || ''}
                                onChange={(e) => handleProvisionalTimingChange(prov, idx, 'dueTime', e.target.value)}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Time Block</label>
                              <select
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.timeBlock || 'Anytime Today'}
                                onChange={(e) => handleProvisionalTimingChange(prov, idx, 'timeBlock', e.target.value)}
                              >
                                <option value="Morning">Morning (05:00 - 12:00)</option>
                                <option value="Afternoon">Afternoon (12:00 - 17:00)</option>
                                <option value="Evening">Evening (17:00 - 20:00)</option>
                                <option value="Tonight">Tonight (20:00 - 05:00)</option>
                                <option value="Anytime Today">Anytime Today</option>
                                <option value="This Week">This Week</option>
                                <option value="Future">Future</option>
                                <option value="Overdue">Overdue</option>
                              </select>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Recurrence</label>
                              <select
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.recurrence || 'None'}
                                onChange={(e) => handleProvisionalTimingChange(prov, idx, 'recurrence', e.target.value)}
                              >
                                <option value="None">None</option>
                                <option value="Daily">Daily</option>
                                <option value="Weekly">Weekly</option>
                                <option value="Monthly">Monthly</option>
                                <option value="Custom">Custom</option>
                              </select>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Reminder Channel</label>
                              <select
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                                value={prov.reminderType || 'popup'}
                                onChange={(e) => handleProvisionalTimingChange(prov, idx, 'reminderType', e.target.value)}
                              >
                                <option value="popup">Popup Alerts Only</option>
                                <option value="email">Popup & Email Notifications</option>
                                <option value="call">Real Phone Call Escalation</option>
                              </select>
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Risk Score (1-100%)</label>
                              <div className="flex items-center gap-3">
                                <input
                                  type="range"
                                  min="1"
                                  max="100"
                                  className="flex-1 accent-indigo-600"
                                  value={prov.riskScore || 50}
                                  onChange={(e) => {
                                    const updated = [...provisionalMissions];
                                    updated[idx] = { ...prov, riskScore: parseInt(e.target.value) };
                                    setProvisionalMissions(updated);
                                  }}
                                />
                                <span className="font-mono text-sm font-extrabold text-indigo-600 shrink-0">{prov.riskScore}%</span>
                              </div>
                            </div>
                          </div>

                          {/* Live Timing Preview Banner */}
                          <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-indigo-900 font-sans text-xs">
                            <div className="flex items-center gap-2">
                              <Clock className="w-4 h-4 text-indigo-600 shrink-0 animate-pulse" />
                              <span className="font-semibold">{getTimingPreviewText(prov, new Date())}</span>
                            </div>
                            {prov.timezone && (
                              <span className="text-[10px] text-indigo-400 font-mono bg-white px-2 py-0.5 rounded-lg border border-indigo-100 shrink-0">
                                {prov.timezone}
                              </span>
                            )}
                          </div>

                          {/* Task Criticalness (Importance) Block */}
                          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                  Task Criticalness (Core Importance)
                                </span>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Importance is extracted from intent/context and dictates escalation strength.
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 font-mono text-[9px] text-slate-400">
                                <span>Source:</span>
                                <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-indigo-600 font-bold capitalize">
                                  {(prov.criticalnessSource || 'default').replace(/_/g, ' ')}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="space-y-1">
                                <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block font-sans">Importance Level</label>
                                <select
                                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  value={prov.criticalness || 'Medium'}
                                  onChange={(e) => {
                                    const updated = [...provisionalMissions];
                                    updated[idx] = { 
                                      ...prov, 
                                      criticalness: e.target.value as any,
                                      criticalnessSource: "manual_user_edit",
                                      criticalnessLocked: true
                                    };
                                    setProvisionalMissions(updated);
                                  }}
                                >
                                  <option value="Low">Low (Casual checklist)</option>
                                  <option value="Medium">Medium (Standard importance)</option>
                                  <option value="High">High (Significant impact)</option>
                                  <option value="Critical">Critical (Severe consequence)</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block font-sans">Criticalness Reason</label>
                                <input
                                  type="text"
                                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  value={prov.criticalnessReason || ''}
                                  onChange={(e) => {
                                    const updated = [...provisionalMissions];
                                    updated[idx] = { ...prov, criticalnessReason: e.target.value };
                                    setProvisionalMissions(updated);
                                  }}
                                  placeholder="Reason for this importance level"
                                />
                              </div>
                            </div>
                          </div>

                          {/* Optional Accountability Contact */}
                          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div>
                                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Accountability Contact</h4>
                                <p className="text-[11px] text-slate-500 mt-1 max-w-2xl">
                                  This will call your accountability contact only if you ignore multiple reminders and the deadline is very close.
                                </p>
                              </div>
                              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={accountability.enabled}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, {
                                    enabled: e.target.checked,
                                    status: e.target.checked ? 'configured' : 'not_configured'
                                  })}
                                  className="accent-indigo-600"
                                />
                                Enable escalation
                              </label>
                            </div>

                            <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${accountability.enabled ? '' : 'opacity-50'}`}>
                              <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Contact Name</label>
                                <input
                                  type="text"
                                  disabled={!accountability.enabled}
                                  value={accountability.contactName}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { contactName: e.target.value })}
                                  placeholder="Friend, teammate, manager..."
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs disabled:cursor-not-allowed"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Contact Phone Number</label>
                                <input
                                  type="tel"
                                  disabled={!accountability.enabled}
                                  value={accountability.contactPhone}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { contactPhone: e.target.value })}
                                  placeholder="+916363548150"
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs disabled:cursor-not-allowed"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Escalation Trigger</label>
                                <select
                                  disabled={!accountability.enabled}
                                  value={accountability.ignoredReminderThreshold}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { ignoredReminderThreshold: Number(e.target.value) as 3 | 4 })}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs disabled:cursor-not-allowed"
                                >
                                  <option value={3}>After 3 ignored reminders</option>
                                  <option value={4}>After 4 ignored reminders</option>
                                </select>
                              </div>

                              <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Final Call Timing</label>
                                <select
                                  disabled={!accountability.enabled}
                                  value={accountability.finalCallMinutesBeforeDeadline}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { finalCallMinutesBeforeDeadline: Number(e.target.value) as 30 | 15 | 10 })}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs disabled:cursor-not-allowed"
                                >
                                  <option value={30}>30 minutes before deadline</option>
                                  <option value={15}>15 minutes before deadline</option>
                                  <option value={10}>10 minutes before deadline</option>
                                </select>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <label className={`flex items-start gap-2 text-[11px] font-semibold ${accountability.enabled ? 'text-slate-700' : 'text-slate-400'}`}>
                                <input
                                  type="checkbox"
                                  disabled={!accountability.enabled}
                                  checked={accountability.consentConfirmed}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { consentConfirmed: e.target.checked })}
                                  className="mt-0.5 accent-indigo-600"
                                />
                                <span>I understand and have permission to use this contact for accountability escalation.</span>
                              </label>
                              <label className={`flex items-start gap-2 text-[11px] font-semibold ${accountability.enabled ? 'text-slate-600' : 'text-slate-400'}`}>
                                <input
                                  type="checkbox"
                                  disabled={!accountability.enabled}
                                  checked={!!accountability.shareTaskName}
                                  onChange={(e) => handleProvisionalAccountabilityChange(prov, idx, { shareTaskName: e.target.checked })}
                                  className="mt-0.5 accent-indigo-600"
                                />
                                <span>Share the task name with this contact during the call.</span>
                              </label>
                              {accountability.enabled && accountabilityError && (
                                <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
                                  {accountabilityError}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Task Context & Description</label>
                            <textarea
                              className="w-full h-20 bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              value={prov.description || prov.intent || ''}
                              onChange={(e) => {
                                const updated = [...provisionalMissions];
                                updated[idx] = { ...prov, description: e.target.value, intent: e.target.value };
                                setProvisionalMissions(updated);
                              }}
                            />
                          </div>

                          {/* Blockers & Steps */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Blockers Edit */}
                            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                              <div className="flex items-center justify-between pb-1 border-b border-slate-200/50">
                                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Blockers & Roadblocks</label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const list = prov.blockers || [];
                                    const updated = [...provisionalMissions];
                                    updated[idx] = { ...prov, blockers: [...list, "New roadblock item"] };
                                    setProvisionalMissions(updated);
                                  }}
                                  className="text-[10.5px] text-indigo-600 font-bold hover:underline border-0 bg-transparent cursor-pointer"
                                >
                                  + Add Blocker
                                </button>
                              </div>

                              <div className="space-y-2">
                                {(prov.blockers || []).length === 0 ? (
                                  <p className="text-[10px] text-slate-400 italic">No blockers extracted. Add one if stuck!</p>
                                ) : (
                                  (prov.blockers || []).map((b, bIdx) => (
                                    <div key={bIdx} className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs"
                                        value={b}
                                        onChange={(e) => {
                                          const list = [...(prov.blockers || [])];
                                          list[bIdx] = e.target.value;
                                          const updated = [...provisionalMissions];
                                          updated[idx] = { ...prov, blockers: list };
                                          setProvisionalMissions(updated);
                                        }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const list = (prov.blockers || []).filter((_, i) => i !== bIdx);
                                          const updated = [...provisionalMissions];
                                          updated[idx] = { ...prov, blockers: list };
                                          setProvisionalMissions(updated);
                                        }}
                                        className="text-slate-400 hover:text-red-500 p-1 border-0 bg-transparent cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>

                            {/* Action Plan steps */}
                            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                              <div className="flex items-center justify-between pb-1 border-b border-slate-200/50">
                                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Action Plan Steps</label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const steps = prov.actionPlan || prov.rescuePlan || [];
                                    const updated = [...provisionalMissions];
                                    updated[idx] = { ...prov, actionPlan: [...steps, "New custom milestone action"] };
                                    setProvisionalMissions(updated);
                                  }}
                                  className="text-[10.5px] text-indigo-600 font-bold hover:underline border-0 bg-transparent cursor-pointer"
                                >
                                  + Add Step
                                </button>
                              </div>

                              <div className="space-y-2">
                                {(prov.actionPlan || prov.rescuePlan || []).length === 0 ? (
                                  <p className="text-[10px] text-slate-400 italic">No action steps. Break your task into small pieces!</p>
                                ) : (
                                  (prov.actionPlan || prov.rescuePlan || []).map((step, sIdx) => (
                                    <div key={sIdx} className="flex items-center gap-2">
                                      <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-600 text-[9px] font-bold flex items-center justify-center shrink-0">
                                        {sIdx + 1}
                                      </span>
                                      <input
                                        type="text"
                                        className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs"
                                        value={step}
                                        onChange={(e) => {
                                          const steps = [...(prov.actionPlan || prov.rescuePlan || [])];
                                          steps[sIdx] = e.target.value;
                                          const updated = [...provisionalMissions];
                                          updated[idx] = { ...prov, actionPlan: steps, rescuePlan: steps };
                                          setProvisionalMissions(updated);
                                        }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const steps = (prov.actionPlan || prov.rescuePlan || []).filter((_, i) => i !== sIdx);
                                          const updated = [...provisionalMissions];
                                          updated[idx] = { ...prov, actionPlan: steps, rescuePlan: steps };
                                          setProvisionalMissions(updated);
                                        }}
                                        className="text-slate-400 hover:text-red-500 p-1 border-0 bg-transparent cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => {
                                if (isActivatingTask || isActivatingAll) return;
                                const filtered = provisionalMissions.filter((_, i) => i !== idx);
                                setProvisionalMissions(filtered);
                              }}
                              disabled={isActivatingTask || isActivatingAll}
                              className={`px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border-0 ${
                                isActivatingTask || isActivatingAll ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              Discard
                            </button>

                            <button
                              type="button"
                              onClick={() => prov.id && handleActivateSingleTask(prov.id)}
                              disabled={!prov.id || isActivatingAll || isActivatingTask}
                              className={`px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-md flex items-center gap-1.5 border-0 ${
                                !prov.id || isActivatingAll || isActivatingTask ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              {isActivatingTask ? (
                                <RefreshCw className="w-4 h-4 text-white animate-spin" />
                              ) : (
                                <Check className="w-4 h-4 text-white" />
                              )}
                              {isActivatingTask ? 'Activating...' : 'Activate This Task Plan'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-6 border-t border-slate-200 flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => {
                          const customDump = window.prompt("Edit your raw task text dump here to re-analyze:", rawDumpInput);
                          if (customDump !== null && customDump.trim() !== "") {
                            handlePanicDumpSubmit(customDump, usedLocalExtractor ? 'local' : 'gemini');
                          }
                        }}
                        className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-5 py-3 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer border border-indigo-100"
                      >
                        <RefreshCw className="w-4 h-4 animate-spin-slow" />
                        Re-analyze Raw Voice/Text input
                      </button>

                      <button
                        onClick={() => {
                          const todayStr = formatLocalDate(new Date());
                          const newDraft: Partial<Mission> = {
                            id: `man-prov-${Date.now()}`,
                            taskName: "New Draft Task",
                            description: "",
                            category: "Other",
                            subCategory: "",
                            priority: "Medium",
                            riskScore: 50,
                            dueDate: todayStr,
                            dueTime: "18:00",
                            timeBlock: "Anytime Today",
                            recurrence: "None",
                            reminderType: "popup",
                            blockers: [],
                            actionPlan: [],
                            reminderSchedule: []
                          };
                          setProvisionalMissions(prev => [...prev, newDraft]);
                        }}
                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-5 py-3 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer border-0"
                      >
                        <Plus className="w-4 h-4" />
                        Add Manual Draft Task
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const confirmCancel = window.confirm("Are you sure you want to discard all provisional draft task plans?");
                        if (confirmCancel) {
                          setProvisionalMissions([]);
                          setProvisionalMission(null);
                          setCurrentView('dashboard');
                        }
                      }}
                      className="text-slate-400 hover:text-slate-600 text-xs font-bold transition cursor-pointer border-0 bg-transparent"
                    >
                      Discard All Drafts
                    </button>
                  </div>
                </div>
              )}

              {/* Active Task Details Page */}
              {currentView === 'mission_details' && (
                <div id="view-mission-details" className="space-y-6">
                  <TaskContextHeader task={selectedMission} onBack={() => setCurrentView('dashboard')} />
                  {selectedMission ? (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      
                      {/* Left Column: Active Task Details */}
                      <section className="lg:col-span-8 flex flex-col space-y-6">
                        <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 flex flex-col">
                          
                          <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-6 pb-6 border-b border-slate-100">
                            <div className="space-y-1">
                              <h1 className="text-xl md:text-2xl font-black text-slate-900 leading-tight">
                                {selectedMission.taskName}
                              </h1>
                              {selectedMission.syncStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={() => handleRetryTaskSync(selectedMission.id)}
                                  className="inline-flex bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-0.5 rounded text-[9px] font-bold uppercase cursor-pointer"
                                >
                                  Save failed - retry
                                </button>
                              )}
                              <p className="text-slate-500 text-xs mt-1 italic">
                                Core Intent: "{selectedMission.intent}"
                              </p>
                            </div>
                            
                            {selectedMission.status === 'active' ? (
                              <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 text-center min-w-[120px] font-mono shadow-sm">
                                <div className="text-[9px] uppercase opacity-50 tracking-widest font-bold mb-0.5">Time Remaining</div>
                                <div className="text-lg font-bold text-indigo-400">
                                  {formatCountdown(selectedMission.deadlineTime, new Date(currentTime))}
                                </div>
                              </div>
                            ) : (
                              <div className="text-right">
                                <span className={`px-4 py-2 rounded-xl text-xs font-extrabold tracking-widest uppercase border ${
                                  selectedMission.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : selectedMission.status === 'overdue'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-slate-50 text-slate-700 border-slate-200'
                                }`}>
                                  {selectedMission.status === 'completed'
                                    ? 'TASK COMPLETED'
                                    : selectedMission.status === 'overdue'
                                      ? 'TASK OVERDUE'
                                      : 'TASK CANCELLED'}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Parameters Row */}
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-8">
                            <div className="bg-indigo-50/50 border border-indigo-100 p-4 rounded-2xl">
                              <div className="text-[10px] uppercase text-indigo-500 font-bold tracking-widest mb-1">Risk Score</div>
                              <div className="text-3xl font-black text-indigo-700">
                                {selectedMission.riskScore}<span className="text-sm font-semibold">%</span>
                              </div>
                              <div className="text-[9px] text-indigo-600 font-mono uppercase mt-1">High risk probability</div>
                            </div>

                            <div className="bg-amber-50/50 border border-amber-100 p-4 rounded-2xl">
                              <div className="text-[10px] uppercase text-amber-600 font-bold tracking-widest mb-1">Task Priority</div>
                              <div className="text-3xl font-black text-amber-700 uppercase italic">
                                {selectedMission.priority === 'critical' ? 'P0' : selectedMission.priority === 'high' ? 'P1' : selectedMission.priority === 'medium' ? 'P2' : 'P3'}
                              </div>
                              <div className="text-[9px] text-amber-600 font-mono uppercase mt-1">{selectedMission.priority} priority level</div>
                            </div>

                            <div className="bg-rose-50/50 border border-rose-100 p-4 rounded-2xl">
                              <div className="text-[10px] uppercase text-rose-600 font-bold tracking-widest mb-1">Task Importance</div>
                              <div className="text-3xl font-black text-rose-700 uppercase italic">
                                {selectedMission.criticalness || 'Medium'}
                              </div>
                              <div className="text-[9px] text-rose-600 font-mono uppercase mt-1 truncate" title={selectedMission.criticalnessReason || 'Standard importance.'}>
                                {selectedMission.criticalnessReason || 'Standard importance.'}
                              </div>
                            </div>

                            <div className="bg-slate-100/50 border border-slate-200 p-4 rounded-2xl">
                              <div className="text-[10px] uppercase text-slate-500 font-bold tracking-widest mb-1">Target Deadline</div>
                              <div className="text-sm font-bold text-slate-800 mt-2 line-clamp-1">
                                {selectedMission.deadline}
                              </div>
                              <div className="text-[9px] text-slate-400 font-mono uppercase mt-1">Target Completion</div>
                            </div>
                          </div>

                          {/* Test 10-Minute Call Reminder Verification Panel */}
                          <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 flex flex-col gap-3 shadow-sm mb-6">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <h4 className="text-xs font-bold text-rose-900 flex items-center gap-1.5 uppercase tracking-wide">
                                  <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                                  </span>
                                  Test 10-Minute Call Reminder
                                </h4>
                                <p className="text-[11px] text-rose-700 leading-relaxed">
                                  Test the full call reminder: in-app call alert plus real Twilio phone call.
                                </p>
                                {callReminderStatus && (
                                  <p className="text-[11px] font-semibold text-slate-800 animate-pulse mt-1 bg-white inline-block px-2 py-0.5 rounded border border-rose-200">
                                    📢 Status: {callReminderStatus}
                                  </p>
                                )}
                              </div>
                              <button
                                onClick={() => handleTrigger10MinCallReminder(selectedMission, true)}
                                disabled={callDebugInfo.status === 'calling'}
                                className={`px-4 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-xs rounded-xl transition shadow-sm whitespace-nowrap self-start sm:self-auto ${
                                  callDebugInfo.status === 'calling' ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                                }`}
                              >
                                {callDebugInfo.status === 'calling' ? 'Calling...' : 'Test Call Reminder'}
                              </button>
                            </div>
                            {renderCallDebugPanel()}
                          </div>

                          {/* AI Recommendation Engine Card */}
                          <div id="ai-agent-recommendation" className="bg-slate-50 border border-slate-200 rounded-3xl p-6">
                            <div className="mb-4 bg-white border border-slate-100 rounded-2xl p-3">
                              <p className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">AI Recommendation For</p>
                              <p className="text-sm font-black text-slate-900 leading-snug whitespace-normal break-words">
                                {selectedMission.taskName}
                              </p>
                            </div>
                            {(() => {
                              const activeRec = recommendationsByTaskId[selectedMission.id];
                              const isRecLoading = !!recommendationLoadingByTaskId[selectedMission.id];
                              const recError = recommendationErrorByTaskId[selectedMission.id];

                              return (
                                <>
                                  <div className="flex justify-between items-center mb-4">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-2">
                                      <span className="p-1 bg-indigo-100 rounded text-indigo-700">🤖</span>
                                      AI Agent Recommendation
                                    </h3>
                                    <div className="flex items-center gap-2">
                                      {isRecLoading && (
                                        <span className="flex items-center gap-1 text-[10px] text-indigo-600 font-bold font-mono animate-pulse bg-indigo-50 px-2 py-1 rounded-full">
                                          <svg className="animate-spin h-3 w-3 text-indigo-600" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                          </svg>
                                          {activeRec?.isPlaceholder ? 'Local analysis ready. Gemini is refining...' : 'Analyzing task with Gemini...'}
                                        </span>
                                      )}
                                      {activeRec && (
                                        <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full uppercase border bg-slate-100 text-slate-600 border-slate-300">
                                          {activeRec.source === 'gemini' ? 'Gemini recommendation' : 'Local fallback recommendation'}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {!activeRec ? (
                                    <div className="flex flex-col items-center justify-center py-4 text-center">
                                      {showProactiveBadge && (
                                        <div className="mb-3 bg-rose-100 text-rose-800 text-[11px] font-extrabold px-3 py-1.5 rounded-full flex items-center gap-1.5 animate-pulse">
                                          <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping"></span>
                                          Agent has a new recommendation
                                        </div>
                                      )}
                                      <p className="text-xs text-slate-500 max-w-md mb-4 leading-relaxed">
                                        Our intelligent agentic engine observes task history, reminder schedules, and user behavior to recommend the next optimal micro-step or safely adjust noisy alarms.
                                      </p>
                                      <button
                                        id="btn-get-ai-recommendation"
                                        onClick={() => handleGetSmartRecommendation(selectedMission.id)}
                                        disabled={isRecLoading}
                                        className={`px-5 py-3 rounded-2xl font-bold text-xs uppercase tracking-wide flex items-center gap-2 transition cursor-pointer ${
                                          isRecLoading 
                                            ? 'bg-slate-100 text-slate-400 border border-slate-200' 
                                            : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md active:scale-95'
                                        }`}
                                      >
                                        {isRecLoading ? (
                                          <>
                                            <svg className="animate-spin h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24">
                                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                            </svg>
                                            Gemini reading timeline...
                                          </>
                                        ) : (
                                          "Generate AI Recommendation"
                                        )}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="space-y-4">
                                      <div className="flex flex-wrap items-center gap-2.5 pb-3 border-b border-slate-200">
                                        {/* State Badge */}
                                        <span className={`px-3 py-1 rounded-xl text-[11px] font-black tracking-wider uppercase font-mono border ${
                                          activeRec.agentState === 'urgent' 
                                            ? 'bg-rose-50 text-rose-700 border-rose-200' 
                                            : activeRec.agentState === 'snoozing' 
                                            ? 'bg-amber-50 text-amber-700 border-amber-200' 
                                            : activeRec.agentState === 'stuck' 
                                            ? 'bg-purple-50 text-purple-700 border-purple-200' 
                                            : activeRec.agentState === 'completed' 
                                            ? 'bg-blue-50 text-blue-700 border-blue-200' 
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        }`}>
                                          Status: {activeRec.agentState.replace('_', ' ')}
                                        </span>
                                        {/* Confidence Badge */}
                                        <span className="px-2.5 py-1 bg-slate-100 text-slate-600 rounded-xl text-[11px] font-bold font-mono">
                                          Confidence: {Math.round((activeRec.confidence || 0.5) * 100)}%
                                        </span>
                                      </div>

                                      {isRecLoading && activeRec.isPlaceholder && (
                                        <div className="bg-indigo-50 border border-indigo-100 text-indigo-800 rounded-2xl p-3 text-xs font-bold flex items-center gap-2">
                                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                                          Local analysis ready. Gemini is refining this recommendation now...
                                        </div>
                                      )}

                                      {activeRec.source !== 'gemini' && !isRecLoading && (
                                        <div className="bg-amber-50 border border-amber-100 text-amber-800 rounded-2xl p-3 text-xs font-semibold">
                                          Gemini was unavailable, so local agent handled this.
                                          {recError && <span className="block mt-1 font-mono text-[10px] text-amber-700">Reason: {recError}</span>}
                                        </div>
                                      )}

                                      {/* Main summary and friendly message */}
                                      <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-3">
                                        <div className="text-[10px] uppercase text-indigo-600 font-extrabold tracking-widest font-mono flex items-center gap-1">
                                          <span>💡</span> Task Analysis & Deep Coaching
                                        </div>
                                        <div className="space-y-2.5 text-slate-800 text-xs font-medium leading-relaxed">
                                          {getReadableRecommendationMessage(activeRec, selectedMission.taskName)
                                            .split('\n')
                                            .filter(Boolean)
                                            .map((line: string, index: number) => {
                                              const trimmedLine = line.trim();
                                              // Detect bullet points starting with - or *
                                              if (trimmedLine.startsWith('-') || trimmedLine.startsWith('*')) {
                                                return (
                                                  <div key={index} className="flex items-start gap-2 pl-1 text-slate-700 font-semibold bg-slate-50/50 p-2 rounded-xl border border-slate-100/50">
                                                    <span className="text-indigo-500 font-black mt-0.5">•</span>
                                                    <span>{line.replace(/^[-*]\s*/, '')}</span>
                                                  </div>
                                                );
                                              }
                                              // Detect numbered lists
                                              const numberedMatch = trimmedLine.match(/^(\d+)\.\s*(.*)/);
                                              if (numberedMatch) {
                                                return (
                                                  <div key={index} className="flex items-start gap-2 pl-1 text-slate-700 font-semibold bg-slate-50/50 p-2 rounded-xl border border-slate-100/50">
                                                    <span className="text-indigo-600 font-black font-mono">{numberedMatch[1]}.</span>
                                                    <span>{numberedMatch[2]}</span>
                                                  </div>
                                                );
                                              }
                                              // Detect headers
                                              if (trimmedLine.startsWith('#')) {
                                                return (
                                                  <h4 key={index} className="font-extrabold text-slate-900 mt-4 mb-1 text-[13px] flex items-center gap-1.5 border-b border-indigo-100 pb-1.5">
                                                    <span className="text-indigo-600 font-black">⚡</span>
                                                    {line.replace(/^#+\s*/, '')}
                                                  </h4>
                                                );
                                              }
                                              return <p key={index} className="text-slate-700 leading-relaxed font-semibold">{line}</p>;
                                            })}
                                        </div>
                                      </div>

                                      {/* Recommended Next Step */}
                                      <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-100 space-y-1">
                                        <div className="text-[10px] uppercase text-indigo-500 font-bold tracking-widest font-mono">Recommended Next Step</div>
                                        <p className="text-indigo-950 text-xs font-bold leading-relaxed">
                                          {activeRec.recommendedAction || "Begin working on your active micro-steps."}
                                        </p>
                                        {activeRec.nextBestStep && (
                                          <p className="text-indigo-800 text-[11px] font-semibold mt-1 bg-white/65 px-2.5 py-1.5 rounded-lg border border-indigo-50 flex items-center gap-1.5">
                                            <span className="text-indigo-500 font-black">→</span>
                                            <span>Concrete: {activeRec.nextBestStep}</span>
                                          </p>
                                        )}
                                      </div>

                                      {/* Reasoning / Evidence */}
                                      <div className="space-y-1.5">
                                        <div className="text-[10px] uppercase text-slate-400 font-bold tracking-widest font-mono">Evidence Analyzed</div>
                                        <ul className="space-y-1">
                                          {(activeRec.evidence || activeRec.reasoning || []).map((reason: string, idx: number) => (
                                            <li key={idx} className="text-xs text-slate-600 flex items-start gap-1.5">
                                              <span className="text-slate-400 mt-0.5">•</span>
                                              <span>{reason}</span>
                                            </li>
                                          ))}
                                          {(!(activeRec.evidence || activeRec.reasoning) || (activeRec.evidence || activeRec.reasoning).length === 0) && (
                                            <li className="text-xs text-slate-400 italic">No evidence items generated.</li>
                                          )}
                                        </ul>
                                      </div>

                                      {/* Advice block */}
                                      {activeRec.reminderPlanAdvice && activeRec.reminderPlanAdvice.action !== 'keep' && (
                                        <div className="bg-amber-50/50 border border-amber-100 rounded-2xl p-4 space-y-1">
                                          <div className="text-[10px] uppercase text-amber-600 font-extrabold tracking-widest font-mono">
                                            Reminder Plan Advice ({activeRec.reminderPlanAdvice.action})
                                          </div>
                                          <p className="text-amber-800 text-xs leading-relaxed font-semibold">
                                            {activeRec.reminderPlanAdvice.reason}
                                          </p>
                                          {activeRec.reminderPlanAdvice.suggestedChanges?.length > 0 && (
                                            <ul className="mt-2 space-y-1">
                                              {activeRec.reminderPlanAdvice.suggestedChanges.map((change: string, idx: number) => (
                                                <li key={idx} className="text-[11px] text-amber-700/85 flex items-center gap-1.5">
                                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                                                  <span>{change}</span>
                                                </li>
                                              ))}
                                            </ul>
                                          )}
                                        </div>
                                      )}

                                      {/* Generated Time */}
                                      <div className="text-[10px] text-slate-400 font-mono italic">
                                        Generated: {activeRec.createdAt ? new Date(activeRec.createdAt).toLocaleTimeString() : new Date().toLocaleTimeString()}
                                      </div>

                                      <details className="bg-white border border-slate-100 rounded-2xl p-3 text-[10px] text-slate-500">
                                        <summary className="font-bold uppercase tracking-wider cursor-pointer text-slate-500">
                                          Recommendation Debug
                                        </summary>
                                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono">
                                          <div>Source: {activeRec.source === 'gemini' ? 'Gemini' : 'Local fallback'}</div>
                                          <div>Endpoint called: {activeRec.debug?.endpointCalled ? 'yes' : 'no'}</div>
                                          <div>Gemini status: {activeRec.debug?.geminiStatus || (activeRec.source === 'gemini' ? 'success' : 'failed')}</div>
                                          <div>TaskId: {activeRec.taskId || selectedMission.id}</div>
                                          <div>Generated at: {activeRec.debug?.generatedAt || activeRec.createdAt || 'unknown'}</div>
                                          {activeRec.debug?.model && <div>Model: {activeRec.debug.model}</div>}
                                          {(activeRec.debug?.failureReason || recError) && (
                                            <div className="sm:col-span-2 text-amber-700 whitespace-normal break-words">
                                              Failure reason: {activeRec.debug?.failureReason || recError}
                                            </div>
                                          )}
                                        </div>
                                      </details>

                                      {/* Action Buttons */}
                                      {activeRec.agentState === 'completed' ? (
                                        <div className="text-xs text-blue-600 font-semibold bg-blue-50 border border-blue-100 p-2.5 rounded-xl text-center">
                                          This task is completed. No action buttons needed.
                                        </div>
                                      ) : (
                                        <div className="flex flex-wrap gap-2 pt-2">
                                          <button
                                            id="btn-regenerate-recommendation"
                                            onClick={() => handleGetSmartRecommendation(selectedMission.id)}
                                            disabled={isRecLoading}
                                            className="px-3.5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition cursor-pointer text-center flex-1 min-w-[120px] disabled:opacity-50"
                                          >
                                            {isRecLoading ? "Regenerating..." : "Generate New"}
                                          </button>
                                          {activeRec.reminderPlanAdvice && activeRec.reminderPlanAdvice.action !== 'keep' && (
                                            <button
                                              id="btn-apply-agent-suggestion"
                                              onClick={() => handleApplyAgentSuggestion(selectedMission.id, activeRec)}
                                              className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition cursor-pointer text-center flex-1 min-w-[120px]"
                                            >
                                              Apply Suggestion
                                            </button>
                                          )}
                                          <button
                                            id="btn-dismiss-recommendation"
                                            onClick={() => setRecommendationsByTaskId(prev => ({ ...prev, [selectedMission.id]: null }))}
                                            className="px-3.5 py-2.5 bg-white border border-slate-200 text-slate-500 hover:text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition cursor-pointer text-center"
                                          >
                                            Dismiss
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              );
                            })()}

                            {/* Recommendation History Drawer/details */}
                            {recommendationHistory.length > 0 && (
                              <div className="mt-4 pt-4 border-t border-slate-200">
                                <details className="cursor-pointer group">
                                  <summary className="text-[10px] text-slate-400 font-bold uppercase tracking-wider select-none hover:text-slate-600 transition flex items-center gap-1">
                                    View Recommendation Log ({recommendationHistory.length})
                                    <span className="transition-transform group-open:rotate-90">▶</span>
                                  </summary>
                                  <div className="mt-2.5 space-y-2 max-h-40 overflow-y-auto">
                                    {recommendationHistory.map((h: any, idx: number) => (
                                      <div key={idx} className="bg-white p-3 rounded-xl border border-slate-100 text-[11px] text-slate-600 flex justify-between items-start gap-2">
                                        <div className="space-y-0.5">
                                          <div className="font-bold text-slate-800 capitalize">{h.agentState.replace('_', ' ')} Advice ({h.source === 'gemini' ? 'Gemini' : 'Local Agent'})</div>
                                          <div className="text-slate-500 italic">"{h.summary || h.userFriendlyMessage}"</div>
                                          <div className="text-[9px] text-slate-400">{new Date(h.createdAt).toLocaleTimeString()}</div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              </div>
                            )}
                          </div>

                          {/* Steps Checklist */}
                          <div className="space-y-4">
                            <div className="flex items-center justify-between">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">Action Steps Checklist</h3>
                              <span className="text-[10px] font-mono font-bold text-slate-500 uppercase">
                                {selectedMission.completedSteps?.filter(Boolean).length || 0} of {selectedMission.rescuePlan.length} Steps Completed
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              {selectedMission.rescuePlan.map((step, idx) => {
                                const isStepDone = !!selectedMission.completedSteps?.[idx];
                                return (
                                  <div 
                                    key={idx} 
                                    onClick={() => handleToggleStepCompletion(selectedMission.id, idx)}
                                    className={`flex items-start space-x-3 border p-3.5 rounded-2xl transition-all cursor-pointer select-none ${
                                      isStepDone 
                                        ? 'bg-indigo-50/40 border-indigo-200/60 line-through text-slate-400' 
                                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50/50'
                                    }`}
                                  >
                                    <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                                      isStepDone 
                                        ? 'bg-indigo-600 border-indigo-600 text-white' 
                                        : 'bg-white border-slate-300 text-transparent'
                                    }`}>
                                      <Check className="w-3.5 h-3.5 stroke-[3px]" />
                                    </div>
                                    <span className="text-xs font-semibold leading-relaxed">{step}</span>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Final checklist page / Resolved banner */}
                            {selectedMission.completedSteps?.filter(Boolean).length === selectedMission.rescuePlan.length && selectedMission.status === 'active' && (
                              <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 border-2 border-indigo-500 p-6 rounded-[2rem] text-center space-y-4 shadow-xl animate-pulse mt-4">
                                <div className="mx-auto w-12 h-12 bg-indigo-600 rounded-full flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-900/50">
                                  <FileCheck className="w-6 h-6 text-white" />
                                </div>
                                <div className="space-y-1.5">
                                  <h4 className="text-sm font-black uppercase tracking-wider text-white">All Action Steps Completed!</h4>
                                  <p className="text-[11px] text-slate-400 leading-relaxed max-w-sm mx-auto">
                                    You have completed every action step in your task plan. Mark it done to move it into Task History.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleMarkTaskDone(selectedMission.id)}
                                  className="w-full py-3 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white rounded-xl font-bold text-xs tracking-wider uppercase transition-all shadow-lg active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer border-0"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  Mark as Done
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Quick Controls Actions */}
                          {selectedMission.status === 'active' && (
                            <div className="mt-8 pt-6 border-t border-slate-100 flex flex-wrap gap-3">
                              {selectedMission.completedSteps?.filter(Boolean).length !== selectedMission.rescuePlan.length && (
                                <button
                                  onClick={() => handleMarkTaskDone(selectedMission.id)}
                                  className="flex-1 min-w-[120px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-4 rounded-xl transition flex items-center justify-center gap-1.5 shadow-md text-xs uppercase tracking-wider border-0 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                                  Mark as Done
                                </button>
                              )}

                              <button
                                onClick={() => handleMissionAction(selectedMission.id, 'snooze')}
                                className="bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 px-4 rounded-xl transition text-xs font-semibold border-0 cursor-pointer"
                              >
                                Snooze (Add Time)
                              </button>
                            </div>
                          )}
                        </div>

                        {/* List of previously generated recommendations */}
                        {selectedMission.stuckGuides && selectedMission.stuckGuides.length > 0 && (
                          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-sm">
                            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">Generated AI Action Recommendations</h3>
                            
                            <div className="space-y-4">
                              {selectedMission.stuckGuides.map((g, idx) => (
                                <div key={g.id} className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/50">
                                    <span className="text-[10px] font-mono text-slate-500 uppercase">RECOMMENDATION #{selectedMission.stuckGuides.length - idx}</span>
                                    <span className="text-[10px] text-slate-400">{new Date(g.generatedAt).toLocaleTimeString()}</span>
                                  </div>
                                  <div className="text-xs text-slate-700 space-y-2 leading-relaxed font-sans">
                                    {g.guideText.split('\n\n').map((para, i) => {
                                      if (para.startsWith('###')) {
                                        return (
                                          <p key={i} className="text-xs font-bold text-indigo-600 uppercase tracking-wide mt-3">
                                            {para.replace('###', '').trim()}
                                          </p>
                                        );
                                      }
                                      return (
                                        <p key={i} className="text-slate-600">
                                          {para.replace(/\*\*/g, '')}
                                        </p>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </section>

                      {/* Right Column: Intel & Blockers */}
                      <section className="lg:col-span-4 flex flex-col space-y-6">
                        {/* Identified Blockers */}
                        <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-200">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">Isolated Obstacles</h3>
                          {selectedMission.blockers.length === 0 ? (
                            <p className="text-xs text-slate-400 italic">No persistent blocks detected in dump context.</p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {selectedMission.blockers.map((b, idx) => (
                                <span 
                                  key={idx} 
                                  className="bg-slate-100 text-slate-700 border border-slate-200 px-3 py-1 rounded-full text-xs font-semibold"
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Accountability Contact */}
                        <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-200 space-y-4">
                          {(() => {
                            const accountability = normalizeAccountability(selectedMission.accountability, selectedMission.createdAt);
                            const accountabilityError = getAccountabilityValidationError(accountability);
                            return (
                              <>
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Accountability Contact</h3>
                                    <p className="text-[11px] font-bold text-slate-800 mt-1 leading-snug whitespace-normal break-words">
                                      {selectedMission.taskName}
                                    </p>
                                    <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                                      Calls this contact only after ignored reminders and a close deadline.
                                    </p>
                                  </div>
                                  <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded border ${
                                    accountability.status === 'called' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                    accountability.status === 'failed' ? 'bg-rose-50 text-rose-700 border-rose-100' :
                                    accountability.enabled ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                    'bg-slate-50 text-slate-500 border-slate-200'
                                  }`}>
                                    {accountability.status.replace('_', ' ')}
                                  </span>
                                </div>

                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={accountability.enabled}
                                    onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, {
                                      enabled: e.target.checked,
                                      status: e.target.checked ? 'configured' : 'not_configured'
                                    })}
                                    className="accent-indigo-600"
                                  />
                                  Enable accountability escalation
                                </label>

                                <div className={`space-y-3 ${accountability.enabled ? '' : 'opacity-50'}`}>
                                  <input
                                    type="text"
                                    disabled={!accountability.enabled}
                                    value={accountability.contactName}
                                    onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { contactName: e.target.value })}
                                    placeholder="Contact name"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs disabled:cursor-not-allowed"
                                  />
                                  <input
                                    type="tel"
                                    disabled={!accountability.enabled}
                                    value={accountability.contactPhone}
                                    onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { contactPhone: e.target.value })}
                                    placeholder="+916363548150"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs disabled:cursor-not-allowed"
                                  />

                                  <div className="grid grid-cols-1 gap-3">
                                    <select
                                      disabled={!accountability.enabled}
                                      value={accountability.ignoredReminderThreshold}
                                      onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { ignoredReminderThreshold: Number(e.target.value) as 3 | 4 })}
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs disabled:cursor-not-allowed"
                                    >
                                      <option value={3}>After 3 ignored reminders</option>
                                      <option value={4}>After 4 ignored reminders</option>
                                    </select>
                                    <select
                                      disabled={!accountability.enabled}
                                      value={accountability.finalCallMinutesBeforeDeadline}
                                      onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { finalCallMinutesBeforeDeadline: Number(e.target.value) as 30 | 15 | 10 })}
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs disabled:cursor-not-allowed"
                                    >
                                      <option value={30}>30 minutes before deadline</option>
                                      <option value={15}>15 minutes before deadline</option>
                                      <option value={10}>10 minutes before deadline</option>
                                    </select>
                                  </div>

                                  <label className="flex items-start gap-2 text-[11px] font-semibold text-slate-600">
                                    <input
                                      type="checkbox"
                                      disabled={!accountability.enabled}
                                      checked={accountability.consentConfirmed}
                                      onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { consentConfirmed: e.target.checked })}
                                      className="mt-0.5 accent-indigo-600"
                                    />
                                    <span>I understand and have permission to use this contact.</span>
                                  </label>
                                  <label className="flex items-start gap-2 text-[11px] font-semibold text-slate-600">
                                    <input
                                      type="checkbox"
                                      disabled={!accountability.enabled}
                                      checked={!!accountability.shareTaskName}
                                      onChange={(e) => updateMissionAccountabilityDraft(selectedMission.id, { shareTaskName: e.target.checked })}
                                      className="mt-0.5 accent-indigo-600"
                                    />
                                    <span>Share task name with contact.</span>
                                  </label>
                                </div>

                                {accountability.enabled && (
                                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 space-y-1 text-[11px] text-slate-600">
                                    <p><span className="font-bold">Phone:</span> {maskPhoneNumber(accountability.contactPhone)}</p>
                                    <p><span className="font-bold">Rule:</span> after {accountability.ignoredReminderThreshold} ignored reminders</p>
                                    <p><span className="font-bold">Final call:</span> {accountability.finalCallMinutesBeforeDeadline} minutes before deadline</p>
                                    {accountability.escalatedAt && (
                                      <p><span className="font-bold">Escalated:</span> {new Date(accountability.escalatedAt).toLocaleString()}</p>
                                    )}
                                  </div>
                                )}

                                {accountability.enabled && accountabilityError && (
                                  <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
                                    {accountabilityError}
                                  </p>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleSaveAccountabilitySettings(selectedMission.id)}
                                  className="w-full bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                                >
                                  Save Accountability Settings
                                </button>
                              </>
                            );
                          })()}
                        </div>

                        {/* Fast Timeline overview widget */}
                        <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-200 space-y-4">
                          <div className="flex justify-between items-center">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Alarm Frequencies</h3>
                            <button 
                              onClick={() => navigateToMission(selectedMission.id, 'timeline')}
                              className="text-xs text-rose-600 font-bold hover:underline"
                            >
                              Open Timeline
                            </button>
                          </div>

                          <div className="space-y-4">
                            {selectedMission.reminderSchedule.slice(0, 3).map((r, idx) => (
                              <div key={idx} className="flex items-start gap-2.5 text-xs">
                                <div className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                                  r.status === 'triggered' ? 'bg-rose-500' :
                                  r.status === 'snoozed' ? 'bg-slate-300' : 'bg-slate-300 animate-pulse'
                                }`}></div>
                                <div>
                                  <p className="font-bold text-slate-800">{r.type.toUpperCase().replace('_', ' ')}</p>
                                  <p className="text-[10px] text-slate-500 leading-normal mt-0.5">
                                    "{r.message}"
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Interactive Action Tip */}
                        <div className="bg-gradient-to-r from-slate-900 to-slate-800 rounded-3xl p-5 shadow-md text-white space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping"></span>
                            <span className="text-[10px] font-mono tracking-widest uppercase text-slate-400">RECOMMENDED ACTION STRATEGY</span>
                          </div>
                          <p className="text-xs italic leading-relaxed text-slate-300">
                            "The hardest part is always getting started. Select the absolute smallest first action step on your left, turn off notifications, and commit to exactly 2 minutes."
                          </p>
                        </div>
                      </section>

                    </div>
                  ) : (
                    <div className="p-12 text-center bg-white border border-slate-200 rounded-3xl space-y-3">
                      <p className="font-bold text-slate-800 text-base">No Task Loaded</p>
                      <button 
                        onClick={() => setCurrentView('dashboard')}
                        className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs border-0 cursor-pointer"
                      >
                        Return to Dashboard
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Reminder Timeline view */}
              {currentView === 'timeline' && (
                <div id="view-timeline" className="max-w-3xl mx-auto space-y-6">
                  <TaskContextHeader task={selectedMission} onBack={() => setCurrentView('dashboard')} />
                  {selectedMission ? (
                    <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-4">
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">Automated Reminder Timeline</h2>
                          <p className="text-slate-400 text-xs mt-0.5">Chronological stream of scheduled notification and reminder events for: <span className="font-semibold text-slate-700">"{selectedMission.taskName}"</span></p>
                        </div>
                        
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => setIsEditingReminderPlan(true)}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition border-0 cursor-pointer shadow flex items-center gap-1.5"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            Manage Reminder Plan
                          </button>
                          <div className="text-right">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Mode</span>
                            <span className="text-[10px] font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                              {settings.fastMode ? "DEMO FAST (SECONDS)" : "REAL TIME"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Chronological Stats & Summary Panel */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                        {/* Popup status */}
                        <div className="p-3 bg-white rounded-xl border border-slate-200/50 flex items-center gap-3">
                          <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
                            <Bell className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-700">Popup Reminders</h4>
                            <p className="text-[11px] text-slate-500 font-medium">
                              Done: {popupReminderStats.done} / {popupReminderStats.total} total
                            </p>
                          </div>
                        </div>

                        {/* Email status */}
                        <div className="p-3 bg-white rounded-xl border border-slate-200/50 flex items-center gap-3">
                          <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
                            <Mail className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-700">Email Reminders</h4>
                            <p className="text-[11px] text-slate-500 font-medium">
                              Done: {emailReminderStats.done} / {emailReminderStats.total} total
                            </p>
                          </div>
                        </div>

                        {/* Call status */}
                        <div className="p-3 bg-white rounded-xl border border-slate-200/50 flex items-center gap-3">
                          <div className="p-2 bg-rose-50 text-rose-600 rounded-lg shrink-0">
                            <Phone className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-700">Phone Call Reminders</h4>
                            <p className="text-[11px] text-slate-500 font-medium">
                              Done: {callReminderStats.done} / {callReminderStats.total} total
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Accountability Configuration Summary */}
                      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                        {(() => {
                          const accountability = normalizeAccountability(selectedMission.accountability, selectedMission.createdAt);
                          return (
                            <>
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                    <ShieldAlert className="w-3.5 h-3.5 text-indigo-500" />
                                    Accountability Contact
                                  </h3>
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    Final safety call only after ignored reminders and a close deadline.
                                  </p>
                                </div>
                                <span className={`px-2.5 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider border ${
                                  accountability.status === 'called' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                  accountability.status === 'failed' ? 'bg-rose-50 text-rose-700 border-rose-100' :
                                  accountability.enabled ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                  'bg-slate-50 text-slate-500 border-slate-200'
                                }`}>
                                  {accountability.status.replace('_', ' ')}
                                </span>
                              </div>

                              {accountability.enabled ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-slate-600">
                                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                                    <span className="font-bold text-slate-700 block">Contact</span>
                                    {accountability.contactName} ({maskPhoneNumber(accountability.contactPhone)})
                                  </div>
                                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                                    <span className="font-bold text-slate-700 block">Rule</span>
                                    After {accountability.ignoredReminderThreshold} ignored reminders, {accountability.finalCallMinutesBeforeDeadline} minutes before deadline
                                  </div>
                                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                                    <span className="font-bold text-slate-700 block">Consent</span>
                                    {accountability.consentConfirmed ? 'Confirmed' : 'Not confirmed'}
                                  </div>
                                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                                    <span className="font-bold text-slate-700 block">Last Escalation</span>
                                    {accountability.escalatedAt ? new Date(accountability.escalatedAt).toLocaleString() : 'No call yet'}
                                  </div>
                                </div>
                              ) : (
                                <div className="p-4 text-center bg-slate-50 border border-slate-100 rounded-xl text-xs text-slate-400 italic">
                                  Accountability escalation is not configured for this task.
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>

                      {/* Test 10-Minute Call Reminder Verification Panel */}
                      <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 flex flex-col gap-3 shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <h4 className="text-xs font-bold text-rose-900 flex items-center gap-1.5 uppercase tracking-wide">
                              <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                              </span>
                              Test 10-Minute Call Reminder
                            </h4>
                            <p className="text-[11px] text-rose-700 leading-relaxed">
                              Test the full call reminder: in-app call alert plus real Twilio phone call.
                            </p>
                            {callReminderStatus && (
                              <p className="text-[11px] font-semibold text-slate-800 animate-pulse mt-1 bg-white inline-block px-2 py-0.5 rounded border border-rose-200">
                                📢 Status: {callReminderStatus}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={() => handleTrigger10MinCallReminder(selectedMission, true)}
                            disabled={callDebugInfo.status === 'calling'}
                            className={`px-4 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-xs rounded-xl transition shadow-sm whitespace-nowrap self-start sm:self-auto ${
                              callDebugInfo.status === 'calling' ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                            }`}
                          >
                            {callDebugInfo.status === 'calling' ? 'Calling...' : 'Test Call Reminder'}
                          </button>
                        </div>
                        {renderCallDebugPanel()}
                      </div>

                      {/* Multi-Section Reminder Engine Feed */}
                      <div className="space-y-8">
                        {/* 1. Planned Reminders Section */}
                        <div className="space-y-3">
                          <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-indigo-500" />
                              Planned Reminders ({selectedMission.reminderSchedule.filter(r => r.status === 'pending').length})
                            </h3>
                            <button
                              onClick={() => setIsEditingReminderPlan(true)}
                              className="text-[10px] font-bold text-indigo-600 hover:text-indigo-500 cursor-pointer bg-transparent border-0 hover:underline flex items-center gap-1"
                            >
                              <PlusCircle className="w-3.5 h-3.5" /> Add / Delete Reminders
                            </button>
                          </div>

                          {selectedMission.reminderSchedule.filter(r => r.status === 'pending').length === 0 ? (
                            <div className="p-5 text-center bg-slate-50 border border-slate-100 rounded-2xl italic text-xs text-slate-400">
                              No upcoming reminders scheduled. All complete or cancelled.
                            </div>
                          ) : (
                            <div className="space-y-3 pl-3 border-l-2 border-indigo-100">
                              {selectedMission.reminderSchedule
                                .filter(r => r.status === 'pending')
                                .map(rem => {
                                  const triggerTimeMs = getReminderScheduledTimeMs(selectedMission, rem, settings.fastMode);
                                  const scheduledTimeStr = new Date(triggerTimeMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: settings.fastMode ? '2-digit' : undefined });

                                  return (
                                    <div key={rem.id} className="relative flex items-start gap-3 bg-slate-50/50 p-3 rounded-xl border border-slate-100 hover:border-slate-200 transition">
                                      <div className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                                        resolveReminderChannel(rem) === 'call' ? 'bg-rose-50 text-rose-500 border border-rose-100' :
                                        resolveReminderChannel(rem) === 'email' ? 'bg-blue-50 text-blue-500 border border-blue-100' : 'bg-indigo-50 text-indigo-500 border border-indigo-100'
                                      }`}>
                                        {resolveReminderChannel(rem) === 'call' ? <Phone className="w-3.5 h-3.5" /> :
                                         resolveReminderChannel(rem) === 'email' ? <Mail className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                                      </div>
                                      <div className="flex-1 min-w-0 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-bold text-slate-800 capitalize">{resolveReminderChannel(rem) === 'in_app' ? 'In-App' : resolveReminderChannel(rem)} Nudge</span>
                                            <span className="text-[9px] font-mono text-slate-400">T+{rem.triggerTimeOffsetMinutes} {settings.fastMode ? "s" : "m"}</span>
                                          </div>
                                          <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
                                            <Clock className="w-3 h-3 text-slate-400" />
                                            {scheduledTimeStr}
                                          </span>
                                        </div>
                                        <p className="text-xs text-slate-600 font-medium">"{rem.message}"</p>
                                        {rem.reminderReason && (
                                          <p className="text-[10px] text-slate-400 italic">Reason: {rem.reminderReason}</p>
                                        )}
                                      </div>
                                      <button
                                        onClick={() => setIsEditingReminderPlan(true)}
                                        className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer border-0 bg-transparent transition"
                                        title="Edit Reminder Schedule"
                                      >
                                        <Sliders className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>

                        {/* 2. Completed/Triggered Reminders Section */}
                        <div className="space-y-3">
                          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            Completed / Triggered Alerts ({selectedMission.reminderSchedule.filter(r => ['triggered', 'completed', 'ignored', 'snoozed', 'acknowledged', 'popup_ignored'].includes(r.status)).length})
                          </h3>

                          {selectedMission.reminderSchedule.filter(r => ['triggered', 'completed', 'ignored', 'snoozed', 'acknowledged', 'popup_ignored'].includes(r.status)).length === 0 ? (
                            <div className="p-5 text-center bg-slate-50 border border-slate-100 rounded-2xl italic text-xs text-slate-400">
                              No alerts have been triggered yet for this task.
                            </div>
                          ) : (
                            <div className="space-y-3 pl-3 border-l-2 border-emerald-100">
                              {selectedMission.reminderSchedule
                                .filter(r => ['triggered', 'completed', 'ignored', 'snoozed', 'acknowledged', 'popup_ignored'].includes(r.status))
                                .map(rem => {
                                  const displayStatus = 
                                    rem.status === 'popup_ignored' ? 'Popup Ignored' :
                                    rem.status === 'acknowledged' ? 'Acknowledged' :
                                    rem.status === 'snoozed' ? 'Snoozed' :
                                    rem.status === 'ignored' ? 'Dismissed' : rem.status;

                                  const badgeColor = 
                                    rem.status === 'triggered' ? 'bg-indigo-100 text-indigo-800 animate-pulse border border-indigo-200' :
                                    rem.status === 'popup_ignored' || rem.status === 'ignored' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                                    rem.status === 'snoozed' ? 'bg-yellow-100 text-yellow-800 border border-yellow-200' :
                                    rem.status === 'acknowledged' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                                    'bg-slate-100 text-slate-800 border border-slate-200';

                                  const activeTime = rem.acknowledgedAt || rem.snoozedAt || rem.ignoredAt || rem.triggeredAt;

                                  return (
                                    <div key={rem.id} className="relative flex items-start gap-3 bg-emerald-50/10 p-3 rounded-xl border border-emerald-500/10">
                                      <div className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                                        rem.status === 'popup_ignored' || rem.status === 'ignored' ? 'bg-amber-50 text-amber-500 border border-amber-100' :
                                        rem.status === 'triggered' ? 'bg-indigo-50 text-indigo-500 border border-indigo-100 animate-pulse' :
                                        'bg-emerald-50 text-emerald-500 border border-emerald-100'
                                      }`}>
                                        {resolveReminderChannel(rem) === 'call' ? <Phone className="w-3.5 h-3.5" /> :
                                         resolveReminderChannel(rem) === 'email' ? <Mail className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                                      </div>
                                      <div className="flex-1 min-w-0 space-y-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-bold text-slate-800 capitalize">{resolveReminderChannel(rem) === 'in_app' ? 'In-App' : resolveReminderChannel(rem)} Alert</span>
                                            <span className="text-[9px] font-mono text-slate-400">T+{rem.triggerTimeOffsetMinutes} {settings.fastMode ? "s" : "m"}</span>
                                          </div>
                                          <span className={`text-[8.5px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${badgeColor}`}>
                                            {displayStatus}
                                          </span>
                                        </div>
                                        <p className="text-xs text-slate-600 leading-normal">"{rem.message}"</p>
                                        {activeTime && (
                                          <p className="text-[9px] font-mono text-slate-400">Time: {new Date(activeTime).toLocaleTimeString()}</p>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>

                        {/* 3. Cancelled/Skipped/Failed Reminders Section */}
                        <div className="space-y-3">
                          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-2">
                            <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
                            Cancelled / Skipped / Failed Reminders ({selectedMission.reminderSchedule.filter(r => ['cancelled', 'skipped', 'failed'].includes(r.status)).length})
                          </h3>

                          {selectedMission.reminderSchedule.filter(r => ['cancelled', 'skipped', 'failed'].includes(r.status)).length === 0 ? (
                            <div className="p-5 text-center bg-slate-50 border border-slate-100 rounded-2xl italic text-xs text-slate-400">
                              No cancelled, skipped, or failed reminders.
                            </div>
                          ) : (
                            <div className="space-y-2 pl-3 border-l-2 border-slate-200">
                              {selectedMission.reminderSchedule
                                .filter(r => ['cancelled', 'skipped', 'failed'].includes(r.status))
                                .map(rem => {
                                  const displayStatus = rem.status === 'failed' ? 'Failed' : rem.status === 'skipped' ? 'Skipped' : 'Cancelled';
                                  const badgeColor = rem.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-500';

                                  return (
                                    <div key={rem.id} className="relative flex items-center justify-between gap-3 bg-slate-100/40 px-3 py-2 rounded-lg border border-slate-200/50 opacity-60">
                                      <div className="flex items-center gap-2">
                                        <div className="text-slate-400 shrink-0">
                                          {resolveReminderChannel(rem) === 'call' ? <Phone className="w-3 h-3" /> :
                                           resolveReminderChannel(rem) === 'email' ? <Mail className="w-3 h-3" /> : <Bell className="w-3 h-3" />}
                                        </div>
                                        <span className="text-xs font-semibold text-slate-500 capitalize">{resolveReminderChannel(rem) === 'in_app' ? 'In-App' : resolveReminderChannel(rem)} ({rem.triggerTimeOffsetMinutes} {settings.fastMode ? 's' : 'm'} offset)</span>
                                      </div>
                                      <span className={`text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded ${badgeColor}`}>
                                        {displayStatus}
                                      </span>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between items-center">
                        <button
                          onClick={() => navigateToMission(selectedMission.id, 'mission_details')}
                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                        >
                          Back to Task Details
                        </button>

                        <button
                          onClick={() => {
                            // Synthesize mock reminder test trigger immediately
                            const testRem: ReminderItem = {
                              id: `test-rem-${Date.now()}`,
                              type: 'popup_sent',
                              channel: 'in_app',
                              triggerTimeOffsetMinutes: 0,
                              scheduledAt: new Date().toISOString(),
                              message: "🔔 SIMULATION ALERT: This is a fast-mode task reminder notification. Proceed with your action steps.",
                              status: 'triggered',
                              triggeredAt: new Date().toISOString()
                            };
                            
                            // Appends to mission schedule and triggers popup modal
                            const updated = missions.map(m => {
                              if (m.id === selectedMission.id) {
                                return {
                                  ...m,
                                  reminderSchedule: [testRem, ...m.reminderSchedule]
                                };
                              }
                              return m;
                            });
                            updateMissions(updated);
                            setActiveNotification({
                              mission: selectedMission,
                              reminder: testRem
                            });
                          }}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition border-0 cursor-pointer"
                        >
                          Simulate Fast Reminder
                        </button>
                      </div>

                      {/* Live Activity Log Stream Section */}
                      <div className="pt-6 border-t border-slate-100 space-y-4">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping"></span>
                            System Event Log Feed
                          </h3>
                          <p className="text-slate-400 text-[11px] mt-0.5">Real-time log of reminder events, user responses, and system triggers.</p>
                        </div>

                        {getMissionEvents().length === 0 ? (
                          <div className="p-6 text-center bg-slate-50 border border-slate-100 rounded-2xl italic text-[11px] text-slate-400">
                            No events logged yet. Let a reminder trigger or action the checklist to view history here.
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                            {getMissionEvents().map((evt: any) => {
                              const displayType = evt.title || evt.type.replace(/_/g, ' ');
                              const badgeStyle = 
                                evt.type === 'task_completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                evt.type === 'task_overdue' ? 'bg-rose-50 text-rose-700 border-rose-100' :
                                evt.type.startsWith('accountability_') ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                evt.type === 'reminder_acknowledged' ? 'bg-teal-50 text-teal-700 border-teal-100' :
                                evt.type === 'reminder_snoozed' ? 'bg-yellow-50 text-yellow-700 border-yellow-100' :
                                evt.type === 'user_stuck' ? 'bg-rose-50 text-rose-700 border-rose-100' :
                                evt.type === 'reminder_plan_edited' ? 'bg-purple-50 text-purple-700 border-purple-100' :
                                evt.type === 'popup_ignored' ? 'bg-red-50 text-red-700 border-red-100' :
                                evt.type === 'email_sent' || evt.type === 'email_simulated' ? 'bg-blue-50 text-blue-700 border-blue-100' :
                                evt.type.startsWith('synthetic_call_') ? 'bg-violet-50 text-violet-700 border-violet-100' :
                                evt.type.startsWith('real_call_') || evt.type === 'call_triggered' || evt.type === 'call_completed' ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                'bg-slate-50 text-slate-700 border-slate-200';

                              return (
                                <div key={evt.eventId} className="flex items-start justify-between gap-4 p-3 bg-slate-50 border border-slate-100 rounded-xl text-[11px]">
                                  <div className="flex items-start gap-2.5">
                                    <span className={`px-2 py-0.5 rounded border text-[8px] font-mono font-bold uppercase tracking-wide shrink-0 mt-0.5 ${badgeStyle}`}>
                                      {displayType}
                                    </span>
                                    <p className="text-slate-600 font-medium leading-relaxed">{evt.description}</p>
                                  </div>
                                  <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                    {new Date(evt.createdAt).toLocaleTimeString()}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-12 text-center bg-white border border-slate-200 rounded-3xl">
                      <p className="font-bold text-slate-800 text-base">Select a task to view notification timeline.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Insights View */}
              {currentView === 'insights' && (
                <div id="view-insights" className="space-y-6 max-w-4xl mx-auto pb-12">
                  
                  {/* 1. Professional Agent Status Header */}
                  <div className="bg-slate-900 text-white rounded-3xl p-6 border border-slate-800 shadow-md flex flex-col md:flex-row items-stretch md:items-center justify-between gap-6 relative overflow-hidden">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_120%,rgba(99,102,241,0.15),transparent_60%)]"></div>
                    
                    <div className="space-y-2 relative z-10 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        <span className="text-[10px] font-mono tracking-widest uppercase text-emerald-400 font-bold">
                          Live insights, computed locally
                        </span>
                      </div>
                      
                      <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-1.5">
                        Your Insights
                      </h2>
                      
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-2 gap-x-4 pt-2 text-[11px] text-slate-400 font-mono">
                        <div>
                          <span className="text-slate-500">Analyzed Range:</span> <span className="text-slate-200">{advancedInsights.analyzedTimeRange}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Tasks Audited:</span> <span className="text-slate-200">{advancedInsights.totalTasks}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Last Computed:</span> <span className="text-slate-200">{new Date(lastAnalyzedTime).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Data Source:</span> <span className="text-indigo-300 font-semibold">{fbUser ? "Cloud Synced (Firestore)" : "Local Client Database"}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Gemini Engine:</span> <span className="text-rose-300 font-semibold">{polishedSummary ? "Cached Summary" : "Optional / Local Fallback"}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-start md:justify-end gap-2 shrink-0 z-10">
                      <button
                        onClick={handleReAnalyze}
                        disabled={isAnalyzing}
                        className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 hover:border-slate-600 transition flex items-center gap-2 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin text-indigo-400' : ''}`} />
                        {isAnalyzing ? "Re-computing..." : "Re-Analyze"}
                      </button>
                    </div>
                  </div>

                  {/* 2. Intelligence Summary Section */}
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-indigo-600">
                          <Sparkles className="w-4 h-4" />
                          <span className="text-xs font-mono font-bold tracking-wider uppercase">Weekly Summary</span>
                        </div>
                        <h3 className="font-bold text-slate-900 text-sm">This week at a glance</h3>
                      </div>

                      <button
                        onClick={handlePolishWithAI}
                        disabled={isPolishing}
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:bg-slate-50 disabled:text-slate-400 text-indigo-700 text-[11px] font-bold rounded-lg border border-indigo-100 transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        title="Drafts a highly polished narrative using Gemini based strictly on local computed metrics"
                      >
                        <Sparkles className={`w-3 h-3 ${isPolishing ? 'animate-pulse text-indigo-500' : ''}`} />
                        {isPolishing ? "AI Polishing..." : polishedSummary ? "Refresh AI Narrative" : "Polish with Gemini"}
                      </button>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 text-slate-700 text-xs md:text-sm leading-relaxed relative">
                      {isPolishing ? (
                        <div className="flex items-center gap-3 py-2 text-slate-500 font-mono text-xs">
                          <span className="relative flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-indigo-600"></span>
                          </span>
                          Streaming intelligence summary and cleaning local metrics...
                        </div>
                      ) : (
                        <p className="font-normal">
                          {polishedSummary ? polishedSummary : localSummaryFallback}
                        </p>
                      )}
                      
                      {!polishedSummary && !isPolishing && (
                        <div className="mt-2 flex items-center gap-1 text-[10px] text-slate-400">
                          <Info className="w-3 h-3 shrink-0" />
                          <span>Showing local fallback summary. Tap "Polish with Gemini" to formulate a refined strategic analysis.</span>
                        </div>
                      )}
                    </div>

                    {polishError && (
                      <div className="bg-rose-50 border border-rose-100 text-rose-800 text-[11px] rounded-xl p-3 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-500 mt-0.5" />
                        <div>
                          <span className="font-bold">Summary Warning:</span> {polishError}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. Recommended Action Plan */}
                  <div className="bg-indigo-600 text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_90%_0%,rgba(165,180,252,0.3),transparent_60%)]"></div>
                    
                    <div className="space-y-4 relative z-10">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 bg-indigo-500/80 rounded-full border border-indigo-400 text-[10px] font-bold uppercase tracking-widest text-indigo-100">
                          What To Do Next
                        </span>
                        <span className="text-[10px] font-mono text-indigo-200">
                          Recommended next step
                        </span>
                      </div>

                      <div className="space-y-1">
                        <span className="text-xs font-mono text-indigo-200 uppercase tracking-wide block">Core Focus Friction</span>
                        <h4 className="text-lg font-black tracking-tight">
                          {advancedInsights.recommendation.problem}
                        </h4>
                      </div>

                      <p className="text-xs text-indigo-100 leading-relaxed font-light">
                        <strong>Evidence Basis:</strong> {advancedInsights.recommendation.evidence}
                      </p>

                      <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-2xl p-4 mt-2">
                        <span className="text-[10px] font-mono text-indigo-300 font-bold uppercase block mb-1">
                          Key Action Recommendation
                        </span>
                        <p className="text-sm font-semibold text-white leading-relaxed">
                          {advancedInsights.recommendation.action}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 4. Week-over-Week Performance Strip */}
                  <div className="space-y-3">
                    <h3 className="text-xs uppercase font-bold tracking-widest text-slate-400 font-mono pl-1">
                      Week-Over-Week Performance Metrics
                    </h3>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      
                      {/* Completion Rate card */}
                      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block">
                            Completion Rate
                          </span>
                          <p className="text-2xl font-extrabold text-slate-900 mt-1">
                            {Math.round(advancedInsights.completionRateThisWeek * 100)}%
                          </p>
                        </div>
                        
                        <div className="mt-3 pt-2 border-t border-slate-50">
                          {advancedInsights.completionRateLastWeek > 0 ? (
                            (() => {
                              const delta = advancedInsights.completionRateThisWeek - advancedInsights.completionRateLastWeek;
                              const pctChange = ((advancedInsights.completionRateThisWeek - advancedInsights.completionRateLastWeek) / advancedInsights.completionRateLastWeek) * 100;
                              const isUp = delta > 0;
                              return (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1">
                                    {isUp ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                        <TrendingUp className="w-3 h-3" />
                                        +{Math.round(pctChange)}%
                                      </span>
                                    ) : delta < 0 ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">
                                        <TrendingDown className="w-3 h-3" />
                                        {Math.round(pctChange)}%
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-500">Unchanged</span>
                                    )}
                                    <span className="text-[10px] text-slate-400">vs last week</span>
                                  </div>
                                  <p className="text-[10px] text-slate-500">
                                    {isUp ? "Procrastination is decreasing." : delta < 0 ? "Completion rate weakened." : "Consistency maintained."}
                                  </p>
                                </div>
                              );
                            })()
                          ) : (
                            <div className="space-y-1">
                              <span className="text-[10px] font-bold text-indigo-600 uppercase">New activity this week</span>
                              <p className="text-[10px] text-slate-400">Not enough baseline history.</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Ignored Reminders card */}
                      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block">
                            Ignored Reminders
                          </span>
                          <p className="text-2xl font-extrabold text-amber-600 mt-1 font-mono">
                            {advancedInsights.ignoredRemindersThisWeek}
                          </p>
                        </div>
                        
                        <div className="mt-3 pt-2 border-t border-slate-50">
                          {advancedInsights.ignoredRemindersLastWeek > 0 || advancedInsights.ignoredRemindersThisWeek > 0 ? (
                            (() => {
                              const delta = advancedInsights.ignoredRemindersThisWeek - advancedInsights.ignoredRemindersLastWeek;
                              const isUp = delta > 0;
                              return (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1">
                                    {isUp ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">
                                        <TrendingUp className="w-3 h-3" />
                                        +{delta} more
                                      </span>
                                    ) : delta < 0 ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                        <TrendingDown className="w-3 h-3" />
                                        {delta} fewer
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-500 font-bold">Stable</span>
                                    )}
                                    <span className="text-[10px] text-slate-400">vs last week</span>
                                  </div>
                                  <p className="text-[10px] text-slate-500">
                                    {isUp ? "Response friction increased." : delta < 0 ? "You are responding quicker." : "Friction levels matching."}
                                  </p>
                                </div>
                              );
                            })()
                          ) : (
                            <div className="space-y-1">
                              <span className="text-[10px] font-bold text-emerald-600 uppercase">Zero Ignored Alerts</span>
                              <p className="text-[10px] text-slate-400">Perfect task response rate.</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Average Response Time card */}
                      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block">
                            Avg Response Delay
                          </span>
                          <p className="text-2xl font-extrabold text-slate-900 mt-1 font-mono">
                            {advancedInsights.avgResponseTimeThisWeek > 0 ? `${advancedInsights.avgResponseTimeThisWeek.toFixed(1)}m` : "Instant"}
                          </p>
                        </div>
                        
                        <div className="mt-3 pt-2 border-t border-slate-50">
                          {advancedInsights.avgResponseTimeLastWeek > 0 ? (
                            (() => {
                              const delta = advancedInsights.avgResponseTimeThisWeek - advancedInsights.avgResponseTimeLastWeek;
                              const isUp = delta > 0;
                              return (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1">
                                    {isUp ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">
                                        +{delta.toFixed(1)}m delay
                                      </span>
                                    ) : delta < 0 ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                        {delta.toFixed(1)}m quicker
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-500">Stable speed</span>
                                    )}
                                    <span className="text-[10px] text-slate-400">vs last week</span>
                                  </div>
                                  <p className="text-[10px] text-slate-500">
                                    {isUp ? "Nudges take longer to work." : delta < 0 ? "Momentum speed is rising!" : "No speed change."}
                                  </p>
                                </div>
                              );
                            })()
                          ) : (
                            <div className="space-y-1">
                              <span className="text-[10px] font-bold text-indigo-600 uppercase">First Time Timing</span>
                              <p className="text-[10px] text-slate-400">Now gathering speed benchmarks.</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Active Risk Count card */}
                      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block">
                            Active Tasks At Risk
                          </span>
                          <p className={`text-2xl font-extrabold mt-1 font-mono ${advancedInsights.activeRiskCount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                            {advancedInsights.activeRiskCount}
                          </p>
                        </div>
                        
                        <div className="mt-3 pt-2 border-t border-slate-50">
                          <div className="space-y-1">
                            <span className={`text-[10px] font-bold uppercase ${advancedInsights.activeRiskCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {advancedInsights.activeRiskCount > 0 ? "Intervention Needed" : "All Systems Clear"}
                            </span>
                            <p className="text-[10px] text-slate-500">
                              {advancedInsights.activeRiskCount > 0 ? "Urgent adjustment required." : "Risk probability is normal."}
                            </p>
                          </div>
                        </div>
                      </div>

                    </div>
                  </div>

                  {/* 5. Behavioral Pattern Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    
                    {/* Danger Zone */}
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-4 flex flex-col justify-between">
                      <div className="space-y-3">
                        <div className="flex justify-between items-start">
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 tracking-wider uppercase inline-block">
                              Danger Zone
                            </span>
                            <h3 className="font-bold text-slate-950 text-sm">Struggling With</h3>
                          </div>
                          
                          {advancedInsights.dangerZone && (
                            <span className={`text-[9px] font-mono font-bold px-2 py-1 rounded-full ${
                              advancedInsights.dangerZone.confidence === 'High' ? 'bg-rose-100 text-rose-800' :
                              advancedInsights.dangerZone.confidence === 'Medium' ? 'bg-amber-100 text-amber-800' :
                              'bg-slate-100 text-slate-700'
                            }`}>
                              {advancedInsights.dangerZone.confidence} Conf.
                            </span>
                          )}
                        </div>

                        {advancedInsights.dangerZone ? (
                          <div className="space-y-3">
                            <p className="text-xs text-slate-700 leading-relaxed bg-rose-50/40 p-3 rounded-2xl border border-rose-100/40">
                              You complete only <span className="font-extrabold text-rose-600">{Math.round(advancedInsights.dangerZone.completionRate * 100)}%</span> of <span className="font-semibold text-slate-900">{advancedInsights.dangerZone.category}</span> tasks created in the <span className="font-semibold text-slate-900">{advancedInsights.dangerZone.timeBucket.toLowerCase()}</span>.
                            </p>
                            
                            <div className="space-y-1 text-xs">
                              <div className="flex justify-between text-slate-500 text-[11px] items-center">
                                <span className="flex items-center gap-1">
                                  Confidence score
                                  <span className="group relative cursor-pointer text-[10px] text-slate-400 font-mono">
                                    ⓘ
                                    <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block bg-slate-900 text-white text-[9px] font-sans rounded px-2 py-1 w-48 text-center leading-normal shadow-md z-30 font-normal normal-case">
                                      Bayesian smoothed confidence index adjusted for sample count.
                                    </span>
                                  </span>
                                </span>
                                <span className="font-mono text-slate-900 font-bold">{Math.round(advancedInsights.dangerZone.smoothedCompletionRate * 100)}%</span>
                              </div>
                              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                <div className="bg-rose-500 h-full rounded-full" style={{ width: `${Math.round(advancedInsights.dangerZone.smoothedCompletionRate * 100)}%` }}></div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="p-6 bg-slate-50/50 border border-slate-100 rounded-2xl text-center">
                            <p className="text-xs text-slate-500 italic">
                              No significant danger zone pattern detected. Complete at least 3 tasks within any category/time bracket to trigger diagnostic patterns.
                            </p>
                          </div>
                        )}
                      </div>

                      {advancedInsights.dangerZone && (
                        <div className="text-[10px] text-slate-400 border-t border-slate-50 pt-3 flex items-center gap-1">
                          <Info className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          <span>{advancedInsights.dangerZone.evidence}</span>
                        </div>
                      )}
                    </div>

                    {/* Strength Pattern */}
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-4 flex flex-col justify-between">
                      <div className="space-y-3">
                        <div className="flex justify-between items-start">
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 tracking-wider uppercase inline-block">
                              Strength Pattern
                            </span>
                            <h3 className="font-bold text-slate-950 text-sm">Doing Well At</h3>
                          </div>
                          
                          {advancedInsights.strengthPattern && (
                            <span className={`text-[9px] font-mono font-bold px-2 py-1 rounded-full ${
                              advancedInsights.strengthPattern.confidence === 'High' ? 'bg-emerald-100 text-emerald-800' :
                              advancedInsights.strengthPattern.confidence === 'Medium' ? 'bg-indigo-100 text-indigo-800' :
                              'bg-slate-100 text-slate-700'
                            }`}>
                              {advancedInsights.strengthPattern.confidence} Conf.
                            </span>
                          )}
                        </div>

                        {advancedInsights.strengthPattern ? (
                          <div className="space-y-3">
                            <p className="text-xs text-slate-700 leading-relaxed bg-emerald-50/40 p-3 rounded-2xl border border-emerald-100/40">
                              You complete <span className="font-extrabold text-emerald-600">{Math.round(advancedInsights.strengthPattern.completionRate * 100)}%</span> of <span className="font-semibold text-slate-900">{advancedInsights.strengthPattern.category}</span> tasks created in the <span className="font-semibold text-slate-900">{advancedInsights.strengthPattern.timeBucket.toLowerCase()}</span>.
                            </p>
                            
                            <div className="space-y-1 text-xs">
                              <div className="flex justify-between text-slate-500 text-[11px] items-center">
                                <span className="flex items-center gap-1">
                                  Historical success rate
                                  <span className="group relative cursor-pointer text-[10px] text-slate-400 font-mono">
                                    ⓘ
                                    <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block bg-slate-900 text-white text-[9px] font-sans rounded px-2 py-1 w-48 text-center leading-normal shadow-md z-30 font-normal normal-case">
                                      Bayesian smoothed success score adjusted for small sample bias.
                                    </span>
                                  </span>
                                </span>
                                <span className="font-mono text-slate-900 font-bold">{Math.round(advancedInsights.strengthPattern.smoothedCompletionRate * 100)}%</span>
                              </div>
                              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${Math.round(advancedInsights.strengthPattern.smoothedCompletionRate * 100)}%` }}></div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="p-6 bg-slate-50/50 border border-slate-100 rounded-2xl text-center">
                            <p className="text-xs text-slate-500 italic">
                              Sufficient cognitive strengths data pending. Once you complete at least 3 tasks inside a category/time bracket, your peak focus slot will unlock.
                            </p>
                          </div>
                        )}
                      </div>

                      {advancedInsights.strengthPattern && (
                        <div className="text-[10px] text-slate-400 border-t border-slate-50 pt-3 flex items-center gap-1">
                          <Info className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          <span>{advancedInsights.strengthPattern.evidence}</span>
                        </div>
                      )}
                    </div>

                    {/* Escalation Effectiveness */}
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-4 md:col-span-2">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 tracking-wider uppercase inline-block">
                            Reminder Performance
                          </span>
                          <h3 className="font-bold text-slate-950 text-sm">How Your Reminders Are Performing</h3>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {advancedInsights.escalationEffectiveness.confidence} Confidence
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-center">
                          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Voice Calls</span>
                          <p className="text-xl font-bold text-slate-950 mt-1 font-mono">
                            {Math.round(advancedInsights.escalationEffectiveness.callCompletionRate * 100)}%
                          </p>
                          <span className="text-[10px] text-slate-400">Completion rate</span>
                        </div>
                        
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-center">
                          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Local Popups</span>
                          <p className="text-xl font-bold text-slate-950 mt-1 font-mono">
                            {Math.round(advancedInsights.escalationEffectiveness.popupCompletionRate * 100)}%
                          </p>
                          <span className="text-[10px] text-slate-400">Completion rate (Popup Only)</span>
                        </div>

                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-center">
                          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Email Summary Notices</span>
                          <p className="text-xl font-bold text-slate-950 mt-1 font-mono">
                            {Math.round(advancedInsights.escalationEffectiveness.emailCompletionRate * 100)}%
                          </p>
                          <span className="text-[10px] text-slate-400">Completion rate</span>
                        </div>
                      </div>

                      <div className="bg-indigo-50 border border-indigo-100 p-4 rounded-2xl text-xs flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <Zap className="w-5 h-5 text-indigo-600 shrink-0 animate-bounce" />
                          <p className="text-indigo-950 leading-relaxed">
                            {advancedInsights.escalationEffectiveness.callVsPopupMultiplier > 0 ? (
                              <>
                                Tasks configured with <span className="font-extrabold text-indigo-600">outbound call triggers</span> are completed <span className="font-extrabold text-indigo-600">{advancedInsights.escalationEffectiveness.callVsPopupMultiplier.toFixed(1)}x more often</span> than local popups alone.
                              </>
                            ) : (
                              <>
                                Voice call effectiveness audit pending. Add Telephone voice check-ins to unlock multiplier comparisons.
                              </>
                            )}
                          </p>
                        </div>
                        <span className="text-[10px] text-indigo-500 font-mono shrink-0 hidden sm:inline">
                          {advancedInsights.escalationEffectiveness.evidence}
                        </span>
                      </div>
                    </div>

                  </div>

                  {/* 6. Risk Forecast */}
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-4">
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 tracking-wider uppercase inline-block">
                        Tasks At Risk
                      </span>
                      <h3 className="font-bold text-slate-950 text-sm">Task Risk Forecast</h3>
                      <p className="text-xs text-slate-400">Estimating stress points and deadline failure risks from similar historical logs</p>
                    </div>

                    {advancedInsights.riskForecast.length === 0 ? (
                      <div className="p-12 text-center bg-slate-50/50 border border-dashed border-slate-200 rounded-2xl">
                        <Check className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                        <h4 className="font-bold text-slate-800 text-sm">No Active Tasks Found</h4>
                        <p className="text-xs text-slate-400 mt-0.5">Create a task plan in the intake console to generate risk forecasting.</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {advancedInsights.riskForecast.map((item, idx) => (
                          <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-2">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                              <div className="space-y-0.5">
                                <span className="font-extrabold text-slate-900 text-sm block">
                                  {item.taskName}
                                </span>
                                <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                                  <span>Category: <strong className="text-slate-600">{item.category}</strong></span>
                                  <span>·</span>
                                  <span>Priority: <strong className="text-slate-600">{item.priority}</strong></span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <span className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full ${
                                  item.riskLabel === 'High Risk' ? 'bg-rose-100 text-rose-800' :
                                  item.riskLabel === 'Medium Risk' ? 'bg-amber-100 text-amber-800' :
                                  item.riskLabel === 'Low Risk' ? 'bg-emerald-100 text-emerald-800' :
                                  'bg-slate-100 text-slate-700'
                                }`}>
                                  {item.riskLabel} ({Math.round(item.riskScore * 100)}% Prob)
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-500 leading-relaxed font-mono">
                              <strong>Reason:</strong> {item.reason}
                            </p>
                            
                            {item.riskLabel === 'High Risk' && (
                              <div className="bg-rose-50/50 border border-rose-100 text-[11px] text-rose-900 p-3 rounded-xl flex items-center gap-2">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                <div>
                                  <strong>Suggested Action:</strong> {item.suggestedAdjustment}
                                </div>
                              </div>
                            )}

                            {item.riskLabel === 'Medium Risk' && (
                              <div className="bg-amber-50/50 border border-amber-100 text-[11px] text-amber-900 p-3 rounded-xl flex items-center gap-2">
                                <Info className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <div>
                                  <strong>Suggested Action:</strong> {item.suggestedAdjustment}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 7. Blocker Intelligence */}
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-6">
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 tracking-wider uppercase inline-block">
                        Common Blockers
                      </span>
                      <h3 className="font-bold text-slate-950 text-base">Blocker Trends</h3>
                      <p className="text-xs text-slate-400">Recurring blockers detected from this week’s task history</p>
                    </div>

                    {blockerList.length === 0 ? (
                      <div className="p-12 text-center bg-slate-50/50 border border-dashed border-slate-200 rounded-2xl">
                        <span className="text-slate-400 text-xs italic block">No blocker pattern detected yet. Add blockers to active tasks to populate trends.</span>
                      </div>
                    ) : (
                      <div className="space-y-6">
                        
                        {/* A & B: Charts Row */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-100 pb-6">
                          
                          {/* Left: Top Blockers horizontal bar chart */}
                          <div className="bg-slate-50/40 border border-slate-100 rounded-2xl p-4 space-y-4">
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Top Blocker Frequencies</h4>
                              <span className="text-[10px] font-mono font-medium text-slate-400">This Week</span>
                            </div>
                            
                            <div className="space-y-3">
                              {topBlockersForChart.map((b, idx) => (
                                <div key={idx} className="space-y-1">
                                  <div className="flex justify-between text-xs">
                                    <span className="font-bold text-slate-800 truncate max-w-[180px]">{b.blocker}</span>
                                    <span className="font-mono text-slate-500">{b.currentWeekCount} times</span>
                                  </div>
                                  <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                                    <div 
                                      className="bg-gradient-to-r from-indigo-500 to-indigo-600 h-full rounded-full transition-all duration-500"
                                      style={{ width: `${(b.currentWeekCount / maxCurrentWeekCount) * 100}%` }}
                                    ></div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Right: Category donut chart */}
                          <div className="bg-slate-50/40 border border-slate-100 rounded-2xl p-4 space-y-4 flex flex-col justify-between">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Blockers by Category</h4>
                            
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                              {/* Dynamic SVG Donut Chart */}
                              <div className="relative flex justify-center items-center">
                                {totalCategoryBlockers === 0 ? (
                                  <svg viewBox="0 0 100 100" className="w-28 h-28 transform -rotate-90">
                                    <circle cx="50" cy="50" r="40" fill="transparent" stroke="#e2e8f0" strokeWidth="12" />
                                  </svg>
                                ) : (
                                  <svg viewBox="0 0 100 100" className="w-28 h-28 transform -rotate-90">
                                    <circle cx="50" cy="50" r="40" fill="transparent" stroke="#f1f5f9" strokeWidth="12" />
                                    {(() => {
                                      let accumulatedPercent = 0;
                                      return categoryDistributionData.map((slice, i) => {
                                        const percentage = slice.value / totalCategoryBlockers;
                                        const strokeLength = percentage * 251.327;
                                        const strokeOffset = 251.327 - (accumulatedPercent * 251.327);
                                        accumulatedPercent += percentage;
                                        return (
                                          <circle
                                            key={i}
                                            cx="50"
                                            cy="50"
                                            r="40"
                                            fill="transparent"
                                            stroke={slice.color}
                                            strokeWidth="12"
                                            strokeDasharray="251.327"
                                            strokeDashoffset={strokeOffset}
                                            className="transition-all duration-300 hover:stroke-[14px]"
                                          />
                                        );
                                      });
                                    })()}
                                  </svg>
                                )}
                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                  <span className="text-lg font-black text-slate-900">{totalCategoryBlockers}</span>
                                  <span className="text-[9px] text-slate-400 font-mono tracking-wider uppercase">Blockers</span>
                                </div>
                              </div>

                              {/* Legends list */}
                              <div className="space-y-1.5 text-[11px]">
                                {categoryDistributionData.map((slice, i) => (
                                  <div key={i} className="flex items-center justify-between">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }}></span>
                                      <span className="text-slate-700 font-medium truncate">{slice.name}</span>
                                    </div>
                                    <span className="font-mono text-slate-500 shrink-0">
                                      {slice.value} ({Math.round((slice.value / totalCategoryBlockers) * 100)}%)
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Confidence Stacked Progress Breakdown */}
                            <div className="space-y-2 pt-2 border-t border-slate-200/50">
                              <div className="flex justify-between items-center text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                                <span>Confidence Reliability</span>
                                <span>{blockerList.length} total points</span>
                              </div>
                              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden flex">
                                {blockerList.length > 0 && (
                                  <>
                                    <div className="bg-emerald-500 h-full transition-all" style={{ width: `${(confidenceHighCount / blockerList.length) * 100}%` }} title={`High Confidence: ${confidenceHighCount}`} />
                                    <div className="bg-indigo-500 h-full transition-all" style={{ width: `${(confidenceMedCount / blockerList.length) * 100}%` }} title={`Medium Confidence: ${confidenceMedCount}`} />
                                    <div className="bg-amber-500 h-full transition-all" style={{ width: `${(confidenceLowCount / blockerList.length) * 100}%` }} title={`Low Confidence: ${confidenceLowCount}`} />
                                    <div className="bg-slate-300 h-full transition-all" style={{ width: `${(confidenceInsufficientCount / blockerList.length) * 100}%` }} title={`Insufficient Data: ${confidenceInsufficientCount}`} />
                                  </>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500">
                                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span>High: {confidenceHighCount}</span>
                                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-indigo-500 inline-block"></span>Med: {confidenceMedCount}</span>
                                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block"></span>Low: {confidenceLowCount}</span>
                                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-slate-300 inline-block"></span>Min/None: {confidenceInsufficientCount}</span>
                              </div>
                            </div>

                          </div>
                        </div>

                        {/* C: Current Week vs Last Week Trend Comparison */}
                        <div className="space-y-2 border-b border-slate-100 pb-6">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Friction & Trend Audits (week over week)</h4>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {topBlockersForChart.map((b, idx) => (
                              <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs">
                                <div className="space-y-0.5">
                                  <p className="font-bold text-slate-800">{b.blocker}</p>
                                  <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                                    <span>This week: <strong className="text-slate-700">{b.currentWeekCount}</strong></span>
                                    <span>·</span>
                                    <span>Last week: <strong className="text-slate-600">{b.lastWeekCount}</strong></span>
                                  </div>
                                </div>
                                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                  b.trendLabel === 'Rising' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                                  b.trendLabel === 'Falling' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                                  'bg-slate-50 text-slate-600 border border-slate-200'
                                }`}>
                                  {b.trendLabel === 'Rising' && <TrendingUp className="w-3 h-3 shrink-0" />}
                                  {b.trendLabel === 'Falling' && <TrendingDown className="w-3 h-3 shrink-0" />}
                                  {b.trendLabel} ({b.trend > 0 ? `+${b.trend}` : b.trend})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* D: Top Actionable Blocker Cards */}
                        <div className="space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Actionable Friction Interventions</h4>
                          
                          <div className="space-y-3">
                            {topActionableCards.map((b, idx) => (
                              <div key={idx} className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 hover:border-indigo-200 hover:bg-indigo-50/5 transition-all shadow-sm space-y-3">
                                <div className="flex flex-wrap justify-between items-start gap-2">
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap gap-1.5 items-center">
                                      <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                        {b.category}
                                      </span>
                                      <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded ${
                                        b.confidence === 'High' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                                        b.confidence === 'Medium' ? 'bg-indigo-50 text-indigo-700 border border-indigo-100' :
                                        'bg-slate-50 text-slate-600 border border-slate-200'
                                      }`}>
                                        {b.confidence} Confidence
                                      </span>
                                    </div>
                                    <h4 className="font-extrabold text-slate-900 text-sm">{b.blocker}</h4>
                                  </div>

                                  <div className="text-right">
                                    <span className="text-[11px] font-semibold text-slate-600 block">{b.currentWeekCount} times this week</span>
                                    <span className="text-[9px] text-slate-400 font-mono">{b.evidence}</span>
                                  </div>
                                </div>

                                <div className="bg-white border border-slate-200/60 rounded-xl p-3 text-xs flex items-start gap-2.5 shadow-sm">
                                  <Zap className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                                  <div className="space-y-0.5">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">Suggested Fix</span>
                                    <p className="text-slate-800 font-medium leading-relaxed">
                                      {getRefinedAdvice(b.blocker, b.category)}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Collapsible: Low confidence blockers & Remaining Blockers list */}
                        {remainingBlockersForCollapse.length > 0 && (
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={() => setShowAllBlockers(!showAllBlockers)}
                              className="w-full py-3 border border-dashed border-slate-200 rounded-2xl flex items-center justify-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600 hover:border-indigo-200 bg-slate-50/50 hover:bg-indigo-50/10 transition-colors"
                            >
                              <span>{showAllBlockers ? "Hide low-confidence blocker list" : `View all low-confidence blockers (${remainingBlockersForCollapse.length})`}</span>
                              {showAllBlockers ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                            </button>

                            {showAllBlockers && (
                              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                                {remainingBlockersForCollapse.map((b, idx) => (
                                  <div key={idx} className="flex justify-between items-center p-3 bg-slate-50 rounded-xl text-xs">
                                    <div>
                                      <p className="font-bold text-slate-800">{b.blocker}</p>
                                      <span className="text-[10px] text-slate-400 font-mono">Category: {b.category} · Occurrences: {b.currentWeekCount} ({b.confidence} Conf)</span>
                                    </div>
                                    <span className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${
                                      b.trendLabel === 'Rising' ? 'bg-rose-50 text-rose-700' :
                                      b.trendLabel === 'Falling' ? 'bg-emerald-50 text-emerald-700' :
                                      'bg-slate-50 text-slate-600'
                                    }`}>
                                      {b.trendLabel}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* Settings View */}
              {currentView === 'settings' && (
                <div id="view-settings" className="max-w-2xl mx-auto space-y-6">
                  <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
                    <div className="pb-4 border-b border-slate-100">
                      <h2 className="text-lg font-bold text-slate-900">Account Configuration Settings</h2>
                      <p className="text-slate-400 text-xs mt-0.5">Configure preferences, voice models, and delivery alerts</p>
                    </div>

                    <div className="space-y-4">
                      {/* userName field */}
                      <div className="space-y-2">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Full Name</label>
                        <input
                          id="settings-username"
                          type="text"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          value={settings.userName}
                          onChange={(e) => updateSettings({ ...settings, userName: e.target.value })}
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* contactEmail field */}
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Notification Destination Email</label>
                          <input
                            id="settings-email"
                            type="email"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            value={settings.contactEmail}
                            onChange={(e) => updateSettings({ ...settings, contactEmail: e.target.value })}
                          />
                        </div>

                        {/* contactPhone field */}
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Call Escalation Phone Destination</label>
                          <input
                            id="settings-phone"
                            type="text"
                            placeholder="e.g. +919876543210"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            value={settings.contactPhone}
                            onChange={(e) => updateSettings({ ...settings, contactPhone: e.target.value })}
                          />
                          <p className="text-[10px] text-slate-400 mt-1 italic leading-normal">
                            Enter in E.164 format with country code (e.g. +916363548150 or +16363548150). Do not leave masked with asterisks (*).
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
                        {/* voiceGender */}
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Voice Synthesis Model</label>
                          <select
                            id="settings-voice"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            value={settings.voiceGender}
                            onChange={(e) => updateSettings({ ...settings, voiceGender: e.target.value as any })}
                          >
                            <option value="male">Professional Male Voice (Beta)</option>
                            <option value="female">Professional Female Voice (Recommended)</option>
                            <option value="synthetic">Standard Beep Accent</option>
                          </select>
                        </div>

                        {/* alarmTone */}
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">Alert Notification Tone</label>
                          <select
                            id="settings-alarm"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            value={settings.alarmTone}
                            onChange={(e) => updateSettings({ ...settings, alarmTone: e.target.value as any })}
                          >
                            <option value="tactical_alarm">Electronic Pulse Tone</option>
                            <option value="gentle_pulse">Chime Harmony</option>
                            <option value="voice_alert">Immediate Audio Voice Accent</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-3 pt-4 border-t border-slate-100">
                        {/* Demo Fast Mode Toggle */}
                        <div className="flex items-center justify-between p-3.5 bg-indigo-50/50 border border-indigo-100 rounded-2xl">
                          <div className="space-y-0.5">
                            <p className="text-xs font-bold text-indigo-900 uppercase tracking-wide">Enable Demo Fast Mode</p>
                            <p className="text-[10px] text-indigo-700 max-w-sm">
                              Treats schedule offsets as **seconds** instead of real hours. Highly recommended for testing mock popup trigger escalations instantly!
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateSettings({ ...settings, fastMode: !settings.fastMode })}
                            className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors ${
                              settings.fastMode ? 'bg-indigo-600' : 'bg-slate-300'
                            }`}
                          >
                            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                              settings.fastMode ? 'translate-x-6' : 'translate-x-0'
                            }`}></div>
                          </button>
                        </div>

                        {/* Haptic Simulation */}
                        <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                          <div className="space-y-0.5">
                            <p className="text-xs font-bold text-slate-900 uppercase">Enable Browser Haptic Shake</p>
                            <p className="text-[10px] text-slate-500">Vibrates high-stakes layouts during alerts on compatible mobile touchscreens</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateSettings({ ...settings, enableHaptic: !settings.enableHaptic })}
                            className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors ${
                              settings.enableHaptic ? 'bg-slate-900' : 'bg-slate-300'
                            }`}
                          >
                            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                              settings.enableHaptic ? 'translate-x-6' : 'translate-x-0'
                            }`}></div>
                          </button>
                        </div>

                        {/* Firestore settings toggles */}
                        {userProfile && (
                          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
                            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">Cloud Notification Settings</h3>
                            
                            <div className="flex items-center justify-between">
                              <div className="space-y-0.5">
                                <p className="text-xs font-bold text-slate-800">Push Notifications Channel</p>
                                <p className="text-[10px] text-slate-400">Enables dynamic modal browser signals</p>
                              </div>
                              <input 
                                type="checkbox" 
                                checked={userProfile.pushEnabled} 
                                onChange={async (e) => {
                                  const updated = { ...userProfile, pushEnabled: e.target.checked };
                                  setUserProfile(updated);
                                  await updateUserProfile(fbUser!.uid, { pushEnabled: e.target.checked });
                                }}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/50">
                              <div className="space-y-0.5">
                                <p className="text-xs font-bold text-slate-800">Email Notification Delivery</p>
                                <p className="text-[10px] text-slate-400">Sends active escalation alerts to {userProfile.email}</p>
                              </div>
                              <input 
                                type="checkbox" 
                                checked={userProfile.emailEnabled} 
                                onChange={async (e) => {
                                  const updated = { ...userProfile, emailEnabled: e.target.checked };
                                  setUserProfile(updated);
                                  await updateUserProfile(fbUser!.uid, { emailEnabled: e.target.checked });
                                }}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/50">
                              <div className="space-y-0.5">
                                <p className="text-xs font-bold text-slate-800">Automated Call Escalation</p>
                                <p className="text-[10px] text-slate-400">Auto-triggers real Twilio call escalation when deadline rules are met</p>
                              </div>
                              <input 
                                type="checkbox" 
                                checked={userProfile.callEscalationEnabled} 
                                onChange={async (e) => {
                                  const updated = { ...userProfile, callEscalationEnabled: e.target.checked };
                                  setUserProfile(updated);
                                  await updateUserProfile(fbUser!.uid, { callEscalationEnabled: e.target.checked });
                                }}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            </div>

                            <div className="space-y-1.5 pt-2.5 border-t border-slate-200/50">
                              <p className="text-xs font-bold text-slate-800">Target Timezone</p>
                              <input 
                                type="text" 
                                value={userProfile.timezone} 
                                onChange={async (e) => {
                                  const updated = { ...userProfile, timezone: e.target.value };
                                  setUserProfile(updated);
                                  await updateUserProfile(fbUser!.uid, { timezone: e.target.value });
                                }}
                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                    </div>

                    {/* Test 10-Minute Call Reminder Verification Panel */}
                    <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 flex flex-col gap-3 shadow-sm mx-6 mb-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 flex-1">
                          <h4 className="text-xs font-bold text-rose-900 flex items-center gap-1.5 uppercase tracking-wide">
                            <span className="relative flex h-2 w-2">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                            </span>
                            Test 10-Minute Call Reminder
                          </h4>
                          <p className="text-[11px] text-rose-700 leading-relaxed">
                            Test the full call reminder pipeline. Shows the in-app call alert, then dials your phone through Twilio.
                          </p>
                          {callReminderStatus && (
                            <p className="text-[11px] font-semibold text-slate-800 animate-pulse mt-1 bg-white inline-block px-2 py-0.5 rounded border border-rose-200">
                              📢 Status: {callReminderStatus}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={callDebugInfo.status === 'calling'}
                          onClick={() => {
                            if (callDebugInfo.status === 'calling') return;
                            const testTarget = selectedMission || missions.find(m => m.status === 'active') || missions[0] || {
                              id: 'test-call-config',
                              taskName: 'Pipeline Verification Mission',
                              deadline: '10 Minutes Left',
                              deadlineTime: Date.now() + 10 * 60 * 1000,
                              intent: 'Verify automated rescue communication pathways',
                              priority: 'high',
                              riskScore: 90,
                              blockers: [],
                              rescuePlan: ['Complete communication verification call'],
                              reminderSchedule: [],
                              status: 'active',
                              createdAt: new Date().toISOString(),
                              completedAt: null,
                              missedAt: null,
                              stuckGuides: [],
                              currentSnoozesCount: 0
                            };
                            handleTrigger10MinCallReminder(testTarget, true);
                          }}
                          className={`px-4 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-xs rounded-xl transition shadow-sm whitespace-nowrap self-start sm:self-auto border-0 ${
                            callDebugInfo.status === 'calling' ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                          }`}
                        >
                          {callDebugInfo.status === 'calling' ? 'Calling...' : 'Test Call Reminder'}
                        </button>
                      </div>
                      {renderCallDebugPanel()}
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row gap-4 justify-between items-center">
                      <div className="flex items-center gap-3">
                        <p className="text-[10px] font-mono text-slate-400 uppercase">Remindly v1.2.4</p>
                        <span className="text-slate-300 text-xs hidden sm:inline">|</span>
                        <button
                          type="button"
                          onClick={() => setIsOnboardingOpen(true)}
                          className="text-xs text-indigo-600 hover:text-indigo-500 hover:underline font-bold border-0 bg-transparent cursor-pointer"
                        >
                          View Welcome Guide
                        </button>
                      </div>
                      <button
                        onClick={() => {
                          // Clear configuration and reset mock seed
                          localStorage.clear();
                          setMissions([]);
                          setIsLoggedIn(false);
                          alert("Application cache purged successfully.");
                        }}
                        className="text-xs text-indigo-600 hover:underline font-bold border-0 bg-transparent cursor-pointer"
                      >
                        Purge All Session Storage
                      </button>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Mobile Floating Bottom Navigation Bar */}
            <div className="md:hidden fixed bottom-4 left-4 right-4 z-50 bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-around">
              <button 
                onClick={() => setCurrentView('dashboard')}
                className={`flex flex-col items-center gap-1 cursor-pointer ${currentView === 'dashboard' ? 'text-rose-500' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <Activity className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-wider uppercase">Cockpit</span>
              </button>

              <button 
                onClick={() => {
                  if (activeMissions.length > 0) {
                    navigateToMission(activeMissions[0].id, 'mission_details');
                  } else {
                    setCurrentView('panic_dump');
                  }
                }}
                className={`flex flex-col items-center gap-1 cursor-pointer ${currentView === 'mission_details' ? 'text-rose-500' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <ListTodo className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-wider uppercase">Mission</span>
              </button>

              <button 
                onClick={() => {
                  if (activeMissions.length > 0) {
                    navigateToMission(activeMissions[0].id, 'timeline');
                  } else {
                    setCurrentView('panic_dump');
                  }
                }}
                className={`flex flex-col items-center gap-1 cursor-pointer ${currentView === 'timeline' ? 'text-rose-500' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <Calendar className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-wider uppercase">Chrono</span>
              </button>

              <button 
                onClick={() => setCurrentView('insights')}
                className={`flex flex-col items-center gap-1 cursor-pointer ${currentView === 'insights' ? 'text-rose-500' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <TrendingUp className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-wider uppercase">Insights</span>
              </button>

              <button 
                onClick={() => setCurrentView('settings')}
                className={`flex flex-col items-center gap-1 cursor-pointer ${currentView === 'settings' ? 'text-rose-500' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <SettingsIcon className="w-5 h-5" />
                <span className="text-[9px] font-bold tracking-wider uppercase">System</span>
              </button>
            </div>
          </main>
        </>
      )}

      {/* 3. Global Notification Modal Nudges Overlay */}
      {activeNotification && (
        <NotificationModal
          mission={activeNotification.mission}
          reminder={activeNotification.reminder}
          onLogEvent={(eventType, description) => {
            logSystemEvent(
              activeNotification.mission.id,
              eventType,
              description,
              activeNotification.reminder.id,
              eventType.replace(/_/g, ' ')
            );

            if (eventType.startsWith('synthetic_call_')) {
              const syntheticCallStatus: ReminderItem['syntheticCallStatus'] =
                eventType === 'synthetic_call_acknowledged'
                  ? 'acknowledged'
                  : eventType === 'synthetic_call_dismissed'
                    ? 'dismissed'
                    : 'shown';
              const realCallStatus: ReminderItem['realCallStatus'] = activeNotification.reminder.realCallStatus || 'not_started';
              updateCallReminderRecord(
                activeNotification.mission.id,
                activeNotification.reminder.id,
                getCallReminderMainStatus(syntheticCallStatus, realCallStatus),
                {
                  syntheticCallStatus,
                  acknowledgedAt: syntheticCallStatus === 'acknowledged' ? new Date().toISOString() : activeNotification.reminder.acknowledgedAt || null,
                  ignoredAt: syntheticCallStatus === 'dismissed' ? new Date().toISOString() : activeNotification.reminder.ignoredAt || null
                },
                activeNotification.reminder
              ).catch(console.error);
            }
          }}
          onAction={(action, extraGuide) => {
            if (action === 'done') {
              handleMarkTaskDone(activeNotification.mission.id);
              return;
            }
            handleMissionAction(activeNotification.mission.id, action, extraGuide);
          }}
          onClose={async () => {
            if (resolveReminderChannel(activeNotification.reminder) === 'call' || activeNotification.reminder.type === 'call_triggered') {
              const dismissedAt = new Date().toISOString();
              const realCallStatus = activeNotification.reminder.realCallStatus || 'not_started';
              await updateCallReminderRecord(
                activeNotification.mission.id,
                activeNotification.reminder.id,
                getCallReminderMainStatus('dismissed', realCallStatus),
                {
                  syntheticCallStatus: 'dismissed',
                  ignoredAt: dismissedAt,
                  updatedAt: dismissedAt
                },
                activeNotification.reminder
              );
              await logSystemEvent(
                activeNotification.mission.id,
                'synthetic_call_dismissed',
                'User dismissed in-app call alert',
                activeNotification.reminder.id,
                'Synthetic Call Dismissed'
              );
              setActiveNotification(null);
              return;
            }

            // Log as ignored if they simply dismiss the urgent modal
            const updated = missions.map(m => {
              if (m.id === activeNotification.mission.id) {
                return {
                  ...m,
                  reminderSchedule: m.reminderSchedule.map(r => 
                    r.id === activeNotification.reminder.id 
                      ? { 
                          ...r, 
                          status: 'ignored' as const, 
                          ignoredAt: new Date().toISOString(), 
                          updatedAt: new Date().toISOString() 
                        } 
                      : r
                  )
                };
              }
              return m;
            });
            await updateMissions(updated);
            
            await logSystemEvent(
              activeNotification.mission.id,
              'popup_ignored',
              'User dismissed reminder popup',
              activeNotification.reminder.id,
              'Popup Ignored'
            );
            setActiveNotification(null);
          }}
        />
      )}

      {isEditingReminderPlan && selectedMission && (
        <ReminderPlanModal
          mission={selectedMission}
          settings={settings}
          onClose={() => setIsEditingReminderPlan(false)}
          onSave={async (updatedSchedule, options) => {
            const updated = missions.map(m => {
              if (m.id === selectedMission.id) {
                return {
                  ...m,
                  reminderSchedule: updatedSchedule,
                  ...(options?.criticalness ? {
                    criticalness: options.criticalness,
                    criticalnessSource: "manual_user_edit" as const,
                    criticalnessLocked: true
                  } : {})
                };
              }
              return m;
            });
            await updateMissions(updated);
            if (options?.close !== false) {
              setIsEditingReminderPlan(false);
            }
            await logSystemEvent(
              selectedMission.id,
              'reminder_plan_edited',
              options?.logMessage || 'Reminder plan updated successfully.',
              null,
              'Reminder Plan Edited'
            );
          }}
        />
      )}

      <OnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => {
          localStorage.setItem('remindly_onboarding_seen', 'true');
          setIsOnboardingOpen(false);
        }}
      />

      {toastMessage && (
        <div id="toast-notification" className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-4 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-800 animate-slide-up">
          <div className="w-2 h-2 rounded-full bg-indigo-500 animate-ping"></div>
          <span className="text-xs font-bold font-mono tracking-tight">{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} className="text-slate-400 hover:text-white text-xs font-black ml-2 cursor-pointer">✕</button>
        </div>
      )}

    </div>
  );
}
