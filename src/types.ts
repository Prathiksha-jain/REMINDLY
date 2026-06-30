export interface ReminderItem {
  id: string;
  taskId?: string;
  userId?: string;
  channel?: 'in_app' | 'email' | 'call';
  stage?: number | string;
  scheduledAt?: string;
  triggerTimeOffsetMinutes: number;
  status: 'pending' | 'triggered' | 'sent' | 'completed' | 'failed' | 'partial_success' | 'cancelled' | 'skipped' | 'acknowledged' | 'ignored' | 'missed' | 'snoozed' | 'simulated' | 'popup_ignored';
  message: string;
  reminderReason?: string;
  editable?: boolean;
  triggeredAt?: string | null;
  sentAt?: string | null;
  completedAt?: string | null;
  failedAt?: string | null;
  acknowledgedAt?: string | null;
  ignoredAt?: string | null;
  snoozedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string;
  createdAt?: string;
  updatedAt?: string;
  provider?: 'twilio' | 'simulation' | string;
  realCall?: boolean;
  callSid?: string | null;
  failureReason?: string;
  twilioStatus?: string;
  syntheticCallStatus?: 'not_started' | 'shown' | 'acknowledged' | 'dismissed';
  realCallStatus?: 'not_started' | 'calling' | 'completed' | 'failed';
  realCallProvider?: 'twilio' | string;
  realCallSid?: string | null;
  realCallFailureReason?: string;
  
  // Backward compatibility fields
  type?: 'mission_created' | 'ai_analysis_completed' | 'reminders_generated' | 'popup_sent' | 'email_sent' | 'email_simulated' | 'call_triggered' | 'task_completed' | 'task_overdue' | 'task_missed' | 'popup_ignored' | 'in_app' | 'email' | 'call';
  escalationLevel?: number;
}

export interface ReminderSummary {
  totalPopups: number;
  completedPopups: number;
  pendingPopups: number;
  ignoredPopups: number;
  snoozedPopups: number;
  totalEmails: number;
  sentEmails: number;
  pendingEmails: number;
  failedEmails: number;
  totalCalls: number;
  completedCalls: number;
  pendingCalls: number;
  failedCalls: number;
  cancelledReminders: number;
  nextReminderAt: string | null;
  nextReminderChannel: 'in_app' | 'email' | 'call' | null;
}

export function computeReminderSummary(reminderSchedule: ReminderItem[]): ReminderSummary {
  const popups = reminderSchedule.filter(r => r.channel === 'in_app');
  const emails = reminderSchedule.filter(r => r.channel === 'email');
  const calls = reminderSchedule.filter(r => r.channel === 'call');

  const completedPopups = popups.filter(r => r.status !== 'pending' && r.status !== 'cancelled').length;
  const pendingPopups = popups.filter(r => r.status === 'pending').length;
  const ignoredPopups = popups.filter(r => r.status === 'ignored').length;
  const snoozedPopups = popups.filter(r => r.status === 'snoozed').length;

  const sentEmails = emails.filter(r => r.status === 'sent' || r.status === 'completed').length;
  const pendingEmails = emails.filter(r => r.status === 'pending').length;
  const failedEmails = emails.filter(r => r.status === 'failed').length;

  const completedCalls = calls.filter(r => r.status === 'completed').length;
  const pendingCalls = calls.filter(r => r.status === 'pending').length;
  const failedCalls = calls.filter(r => r.status === 'failed' || r.status === 'partial_success' || r.realCallStatus === 'failed').length;

  const cancelledReminders = reminderSchedule.filter(r => r.status === 'cancelled').length;

  // Find next reminder: pending reminders sorted chronologically
  const pendingReminders = reminderSchedule
    .filter(r => r.status === 'pending' && r.scheduledAt)
    .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());

  const nextRem = pendingReminders[0] || null;

  return {
    totalPopups: popups.length,
    completedPopups,
    pendingPopups,
    ignoredPopups,
    snoozedPopups,
    totalEmails: emails.length,
    sentEmails,
    pendingEmails,
    failedEmails,
    totalCalls: calls.length,
    completedCalls,
    pendingCalls,
    failedCalls,
    cancelledReminders,
    nextReminderAt: nextRem ? nextRem.scheduledAt || null : null,
    nextReminderChannel: nextRem ? nextRem.channel || null : null
  };
}

export interface StuckGuide {
  id: string;
  generatedAt: string;
  guideText: string;
}

export type AccountabilityStatus =
  | 'not_configured'
  | 'configured'
  | 'eligible'
  | 'calling'
  | 'called'
  | 'cancelled'
  | 'skipped'
  | 'failed';

export interface AccountabilityConfig {
  enabled: boolean;
  contactName: string;
  contactPhone: string;
  consentConfirmed: boolean;
  ignoredReminderThreshold: 3 | 4;
  finalCallMinutesBeforeDeadline: 30 | 15 | 10;
  channel: 'call';
  status: AccountabilityStatus;
  lastCheckedAt: string | null;
  escalatedAt: string | null;
  escalationCallSid: string | null;
  escalationReason: string;
  shareTaskName?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Mission {
  id: string;
  taskName: string;
  deadline: string; // Readable text deadline (e.g. "by 5 PM today")
  deadlineTime: number; // Target timestamp (milliseconds)
  intent: string; // Extracted user intent/emotional core
  priority: 'low' | 'medium' | 'high' | 'critical' | 'Critical' | 'High' | 'Medium' | 'Low';
  riskScore: number; // 1 to 100
  blockers: string[];
  rescuePlan: string[];
  reminderSchedule: ReminderItem[];
  reminderSummary?: ReminderSummary;
  status: 'active' | 'completed' | 'overdue' | 'cancelled';
  createdAt: string;
  completedAt: string | null;
  overdueAt?: string | null;
  cancelledAt?: string | null;
  missedAt?: string | null;
  stuckGuides: StuckGuide[];
  currentSnoozesCount: number;
  completedSteps?: boolean[];
  
  // Smart Task Intelligence fields
  description?: string;
  category?: string;
  subCategory?: string;
  dueDate?: string;
  dueTime?: string;
  timeBlock?: 'Morning' | 'Afternoon' | 'Evening' | 'Tonight' | 'Anytime Today' | 'This Week' | 'Future' | 'Overdue';
  recurrence?: 'None' | 'Daily' | 'Weekly' | 'Monthly' | 'Custom';
  templateId?: string;
  reminderType?: string;
  actionPlan?: string[];
  suggestedReminderPlan?: any[];
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending' | 'failed';
  accountability?: AccountabilityConfig;
  source?: 'manual' | 'template' | 'gemini' | string;
  sourceTemplateId?: string;
  sourceTemplateName?: string;

  // New precise timing fields
  timezone?: string;
  hasExactTime?: boolean;
  timeWasInferred?: boolean;

  // New criticalness fields for Phase 2
  criticalness?: 'low' | 'medium' | 'high' | 'critical' | 'Critical' | 'High' | 'Medium' | 'Low';
  criticalnessReason?: string;
  criticalnessSource?: 'explicit_user_intent' | 'task_consequence' | 'default' | 'manual_user_edit' | 'template';
  criticalnessLocked?: boolean;
  latestAgentRecommendation?: {
    recommendationId: string;
    agentState: string;
    summary: string;
    recommendedAction: string;
    nextBestStep: string;
    source: string;
    createdAt: string;
    evidence?: string[];
    reasoning?: string[];
    confidence?: number;
    reminderPlanAdvice?: {
      action: 'keep' | 'reduce' | 'escalate' | 'pause' | 'cancel' | 'add';
      reason: string;
      suggestedChanges: string[];
    };
    shouldEscalate?: boolean;
    shouldCall?: boolean;
    shouldEmail?: boolean;
    shouldPause?: boolean;
    userFriendlyMessage?: string;
  };
}

export interface CustomCategory {
  id: string; // categoryId
  name: string;
  type: 'custom';
  createdAt: string;
  updatedAt: string;
}

export type TemplateRecurrenceType = 'manual' | 'daily' | 'weekdays' | 'weekly';
export type TemplateStepTimeMode = 'fixed_time' | 'day_offset';
export type TemplateReminderProfile = 'gentle' | 'normal' | 'strong';

export interface TemplateItem {
  stepId?: string;
  title: string;
  description?: string;
  timeMode?: TemplateStepTimeMode;
  fixedTime?: string;
  dayOffset?: number;
  category?: string;
  priority?: string;
  criticalness?: string;
  reminderProfile?: TemplateReminderProfile;
  order?: number;

  // Backward-compatible fields from the older blueprint UI.
  dueTime?: string;
  timeBlock?: string;
  recurrence?: string;
}

export interface Template {
  id: string; // templateId
  templateId?: string;
  userId?: string;
  name?: string;
  templateName: string;
  category: string;
  description: string;
  defaultPriority?: string;
  defaultCriticalness?: string;
  recurrenceType?: TemplateRecurrenceType;
  steps?: TemplateItem[];
  items: TemplateItem[];
  createdAt: string;
  updatedAt: string;
  lastAppliedAt?: string | null;
  lastAppliedTargetDate?: string | null;
  isActive?: boolean;
}

export interface AppSettings {
  userName: string;
  voiceGender: 'male' | 'female' | 'synthetic';
  fastMode: boolean; // Demo Fast Mode: minutes/hours are treated as seconds
  alarmTone: 'tactical_alarm' | 'gentle_pulse' | 'voice_alert';
  enableHaptic: boolean;
  contactEmail: string;
  contactPhone: string;
}

export interface SystemInsights {
  completedCount: number;
  missedCount: number;
  ignoredRemindersCount: number;
  commonBlockers: { blocker: string; count: number }[];
  aiRecommendation: string;
}
