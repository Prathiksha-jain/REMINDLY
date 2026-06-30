import React, { useState } from 'react';
import { 
  X, Sparkles, AlertCircle, HelpCircle, CheckCircle2, Bookmark, Bell,
  Mic, Keyboard, Wand2, Cpu, Layers, Settings, ShieldAlert, ListTodo,
  UserCheck, History, TrendingUp, Clock, ArrowRight, ChevronDown, ChevronUp,
  Database, LogOut, Phone, Shield, Zap, Info, Lock, Check, LayoutDashboard,
  CalendarDays, Mail, Sparkle
} from 'lucide-react';
import { Logo } from './Logo';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'quickstart' | 'features' | 'system' | 'glossary' | 'faq';

export default function OnboardingModal({ isOpen, onClose }: OnboardingModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('quickstart');
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);
  const [expandedGlossary, setExpandedGlossary] = useState<string | null>(null);

  if (!isOpen) return null;

  const tabs: { id: TabType; label: string; icon: React.ReactNode }[] = [
    { 
      id: 'quickstart', 
      label: 'Quick Start', 
      icon: <Sparkles className="w-4 h-4" /> 
    },
    { 
      id: 'features', 
      label: 'Core Features', 
      icon: <Layers className="w-4 h-4" /> 
    },
    { 
      id: 'system', 
      label: 'Cloud & Offline', 
      icon: <Database className="w-4 h-4" /> 
    },
    { 
      id: 'glossary', 
      label: 'Buttons Glossary', 
      icon: <ListTodo className="w-4 h-4" /> 
    },
    { 
      id: 'faq', 
      label: 'FAQs', 
      icon: <HelpCircle className="w-4 h-4" /> 
    },
  ];

  const toggleFaq = (index: number) => {
    setExpandedFaq(expandedFaq === index ? null : index);
  };

  const toggleGlossary = (id: string) => {
    setExpandedGlossary(expandedGlossary === id ? null : id);
  };

  const decisionMatrix = [
    {
      scenario: 'Simple & Quick Reminder',
      solution: 'Local Extractor + Popup Reminder',
      desc: 'Use for daily chores or quick personal admin lists.',
      badge: 'Highly Efficient'
    },
    {
      scenario: 'Important Work Deadline',
      solution: 'Popup + Email Reminders',
      desc: 'Documented reminder + active in-app ping to keep you on schedule.',
      badge: 'Recommended'
    },
    {
      scenario: 'Critical or Urgently Important Tasks',
      solution: 'Popup + Email + In-App & Real Calls',
      desc: 'Intense reminder pipeline to completely cut through working distractions.',
      badge: 'Unmissable'
    },
    {
      scenario: 'Requires Outer Behavioral Commitment',
      solution: 'Enable Accountability Contact escalation',
      desc: 'Calls a trusted friend only if reminders are fully ignored and due time is near.',
      badge: 'Highest Accountability'
    },
    {
      scenario: 'Complex or Messy Task Ideas',
      solution: 'Record voice/type details + Gemini Extractor',
      desc: 'Leverage generative AI to categorize and construct a clean multi-step schedule.',
      badge: 'AI Smart'
    },
    {
      scenario: 'Task descriptions need re-wording',
      solution: 'Click "Improve with AI" tool',
      desc: 'Generates polished headings, action plans, and details automatically.',
      badge: 'Polishing'
    },
    {
      scenario: 'Analyze behavioral patterns',
      solution: 'Consult the Insights Dashboard',
      desc: 'Review trend charts, blocker frequency lists, and localized recommendations.',
      badge: 'Behavioral Science'
    }
  ];

  const glossaryItems = [
    {
      id: 'record',
      name: 'Record (Mic Icon)',
      desc: 'Starts real-time voice capturing and recording.',
      when: 'Use when you are walking, have hands busy, or want to quickly dump thoughts out loud.',
      warning: 'Ensure microphone permissions are enabled in your browser.'
    },
    {
      id: 'type_details',
      name: 'Type Details',
      desc: 'Switches the Task Intake Console into standard manual typing text mode.',
      when: 'Use when you are in a quiet workspace or already have written bullet points ready.',
      warning: null
    },
    {
      id: 'generate_plan',
      name: 'Generate Task Plan',
      desc: 'Initiates automated analysis of your typed/recorded input.',
      when: 'Use once you finish talking or writing down task description ideas.',
      warning: 'Requires choosing either Local or Gemini Extractor engine before clicking.'
    },
    {
      id: 'local_extractor',
      name: 'Local Extractor',
      desc: 'Runs a deterministic local parser engine directly in the browser.',
      when: 'Best for simple, formatted, quick, and cost-saving task plans with no network delays.',
      warning: 'May not parse highly ambiguous, complex, or conversational text accurately.'
    },
    {
      id: 'gemini_extractor',
      name: 'Gemini Extractor',
      desc: 'Passes your raw text to Google Gemini generative models.',
      when: 'Best for complex, multi-layered, chaotic, or conversational thought dumps.',
      warning: 'Requires a steady network connection and uses active server API resources.'
    },
    {
      id: 'improve_ai',
      name: 'Improve with AI',
      desc: 'Polishes your provisional task title, details, and step breakdowns with Gemini.',
      when: 'Use to make messy drafts sound structured, clear, and professional.',
      warning: 'Should only be clicked if you want to rewrite or format the fields using AI.'
    },
    {
      id: 'save_task',
      name: 'Save Task',
      desc: 'Saves and schedules the final task plan in your main active database.',
      when: 'Click after reviewing and polishing dates, checklist items, and reminder paths.',
      warning: 'Double-check priority and criticalness levels before saving as they dictate reminders.'
    },
    {
      id: 'complete_task',
      name: 'Complete Task (Done button)',
      desc: 'Marks the selected task as completed, immediately turning off all upcoming reminders.',
      when: 'Use as soon as you finish the task. This halts all further notification triggers.',
      warning: 'Make sure you are actually done to avoid false records on your insights trends.'
    },
    {
      id: 'snooze',
      name: 'Snooze',
      desc: 'Postpones a ringing/triggered reminder alert by a short period.',
      when: 'Use if you are currently in the middle of crucial focus and need a momentary delay.',
      warning: 'Do not abuse! Over-snoozing increases your response-delay metric on insights.'
    },
    {
      id: 'check_in',
      name: 'Check-in',
      desc: 'Logs active working progress for your currently selected task.',
      when: 'Click when you begin working or hit steps to prove you are actively on track.',
      warning: 'Helps bypass upcoming scheduled alerts and shows a clean action record.'
    },
    {
      id: 'enable_accountability',
      name: 'Enable Accountability Escalation',
      desc: 'Unlocks external alert features, allowing your contact to be reached if you ignore reminders.',
      when: 'Use for highly sensitive, mandatory goals where self-discipline might fall short.',
      warning: 'Requires explicit prior permission from the contact. Real voice calls will be made!'
    },
    {
      id: 'save_accountability',
      name: 'Save Accountability Settings',
      desc: 'Persists customized emergency phone details, safety name, and delay timings.',
      when: 'Click after editing accountability numbers or setting names in the settings pane.',
      warning: 'Always double-check the country prefix and correctness of the contact number.'
    },
    {
      id: 're_analyze',
      name: 'Re-Analyze',
      desc: 'Re-computes behavioral scores, blocker trends, and risk forecasts.',
      when: 'Click to force-refresh the Insights Dashboard after completing or updating tasks.',
      warning: 'Runs deterministic local arithmetic across your entire historical checklist.'
    },
    {
      id: 'polish_gemini',
      name: 'Polish with Gemini',
      desc: 'Calls Gemini to formulate a highly tailored Coaching Executive Narrative report.',
      when: 'Use when you want professional, friendly, behavioral coaching feedback based on raw data.',
      warning: 'This is an optional LLM layer. Direct actionable insights are always available locally.'
    },
    {
      id: 'manage_database',
      name: 'Manage Database',
      desc: 'Provides utility controls to clear task logs or trigger offline sync commands.',
      when: 'Use when troubleshooting syncing lags or needing to reset your dashboard.',
      warning: 'Extremely destructive! Clicking clear commands deletes tasks permanently.'
    },
    {
      id: 'log_out',
      name: 'Log out',
      desc: 'Logs you out of Firebase cloud authentication, returning to local offline fallback.',
      when: 'Use when sharing the device or switching between cloud sync workspace profiles.',
      warning: 'Local fallback mode tasks are tied to your specific browser container storage.'
    }
  ];

  const faqs = [
    {
      q: 'Will my accountability contact be called immediately?',
      a: 'Absolutely not. Accountability contacts are called ONLY as a strict escalation path if you actively ignore at least three successive reminders, or during the final call 10 minutes before an approaching deadline. Standard popup and email alerts will try to reach you first.'
    },
    {
      q: 'What is the exact difference between Synthetic and Real Twilio calls?',
      a: 'Synthetic Calls are in-app voice simulation overlay screens that ring directly inside your browser tab—completely free and require no configuration. Real Twilio Calls dial your actual, physical mobile phone network using carrier signals, requiring a configured Twilio API credentials setup.'
    },
    {
      q: 'How does Local Fallback work during Firebase quota issues?',
      a: 'Remindly is built local-first. If Firebase is unavailable or quota is exceeded, all tasks and schedules save directly in the browser\'s LocalStorage. Once connection or quota is restored, they automatically sync back to the cloud. You do not lose data, just avoid clearing your browser storage.'
    },
    {
      q: 'Are phone numbers secure on Remindly?',
      a: 'Yes. All saved phone numbers are strictly masked (e.g. +1******901) throughout the main dashboard interfaces. This ensures shoulder-surfers or screen-sharers cannot view your contact information during meetings or presentations.'
    },
    {
      q: 'What is Fast Demo Mode?',
      a: 'By default, reminders are scheduled in minutes and hours. Activating Fast Demo Mode in settings temporarily compresses all schedule intervals into seconds (e.g., 30 minutes becomes 30 seconds), allowing you to easily test timelines, ring alerts, and escalations immediately.'
    }
  ];

  return (
    <div id="onboarding-modal-overlay" className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[60] flex items-center justify-center p-3 md:p-4 overflow-y-auto">
      <div 
        id="onboarding-modal-content" 
        className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden my-4 flex flex-col max-h-[92vh] text-slate-100 relative animate-in fade-in zoom-in duration-300"
      >
        {/* Background glow effects */}
        <div className="absolute top-0 left-1/4 w-80 h-80 bg-indigo-500/10 rounded-full blur-[110px] pointer-events-none"></div>
        <div className="absolute bottom-0 right-1/4 w-80 h-80 bg-purple-500/10 rounded-full blur-[110px] pointer-events-none"></div>

        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-800 relative z-10 bg-slate-900/90 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
              <Bookmark className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-indigo-400 block">System Manual</span>
              <h2 className="text-base font-bold text-white">Remindly Intelligent Playbook</h2>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white hover:bg-slate-800 p-2 rounded-xl transition duration-150 cursor-pointer border-0 bg-transparent"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs navigation bar */}
        <div className="border-b border-slate-800 bg-slate-950/40 px-4 md:px-6 py-2 overflow-x-auto scrollbar-none flex gap-1 shrink-0 relative z-10">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition shrink-0 border-0 cursor-pointer ${
                activeTab === tab.id 
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/30' 
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 bg-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Content Container (Scrollable) */}
        <div className="p-5 md:p-7 space-y-6 overflow-y-auto flex-1 relative z-10 bg-slate-900/40">
          
          {activeTab === 'quickstart' && (
            <div className="space-y-6">
              
              {/* Introduction Card */}
              <div className="relative border border-slate-800 rounded-2xl p-5 bg-gradient-to-br from-slate-900/80 to-indigo-950/20 overflow-hidden">
                <div className="absolute top-0 right-0 p-6 opacity-5">
                  <Logo iconClassName="w-32 h-32" textClassName="hidden" />
                </div>
                <div className="space-y-3 relative z-10">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono font-bold text-indigo-300">
                    <Sparkles className="w-3 h-3 text-indigo-400" />
                    <span>The Remindly Concept</span>
                  </div>
                  <h3 className="text-lg font-black text-white">What is Remindly?</h3>
                  <p className="text-slate-300 text-xs md:text-sm leading-relaxed max-w-3xl">
                    Remindly is an <strong>intelligent reminder and accountability system</strong> that helps users turn messy thoughts, voice notes, and task details into structured, actionable task plans. It automatically schedules customized multi-channel reminders, progress check-ins, behavioral analytics, and optional social escalation networks to guarantee execution.
                  </p>
                </div>
              </div>

              {/* Step-by-Step Beginner Guide */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 font-mono">Quick Start Guide</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  {/* Step list left side */}
                  <div className="space-y-2">
                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">1</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Record or Type Details</h5>
                        <p className="text-[11px] text-slate-400">Speak or write down chaotic schedules inside the Intake Console.</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">2</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Choose Extractor Engine</h5>
                        <p className="text-[11px] text-slate-400">Select Local Extractor for speed/costs, or Gemini Extractor for complex plans.</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">3</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Review the Generated Plan</h5>
                        <p className="text-[11px] text-slate-400">Examine Title, Priority, Dates, and checklist steps inside the review area.</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">4</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Set Reminder Channels</h5>
                        <p className="text-[11px] text-slate-400">Enable Popup reminders, detailed email alerts, or synthetic ringing calls.</p>
                      </div>
                    </div>
                  </div>

                  {/* Step list right side */}
                  <div className="space-y-2">
                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">5</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Enable Accountability</h5>
                        <p className="text-[11px] text-slate-400">Provide an emergency contact number to auto-dial if you ignore deadlines.</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">6</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Track Reminders & Check-ins</h5>
                        <p className="text-[11px] text-slate-400">Interact with active prompts, snooze rings, or log task checklists easily.</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 bg-slate-950/30 border border-slate-800/80 rounded-xl">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center font-mono text-xs font-bold text-indigo-400 shrink-0">7</div>
                      <div>
                        <h5 className="text-xs font-bold text-slate-200">Review Insights & Improve</h5>
                        <p className="text-[11px] text-slate-400">Analyze response speeds, blocker trends, and behavioral advice.</p>
                      </div>
                    </div>

                    {/* Warm motivational card */}
                    <div className="bg-indigo-600 rounded-xl p-3 text-center flex items-center justify-center gap-2 text-xs font-bold shadow-md shadow-indigo-900/30">
                      <Zap className="w-4 h-4 text-amber-300 animate-bounce" />
                      <span>Ready to defeat procrastination?</span>
                    </div>
                  </div>

                </div>
              </div>

              {/* Which Feature Should I Use Decision Matrix */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 font-mono">Which Feature Should I Use?</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {decisionMatrix.map((item, idx) => (
                    <div key={idx} className="bg-slate-950/30 border border-slate-850 rounded-xl p-3.5 space-y-2 flex flex-col justify-between hover:border-indigo-500/25 transition">
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <span className="text-[10px] font-mono font-bold text-slate-500">SCENARIO</span>
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">{item.badge}</span>
                        </div>
                        <h5 className="text-xs font-extrabold text-slate-100">{item.scenario}</h5>
                        <p className="text-[11px] text-slate-400 leading-normal">{item.desc}</p>
                      </div>
                      <div className="pt-2 border-t border-slate-800/50 flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>{item.solution}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Safety, Rules, and Permission Callout */}
              <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs">
                  <h5 className="font-bold text-amber-300">User Safety & Trust Directives</h5>
                  <ul className="list-disc pl-4 space-y-1 text-slate-300 leading-relaxed">
                    <li><strong>Prior Consent Required</strong>: Never register a third-party friend, coworker, or contact as an accountability helper without getting their explicit permission first.</li>
                    <li><strong>Call Noise Responsibility</strong>: Real Twilio audio dials are actual carrier calls. Use them selectively on high-stakes checklists so they don't cause disruptions.</li>
                    <li><strong>Check Credentials & Numbers</strong>: Ensure contact inputs are perfectly structured and verified in your settings before applying high-escalation schedules.</li>
                    <li><strong>Protect Storage Cache</strong>: Local-first fallback schedules are tied to your browser tab. Avoid sweeping cookies or clearing database caches if pending items aren't cloud synced.</li>
                  </ul>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'features' && (
            <div className="space-y-6">
              
              {/* Feature 1: Create Task Plan */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center bg-slate-950/20 border border-slate-850 rounded-2xl p-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-purple-400 uppercase tracking-widest">Intake Console</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-150">Create Task Plan</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Remindly features an unstructured voice-to-text transcription editor that captures chaotic commands effortlessly. After adding details, choose an extractor engine:
                  </p>
                  <ul className="space-y-2 text-xs">
                    <li className="flex items-start gap-2 text-slate-300">
                      <span className="text-emerald-400 font-bold">✔ Local Extractor:</span>
                      <span>Best for basic, formatted, and immediate dates. Completely free.</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-300">
                      <span className="text-indigo-400 font-bold">✔ Gemini Extractor:</span>
                      <span>Parses complex tasks, extracts implicit deadlines, organizes lists, and detects priority.</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-300">
                      <span className="text-purple-400 font-bold">✔ Improve with AI:</span>
                      <span>Selectively restructures, expands, and polishes messy descriptions into clean goals.</span>
                    </li>
                  </ul>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  <span className="text-[10px] font-mono text-slate-500 font-bold uppercase tracking-wider block">Plan Blueprint Metadata</span>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 font-mono">
                    <div className="p-2 bg-slate-950/40 border border-slate-850 rounded">Category (Work/Personal)</div>
                    <div className="p-2 bg-slate-950/40 border border-slate-850 rounded">Urgency/Priority Level</div>
                    <div className="p-2 bg-slate-950/40 border border-slate-850 rounded">Multi-Step Actions</div>
                    <div className="p-2 bg-slate-950/40 border border-slate-850 rounded">Trigger Cascades</div>
                  </div>
                </div>
              </div>

              {/* Feature 2: Dashboard Monitor & Active Task View */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center bg-slate-950/20 border border-slate-850 rounded-2xl p-5">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 order-last md:order-first">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-[10px] font-mono text-slate-400 font-bold uppercase">System Console Panels</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-400 font-bold">LIVE STATE</span>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-300">
                    <div className="p-2 bg-slate-950/30 rounded border border-slate-800 flex items-center gap-2">
                      <LayoutDashboard className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Overall Workspace KPIs & Activity Logs</span>
                    </div>
                    <div className="p-2 bg-slate-950/30 rounded border border-slate-800 flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Active Task Progression & Sub-checklists</span>
                    </div>
                    <div className="p-2 bg-slate-950/30 rounded border border-slate-800 flex items-center gap-2">
                      <Shield className="w-3.5 h-3.5 text-amber-400" />
                      <span>Accountability Escalation Safe States</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                      <LayoutDashboard className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-indigo-400 uppercase tracking-widest">Dashboard & Active Task</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-150">Active Monitor Systems</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    The <strong>Dashboard</strong> evaluates system health, displaying active counts, checklist progress bars, and chronologically organized upcoming alerts.
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Selecting an item opens the <strong>Active Task View</strong>. This panel shows the countdown, lets you trigger manual step progress, execute check-ins, or toggle escalation states if critical tasks need support.
                  </p>
                </div>
              </div>

              {/* Feature 3: Reminder Timeline & Multi-Channel Escalation */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center bg-slate-950/20 border border-slate-850 rounded-2xl p-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                      <CalendarDays className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-indigo-400 uppercase tracking-widest">Chrono Timeline</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-150">Escalation Timelines & Channels</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    The <strong>Reminder Timeline</strong> lists exactly when each alert will trigger before deadlines, outlining progression from simple popups to active call signals.
                  </p>
                  <div className="space-y-2 pt-1.5">
                    <div className="flex gap-2 items-start text-xs text-slate-300">
                      <span className="font-bold text-indigo-400 shrink-0">Popup:</span>
                      <span>Fast, unobtrusive browser overlay alerts.</span>
                    </div>
                    <div className="flex gap-2 items-start text-xs text-slate-300">
                      <span className="font-bold text-purple-400 shrink-0">Email:</span>
                      <span>Formal written alerts containing checklist goals.</span>
                    </div>
                    <div className="flex gap-2 items-start text-xs text-slate-300">
                      <span className="font-bold text-amber-400 shrink-0">Synthetic Call:</span>
                      <span>Interactive voice simulation dialog that rings inside the active browser window. Free, needs zero keys.</span>
                    </div>
                    <div className="flex gap-2 items-start text-xs text-slate-300">
                      <span className="font-bold text-rose-400 shrink-0">Twilio Carrier Call:</span>
                      <span>Actual telephone network dialer that rings your physical cell phone. Requires Twilio setup.</span>
                    </div>
                  </div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
                  <span className="text-[10px] font-mono text-slate-500 font-bold uppercase tracking-wider block">Escalation Cascade Flow</span>
                  <div className="space-y-2 relative pl-4 border-l border-indigo-500/30 font-mono text-[10px] text-slate-300">
                    <div className="relative">
                      <div className="absolute -left-[20.5px] top-1 w-2.5 h-2.5 rounded-full bg-indigo-500"></div>
                      <p className="font-bold text-slate-200">Alert Phase 1 (Popup / Email)</p>
                      <p className="text-slate-500">Soft check-in. Initiates task work prompts.</p>
                    </div>
                    <div className="relative pt-2">
                      <div className="absolute -left-[20.5px] top-3 w-2.5 h-2.5 rounded-full bg-amber-500"></div>
                      <p className="font-bold text-slate-200">Alert Phase 2 (Synthetic/Twilio Call)</p>
                      <p className="text-slate-500">Hard check-in. Phone dials or browser overlay sounds.</p>
                    </div>
                    <div className="relative pt-2">
                      <div className="absolute -left-[20.5px] top-3 w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse"></div>
                      <p className="font-bold text-slate-200">Alert Phase 3 (Accountability Escalation)</p>
                      <p className="text-slate-500">Task fail prevention. Trusted contact is called automatically.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Feature 4: Accountability Contacts */}
              <div className="bg-slate-950/20 border border-slate-850 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-rose-400 uppercase tracking-widest">Social Escalation</span>
                  </div>
                  <span className="text-[10px] font-mono font-bold bg-rose-500/10 text-rose-400 px-2 py-0.5 rounded border border-rose-500/20">ADVANCED SECURITY</span>
                </div>
                <h3 className="text-base font-bold text-slate-150">Accountability Contact Escalate Engine</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  The Accountability Contact feature is Remindly's most powerful behavior modification guardrail. By registering a trusted friend, family member, or mentor, you introduce physical-world social pressure to key deadlines.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                    <h5 className="text-xs font-bold text-slate-200">How it functions:</h5>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      If you ignore 3 successive task reminders, or when the timer hits 10 minutes before the deadline, Remindly auto-dials your contact via Twilio, stating your name and the pending task to prompt manual checkout.
                    </p>
                  </div>
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1">
                    <h5 className="text-xs font-bold text-slate-200">Privacy Safeguards:</h5>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      To prevent security leaks, all phone numbers are automatically masked in standard UI dashboards. Data remains local or secured inside Firebase Firestore, only accessed when active escalation rules trigger.
                    </p>
                  </div>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'system' && (
            <div className="space-y-6">
              
              {/* Local Fallback & Firebase Sync */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center bg-slate-950/20 border border-slate-850 rounded-2xl p-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                      <Database className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-widest">Resilience Architecture</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-150">Local Fallback & Cloud Sync</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Remindly is built offline-first. When Firebase database connectivity drops or storage quotas are exhausted, the client engine enters a fully self-contained local fallback loop.
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Tasks are seamlessly saved and fetched from browser LocalStorage. Cloud sync resumes dynamically as soon as Firestore access returns.
                  </p>
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 text-xs">
                    <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <p className="text-slate-300">
                      <strong>Crucial Instruction</strong>: Never clear browser storage or reset cookies while working in local fallback. Unsynced changes will be lost!
                    </p>
                  </div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                  <span className="text-[10px] font-mono text-slate-500 font-bold uppercase block border-b border-slate-800 pb-2">Database Cache Status Indicators</span>
                  <div className="space-y-2 text-xs text-slate-300">
                    <div className="flex items-center justify-between p-2 bg-slate-950/55 rounded border border-slate-850">
                      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Cloud Synchronized</span>
                      <span className="text-[10px] text-slate-500 font-mono">Firebase Online</span>
                    </div>
                    <div className="flex items-center justify-between p-2 bg-slate-950/55 rounded border border-slate-850">
                      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span> Local Fallback active</span>
                      <span className="text-[10px] text-slate-500 font-mono">Browser Storage Cache</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Insights Dashboard */}
              <div className="bg-slate-950/20 border border-slate-850 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                      <TrendingUp className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono font-bold text-indigo-400 uppercase tracking-widest">Behavioral Analytics</span>
                  </div>
                  <span className="text-[10px] font-mono font-bold bg-indigo-500/10 text-indigo-400 px-2 py-0.5 rounded border border-indigo-500/20">DETERMINISTIC DATA</span>
                </div>
                <h3 className="text-base font-bold text-slate-150">Insights Dashboard Analytics</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  The Insights Dashboard does not use simulated outputs. It implements local mathematical analysis across your checklist logs, scoring task completion rates, identifying repetitive blocker trends, evaluating alert response latency, and forecasting future risk indexes.
                </p>
                <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1 text-xs">
                  <p className="text-slate-200 font-bold">No Gemini Required:</p>
                  <p className="text-slate-400">
                    The core blocker math, category donut distributions, and risk trends run strictly on local device calculations. The "Polish with Gemini" feature acts as an optional, high-fidelity narrative coating—the intelligence engine itself is fully local.
                  </p>
                </div>
              </div>

              {/* Console Settings */}
              <div className="bg-slate-950/20 border border-slate-850 rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-500/10 border border-slate-500/20 text-slate-400">
                    <Settings className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-400 uppercase tracking-widest">Configuration Console</span>
                </div>
                <h3 className="text-base font-bold text-slate-150">Console Settings</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  The Console Settings pane allows deep system configuration. You can edit your custom nickname, set browser audio notification files, purge task databases, toggle fast-demo secondary scales, or register active Twilio carrier credential variables. Customize with caution.
                </p>
              </div>

            </div>
          )}

          {activeTab === 'glossary' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">Important Buttons Glossary</h3>
                <p className="text-xs text-slate-400">Click any control title below to expand its full operational walkthrough, suggested usage, and warnings.</p>
              </div>

              <div className="space-y-2">
                {glossaryItems.map((item) => {
                  const isExpanded = expandedGlossary === item.id;
                  return (
                    <div 
                      key={item.id} 
                      className={`border rounded-xl transition-all duration-200 overflow-hidden ${
                        isExpanded ? 'border-indigo-500/40 bg-slate-950/45' : 'border-slate-800 bg-slate-950/15'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleGlossary(item.id)}
                        className="w-full p-4 flex items-center justify-between text-left cursor-pointer border-0 bg-transparent text-slate-200 hover:text-white"
                      >
                        <span className="text-xs font-extrabold flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${isExpanded ? 'bg-indigo-400' : 'bg-slate-600'}`}></span>
                          {item.name}
                        </span>
                        {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 border-t border-slate-800/50 pt-3 space-y-2 text-xs leading-relaxed text-slate-300">
                          <div>
                            <span className="font-bold text-indigo-400 text-[10px] uppercase font-mono block">What it does</span>
                            <p className="mt-0.5">{item.desc}</p>
                          </div>
                          <div>
                            <span className="font-bold text-purple-400 text-[10px] uppercase font-mono block">When to use</span>
                            <p className="mt-0.5">{item.when}</p>
                          </div>
                          {item.warning && (
                            <div className="p-2 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-300 text-[11px] mt-2 flex items-start gap-1.5">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <p><strong>Warning/Requirement:</strong> {item.warning}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'faq' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">Frequently Asked Questions</h3>
                <p className="text-xs text-slate-400 font-mono uppercase tracking-wider text-indigo-400">FAQS & Troubleshooting</p>
              </div>

              <div className="space-y-2">
                {faqs.map((faq, idx) => {
                  const isExpanded = expandedFaq === idx;
                  return (
                    <div 
                      key={idx} 
                      className={`border rounded-xl transition duration-150 overflow-hidden ${
                        isExpanded ? 'border-indigo-500/40 bg-slate-950/45' : 'border-slate-800 bg-slate-950/15'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleFaq(idx)}
                        className="w-full p-4 flex items-center justify-between text-left cursor-pointer border-0 bg-transparent text-slate-100 hover:text-white"
                      >
                        <span className="text-xs font-extrabold pr-4">{faq.q}</span>
                        {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 border-t border-slate-800/50 pt-3 text-xs leading-relaxed text-slate-300">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="p-5 border-t border-slate-800 flex items-center justify-end gap-3 bg-slate-950/90 backdrop-blur-sm relative z-10">
          <button 
            type="button"
            onClick={onClose}
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white rounded-xl text-xs font-bold transition duration-200 cursor-pointer border-0 shadow-lg shadow-indigo-950/40 flex items-center gap-1.5"
          >
            Got it, open dashboard
          </button>
        </div>

      </div>
    </div>
  );
}
