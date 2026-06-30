import React, { useState, useEffect } from 'react';
import { ReminderItem, Mission, AppSettings } from '../types';
import { resolveReminderChannel } from '../extractor';
import { 
  X, 
  Plus, 
  Trash2, 
  Bell, 
  Mail, 
  Phone, 
  Clock, 
  Calendar, 
  AlertTriangle, 
  CheckCircle, 
  ShieldCheck, 
  RefreshCw,
  Info
} from 'lucide-react';

interface ReminderPlanModalProps {
  mission: Mission;
  settings: AppSettings;
  onClose: () => void;
  onSave: (
    updatedSchedule: ReminderItem[],
    options?: { close?: boolean; logMessage?: string; criticalness?: 'Low' | 'Medium' | 'High' | 'Critical' }
  ) => void | Promise<void>;
}

export default function ReminderPlanModal({
  mission,
  settings,
  onClose,
  onSave
}: ReminderPlanModalProps) {
  const [schedule, setSchedule] = useState<ReminderItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSavingNewReminder, setIsSavingNewReminder] = useState(false);
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [criticalness, setCriticalness] = useState<'Low' | 'Medium' | 'High' | 'Critical'>((mission.criticalness || 'Medium') as any);

  // For adding a new reminder
  const [newChannel, setNewChannel] = useState<'in_app' | 'email' | 'call'>('in_app');
  const [newOffset, setNewOffset] = useState<number>(10);
  const [newScheduledAtInput, setNewScheduledAtInput] = useState<string>('');
  const [newMessage, setNewMessage] = useState<string>('');
  const [newReason, setNewReason] = useState<string>('');

  const createdTime = new Date(mission.createdAt);
  const deadlineTime = new Date(mission.deadlineTime);

  const getReminderTypeForChannel = (channel: 'in_app' | 'email' | 'call'): ReminderItem['type'] => {
    if (channel === 'call') return 'call_triggered';
    if (channel === 'email') return settings.fastMode ? 'email_simulated' : 'email_sent';
    return 'popup_sent';
  };

  const getEscalationLevelForChannel = (channel: 'in_app' | 'email' | 'call') =>
    channel === 'call' ? 3 : (channel === 'email' ? 2 : 1);

  const getDefaultCopy = (channel: 'in_app' | 'email' | 'call') => {
    if (channel === 'email') {
      return {
        message: `[Escalation Email] Subject: Warning - '${mission.taskName}' check-in is due.`,
        reason: `Email dispatched to your emergency profile contacts.`
      };
    }
    if (channel === 'call') {
      return {
        message: `[Outbound Call] Synthetic prompt reminding you to tackle '${mission.taskName}'.`,
        reason: `Automated voice escalation check.`
      };
    }
    return {
      message: `Reminder: '${mission.taskName}' is pending action.`,
      reason: `Gentle check-in nudge.`
    };
  };

  const formatDateTimeLocal = (dateObj: Date) => {
    const pad = (num: number) => String(num).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    const MM = pad(dateObj.getMonth() + 1);
    const dd = pad(dateObj.getDate());
    const hh = pad(dateObj.getHours());
    const mm = pad(dateObj.getMinutes());
    return `${yyyy}-${MM}-${dd}T${hh}:${mm}`;
  };

  // Initialize
  useEffect(() => {
    const normalizedSchedule = (mission.reminderSchedule || []).map(reminder => ({
      ...reminder,
      taskId: reminder.taskId || mission.id,
      channel: resolveReminderChannel(reminder),
      scheduledAt: reminder.scheduledAt || new Date(
        createdTime.getTime() + reminder.triggerTimeOffsetMinutes * (settings.fastMode ? 1000 : 60 * 1000)
      ).toISOString(),
      createdAt: reminder.createdAt || mission.createdAt,
      updatedAt: reminder.updatedAt || reminder.createdAt || mission.createdAt,
      completedAt: reminder.completedAt ?? null,
      sentAt: reminder.sentAt ?? null
    }));
    setSchedule(JSON.parse(JSON.stringify(normalizedSchedule)));

    const totalUnits = Math.floor(
      Math.max(1, deadlineTime.getTime() - createdTime.getTime()) /
      (settings.fastMode ? 1000 : 60 * 1000)
    );
    const defaultOffset = Math.max(1, Math.min(10, totalUnits - 1));
    setNewOffset(defaultOffset);
    setNewScheduledAtInput(getAbsoluteTimeString(defaultOffset));
  }, [mission]);

  // Sync new reminder message based on channel/type
  useEffect(() => {
    if (!newMessage) {
      if (newChannel === 'in_app') {
        setNewMessage(`Reminder: '${mission.taskName}' is pending action.`);
        setNewReason(`Gentle check-in nudge.`);
      } else if (newChannel === 'email') {
        setNewMessage(`[Escalation Email] Subject: Warning — '${mission.taskName}' check-in is due.`);
        setNewReason(`Email dispatched to your emergency profile contacts.`);
      } else if (newChannel === 'call') {
        setNewMessage(`[Outbound Call] Synthetic prompt reminding you to tackle '${mission.taskName}'.`);
        setNewReason(`Automated voice escalation check.`);
      }
    }
  }, [newChannel, mission.taskName]);

  // Convert offset to absolute datetime string for local input
  const getAbsoluteTimeString = (offset: number) => {
    const factor = settings.fastMode ? 1000 : 60 * 1000;
    const ms = createdTime.getTime() + offset * factor;
    const dateObj = new Date(ms);
    return formatDateTimeLocal(dateObj);
  };

  const getReminderInputTime = (reminder: ReminderItem) => {
    const scheduledMs = reminder.scheduledAt ? new Date(reminder.scheduledAt).getTime() : NaN;
    if (Number.isFinite(scheduledMs)) {
      return formatDateTimeLocal(new Date(scheduledMs));
    }
    return getAbsoluteTimeString(reminder.triggerTimeOffsetMinutes);
  };

  // Convert absolute datetime string back to relative offset
  const getOffsetFromAbsolute = (dateTimeStr: string) => {
    if (!dateTimeStr) return 0;
    const targetMs = new Date(dateTimeStr).getTime();
    const diffMs = targetMs - createdTime.getTime();
    const factor = settings.fastMode ? 1000 : 60 * 1000;
    return Math.max(0, Math.round(diffMs / factor));
  };

  const handleUpdateReminderChannel = (id: string, channel: 'in_app' | 'email' | 'call') => {
    const nowIso = new Date().toISOString();
    setSchedule(prev => prev.map(reminder => {
      if (reminder.id !== id || reminder.status !== 'pending') return reminder;
      return {
        ...reminder,
        channel,
        type: getReminderTypeForChannel(channel),
        escalationLevel: getEscalationLevelForChannel(channel),
        updatedAt: nowIso
      };
    }));
  };

  const handleUpdateReminderTime = (id: string, dateTimeStr: string) => {
    const scheduledMs = new Date(dateTimeStr).getTime();
    if (!Number.isFinite(scheduledMs)) return;

    const nowIso = new Date().toISOString();
    const offset = getOffsetFromAbsolute(dateTimeStr);
    setSchedule(prev => prev.map(reminder => {
      if (reminder.id !== id || reminder.status !== 'pending') return reminder;
      return {
        ...reminder,
        triggerTimeOffsetMinutes: offset,
        scheduledAt: new Date(scheduledMs).toISOString(),
        updatedAt: nowIso
      };
    }).sort((a, b) => a.triggerTimeOffsetMinutes - b.triggerTimeOffsetMinutes));
  };

  // Safe validation function
  const validateReminderPlan = (items: ReminderItem[]): string | null => {
    const activeItems = items.filter(r => r.status !== 'cancelled');

    // Do not allow email and call at the exact same time.
    for (let i = 0; i < activeItems.length; i++) {
      for (let j = i + 1; j < activeItems.length; j++) {
        const itemA = activeItems[i];
        const itemB = activeItems[j];
        if (itemA.triggerTimeOffsetMinutes === itemB.triggerTimeOffsetMinutes) {
          const channelA = resolveReminderChannel(itemA);
          const channelB = resolveReminderChannel(itemB);
          if (
            (channelA === 'email' && channelB === 'call') ||
            (channelA === 'call' && channelB === 'email')
          ) {
            return `Conflict: You cannot schedule an Email and a Phone Call at the exact same time (Offset: T+${itemA.triggerTimeOffsetMinutes}).`;
          }
        }
      }
    }

    // Do not allow reminders after task completion / deadline.
    const factor = settings.fastMode ? 1000 : 60 * 1000;
    for (const r of activeItems) {
      const scheduledMs = r.scheduledAt ? new Date(r.scheduledAt).getTime() : NaN;
      const triggerTimeMs = Number.isFinite(scheduledMs)
        ? scheduledMs
        : createdTime.getTime() + r.triggerTimeOffsetMinutes * factor;
      if (triggerTimeMs >= mission.deadlineTime) {
        return `Safety Rule: Reminder at offset T+${r.triggerTimeOffsetMinutes} is scheduled after the task's final deadline (${new Date(mission.deadlineTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}).`;
      }
    }

    return null;
  };

  // Add new reminder
  const handleAddReminder = async () => {
    if (isSavingNewReminder) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    const scheduledMs = new Date(newScheduledAtInput).getTime();
    if (!Number.isFinite(scheduledMs)) {
      setErrorMessage("Choose a valid reminder time before adding it.");
      return;
    }

    const nowIso = new Date().toISOString();
    const finalOffset = getOffsetFromAbsolute(newScheduledAtInput);

    const newRem: ReminderItem = {
      id: `rem-custom-${Date.now()}`,
      taskId: mission.id,
      channel: newChannel,
      type: getReminderTypeForChannel(newChannel),
      triggerTimeOffsetMinutes: finalOffset,
      scheduledAt: new Date(scheduledMs).toISOString(),
      message: newMessage,
      reminderReason: newReason || 'User-defined custom reminder.',
      status: 'pending',
      triggeredAt: null,
      completedAt: null,
      sentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      escalationLevel: getEscalationLevelForChannel(newChannel)
    };

    const nextSchedule = [...schedule, newRem].sort((a, b) => a.triggerTimeOffsetMinutes - b.triggerTimeOffsetMinutes);
    
    const err = validateReminderPlan(nextSchedule);
    if (err) {
      setErrorMessage(err);
      return;
    }

    setSchedule(nextSchedule);
    const copy = getDefaultCopy(newChannel);
    setNewMessage(copy.message);
    setNewReason(copy.reason);
    setSuccessMessage("Successfully added to reminder schedule.");

    try {
      setIsSavingNewReminder(true);
      await onSave(nextSchedule, {
        close: false,
        logMessage: `User added a custom ${newChannel === 'in_app' ? 'popup' : newChannel} reminder to the active schedule.`
      });
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Could not save new reminder. Please try again.');
    } finally {
      setIsSavingNewReminder(false);
    }
  };

  // Delete reminder (for pending ones)
  const handleDeleteReminder = async (id: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    const item = schedule.find(r => r.id === id);
    if (!item) return;

    if (item.status !== 'pending' && item.status !== 'cancelled') {
      setErrorMessage("Cannot delete historical triggered/completed alerts.");
      return;
    }

    // Completely remove if it was custom/provisional, or mark as cancelled to maintain structure
    const nextSchedule = schedule.filter(r => r.id !== id);
    setSchedule(nextSchedule);
    setSuccessMessage("Reminder deleted from schedule.");
    try {
      await onSave(nextSchedule, {
        close: false,
        logMessage: 'User deleted a pending reminder from the active schedule.'
      });
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Could not delete reminder. Please try again.');
    }
  };

  // Save the entire updated reminder schedule
  const handleSave = async () => {
    if (isSavingPlan) return;

    setErrorMessage(null);
    const err = validateReminderPlan(schedule);
    if (err) {
      setErrorMessage(err);
      return;
    }

    try {
      setIsSavingPlan(true);
      await onSave(schedule, {
        close: true,
        logMessage: 'User saved the active reminder escalation schedule successfully.',
        criticalness: criticalness
      });
    } catch (error: any) {
      setErrorMessage(error?.message || 'Could not save reminder plan. Please try again.');
    } finally {
      setIsSavingPlan(false);
    }
  };

  const normalizedStatus = ((mission.status as any) === 'missed' ? 'overdue' : mission.status) as Mission['status'];
  const statusClass =
    normalizedStatus === 'completed'
      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
      : normalizedStatus === 'overdue'
        ? 'bg-rose-500/10 text-rose-300 border-rose-500/20'
        : normalizedStatus === 'cancelled'
          ? 'bg-slate-800 text-slate-300 border-slate-700'
          : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20';
  const dueText = mission.dueDate
    ? `${mission.dueDate}${mission.dueTime ? `, ${mission.dueTime}` : ''}`
    : mission.deadline || deadlineTime.toLocaleString();

  return (
    <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      {successMessage && (
        <div className="fixed top-5 right-5 z-[70] max-w-sm bg-emerald-500 text-white rounded-2xl shadow-2xl shadow-emerald-950/40 border border-emerald-300/40 px-5 py-4 flex items-center gap-3 animate-pulse">
          <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <CheckCircle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-black tracking-wide">Success</p>
            <p className="text-xs font-semibold text-emerald-50">{successMessage}</p>
          </div>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden my-8 flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-6 py-5 bg-slate-900 border-b border-slate-800 flex justify-between items-start gap-4 shrink-0">
          <div className="space-y-1 flex-1 min-w-0">
            <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-400" />
              Configure Escalation & Reminders
            </h2>
            <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
              Editing reminder plan for
            </p>
            <p className="text-sm font-black text-slate-100 leading-snug whitespace-normal break-words">
              "{mission.taskName}"
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase">
              <span className={`px-2.5 py-1 rounded-lg border ${statusClass}`}>{normalizedStatus}</span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700">Due: {dueText}</span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/20">Priority: {mission.priority || 'medium'}</span>
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/20">Criticalness: {mission.criticalness || mission.priority || 'medium'}</span>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="hover:bg-slate-800 p-2 rounded-full transition text-slate-400 hover:text-slate-100 border-0 bg-transparent cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          
          {/* Quick Info Box */}
          <div className="bg-indigo-950/20 border border-indigo-900/40 rounded-2xl p-4 flex gap-3 text-xs text-slate-300 leading-relaxed">
            <Info className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-indigo-300">Priority-Based Default Plan</p>
              <p>
                The app creates a safe default plan from task priority. You can delete any pending
                reminder or add extra popup, email, or phone reminders. Triggered history stays locked.
              </p>
              <p className="text-[10px] text-indigo-400 font-mono">
                Task Created: {createdTime.toLocaleTimeString()} | Deadline: {deadlineTime.toLocaleTimeString()}
              </p>
            </div>
          </div>

          {/* Criticalness (Importance Level) Selection */}
          <div className="bg-slate-950/40 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  Task Criticalness (Core Importance)
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Criticalness represents the core importance of this task. It dictates escalation triggers (SMS, calls, emails).
                </p>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                <span>Source:</span>
                <span className="bg-slate-900 px-2 py-0.5 rounded text-indigo-400 font-bold capitalize">
                  {(mission.criticalnessSource || 'default').replace(/_/g, ' ')}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(['Low', 'Medium', 'High', 'Critical'] as const).map((level) => {
                const isActive = criticalness === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setCriticalness(level)}
                    className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition flex flex-col items-center gap-1 cursor-pointer ${
                      isActive 
                        ? level === 'Critical' ? 'bg-rose-600 border-rose-500 text-white shadow-lg shadow-rose-950/40' :
                          level === 'High' ? 'bg-amber-600 border-amber-500 text-white shadow-lg shadow-amber-950/40' :
                          level === 'Medium' ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-950/40' :
                          'bg-slate-750 border-slate-650 text-white shadow-lg shadow-slate-950/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{level}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Validation messages */}
          {errorMessage && (
            <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 flex gap-3 text-xs text-rose-300">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
              <p className="font-medium">{errorMessage}</p>
            </div>
          )}

          {/* Active Reminder List Editor */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest block">Active & Planned Reminders</h3>
            
            {schedule.length === 0 ? (
              <div className="p-8 text-center bg-slate-950/30 border border-slate-800 rounded-2xl text-slate-500 text-xs">
                No reminders in plan. Create one using the generator below.
              </div>
            ) : (
              <div className="space-y-3">
                {schedule.map((rem) => {
                  const canDelete = rem.status === 'pending' || rem.status === 'cancelled';
                  const isEnabled = rem.status !== 'cancelled';

                  return (
                    <div 
                      key={rem.id} 
                      className={`p-4 border rounded-2xl transition flex flex-col md:flex-row gap-4 items-start md:items-center justify-between ${
                        !isEnabled ? 'bg-slate-950/20 border-slate-900 opacity-60' :
                        rem.channel === 'call' ? 'bg-rose-950/10 border-rose-900/30' :
                        rem.channel === 'email' ? 'bg-blue-950/10 border-blue-900/30' : 'bg-slate-800/20 border-slate-800'
                      }`}
                    >
                      {/* Left: Icon & Channel info */}
                      <div className="flex items-center gap-3 shrink-0">
                        <div className={`p-2.5 rounded-xl ${
                          !isEnabled ? 'bg-slate-800 text-slate-500' :
                          rem.channel === 'call' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                          rem.channel === 'email' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                        }`}>
                          {rem.channel === 'call' ? <Phone className="w-4 h-4" /> :
                           rem.channel === 'email' ? <Mail className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-200 capitalize">
                              {rem.channel === 'in_app' ? 'In-App Popup' : rem.channel} Nudge
                            </span>
                            <span className={`text-[8px] font-mono px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${
                              rem.status === 'pending' ? 'bg-yellow-500/10 text-yellow-400' :
                              rem.status === 'cancelled' ? 'bg-slate-800 text-slate-400' : 'bg-emerald-500/10 text-emerald-400'
                            }`}>
                              {rem.status}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Reason: {rem.reminderReason || 'Standard reminder'}
                          </p>
                        </div>
                      </div>

                      {/* Middle: Read-only plan details */}
                      <div className="flex-1 w-full bg-slate-950/20 border border-slate-800/40 p-3 rounded-xl space-y-1">
                        <p className="text-xs text-slate-300">"{rem.message}"</p>
                        {canDelete && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pb-2">
                            <label className="text-[10px] text-slate-500 font-bold uppercase tracking-wide">
                              Type
                              <select
                                value={resolveReminderChannel(rem)}
                                onChange={(event) => handleUpdateReminderChannel(rem.id, event.target.value as 'in_app' | 'email' | 'call')}
                                className="mt-1 w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs px-2 py-2 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              >
                                <option value="in_app">Popup</option>
                                <option value="email">Email</option>
                                <option value="call">Phone Call</option>
                              </select>
                            </label>
                            <label className="text-[10px] text-slate-500 font-bold uppercase tracking-wide">
                              Scheduled Time
                              <input
                                type="datetime-local"
                                value={getReminderInputTime(rem)}
                                onChange={(event) => handleUpdateReminderTime(rem.id, event.target.value)}
                                className="mt-1 w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs px-2 py-2 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                            </label>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500 font-mono">
                          <span>Scheduled: {getReminderInputTime(rem).replace('T', ' ')}</span>
                          <span>Offset: T+{rem.triggerTimeOffsetMinutes} {settings.fastMode ? 's' : 'm'}</span>
                          {rem.triggeredAt && <span>Triggered: {new Date(rem.triggeredAt).toLocaleTimeString()}</span>}
                        </div>
                      </div>

                      {/* Right: Actions */}
                      <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
                        {canDelete ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteReminder(rem.id)}
                              className="p-2 bg-slate-950 hover:bg-rose-950/20 border border-slate-800 hover:border-rose-900/40 text-slate-400 hover:text-rose-400 rounded-xl transition cursor-pointer"
                              title="Delete Reminder"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                        ) : (
                          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider select-none px-2 py-1 bg-slate-950/40 rounded border border-slate-800">
                            Locked History
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Generator / Add Form */}
          <div className="space-y-4 pt-4 border-t border-slate-800">
            <h3 className="text-xs font-bold text-slate-200 uppercase tracking-widest flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-400" />
              Add Custom Escalation Reminder
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-950/40 p-4 border border-slate-800 rounded-2xl">
              
              {/* Channel select */}
              <div>
                <label className="text-[10px] text-slate-400 font-semibold block mb-1.5 uppercase tracking-wide">Reminder Channel</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => { setNewChannel('in_app'); setNewMessage(''); }}
                    className={`py-2 rounded-xl text-xs font-medium border transition flex flex-col items-center gap-1 cursor-pointer ${
                      newChannel === 'in_app' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Bell className="w-4 h-4" />
                    <span>Popup</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setNewChannel('email'); setNewMessage(''); }}
                    className={`py-2 rounded-xl text-xs font-medium border transition flex flex-col items-center gap-1 cursor-pointer ${
                      newChannel === 'email' ? 'bg-blue-600 border-blue-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Mail className="w-4 h-4" />
                    <span>Email</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setNewChannel('call'); setNewMessage(''); }}
                    className={`py-2 rounded-xl text-xs font-medium border transition flex flex-col items-center gap-1 cursor-pointer ${
                      newChannel === 'call' ? 'bg-rose-600 border-rose-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Phone className="w-4 h-4" />
                    <span>Call</span>
                  </button>
                </div>
              </div>

              {/* Absolute Time Picker */}
              <div className="md:col-span-2">
                <label className="text-[10px] text-slate-400 font-semibold block mb-1.5 uppercase tracking-wide">
                  Scheduled Alert Time ({settings.fastMode ? 'Seconds Offset' : 'Minutes Offset'})
                </label>
                <div className="flex gap-2 items-center">
                  <div className="flex-1">
                    <input 
                      type="datetime-local"
                      value={newScheduledAtInput}
                      onChange={(e) => {
                        setNewScheduledAtInput(e.target.value);
                        const calculated = getOffsetFromAbsolute(e.target.value);
                        setNewOffset(calculated);
                      }}
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs px-3 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="w-24 bg-slate-950 border border-slate-800/80 p-2.5 rounded-xl text-center">
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase tracking-wider">Offset</span>
                    <span className="text-xs font-bold text-slate-200">
                      T+{newOffset} {settings.fastMode ? 's' : 'm'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Message */}
              <div className="md:col-span-3">
                <label className="text-[10px] text-slate-400 font-semibold block mb-1.5 uppercase tracking-wide">Message Content</label>
                <input 
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs px-3 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="e.g. Danger level maximum. Resolve task checklist now."
                />
              </div>

              {/* Reason */}
              <div className="md:col-span-2">
                <label className="text-[10px] text-slate-400 font-semibold block mb-1.5 uppercase tracking-wide">Reminder Trigger Reason</label>
                <input 
                  type="text"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs px-3 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="e.g. Final checkpoint before critical twilio call"
                />
              </div>

              {/* Submit add button */}
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleAddReminder}
                  disabled={isSavingNewReminder}
                  className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-900 disabled:text-indigo-200 text-white font-bold text-xs py-2.5 rounded-xl transition cursor-pointer disabled:cursor-wait border-0 flex items-center justify-center gap-1.5 shadow"
                >
                  <Plus className="w-4 h-4" />
                  {isSavingNewReminder ? 'Adding...' : 'Add to Schedule'}
                </button>
              </div>

            </div>
          </div>

        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 bg-slate-900 border-t border-slate-800 flex justify-between items-center shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-850 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Discard Changes
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSavingPlan}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-900 disabled:text-indigo-200 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:cursor-wait border-0 shadow-lg flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" />
            {isSavingPlan ? 'Saving Reminder Plan...' : 'Apply & Save Reminder Plan'}
          </button>
        </div>

      </div>
    </div>
  );
}
