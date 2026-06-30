import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  User as FirebaseUser,
  onAuthStateChanged
} from 'firebase/auth';
import { 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc,
  collection, 
  query, 
  where, 
  getDocs, 
  addDoc, 
  deleteDoc, 
  Timestamp,
  orderBy
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { Mission, AppSettings, ReminderItem, CustomCategory, Template, ReminderSummary, AccountabilityConfig, computeReminderSummary } from './types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

let onQuotaExceededCallback: (() => void) | null = null;
let localFallbackActive = false;

export function isLocalFallbackActive(): boolean {
  return localFallbackActive;
}

export function setLocalFallbackActive(active: boolean) {
  localFallbackActive = active;
}

export function checkFallback() {
  if (localFallbackActive) {
    throw new Error("Quota exceeded fallback engaged.");
  }
}

export function registerQuotaExceededCallback(callback: () => void) {
  onQuotaExceededCallback = callback;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMsg = error instanceof Error ? error.message : String(error);
  const errCode = (error as any)?.code || '';
  const isQuota = errMsg.toLowerCase().includes('quota') ||
                  errMsg.toLowerCase().includes('exceeded') ||
                  errMsg.toLowerCase().includes('exhausted') ||
                  errCode.toLowerCase().includes('resource-exhausted') ||
                  errCode.toLowerCase().includes('exhausted') ||
                  String(error).toLowerCase().includes('quota') ||
                  String(error).toLowerCase().includes('exhausted');

  if (isQuota) {
    localFallbackActive = true;
    if (onQuotaExceededCallback) {
      try {
        onQuotaExceededCallback();
      } catch (e) {
        console.error('Error invoking quota callback', e);
      }
    }
  }

  if (localFallbackActive) {
    console.warn('Firestore Operation Bypassed (Local Fallback Engaged):', errMsg);
    throw new Error("Quota exceeded fallback engaged.");
  }

  const errInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Let's check if the firebase initialization has valid parameters or if config is missing
export function isFirebaseConfigured(): boolean {
  try {
    return !!auth.app.options.apiKey && auth.app.options.apiKey !== "";
  } catch (err) {
    return false;
  }
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  pushEnabled: boolean;
  emailEnabled: boolean;
  callEscalationEnabled: boolean;
  timezone: string;
  createdAt: string;
}

export interface FirestoreReminder {
  reminderId: string;
  missionId: string;
  taskId?: string;
  userId: string;
  scheduledAt: string;
  channel: 'in_app' | 'popup' | 'email' | 'call';
  type?: ReminderItem['type'];
  message: string;
  status: ReminderItem['status'];
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string | null;
  sentAt?: string | null;
  triggeredAt?: string | null;
}

export interface FirestoreEvent {
  eventId: string;
  missionId: string;
  taskId: string;
  userId: string;
  reminderId: string | null;
  type: string;
  title: string;
  description: string;
  metadata: any;
  createdAt: string;
}

export interface FirestoreInsights {
  userId: string;
  completionRate: number;
  commonBlocker: string;
  bestWorkingWindow: string;
  recommendation: string;
}

export interface AccountabilityEscalationRecord {
  escalationId: string;
  userId: string;
  taskId: string;
  contactName: string;
  contactPhone: string;
  channel: 'call';
  reason: string;
  ignoredReminderCount: number;
  timeRemainingMinutes: number;
  status: 'triggered' | 'completed' | 'failed' | 'cancelled' | 'skipped';
  callSid: string | null;
  createdAt: string;
  completedAt: string | null;
  failedAt: string | null;
}

function cleanUndefined<T>(obj: T): T {
  if (obj === undefined) {
    return null as any;
  }
  if (obj === null) {
    return null as any;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => cleanUndefined(item)) as any;
  }
  if (typeof obj === 'object') {
    const proto = Object.getPrototypeOf(obj);
    if (proto !== null && proto !== Object.prototype) {
      return obj;
    }
    const cleaned: any = {};
    for (const key of Object.keys(obj)) {
      const val = (obj as any)[key];
      if (val !== undefined) {
        cleaned[key] = cleanUndefined(val);
      }
    }
    return cleaned;
  }
  return obj;
}

const normalizeAccountabilityForFirestore = (
  accountability?: Partial<AccountabilityConfig> | null,
  fallbackCreatedAt?: string
): AccountabilityConfig => {
  const nowIso = new Date().toISOString();
  const enabled = !!accountability?.enabled;
  return {
    enabled,
    contactName: accountability?.contactName || '',
    contactPhone: accountability?.contactPhone || '',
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
    lastCheckedAt: accountability?.lastCheckedAt || null,
    escalatedAt: accountability?.escalatedAt || null,
    escalationCallSid: accountability?.escalationCallSid || null,
    escalationReason: accountability?.escalationReason || '',
    shareTaskName: !!accountability?.shareTaskName,
    createdAt: accountability?.createdAt || fallbackCreatedAt || nowIso,
    updatedAt: accountability?.updatedAt || nowIso
  };
};

// 1. Get or Create User Profile in Firestore
export async function getOrCreateUserProfile(user: FirebaseUser, initialName?: string): Promise<UserProfile> {
  checkFallback();
  try {
    const userDocRef = doc(db, 'users', user.uid);
    const docSnap = await getDoc(userDocRef);

    if (docSnap.exists()) {
      return docSnap.data() as UserProfile;
    } else {
      const profile: UserProfile = {
        uid: user.uid,
        name: initialName || user.displayName || user.email?.split('@')[0] || 'Remindly User',
        email: user.email || '',
        phone: '',
        pushEnabled: true,
        emailEnabled: true,
        callEscalationEnabled: false,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        createdAt: new Date().toISOString()
      };
      await setDoc(userDocRef, profile);
      return profile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    throw error;
  }
}

// 1.1 Check if User Profile exists in Firestore
export async function checkUserProfileExists(uid: string): Promise<boolean> {
  checkFallback();
  try {
    const userDocRef = doc(db, 'users', uid);
    const docSnap = await getDoc(userDocRef);
    return docSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    throw error;
  }
}

// 1.2 Get User Profile by UID
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  checkFallback();
  try {
    const userDocRef = doc(db, 'users', uid);
    const docSnap = await getDoc(userDocRef);
    if (docSnap.exists()) {
      return docSnap.data() as UserProfile;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    throw error;
  }
}

// 1.3 Create User Profile
export async function createUserProfile(profile: UserProfile): Promise<void> {
  checkFallback();
  try {
    const userDocRef = doc(db, 'users', profile.uid);
    await setDoc(userDocRef, cleanUndefined(profile));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${profile.uid}`);
    throw error;
  }
}

// 2. Update User Profile in Firestore
export async function updateUserProfile(uid: string, data: Partial<UserProfile>): Promise<void> {
  checkFallback();
  try {
    const userDocRef = doc(db, 'users', uid);
    await updateDoc(userDocRef, cleanUndefined(data));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    throw error;
  }
}

// 3. Save Mission to Firestore (And its associated reminders, events & insights)
export async function saveMissionToFirestore(userId: string, mission: Mission): Promise<void> {
  checkFallback();
  const taskId = mission.id;
  const missionDocRef = doc(db, 'missions', taskId);
  const taskDocRef = doc(db, 'tasks', taskId);
  
  try {
    const summary = computeReminderSummary(mission.reminderSchedule || []);
    const nowIso = new Date().toISOString();
    const createdAt = mission.createdAt || nowIso;

    const formattedSchedule = (mission.reminderSchedule || []).map((r, index) => {
      const channel = r.channel || ((r.type === 'email_sent' || r.type === 'email_simulated') ? 'email' : r.type === 'call_triggered' ? 'call' : 'in_app');
      const offsetMinutes = Number.isFinite(r.triggerTimeOffsetMinutes)
        ? r.triggerTimeOffsetMinutes
        : 0;
      const fallbackScheduledAt = Number.isFinite(new Date(createdAt).getTime())
        ? new Date(new Date(createdAt).getTime() + offsetMinutes * 60 * 1000).toISOString()
        : nowIso;
      return {
        id: r.id || `rem-${taskId}-${index}`,
        taskId: r.taskId || taskId,
        userId: userId,
        channel: channel,
        stage: r.stage || r.escalationLevel || (channel === 'call' ? 'Call' : channel === 'email' ? 'Email' : 'Popup'),
        scheduledAt: r.scheduledAt || fallbackScheduledAt,
        triggerTimeOffsetMinutes: offsetMinutes,
        status: r.status || 'pending',
        message: r.message || '',
        reminderReason: r.reminderReason || '',
        editable: r.editable !== undefined ? r.editable : true,
        triggeredAt: r.triggeredAt || null,
        sentAt: r.sentAt || null,
        completedAt: r.completedAt || null,
        failedAt: r.failedAt || null,
        acknowledgedAt: r.acknowledgedAt || null,
        ignoredAt: r.ignoredAt || null,
        snoozedAt: r.snoozedAt || null,
        cancelledAt: r.cancelledAt || null,
        cancellationReason: r.cancellationReason || '',
        createdAt: r.createdAt || createdAt,
        updatedAt: r.updatedAt || nowIso,
        provider: r.provider || '',
        realCall: r.realCall ?? null,
        callSid: r.callSid || null,
        failureReason: r.failureReason || '',
        twilioStatus: r.twilioStatus || '',
        syntheticCallStatus: r.syntheticCallStatus || 'not_started',
        realCallStatus: r.realCallStatus || 'not_started',
        realCallProvider: r.realCallProvider || '',
        realCallSid: r.realCallSid || r.callSid || null,
        realCallFailureReason: r.realCallFailureReason || '',
        type: r.type || (channel === 'email' ? 'email_sent' : channel === 'call' ? 'call_triggered' : 'popup_sent') // keep backward compatibility
      };
    });

    const normalizedStatus = mission.status === ('missed' as any) ? 'overdue' : mission.status;

    const docPayload = {
      id: taskId,
      missionId: taskId,
      taskId: taskId,
      userId: userId,
      title: mission.taskName,
      taskName: mission.taskName,
      description: mission.description || '',
      category: mission.category || 'Other',
      subCategory: mission.subCategory || '',
      priority: mission.priority || 'medium',
      criticalness: mission.criticalness || mission.priority || 'medium',
      criticalnessReason: mission.criticalnessReason || 'Standard importance assigned for general tasks.',
      criticalnessSource: mission.criticalnessSource || 'default',
      criticalnessLocked: mission.criticalnessLocked !== undefined ? mission.criticalnessLocked : true,
      dueDate: mission.dueDate || '',
      dueTime: mission.dueTime || '',
      timeBlock: mission.timeBlock || 'Anytime Today',
      recurrence: mission.recurrence || 'None',
      status: normalizedStatus,
      templateId: mission.templateId || '',
      reminderType: mission.reminderType || '',
      blockers: mission.blockers || [],
      rescuePlan: mission.rescuePlan || [],
      actionPlan: mission.actionPlan || mission.rescuePlan || [],
      suggestedReminderPlan: mission.reminderSchedule || [],
      reminderSchedule: formattedSchedule,
      reminderSummary: summary,
      latestAgentRecommendation: mission.latestAgentRecommendation || null,
      accountability: normalizeAccountabilityForFirestore(mission.accountability, createdAt),
      syncStatus: 'synced',
      createdAt,
      updatedAt: nowIso,
      transcript: mission.intent || '', // Using original panic dump text or emotional intent
      deadline: mission.deadline || '',
      intent: mission.intent || '',
      deadlineTime: mission.deadlineTime || (Date.now() + 60 * 60 * 1000),
      currentSnoozesCount: mission.currentSnoozesCount || 0,
      completedAt: mission.completedAt || null,
      overdueAt: mission.overdueAt || mission.missedAt || null,
      cancelledAt: mission.cancelledAt || null,
      missedAt: mission.missedAt || mission.overdueAt || null,
      stuckGuides: mission.stuckGuides || [],
      completedSteps: mission.completedSteps || [],
      timezone: mission.timezone || '',
      hasExactTime: !!mission.hasExactTime,
      timeWasInferred: !!mission.timeWasInferred,
      source: mission.source || 'manual',
      sourceTemplateId: mission.sourceTemplateId || '',
      sourceTemplateName: mission.sourceTemplateName || ''
    };

    const cleanedDocPayload = cleanUndefined(docPayload);

    // Save tasks/{taskId} first. This is the source of truth after refresh.
    await setDoc(taskDocRef, cleanedDocPayload);
    try {
      const savedTaskSnap = await getDoc(taskDocRef);
      if (savedTaskSnap.exists() && savedTaskSnap.data().userId !== userId) {
        throw new Error(`Task verification user mismatch for ${taskId}`);
      }
    } catch (readError) {
      console.warn("Non-fatal read-back verification warning:", readError);
    }

    // Mirror to missions/{taskId} only for older UI paths and compatibility.
    await setDoc(missionDocRef, cleanedDocPayload).catch(err => {
      console.warn(`Compatibility mission mirror failed for ${taskId}:`, err);
    });

    // Save each reminder to dedicated collection
    const activeReminderIds = new Set(formattedSchedule.map(r => r.id));
    for (const r of formattedSchedule) {
      const reminderDocRef = doc(db, 'reminders', r.id);
      await setDoc(reminderDocRef, cleanUndefined({
        reminderId: r.id,
        missionId: taskId,
        taskId: r.taskId || taskId,
        userId: userId,
        scheduledAt: r.scheduledAt,
        triggerTimeOffsetMinutes: r.triggerTimeOffsetMinutes,
        channel: r.channel,
        type: r.type || (r.channel === 'email' ? 'email_sent' : r.channel === 'call' ? 'call_triggered' : 'popup_sent'),
        message: r.message,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        completedAt: r.completedAt,
        sentAt: r.sentAt,
        triggeredAt: r.triggeredAt,
        failedAt: r.failedAt,
        provider: r.provider || '',
        realCall: r.realCall ?? null,
        callSid: r.callSid || null,
        failureReason: r.failureReason || '',
        twilioStatus: r.twilioStatus || '',
        syntheticCallStatus: r.syntheticCallStatus || 'not_started',
        realCallStatus: r.realCallStatus || 'not_started',
        realCallProvider: r.realCallProvider || '',
        realCallSid: r.realCallSid || r.callSid || null,
        realCallFailureReason: r.realCallFailureReason || '',
        cancellationReason: r.cancellationReason || '',
        escalationLevel: r.stage || 1,
        reminderReason: r.reminderReason
      }));
    }

    // Remove deleted reminders so stale cloud documents do not reappear on reload.
    const existingReminders = await getDocs(query(
      collection(db, 'reminders'),
      where('userId', '==', userId),
      where('missionId', '==', taskId)
    ));
    await Promise.all(
      existingReminders.docs
        .filter(reminderDoc => !activeReminderIds.has(reminderDoc.id))
        .map(reminderDoc => deleteDoc(reminderDoc.ref))
    );

    // Create an initial Event in the events collection if it does not exist
    const eventId = `evt-created-${taskId}`;
    const eventDocRef = doc(db, 'events', eventId);
    const existingEventSnap = await getDoc(eventDocRef);
    if (!existingEventSnap.exists()) {
      await setDoc(eventDocRef, {
        eventId: eventId,
        missionId: taskId,
        taskId,
        userId: userId,
        type: 'task_created',
        title: 'Task created',
        description: `Reminder flight plan established for '${mission.taskName}'. Deadline: ${mission.deadline || 'not set'}.`,
        createdAt: new Date().toISOString()
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tasks/${mission.id}`);
  }
}

// 4. Update Mission Status in Firestore
export async function updateMissionStatusInFirestore(userId: string, missionId: string, status: 'active' | 'completed' | 'overdue' | 'cancelled', extraData: any = {}): Promise<void> {
  checkFallback();
  const missionDocRef = doc(db, 'missions', missionId);
  const taskDocRef = doc(db, 'tasks', missionId);
  try {
    const payload = cleanUndefined({
      status: status,
      updatedAt: new Date().toISOString(),
      ...extraData
    });
    await updateDoc(taskDocRef, payload);
    await updateDoc(missionDocRef, payload).catch(err => {
      console.warn(`Compatibility mission status mirror failed for ${missionId}:`, err);
    });

    // Log transition event
    const eventId = `evt-status-${missionId}-${Date.now()}`;
    const eventDocRef = doc(db, 'events', eventId);
    await setDoc(eventDocRef, cleanUndefined({
      eventId: eventId,
      missionId: missionId,
      taskId: missionId,
      userId: userId,
      type: `task_${status}`,
      title: `Task ${status}`,
      description: `Task status updated to ${status.toUpperCase()}.`,
      createdAt: new Date().toISOString()
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tasks/${missionId}`);
  }
}

// 5. Update a Reminder Status in Firestore
export async function updateReminderStatusInFirestore(
  reminderId: string,
  status: ReminderItem['status'],
  extraData: Partial<ReminderItem> = {},
  passedTaskId?: string | null
): Promise<void> {
  checkFallback();
  const reminderDocRef = doc(db, 'reminders', reminderId);
  try {
    const nowIso = new Date().toISOString();
    const isFinishedStatus = status !== 'pending' && status !== 'cancelled' && status !== 'snoozed';
    
    // 1. Update the individual reminder document in the 'reminders' collection
    const reminderPayload = {
      status,
      updatedAt: nowIso,
      ...(isFinishedStatus ? {
        completedAt: extraData.completedAt || nowIso,
        triggeredAt: extraData.triggeredAt || nowIso
      } : {}),
      ...extraData
    };
    await updateDoc(reminderDocRef, reminderPayload);

    // 2. Identify the taskId/missionId
    let taskId = passedTaskId;
    if (!taskId) {
      const snap = await getDoc(reminderDocRef);
      if (snap.exists()) {
        const data = snap.data();
        taskId = data.taskId || data.missionId;
      }
    }

    // 3. Update the reminderSchedule inside tasks/{taskId} first, then mirror missions/{taskId}
    if (taskId) {
      const taskDocRef = doc(db, 'tasks', taskId);
      const missionDocRef = doc(db, 'missions', taskId);

      const taskSnap = await getDoc(taskDocRef);
      const missionSnap = taskSnap.exists() ? null : await getDoc(missionDocRef);
      const sourceSnap = taskSnap.exists() ? taskSnap : missionSnap;
      if (sourceSnap?.exists()) {
        const taskData = sourceSnap.data();
        const currentSchedule: any[] = taskData.reminderSchedule || [];
        
        let found = false;
        const updatedSchedule = currentSchedule.map((rem: any) => {
          if (rem.id === reminderId || rem.reminderId === reminderId) {
            found = true;
            return {
              ...rem,
              status,
              updatedAt: nowIso,
              ...(isFinishedStatus ? {
                completedAt: extraData.completedAt || nowIso,
                triggeredAt: extraData.triggeredAt || nowIso
              } : {}),
              ...extraData
            };
          }
          return rem;
        });

        if (found) {
          const payload = {
            reminderSchedule: updatedSchedule,
            reminderSummary: computeReminderSummary(updatedSchedule as ReminderItem[]),
            updatedAt: nowIso
          };
          if (taskSnap.exists()) {
            await updateDoc(taskDocRef, payload);
          }
          await updateDoc(missionDocRef, payload).catch(err => {
            console.warn(`Compatibility mission reminder mirror failed for ${taskId}:`, err);
          });
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reminders/${reminderId}`);
  }
}

const normalizeReminderFromFirestore = (
  remData: any,
  idx: number,
  userId: string,
  taskId: string,
  createdAt: string
): ReminderItem => {
  const channel = remData.channel === 'popup' ? 'in_app' : (remData.channel || 'in_app');
  return {
    id: remData.id || remData.reminderId || `rem-${taskId}-${idx}`,
    taskId: remData.taskId || remData.missionId || taskId,
    userId,
    channel,
    stage: remData.stage || remData.escalationLevel || (channel === 'call' ? 'Call' : channel === 'email' ? 'Email' : 'Popup'),
    scheduledAt: remData.scheduledAt || createdAt,
    triggerTimeOffsetMinutes: Number.isFinite(remData.triggerTimeOffsetMinutes)
      ? remData.triggerTimeOffsetMinutes
      : 0,
    status: remData.status || 'pending',
    message: remData.message || '',
    reminderReason: remData.reminderReason || '',
    editable: remData.editable !== undefined ? remData.editable : true,
    triggeredAt: remData.triggeredAt || null,
    sentAt: remData.sentAt || null,
    completedAt: remData.completedAt || null,
    failedAt: remData.failedAt || null,
    acknowledgedAt: remData.acknowledgedAt || null,
    ignoredAt: remData.ignoredAt || null,
    snoozedAt: remData.snoozedAt || null,
    cancelledAt: remData.cancelledAt || null,
    cancellationReason: remData.cancellationReason || '',
    createdAt: remData.createdAt || createdAt,
    updatedAt: remData.updatedAt || remData.createdAt || createdAt,
    provider: remData.provider || '',
    realCall: remData.realCall ?? undefined,
    callSid: remData.callSid || null,
    failureReason: remData.failureReason || '',
    twilioStatus: remData.twilioStatus || '',
    syntheticCallStatus: remData.syntheticCallStatus || 'not_started',
    realCallStatus: remData.realCallStatus || 'not_started',
    realCallProvider: remData.realCallProvider || '',
    realCallSid: remData.realCallSid || remData.callSid || null,
    realCallFailureReason: remData.realCallFailureReason || '',
    type: remData.type
  };
};

const mapFirestoreTaskToMission = async (
  data: any,
  userId: string,
  documentId: string
): Promise<Mission> => {
  const taskId = data.taskId || data.missionId || data.id || documentId;
  const createdAt = data.createdAt || new Date().toISOString();
  let reminderSchedule: ReminderItem[] = [];

  if (Array.isArray(data.reminderSchedule) && data.reminderSchedule.length > 0) {
    reminderSchedule = data.reminderSchedule.map((remData: any, idx: number) =>
      normalizeReminderFromFirestore(remData, idx, userId, taskId, createdAt)
    );
  } else {
    const remindersQuery = query(
      collection(db, 'reminders'),
      where('userId', '==', userId),
      where('missionId', '==', taskId)
    );
    const remindersSnapshot = await getDocs(remindersQuery);
    reminderSchedule = remindersSnapshot.docs.map((remDoc, idx) =>
      normalizeReminderFromFirestore(remDoc.data(), idx, userId, taskId, createdAt)
    );
  }

  reminderSchedule = reminderSchedule.sort((a, b) => {
    const aTime = new Date(a.scheduledAt || 0).getTime();
    const bTime = new Date(b.scheduledAt || 0).getTime();
    return aTime - bTime;
  });

  const normalizedStatus = (
    data.status === 'missed'
      ? 'overdue'
      : (data.status || 'active')
  ) as Mission['status'];

  return {
    id: taskId,
    taskName: data.taskName || data.title || 'Untitled Task',
    deadline: data.deadline || '',
    deadlineTime: data.deadlineTime || (Date.now() + 60 * 60 * 1000),
    intent: data.intent || data.transcript || data.description || '',
    priority: data.priority || 'high',
    riskScore: data.riskScore || 50,
    blockers: data.blockers || [],
    rescuePlan: data.rescuePlan || data.actionPlan || [],
    reminderSchedule,
    reminderSummary: data.reminderSummary || computeReminderSummary(reminderSchedule),
    latestAgentRecommendation: data.latestAgentRecommendation || undefined,
    status: normalizedStatus,
    createdAt,
    completedAt: data.completedAt || null,
    overdueAt: data.overdueAt || data.missedAt || null,
    cancelledAt: data.cancelledAt || null,
    missedAt: data.missedAt || data.overdueAt || null,
    stuckGuides: data.stuckGuides || [],
    currentSnoozesCount: data.currentSnoozesCount || 0,
    completedSteps: data.completedSteps || [],
    description: data.description || '',
    category: data.category || 'Other',
    subCategory: data.subCategory || '',
    dueDate: data.dueDate || '',
    dueTime: data.dueTime || '',
    timeBlock: data.timeBlock || 'Anytime Today',
    recurrence: data.recurrence || 'None',
    templateId: data.templateId || '',
    reminderType: data.reminderType || '',
    actionPlan: data.actionPlan || data.rescuePlan || [],
    suggestedReminderPlan: data.suggestedReminderPlan || [],
    updatedAt: data.updatedAt || createdAt,
    accountability: normalizeAccountabilityForFirestore(data.accountability, createdAt),
    timezone: data.timezone || '',
    hasExactTime: !!data.hasExactTime,
    timeWasInferred: !!data.timeWasInferred,
    criticalness: data.criticalness || data.priority || 'Medium',
    criticalnessReason: data.criticalnessReason || 'Standard importance assigned for general tasks.',
    criticalnessSource: data.criticalnessSource || 'default',
    criticalnessLocked: data.criticalnessLocked !== undefined ? data.criticalnessLocked : true,
    syncStatus: data.syncStatus || 'synced',
    source: data.source || (data.sourceTemplateId ? 'template' : 'manual'),
    sourceTemplateId: data.sourceTemplateId || data.templateId || '',
    sourceTemplateName: data.sourceTemplateName || ''
  };
};

// 6. Retrieve tasks from Firestore. tasks/{taskId} is the source of truth;
// missions/{taskId} is only a compatibility fallback for older saved data.
export async function getMissionsFromFirestore(userId: string): Promise<Mission[]> {
  checkFallback();
  try {
    const tasksQuery = query(
      collection(db, 'tasks'),
      where('userId', '==', userId)
    );
    const tasksSnapshot = await getDocs(tasksQuery);
    const missionsSnapshot = await getDocs(query(
      collection(db, 'missions'),
      where('userId', '==', userId)
    ));

    const result: Mission[] = [];
    const loadedTaskIds = new Set<string>();
    for (const document of tasksSnapshot.docs) {
      const data = document.data();
      if (data.userId !== userId) continue;
      const mission = await mapFirestoreTaskToMission(data, userId, document.id);
      loadedTaskIds.add(mission.id);
      result.push(mission);
    }

    for (const document of missionsSnapshot.docs) {
      const data = document.data();
      if (data.userId !== userId) continue;
      const missionId = data.taskId || data.missionId || data.id || document.id;
      if (loadedTaskIds.has(missionId)) continue;
      result.push(await mapFirestoreTaskToMission(data, userId, document.id));
    }

    return result.sort((a, b) => {
      const createdDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (createdDiff !== 0) return createdDiff;
      return (a.deadlineTime || 0) - (b.deadlineTime || 0);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'tasks');
    return [];
  }
}

export async function getMissionFromFirestore(userId: string, taskId: string): Promise<Mission | null> {
  checkFallback();
  try {
    const taskSnap = await getDoc(doc(db, 'tasks', taskId));
    if (taskSnap.exists() && taskSnap.data().userId === userId) {
      return await mapFirestoreTaskToMission(taskSnap.data(), userId, taskSnap.id);
    }

    const missionSnap = await getDoc(doc(db, 'missions', taskId));
    if (missionSnap.exists() && missionSnap.data().userId === userId) {
      return await mapFirestoreTaskToMission(missionSnap.data(), userId, missionSnap.id);
    }

    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `tasks/${taskId}`);
    return null;
  }
}

// --- CUSTOM CATEGORIES OPERATIONS ---
export async function getCustomCategories(userId: string): Promise<CustomCategory[]> {
  checkFallback();
  try {
    const q = query(collection(db, 'categories'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map(doc => {
      const data = doc.data();
      return {
        id: data.categoryId || doc.id,
        name: data.name,
        type: 'custom',
        createdAt: data.createdAt,
        updatedAt: data.updatedAt
      } as CustomCategory;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'categories');
    return [];
  }
}

export async function saveCustomCategory(userId: string, category: CustomCategory): Promise<void> {
  checkFallback();
  try {
    const docRef = doc(db, 'categories', category.id);
    await setDoc(docRef, {
      categoryId: category.id,
      userId,
      name: category.name,
      type: 'custom',
      createdAt: category.createdAt,
      updatedAt: category.updatedAt
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `categories/${category.id}`);
  }
}

export async function deleteCustomCategory(userId: string, categoryId: string): Promise<void> {
  checkFallback();
  try {
    const docRef = doc(db, 'categories', categoryId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `categories/${categoryId}`);
  }
}

// --- TEMPLATES OPERATIONS ---
const mapFirestoreTemplate = (data: any, docId: string, userId: string): Template => {
  const templateId = data.templateId || data.id || docId;
  const steps = Array.isArray(data.steps)
    ? data.steps
    : Array.isArray(data.items)
      ? data.items.map((item: any, index: number) => ({
          stepId: item.stepId || `step-${templateId}-${index}`,
          title: item.title || `Step ${index + 1}`,
          description: item.description || '',
          timeMode: item.timeMode || 'fixed_time',
          fixedTime: item.fixedTime || item.dueTime || '12:00',
          dayOffset: Number.isFinite(Number(item.dayOffset)) ? Number(item.dayOffset) : 0,
          priority: item.priority || data.defaultPriority || 'medium',
          criticalness: item.criticalness || data.defaultCriticalness || 'Medium',
          reminderProfile: item.reminderProfile || 'normal',
          order: item.order ?? index
        }))
      : [];

  return {
    id: templateId,
    templateId,
    userId: data.userId || userId,
    name: data.name || data.templateName || 'Untitled Template',
    templateName: data.templateName || data.name || 'Untitled Template',
    category: data.category || 'Other',
    description: data.description || '',
    defaultPriority: data.defaultPriority || 'medium',
    defaultCriticalness: data.defaultCriticalness || 'Medium',
    recurrenceType: data.recurrenceType || 'manual',
    steps,
    items: Array.isArray(data.items) && data.items.length > 0 ? data.items : steps,
    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: data.updatedAt || data.createdAt || new Date().toISOString(),
    lastAppliedAt: data.lastAppliedAt || null,
    lastAppliedTargetDate: data.lastAppliedTargetDate || null,
    isActive: data.isActive !== false
  };
};

export async function getTemplates(userId: string): Promise<Template[]> {
  checkFallback();
  try {
    const q = query(collection(db, 'templates'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs
      .map(templateDoc => mapFirestoreTemplate(templateDoc.data(), templateDoc.id, userId))
      .filter(template => template.isActive !== false)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'templates');
    return [];
  }
}

export async function saveTemplate(userId: string, template: Template): Promise<void> {
  checkFallback();
  try {
    const docRef = doc(db, 'templates', template.id);
    const templateName = template.name || template.templateName;
    const steps = template.steps || template.items || [];
    await setDoc(docRef, {
      templateId: template.id,
      userId,
      name: templateName,
      templateName,
      category: template.category || 'Other',
      description: template.description || '',
      defaultPriority: template.defaultPriority || 'medium',
      defaultCriticalness: template.defaultCriticalness || 'Medium',
      recurrenceType: template.recurrenceType || 'manual',
      steps,
      items: steps,
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
      lastAppliedAt: template.lastAppliedAt || null,
      lastAppliedTargetDate: template.lastAppliedTargetDate || null,
      isActive: template.isActive !== false
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `templates/${template.id}`);
  }
}

export async function deleteTemplate(userId: string, templateId: string): Promise<void> {
  checkFallback();
  try {
    const docRef = doc(db, 'templates', templateId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `templates/${templateId}`);
  }
}

// 7. Get Events from Firestore
export async function getEventsFromFirestore(userId: string): Promise<FirestoreEvent[]> {
  checkFallback();
  try {
    const eventsQuery = query(
      collection(db, 'events'),
      where('userId', '==', userId)
    );
    const querySnapshot = await getDocs(eventsQuery);
    return querySnapshot.docs.map(d => d.data() as FirestoreEvent)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'events');
    return [];
  }
}

export async function getAccountabilityEscalationsForTask(
  userId: string,
  taskId: string
): Promise<AccountabilityEscalationRecord[]> {
  checkFallback();
  try {
    const escalationQuery = query(
      collection(db, 'accountabilityEscalations'),
      where('userId', '==', userId),
      where('taskId', '==', taskId)
    );
    const querySnapshot = await getDocs(escalationQuery);
    return querySnapshot.docs
      .map(d => d.data() as AccountabilityEscalationRecord)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'accountabilityEscalations');
    return [];
  }
}

export async function saveAccountabilityEscalationToFirestore(
  escalation: AccountabilityEscalationRecord
): Promise<void> {
  checkFallback();
  try {
    const escalationDocRef = doc(db, 'accountabilityEscalations', escalation.escalationId);
    await setDoc(escalationDocRef, escalation);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `accountabilityEscalations/${escalation.escalationId}`);
  }
}

// 8. Get or Compute Insights in Firestore
export async function getOrComputeInsightsInFirestore(userId: string, missions: Mission[]): Promise<FirestoreInsights> {
  const completed = missions.filter(m => m.status === 'completed').length;
  const total = missions.length;
  const rate = total > 0 ? Math.round((completed / total) * 100) : 100;

  // Extract most common blocker
  const blockerMap: Record<string, number> = {};
  missions.forEach(m => m.blockers.forEach(b => {
    blockerMap[b] = (blockerMap[b] || 0) + 1;
  }));
  const commonBlocker = Object.keys(blockerMap).reduce((a, b) => blockerMap[a] > blockerMap[b] ? a : b, 'None identified yet');

  const recommendation = rate < 50 
    ? "Critical level warning: High rate of deadline failures detected. Recommend shorter 5-minute action intervals and manual alarm phone cascades immediately."
    : "Excellent progress. Your momentum is exceptional when breaking large payloads down to smaller pieces.";

  const newInsights: FirestoreInsights = {
    userId,
    completionRate: rate,
    commonBlocker,
    bestWorkingWindow: "9:00 AM - 11:30 AM (Peak Focus)",
    recommendation
  };

  if (localFallbackActive) {
    return newInsights;
  }

  try {
    const insightsDocRef = doc(db, 'insights', userId);
    await setDoc(insightsDocRef, newInsights);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `insights/${userId}`);
  }
  return newInsights;
}

// 9. Add custom event to Firestore with deduplication check and full metadata
export async function logCustomEvent(
  userId: string,
  missionId: string,
  type: string,
  description: string,
  reminderId?: string | null,
  title?: string | null,
  metadata?: any
): Promise<void> {
  checkFallback();
  try {
    const finalReminderId = reminderId || null;
    
    // 1. Deduplication check: if reminderId and type are specified, check if this event already exists
    if (finalReminderId) {
      const q = query(
        collection(db, 'events'),
        where('userId', '==', userId),
        where('reminderId', '==', finalReminderId),
        where('type', '==', type)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        // Event already exists! Stop to prevent duplicates.
        return;
      }
    }

    const eventId = `evt-${type}-${Date.now()}`;
    const eventDocRef = doc(db, 'events', eventId);
    
    let finalTitle = title;
    if (!finalTitle) {
      if (type.includes('snooze') || type.includes('snoozed')) finalTitle = 'Reminder Snoozed';
      else if (type.includes('acknowledge') || type.includes('acknowledged')) finalTitle = 'Task Acknowledged';
      else if (type.includes('stuck')) finalTitle = 'User Clicked I\'m Stuck';
      else if (type.includes('done') || type.includes('completed')) finalTitle = 'Task Completed';
      else if (type.includes('created')) finalTitle = 'Task Created';
      else if (type.includes('edited') || type.includes('updated')) finalTitle = 'Reminder Plan Edited';
      else if (type.includes('email')) finalTitle = 'Email Sent';
      else if (type.includes('call')) finalTitle = 'Call Completed';
      else if (type.includes('popup_ignored')) finalTitle = 'Popup Ignored';
      else finalTitle = 'User Action';
    }

    await setDoc(eventDocRef, {
      eventId,
      missionId,
      taskId: missionId,
      userId,
      reminderId: finalReminderId,
      type,
      title: finalTitle,
      description,
      metadata: metadata || {},
      createdAt: new Date().toISOString()
    });
  } catch (err) {
    console.error("Failed to log custom event:", err);
    try {
      handleFirestoreError(err, OperationType.WRITE, `events`);
    } catch (_) {}
  }
}

// 10. Save Agent Recommendation History and Update Task
export async function saveAgentRecommendation(
  userId: string,
  taskId: string,
  rec: any,
  source: 'gemini' | 'local_fallback' | 'local_agent',
  autoApplied: boolean = false
): Promise<void> {
  checkFallback();
  try {
    const recommendationId = rec.recommendationId || `rec-${Date.now()}`;
    const docRef = doc(db, 'agentRecommendations', recommendationId);
    const evidence = rec.evidence || rec.reasoning || [];
    const createdAt = rec.createdAt || new Date().toISOString();
    
    const payload = {
      recommendationId,
      userId,
      taskId,
      source,
      agentState: rec.agentState || 'unclear',
      confidence: rec.confidence || 0.5,
      summary: rec.summary || '',
      reasoning: rec.reasoning || evidence,
      evidence,
      recommendedAction: rec.recommendedAction || '',
      nextBestStep: rec.nextBestStep || '',
      reminderPlanAdvice: rec.reminderPlanAdvice || { action: 'keep', reason: '', suggestedChanges: [] },
      shouldEscalate: rec.shouldEscalate || false,
      shouldCall: rec.shouldCall || false,
      shouldEmail: rec.shouldEmail || false,
      shouldPause: rec.shouldPause || false,
      userFriendlyMessage: rec.userFriendlyMessage || '',
      debugStatus: rec.debugStatus || '',
      debug: rec.debug || null,
      autoApplied,
      applied: false,
      createdAt
    };
    
    // Save in agentRecommendations collection
    await setDoc(docRef, payload);
    
    // Update the specific task in both 'tasks' and 'missions'
    const taskDocRef = doc(db, 'tasks', taskId);
    const missionDocRef = doc(db, 'missions', taskId);
    
    const updatePayload = {
      latestAgentRecommendation: {
        recommendationId,
        agentState: rec.agentState || 'unclear',
        summary: rec.summary || '',
        recommendedAction: rec.recommendedAction || '',
        nextBestStep: rec.nextBestStep || '',
        source,
        createdAt: payload.createdAt,
        reasoning: rec.reasoning || evidence,
        evidence,
        confidence: rec.confidence || 0.5,
        reminderPlanAdvice: rec.reminderPlanAdvice || { action: 'keep', reason: '', suggestedChanges: [] },
        shouldEscalate: rec.shouldEscalate || false,
        shouldCall: rec.shouldCall || false,
        shouldEmail: rec.shouldEmail || false,
        shouldPause: rec.shouldPause || false,
        userFriendlyMessage: rec.userFriendlyMessage || '',
        debugStatus: rec.debugStatus || '',
        debug: rec.debug || null
      }
    };
    
    await updateDoc(missionDocRef, updatePayload).catch(() => {});
    await updateDoc(taskDocRef, updatePayload).catch(() => {});
  } catch (error) {
    console.error("Failed to save agent recommendation:", error);
    try {
      handleFirestoreError(error, OperationType.WRITE, `agentRecommendations/${taskId}`);
    } catch (_) {}
  }
}

// 11. Retrieve Recommendation History for a Task
export async function getAgentRecommendations(userId: string, taskId: string): Promise<any[]> {
  checkFallback();
  try {
    const q = query(
      collection(db, 'agentRecommendations'),
      where('userId', '==', userId),
      where('taskId', '==', taskId)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data()).sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    console.error("Failed to get agent recommendations:", error);
    try {
      handleFirestoreError(error, OperationType.GET, `agentRecommendations`);
    } catch (_) {}
    return [];
  }
}
