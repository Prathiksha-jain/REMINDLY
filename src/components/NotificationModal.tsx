import React, { useState, useEffect } from 'react';
import { Bell, Flame, CheckCircle, HelpCircle, RefreshCw, X, Phone, PhoneIncoming, PhoneOff, Volume2, ShieldAlert } from 'lucide-react';
import { Mission, ReminderItem, StuckGuide } from '../types';

interface NotificationModalProps {
  mission: Mission;
  reminder: ReminderItem;
  onAction: (action: 'doing_it' | 'stuck' | 'done' | 'snooze', extraGuide?: string) => void;
  onClose: () => void;
  onLogEvent?: (eventType: string, description: string) => void;
}

// Web Audio API Synthesizer for alerts
function playAudioAlert(tone: 'tactical_alarm' | 'gentle_pulse' | 'voice_alert') {
  try {
    const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    
    if (tone === 'tactical_alarm') {
      // Pulsing high-low sirens
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc1.type = 'sawtooth';
      osc2.type = 'sine';
      
      osc1.frequency.setValueAtTime(440, ctx.currentTime);
      osc1.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.3);
      osc1.frequency.linearRampToValueAtTime(440, ctx.currentTime + 0.6);
      osc1.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.9);

      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.2);
      
      osc1.connect(gain);
      gain.connect(ctx.destination);
      osc1.start();
      osc1.stop(ctx.currentTime + 1.2);
    } else if (tone === 'gentle_pulse') {
      // Pleasant soft chime
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.15); // E5
      osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.3); // G5
      
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.0);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.0);
    } else {
      // Voice alert beep
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'square';
      osc.frequency.setValueAtTime(1000, ctx.currentTime);
      
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    }
  } catch (err) {
    console.warn("Audio Context blocked or not supported yet:", err);
  }
}

export default function NotificationModal({ mission, reminder, onAction, onClose, onLogEvent }: NotificationModalProps) {
  const [stuckLoading, setStuckLoading] = useState(false);
  const [stuckGuide, setStuckGuide] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [callState, setCallState] = useState<'incoming' | 'active' | 'completed' | 'unanswered'>('incoming');
  const syntheticCallStatus = reminder.syntheticCallStatus || (reminder.type === 'call_triggered' ? 'shown' : 'not_started');
  const realCallStatus = reminder.realCallStatus || 'not_started';
  const realCallSid = reminder.realCallSid || reminder.callSid || '';
  const realCallFailureReason = reminder.realCallFailureReason || reminder.failureReason || '';

  // Trigger sound effect on render
  useEffect(() => {
    // Play alert based on tone setting or fallback
    playAudioAlert('tactical_alarm');
  }, [reminder.id]);

  // Play voice reminder when call simulation starts
  useEffect(() => {
    if (reminder.type === 'call_triggered') {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
          const synth = window.speechSynthesis;
          if (synth) {
            synth.cancel(); // Reset any existing speech
            const utterance = new window.SpeechSynthesisUtterance("Reminder. Your task is due in 10 minutes. Please open Remindly and take action now.");
            utterance.rate = 0.95;
            utterance.pitch = 1.0;
            synth.speak(utterance);
            if (onLogEvent) {
              onLogEvent('voice_reminder_played', "Recorded voice reminder played: 'Reminder. Your task is due in 10 minutes. Please open Remindly and take action now.'");
            }
          }
        }
      } catch (err) {
        console.warn("Speech Synthesis blocked or not supported:", err);
      }
    }
  }, [reminder.id]);

  // Voice synthesis effect for active simulated phone call
  useEffect(() => {
    if (reminder.type === 'call_triggered' && callState === 'active') {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
          const synth = window.speechSynthesis;
          if (synth) {
            synth.cancel(); // Reset any existing speech
            const utterance = new window.SpeechSynthesisUtterance("Hello, this is Remindly AI. Your task is due in 10 minutes. Press 1 if you are working on it, press 2 if you are stuck, press 3 if it is completed.");
            utterance.rate = 0.95;
            utterance.pitch = 1.0;
            synth.speak(utterance);
          }
        }
      } catch (err) {
        console.warn("Speech Synthesis blocked or not supported:", err);
      }
    }
  }, [callState, reminder.id]);

  const handleStuck = async () => {
    setStuckLoading(true);
    setErrorText(null);
    try {
      const response = await fetch('/api/guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskName: mission.taskName,
          deadline: mission.deadline,
          blockers: mission.blockers,
          nextAction: mission.rescuePlan[0] || "Get started",
          currentRescuePlan: mission.rescuePlan
        })
      });
      
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to contact Task Recovery Advisor");
      }
      
      const data = await response.json();
      setStuckGuide(data.guideText);
      onAction('stuck'); // Propagate action to main status handler
    } catch (err: any) {
      console.error(err);
      setErrorText(err.message || "Connection timed out. Please breathe deeply and take a simple action.");
    } finally {
      setStuckLoading(false);
    }
  };

  if (reminder.type === 'call_triggered') {
    return (
      <div id="call-escalation-overlay" className="fixed inset-0 bg-slate-950/90 backdrop-blur-xl z-50 flex items-center justify-center p-4">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative p-6 flex flex-col justify-between min-h-[500px]">
          
          {/* Header Status */}
          <div className="text-center space-y-1 mt-4">
            <span className="text-[10px] bg-rose-500/10 border border-rose-500/20 text-rose-400 px-3 py-1 rounded-full font-bold uppercase tracking-widest inline-flex items-center gap-1.5 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
              AI Escalation Protocol
            </span>
            <h3 className="text-xl font-bold text-white mt-3">Call Escalation</h3>
            <p className="text-xs text-slate-400 tracking-wide mt-1">A reminder call has been triggered for this task.</p>
            <p className="text-[11px] text-slate-500 italic mt-0.5">Escalation for: {mission.taskName}</p>
          </div>

          {/* Active Call State Graphics */}
          <div className="my-8 flex flex-col items-center justify-center space-y-6">
            {callState === 'incoming' && (
              <div className="relative">
                <div className="absolute inset-0 bg-indigo-500/20 rounded-full animate-ping scale-150"></div>
                <div className="p-6 bg-indigo-600 border border-indigo-500 rounded-full text-white shadow-lg relative">
                  <PhoneIncoming className="w-10 h-10 animate-bounce" />
                </div>
              </div>
            )}

            {callState === 'active' && (
              <div className="flex flex-col items-center space-y-4">
                <div className="flex gap-1 items-end justify-center h-12">
                  <span className="w-1.5 h-6 bg-indigo-500 rounded-full animate-[bounce_1.2s_infinite_100ms]"></span>
                  <span className="w-1.5 h-10 bg-indigo-500 rounded-full animate-[bounce_1.2s_infinite_200ms]"></span>
                  <span className="w-1.5 h-12 bg-indigo-500 rounded-full animate-[bounce_1.2s_infinite_300ms]"></span>
                  <span className="w-1.5 h-7 bg-indigo-500 rounded-full animate-[bounce_1.2s_infinite_400ms]"></span>
                  <span className="w-1.5 h-4 bg-indigo-500 rounded-full animate-[bounce_1.2s_infinite_500ms]"></span>
                </div>
                <p className="text-xs text-emerald-400 font-mono uppercase tracking-widest animate-pulse">Audio Uplink Connected</p>
              </div>
            )}

            {callState === 'completed' && (
              <div className="p-6 bg-emerald-600 rounded-full text-white shadow-lg">
                <CheckCircle className="w-10 h-10" />
              </div>
            )}

            {callState === 'unanswered' && (
              <div className="p-6 bg-slate-800 rounded-full text-slate-400 shadow-lg">
                <PhoneOff className="w-10 h-10" />
              </div>
            )}

            {/* Script Display */}
            <div className="bg-slate-950 border border-slate-800/80 rounded-2xl p-4 w-full text-center min-h-[120px] flex flex-col items-center justify-center space-y-2">
              {callState === 'incoming' && (
                <>
                  <p className="text-indigo-300 font-semibold text-xs leading-relaxed">
                    A reminder call has been triggered for this task.
                  </p>
                  <p className="text-slate-400 text-[11px] leading-relaxed">
                    This is the in-app call alert. The real phone call status is tracked below.
                  </p>
                </>
              )}
              {callState === 'active' && (
                <>
                  <p className="text-indigo-300 text-[11px] font-bold uppercase tracking-wider">
                    Audio Transmission Script:
                  </p>
                  <p className="text-slate-100 text-xs leading-relaxed font-sans font-medium">
                    “Hello, this is Remindly AI. Your task is due in 10 minutes. Press 1 if you are working on it, press 2 if you are stuck, press 3 if it is completed.”
                  </p>
                </>
              )}
              {callState === 'completed' && (
                <p className="text-emerald-400 font-bold text-sm leading-relaxed">
                  "Acknowledgement logged. Timeline synchronized. Goodbye."
                </p>
              )}
              {callState === 'unanswered' && (
                <p className="text-rose-400 font-bold text-sm leading-relaxed">
                  "No response detected. Recording timeline escalation event."
                </p>
              )}
            </div>

            <div className="bg-slate-950 border border-slate-800/80 rounded-2xl p-3 w-full space-y-2 text-left">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500">In-app alert</span>
                <span className="text-[10px] font-bold text-indigo-300 capitalize">{syntheticCallStatus.replace('_', ' ')}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Real phone call</span>
                <span className={`text-[10px] font-bold capitalize ${
                  realCallStatus === 'completed' ? 'text-emerald-300' :
                  realCallStatus === 'failed' ? 'text-rose-300' :
                  realCallStatus === 'calling' ? 'text-amber-300' :
                  'text-slate-300'
                }`}>
                  {realCallStatus === 'calling' ? 'calling...' : realCallStatus.replace('_', ' ')}
                </span>
              </div>
              {realCallSid && (
                <p className="text-[10px] text-emerald-300 break-all">
                  callSid: <span className="font-mono">{realCallSid}</span>
                </p>
              )}
              {realCallStatus === 'failed' && (
                <p className="text-[10.5px] text-rose-300 leading-relaxed">
                  Real phone call failed. Please check Twilio setup or phone number.
                  {realCallFailureReason ? ` ${realCallFailureReason}` : ''}
                </p>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3 mb-4 w-full">
            {callState === 'incoming' && (
              <div className="grid grid-cols-2 gap-4">
                <button
                  onClick={() => {
                    setCallState('active');
                    if (onLogEvent) {
                      onLogEvent('synthetic_call_acknowledged', `In-app call alert answered for task: '${mission.taskName}'`);
                    }
                  }}
                  className="py-4 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-2xl font-bold text-xs transition flex flex-col items-center justify-center gap-1.5 shadow-lg shadow-emerald-950/20 cursor-pointer border-0"
                >
                  <Phone className="w-5 h-5 text-emerald-200" />
                  Answer Call
                </button>
                <button
                  onClick={() => {
                    setCallState('unanswered');
                    if (onLogEvent) {
                      onLogEvent('synthetic_call_dismissed', `In-app call alert declined for task: '${mission.taskName}'`);
                    }
                    setTimeout(() => {
                      onAction('snooze');
                    }, 2000);
                  }}
                  className="py-4 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded-2xl font-bold text-xs transition flex flex-col items-center justify-center gap-1.5 shadow-lg shadow-rose-950/20 cursor-pointer border-0"
                >
                  <PhoneOff className="w-5 h-5 text-rose-200" />
                  Decline Call
                </button>
              </div>
            )}

            {callState === 'active' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      if (onLogEvent) {
                        onLogEvent('synthetic_call_acknowledged', `User clicked 'I am working on it' via in-app call interface`);
                      }
                      setCallState('completed');
                      setTimeout(() => {
                        onAction('doing_it');
                      }, 2000);
                    }}
                    className="py-3 bg-slate-800 hover:bg-slate-700 active:scale-95 text-white rounded-xl font-bold text-xs transition flex flex-col items-center justify-center gap-1 border border-slate-700 cursor-pointer"
                  >
                    <span className="text-sm font-black text-indigo-400">1</span>
                    <span className="text-[10px] text-slate-300 font-semibold">I am working on it</span>
                  </button>

                  <button
                    onClick={async () => {
                      if (onLogEvent) {
                        onLogEvent('synthetic_call_acknowledged', `User clicked 'I am stuck' via in-app call interface`);
                      }
                      setStuckLoading(true);
                      try {
                        const response = await fetch('/api/guide', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            taskName: mission.taskName,
                            deadline: mission.deadline,
                            blockers: mission.blockers,
                            nextAction: mission.rescuePlan[0] || "Get started",
                            currentRescuePlan: mission.rescuePlan
                          })
                        });
                        if (response.ok) {
                          const data = await response.json();
                          if (onLogEvent) {
                            onLogEvent('emergency_plan_generated', `Emergency action plan generated using Gemini model successfully.`);
                          }
                          setStuckGuide(data.guideText);
                          setCallState('completed');
                          onAction('stuck', data.guideText);
                        } else {
                          setCallState('completed');
                          onAction('stuck', "Focus on a single small step first. Breathe deeply: open one file, write one word, set a timer.");
                        }
                      } catch {
                        setCallState('completed');
                        onAction('stuck', "Focus on a single small step first. Breathe deeply: open one file, write one word, set a timer.");
                      } finally {
                        setStuckLoading(false);
                      }
                    }}
                    className="py-3 bg-slate-800 hover:bg-slate-700 active:scale-95 text-white rounded-xl font-bold text-xs transition flex flex-col items-center justify-center gap-1 border border-slate-700 cursor-pointer"
                  >
                    <span className="text-sm font-black text-amber-400">2</span>
                    <span className="text-[10px] text-slate-300 font-semibold">I am stuck</span>
                  </button>

                  <button
                    onClick={() => {
                      if (onLogEvent) {
                        onLogEvent('synthetic_call_acknowledged', `User clicked 'Mark as Done' via in-app call interface`);
                      }
                      setCallState('completed');
                      setTimeout(() => {
                        onAction('done');
                      }, 2000);
                    }}
                    className="py-3 bg-slate-800 hover:bg-slate-700 active:scale-95 text-white rounded-xl font-bold text-xs transition flex flex-col items-center justify-center gap-1 border border-slate-700 cursor-pointer"
                  >
                    <span className="text-sm font-black text-emerald-400">3</span>
                    <span className="text-[10px] text-slate-300 font-semibold">Mark as Done</span>
                  </button>

                  <button
                    onClick={() => {
                      if (onLogEvent) {
                        onLogEvent('synthetic_call_dismissed', `User clicked 'No response' via in-app call interface`);
                      }
                      setCallState('unanswered');
                      setTimeout(() => {
                        onAction('snooze');
                      }, 2000);
                    }}
                    className="py-3 bg-slate-800 hover:bg-slate-700 active:scale-95 text-white rounded-xl font-bold text-xs transition flex flex-col items-center justify-center gap-1 border border-slate-700 cursor-pointer"
                  >
                    <span className="text-sm font-black text-rose-400">4</span>
                    <span className="text-[10px] text-slate-300 font-semibold">No response</span>
                  </button>
                </div>
              </div>
            )}

            {callState === 'completed' && (
              <p className="text-xs text-slate-500 text-center py-2 font-mono">Syncing acknowledgment telemetry...</p>
            )}

            {callState === 'unanswered' && (
              <p className="text-xs text-slate-500 text-center py-2 font-mono">Re-routing to passive countdown alarms...</p>
            )}
          </div>

        </div>
      </div>
    );
  }

  const priorityClassMap = {
    critical: 'border-red-500 shadow-red-950/20',
    Critical: 'border-red-500 shadow-red-950/20',
    high: 'border-amber-500 shadow-amber-950/20',
    High: 'border-amber-500 shadow-amber-950/20',
    medium: 'border-blue-500 shadow-blue-950/20',
    Medium: 'border-blue-500 shadow-blue-950/20',
    low: 'border-slate-500 shadow-slate-950/20',
    Low: 'border-slate-500 shadow-slate-950/20'
  };

  const priorityBadgeMap = {
    critical: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-red-500/10 text-red-400 border border-red-500/20 rounded-full">Critical Priority</span>,
    Critical: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-red-500/10 text-red-400 border border-red-500/20 rounded-full">Critical Priority</span>,
    high: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full">High Priority</span>,
    High: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full">High Priority</span>,
    medium: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-full">Medium Priority</span>,
    Medium: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-full">Medium Priority</span>,
    low: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-slate-500/10 text-slate-400 border border-slate-500/20 rounded-full">Low Priority</span>,
    Low: <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-slate-500/10 text-slate-400 border border-slate-500/20 rounded-full">Low Priority</span>
  };

  const currentPriority = mission.priority || 'medium';
  const borderClass = priorityClassMap[currentPriority] || 'border-indigo-500';
  const badge = priorityBadgeMap[currentPriority] || <span className="px-2.5 py-1 text-[10px] uppercase tracking-widest font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-full">Task Nudge</span>;

  return (
    <div id="notification-overlay" className="fixed inset-0 bg-neutral-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div 
        id="notification-modal-card" 
        className={`bg-neutral-900 border-2 ${borderClass} rounded-2xl w-full max-w-xl shadow-2xl relative overflow-hidden my-auto`}
      >
        {/* Calm Professional Header Banner */}
        <div className="bg-gradient-to-r from-slate-900 to-neutral-900 px-6 py-5 flex items-center gap-3 text-white border-b border-neutral-800">
          <Bell className="w-5 h-5 text-indigo-400 animate-pulse" />
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-xs tracking-wider uppercase text-neutral-300">Task Check-In</h3>
              {badge}
            </div>
            <p className="text-xs text-slate-400 mt-1">Task: <span className="text-slate-100 font-semibold">{mission.taskName}</span></p>
          </div>
          <button 
            type="button" 
            onClick={onClose}
            className="hover:bg-white/10 p-1.5 rounded-full transition text-slate-400 hover:text-white border-0 bg-transparent cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Main Nudge Content */}
          <div className="space-y-2">
            <p className="text-neutral-500 text-[10px] font-semibold tracking-wider uppercase">Escalation Message</p>
            <div className="bg-neutral-950 border border-neutral-800/80 rounded-xl p-4">
              <p className="text-neutral-100 font-medium text-base leading-relaxed">
                "{reminder.message}"
              </p>
            </div>
          </div>

          {/* Trigger Reason */}
          {reminder.reminderReason && (
            <div className="space-y-1">
              <p className="text-neutral-500 text-[10px] font-semibold tracking-wider uppercase">Alert Reason</p>
              <p className="text-neutral-300 text-xs">
                {reminder.reminderReason}
              </p>
            </div>
          )}

          {/* Action Trigger Buttons */}
          {!stuckGuide && (
            <div className="grid grid-cols-2 gap-3">
              <button
                id="doing-it-btn"
                onClick={() => onAction('doing_it')}
                className="py-3.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-indigo-950/20 cursor-pointer border-0"
              >
                <Flame className="w-4 h-4 text-indigo-200" />
                I am working on it
              </button>

              <button
                id="stuck-btn"
                onClick={handleStuck}
                disabled={stuckLoading}
                className="py-3.5 px-4 bg-amber-600 hover:bg-amber-500 disabled:bg-neutral-800 disabled:text-neutral-600 text-white rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-amber-950/20 cursor-pointer border-0"
              >
                {stuckLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <HelpCircle className="w-4 h-4 text-amber-200" />
                )}
                I am stuck
              </button>

              <button
                id="mark-done-btn"
                onClick={() => onAction('done')}
                className="py-3 px-4 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-2 border border-neutral-700 cursor-pointer"
              >
                <CheckCircle className="w-4 h-4 text-emerald-400" />
                Mark as Done
              </button>

              <button
                id="snooze-btn"
                onClick={() => onAction('snooze')}
                className="py-3 px-4 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-2 border border-neutral-700 cursor-pointer"
              >
                Snooze reminder
              </button>
            </div>
          )}

          {/* Stuck Loading State */}
          {stuckLoading && (
            <div className="p-8 text-center space-y-3 bg-neutral-950/40 border border-neutral-800 rounded-xl">
              <RefreshCw className="w-8 h-8 mx-auto text-amber-500 animate-spin" />
              <p className="text-sm font-medium text-neutral-300">Consulting AI Task Recovery Advisor...</p>
              <p className="text-xs text-neutral-500">Analyzing roadblocks and formulating a recovery path.</p>
            </div>
          )}

          {/* Stuck Error State */}
          {errorText && (
            <div className="p-4 bg-red-950/20 border border-red-900/40 rounded-xl text-red-200 text-xs text-center">
              {errorText}
              <button 
                onClick={handleStuck} 
                className="underline block mx-auto mt-2 font-semibold text-amber-400 hover:text-amber-300 cursor-pointer bg-transparent border-0"
              >
                Retry AI Consultation
              </button>
            </div>
          )}

          {/* Display Stuck Guide if Generated */}
          {stuckGuide && (
            <div className="space-y-4 bg-neutral-950/90 border border-amber-500/30 rounded-xl p-5 max-h-96 overflow-y-auto">
              <div className="flex items-center gap-2 border-b border-neutral-800 pb-3">
                <Flame className="w-5 h-5 text-amber-500" />
                <h4 className="text-base font-bold text-amber-400">AI Task Recovery Plan</h4>
              </div>
              
              <div className="text-sm text-neutral-300 space-y-4 leading-relaxed prose prose-invert font-sans">
                {/* Parse Markdown headers simply for beautiful UI */}
                {stuckGuide.split('\n\n').map((para, i) => {
                  if (para.startsWith('###')) {
                    return (
                      <h5 key={i} className="text-sm font-bold uppercase tracking-wider text-amber-500 mt-4 mb-2">
                        {para.replace('###', '').trim()}
                      </h5>
                    );
                  }
                  return (
                    <p key={i} className="text-neutral-300">
                      {para}
                    </p>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-neutral-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => onAction('doing_it')}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition border-0 cursor-pointer"
                >
                  Resume Task: I am working on it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStuckGuide(null);
                    onClose();
                  }}
                  className="px-4 py-2.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-xs transition border-0 cursor-pointer"
                >
                  Close Guide
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
