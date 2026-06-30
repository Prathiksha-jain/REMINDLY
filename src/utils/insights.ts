import { Mission, ReminderItem } from '../types';

export interface DangerZoneInsight {
  category: string;
  timeBucket: 'Morning' | 'Afternoon' | 'Evening' | 'Night';
  completionRate: number;
  totalTasks: number;
  smoothedCompletionRate: number;
  confidence: 'High' | 'Medium' | 'Low' | 'Insufficient data';
  evidence: string;
}

export interface StrengthPatternInsight {
  category: string;
  timeBucket: 'Morning' | 'Afternoon' | 'Evening' | 'Night';
  completionRate: number;
  totalTasks: number;
  smoothedCompletionRate: number;
  confidence: 'High' | 'Medium' | 'Low' | 'Insufficient data';
  evidence: string;
}

export interface EscalationEffectiveness {
  callCompletionRate: number;
  popupCompletionRate: number;
  emailCompletionRate: number;
  callVsPopupMultiplier: number;
  confidence: 'High' | 'Medium' | 'Low' | 'Insufficient data';
  evidence: string;
}

export interface RiskForecastItem {
  taskId: string;
  taskName: string;
  category: string;
  priority: string;
  historicalCompletionRate: number;
  smoothedHistoricalCompletionRate: number;
  riskScore: number;
  riskLabel: 'High Risk' | 'Medium Risk' | 'Low Risk' | 'Insufficient data';
  reason: string;
  suggestedAdjustment: string;
}

export interface BlockerTrendItem {
  category: string;
  blocker: string;
  currentWeekCount: number;
  lastWeekCount: number;
  trend: number;
  trendLabel: 'Rising' | 'Falling' | 'Stable';
  confidence: 'High' | 'Medium' | 'Low' | 'Insufficient data';
  evidence: string;
}

export interface DecisiveRecommendation {
  priorityLevel: number;
  problem: string;
  evidence: string;
  action: string;
}

export interface AdvancedInsights {
  totalTasks: number;
  completedCount: number;
  missedCount: number;
  ignoredRemindersCount: number;
  analyzedTimeRange: string;
  lastAnalysisTime: string;
  
  // Week over week
  completionRateThisWeek: number;
  completionRateLastWeek: number;
  ignoredRemindersThisWeek: number;
  ignoredRemindersLastWeek: number;
  avgResponseTimeThisWeek: number;
  avgResponseTimeLastWeek: number;
  activeRiskCount: number;
  
  dangerZone: DangerZoneInsight | null;
  strengthPattern: StrengthPatternInsight | null;
  escalationEffectiveness: EscalationEffectiveness;
  riskForecast: RiskForecastItem[];
  blockerIntelligence: BlockerTrendItem[];
  recommendation: DecisiveRecommendation;
}

// Helper to determine time bucket
export function getTimeBucket(createdAtStr?: string): 'Morning' | 'Afternoon' | 'Evening' | 'Night' {
  if (!createdAtStr) return 'Afternoon';
  try {
    const date = new Date(createdAtStr);
    const hours = date.getHours();
    if (hours >= 5 && hours < 12) return 'Morning';
    if (hours >= 12 && hours < 17) return 'Afternoon';
    if (hours >= 17 && hours < 21) return 'Evening';
    return 'Night';
  } catch {
    return 'Afternoon';
  }
}

// Helper for confidence and evidence labels
function getConfidenceAndEvidence(sampleSize: number, contextLabel: string): { confidence: 'High' | 'Medium' | 'Low' | 'Insufficient data', evidence: string } {
  if (sampleSize >= 10) {
    return { confidence: 'High', evidence: `Based on ${sampleSize} ${contextLabel} · High confidence` };
  } else if (sampleSize >= 5) {
    return { confidence: 'Medium', evidence: `Based on ${sampleSize} ${contextLabel} · Medium confidence` };
  } else if (sampleSize >= 3) {
    return { confidence: 'Low', evidence: `Based on ${sampleSize} ${contextLabel} · Low confidence` };
  } else {
    return { confidence: 'Insufficient data', evidence: `Fewer than 3 ${contextLabel} logged · Insufficient data` };
  }
}

// Helper to get response time in minutes for a reminder
function getReminderResponseTimeMinutes(r: ReminderItem): number | null {
  const baseline = r.triggeredAt || r.sentAt || r.scheduledAt || r.createdAt;
  if (!baseline) return null;
  const response = r.acknowledgedAt || r.completedAt || r.snoozedAt || r.ignoredAt;
  if (!response) return null;
  try {
    const diffMs = new Date(response).getTime() - new Date(baseline).getTime();
    if (diffMs < 0) return 0;
    return diffMs / (1000 * 60); // minutes
  } catch {
    return null;
  }
}

export function computeAdvancedInsights(missions: Mission[]): AdvancedInsights {
  const nowMs = Date.now();
  const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

  // 1. Core counters
  const completed = missions.filter(m => m.status === 'completed');
  const missed = missions.filter(m => m.status === 'overdue' || (m.status as any) === 'missed');
  
  let totalIgnoredCount = 0;
  missions.forEach(m => {
    if (m.reminderSchedule) {
      m.reminderSchedule.forEach(r => {
        if (r.status === 'ignored' || r.status === 'popup_ignored') {
          totalIgnoredCount++;
        }
      });
    }
  });

  // Calculate time range analyzed
  let analyzedTimeRange = "All historical data";
  if (missions.length > 0) {
    const dates = missions
      .map(m => new Date(m.createdAt).getTime())
      .filter(t => !isNaN(t))
      .sort((a, b) => a - b);
    if (dates.length > 0) {
      const earliest = new Date(dates[0]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
      const latest = new Date(dates[dates.length - 1]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
      analyzedTimeRange = `${earliest} to ${latest}`;
    }
  }

  // 2. Week-over-Week split
  const thisWeekTasks = missions.filter(m => {
    const t = new Date(m.createdAt).getTime();
    return t >= nowMs - ONE_WEEK_MS && t <= nowMs;
  });

  const lastWeekTasks = missions.filter(m => {
    const t = new Date(m.createdAt).getTime();
    return t >= nowMs - TWO_WEEKS_MS && t < nowMs - ONE_WEEK_MS;
  });

  // Week-over-Week: Completion Rate
  const completedThisWeek = thisWeekTasks.filter(m => m.status === 'completed').length;
  const completionRateThisWeek = thisWeekTasks.length > 0 ? completedThisWeek / thisWeekTasks.length : 0;

  const completedLastWeek = lastWeekTasks.filter(m => m.status === 'completed').length;
  const completionRateLastWeek = lastWeekTasks.length > 0 ? completedLastWeek / lastWeekTasks.length : 0;

  // Week-over-Week: Ignored reminders
  let ignoredThisWeek = 0;
  thisWeekTasks.forEach(m => {
    if (m.reminderSchedule) {
      m.reminderSchedule.forEach(r => {
        if (r.status === 'ignored' || r.status === 'popup_ignored') ignoredThisWeek++;
      });
    }
  });

  let ignoredLastWeek = 0;
  lastWeekTasks.forEach(m => {
    if (m.reminderSchedule) {
      m.reminderSchedule.forEach(r => {
        if (r.status === 'ignored' || r.status === 'popup_ignored') ignoredLastWeek++;
      });
    }
  });

  // Week-over-Week: Response Time
  const responseTimesThisWeek: number[] = [];
  thisWeekTasks.forEach(m => {
    if (m.reminderSchedule) {
      m.reminderSchedule.forEach(r => {
        const t = getReminderResponseTimeMinutes(r);
        if (t !== null) responseTimesThisWeek.push(t);
      });
    }
  });
  const avgResponseTimeThisWeek = responseTimesThisWeek.length > 0
    ? responseTimesThisWeek.reduce((a, b) => a + b, 0) / responseTimesThisWeek.length
    : 0;

  const responseTimesLastWeek: number[] = [];
  lastWeekTasks.forEach(m => {
    if (m.reminderSchedule) {
      m.reminderSchedule.forEach(r => {
        const t = getReminderResponseTimeMinutes(r);
        if (t !== null) responseTimesLastWeek.push(t);
      });
    }
  });
  const avgResponseTimeLastWeek = responseTimesLastWeek.length > 0
    ? responseTimesLastWeek.reduce((a, b) => a + b, 0) / responseTimesLastWeek.length
    : 0;

  // 3. Behavioral Patterns (Danger Zone & Strength Patterns)
  // Group by (Category, TimeBucket)
  const patternGroups: {
    [key: string]: {
      category: string;
      timeBucket: 'Morning' | 'Afternoon' | 'Evening' | 'Night';
      completed: number;
      total: number;
    }
  } = {};

  missions.forEach(m => {
    const cat = m.category || 'Other';
    const tb = getTimeBucket(m.createdAt);
    const key = `${cat}||${tb}`;
    if (!patternGroups[key]) {
      patternGroups[key] = { category: cat, timeBucket: tb, completed: 0, total: 0 };
    }
    patternGroups[key].total++;
    if (m.status === 'completed') {
      patternGroups[key].completed++;
    }
  });

  const patternList = Object.values(patternGroups).map(g => {
    const completionRate = g.total > 0 ? g.completed / g.total : 0;
    const smoothedCompletionRate = (g.completed + 1) / (g.total + 2);
    const confAndEv = getConfidenceAndEvidence(g.total, `${g.category} tasks in the ${g.timeBucket.toLowerCase()}`);
    return {
      ...g,
      completionRate,
      smoothedCompletionRate,
      ...confAndEv
    };
  });

  // Filter for minimum sample size 3
  const validPatterns = patternList.filter(p => p.total >= 3);

  let dangerZone: DangerZoneInsight | null = null;
  let strengthPattern: StrengthPatternInsight | null = null;

  if (validPatterns.length > 0) {
    // Sort ascending for danger (lowest completion rate)
    const sortedDanger = [...validPatterns].sort((a, b) => a.smoothedCompletionRate - b.smoothedCompletionRate);
    const worst = sortedDanger[0];
    dangerZone = {
      category: worst.category,
      timeBucket: worst.timeBucket,
      completionRate: worst.completionRate,
      totalTasks: worst.total,
      smoothedCompletionRate: worst.smoothedCompletionRate,
      confidence: worst.confidence,
      evidence: worst.evidence
    };

    // Sort descending for strength (highest completion rate)
    const sortedStrength = [...validPatterns].sort((a, b) => b.smoothedCompletionRate - a.smoothedCompletionRate);
    const best = sortedStrength[0];
    strengthPattern = {
      category: best.category,
      timeBucket: best.timeBucket,
      completionRate: best.completionRate,
      totalTasks: best.total,
      smoothedCompletionRate: best.smoothedCompletionRate,
      confidence: best.confidence,
      evidence: best.evidence
    };
  }

  // 4. Escalation Effectiveness
  const tasksWithCall = missions.filter(m => m.reminderSchedule && m.reminderSchedule.some(r => r.channel === 'call'));
  const tasksWithPopupOnly = missions.filter(m => m.reminderSchedule && m.reminderSchedule.length > 0 && m.reminderSchedule.every(r => r.channel === 'in_app'));
  const tasksWithEmail = missions.filter(m => m.reminderSchedule && m.reminderSchedule.some(r => r.channel === 'email'));

  const completedCallsCount = tasksWithCall.filter(m => m.status === 'completed').length;
  const callCompletionRate = tasksWithCall.length > 0 ? completedCallsCount / tasksWithCall.length : 0;

  const completedPopupsCount = tasksWithPopupOnly.filter(m => m.status === 'completed').length;
  const popupCompletionRate = tasksWithPopupOnly.length > 0 ? completedPopupsCount / tasksWithPopupOnly.length : 0;

  const completedEmailsCount = tasksWithEmail.filter(m => m.status === 'completed').length;
  const emailCompletionRate = tasksWithEmail.length > 0 ? completedEmailsCount / tasksWithEmail.length : 0;

  const callVsPopupMultiplier = popupCompletionRate > 0 ? callCompletionRate / popupCompletionRate : 0;

  const totalRemindersCount = (tasksWithCall.length + tasksWithPopupOnly.length + tasksWithEmail.length);
  const escalationConfidence = getConfidenceAndEvidence(totalRemindersCount, "escalation paths");

  const escalationEffectiveness: EscalationEffectiveness = {
    callCompletionRate,
    popupCompletionRate,
    emailCompletionRate,
    callVsPopupMultiplier,
    confidence: escalationConfidence.confidence,
    evidence: escalationConfidence.evidence
  };

  // 5. Risk Forecast for active tasks
  const activeMissions = missions.filter(m => m.status === 'active');
  const pastMissions = missions.filter(m => m.status !== 'active');

  const riskForecast: RiskForecastItem[] = activeMissions.map(m => {
    const cat = m.category || 'Other';
    const prio = m.priority || 'medium';

    // Similarity group: category + priority
    const similarPast = pastMissions.filter(p => (p.category || 'Other') === cat && (p.priority || 'medium').toLowerCase() === prio.toLowerCase());
    
    let completedSimilarPastTasks = similarPast.filter(p => p.status === 'completed').length;
    let totalSimilarPastTasks = similarPast.length;
    let fallbackUsed = false;
    let insufficientHistory = false;

    // Fallback 1: category-level history
    if (totalSimilarPastTasks < 3) {
      const sameCatPast = pastMissions.filter(p => (p.category || 'Other') === cat);
      if (sameCatPast.length >= 3) {
        completedSimilarPastTasks = sameCatPast.filter(p => p.status === 'completed').length;
        totalSimilarPastTasks = sameCatPast.length;
        fallbackUsed = true;
      } else {
        insufficientHistory = true;
      }
    }

    const historicalCompletionRate = totalSimilarPastTasks > 0 ? completedSimilarPastTasks / totalSimilarPastTasks : 1.0;
    const smoothedHistoricalCompletionRate = (completedSimilarPastTasks + 1) / (totalSimilarPastTasks + 2);
    const riskScore = 1 - (insufficientHistory ? 0.5 : smoothedHistoricalCompletionRate);

    let riskLabel: 'High Risk' | 'Medium Risk' | 'Low Risk' | 'Insufficient data' = 'Low Risk';
    if (insufficientHistory) {
      riskLabel = 'Insufficient data';
    } else if (riskScore >= 0.60) {
      riskLabel = 'High Risk';
    } else if (riskScore >= 0.35) {
      riskLabel = 'Medium Risk';
    }

    const reason = insufficientHistory
      ? 'Not enough history to forecast risk reliably.'
      : fallbackUsed
        ? `Based on ${totalSimilarPastTasks} similar past tasks in category '${cat}' which had a ${Math.round(historicalCompletionRate * 100)}% completion rate.`
        : `Based on ${totalSimilarPastTasks} past tasks with exact match (${cat} + ${prio}) which had a ${Math.round(historicalCompletionRate * 100)}% completion rate.`;

    const suggestedAdjustment = riskScore >= 0.60
      ? 'Enable call reminders immediately and reschedule away from late hours to break stress loops.'
      : riskScore >= 0.35
        ? 'Consider adding a proactive checklist or enabling email nudge alerts.'
        : 'Current strategy looks optimal. Keep active monitoring enabled.';

    return {
      taskId: m.id,
      taskName: m.taskName,
      category: cat,
      priority: prio,
      historicalCompletionRate,
      smoothedHistoricalCompletionRate,
      riskScore,
      riskLabel,
      reason,
      suggestedAdjustment
    };
  });

  const activeRiskCount = riskForecast.filter(r => r.riskLabel === 'High Risk').length;

  // 6. Blocker Intelligence (group by category + blocker reason)
  const blockerTrends: {
    [key: string]: {
      category: string;
      blocker: string;
      currentWeekCount: number;
      lastWeekCount: number;
    }
  } = {};

  // Current week blockers
  thisWeekTasks.forEach(m => {
    const cat = m.category || 'Other';
    if (m.blockers) {
      m.blockers.forEach(b => {
        const cleaned = b.trim();
        if (!cleaned) return;
        const key = `${cat}||${cleaned}`;
        if (!blockerTrends[key]) {
          blockerTrends[key] = { category: cat, blocker: cleaned, currentWeekCount: 0, lastWeekCount: 0 };
        }
        blockerTrends[key].currentWeekCount++;
      });
    }
  });

  // Last week blockers
  lastWeekTasks.forEach(m => {
    const cat = m.category || 'Other';
    if (m.blockers) {
      m.blockers.forEach(b => {
        const cleaned = b.trim();
        if (!cleaned) return;
        const key = `${cat}||${cleaned}`;
        if (!blockerTrends[key]) {
          blockerTrends[key] = { category: cat, blocker: cleaned, currentWeekCount: 0, lastWeekCount: 0 };
        }
        blockerTrends[key].lastWeekCount++;
      });
    }
  });

  const blockerIntelligence: BlockerTrendItem[] = Object.values(blockerTrends).map(item => {
    const trend = item.currentWeekCount - item.lastWeekCount;
    const trendLabel: 'Rising' | 'Falling' | 'Stable' = trend > 0 ? 'Rising' : trend < 0 ? 'Falling' : 'Stable';
    const totalCount = item.currentWeekCount + item.lastWeekCount;
    const confAndEv = getConfidenceAndEvidence(totalCount, `blocker logs`);
    return {
      ...item,
      trend,
      trendLabel,
      ...confAndEv
    };
  }).sort((a, b) => b.currentWeekCount - a.currentWeekCount);

  // 7. One Decisive Recommendation (Deterministic Priority Rules)
  let recommendation: DecisiveRecommendation = {
    priorityLevel: 5,
    problem: 'Maintain momentum',
    evidence: 'There are no active critical warnings or overdue signals across your tasks.',
    action: 'Keep up your current task preparation habits. Break new complex items into micro-steps immediately upon creation.'
  };

  // Priority 1: High risk active task exists
  const highRiskActiveItem = riskForecast.find(r => r.riskLabel === 'High Risk');
  if (highRiskActiveItem) {
    recommendation = {
      priorityLevel: 1,
      problem: `High Risk Active Task: "${highRiskActiveItem.taskName}"`,
      evidence: `Tasks with similarity (${highRiskActiveItem.category} + ${highRiskActiveItem.priority}) exhibit a historical failure rate of ${Math.round((1 - highRiskActiveItem.smoothedHistoricalCompletionRate) * 100)}%.`,
      action: `Upgrade the reminder strategy for "${highRiskActiveItem.taskName}". ${highRiskActiveItem.suggestedAdjustment}`
    };
  }
  // Priority 2: One category + time bucket has a very low completion rate (smoothed completion rate < 0.40)
  else if (dangerZone && dangerZone.smoothedCompletionRate < 0.45 && dangerZone.totalTasks >= 3) {
    recommendation = {
      priorityLevel: 2,
      problem: `Vulnerable Schedule: ${dangerZone.category} tasks in the ${dangerZone.timeBucket.toLowerCase()}`,
      evidence: `You complete only ${Math.round(dangerZone.completionRate * 100)}% of tasks matching this category and creation slot (Smoothed completion rate: ${Math.round(dangerZone.smoothedCompletionRate * 100)}%).`,
      action: `Shift your scheduled slot for new ${dangerZone.category} tasks away from the ${dangerZone.timeBucket.toLowerCase()} period to reduce procrastination friction.`
    };
  }
  // Priority 3: One reminder channel strongly outperforms another (e.g. Call is much better than popup)
  else if (callCompletionRate > popupCompletionRate * 1.5 && tasksWithCall.length >= 3 && tasksWithPopupOnly.length >= 3) {
    recommendation = {
      priorityLevel: 3,
      problem: 'Sub-Optimal Reminder Channel Configuration',
      evidence: `Outbound voice call check-ins achieve a ${Math.round(callCompletionRate * 100)}% success rate, whereas local popups alone achieve only ${Math.round(popupCompletionRate * 100)}%.`,
      action: 'Configure automated phone calls for your high-priority items. Verbal escalation is currently your most effective completion vector.'
    };
  }
  // Priority 4: If a blocker is rising
  else {
    const risingBlocker = blockerIntelligence.find(b => b.trendLabel === 'Rising');
    if (risingBlocker) {
      recommendation = {
        priorityLevel: 4,
        problem: `Rising Friction: Blocker "${risingBlocker.blocker}"`,
        evidence: `The obstacle "${risingBlocker.blocker}" was logged ${risingBlocker.currentWeekCount} times this week, rising from ${risingBlocker.lastWeekCount} last week.`,
        action: `Integrate a proactive checklist to neutralize "${risingBlocker.blocker}" prior to launching any new ${risingBlocker.category} tasks.`
      };
    }
    // Priority 5: Default (Strongest pattern continuation)
    else if (strengthPattern && strengthPattern.smoothedCompletionRate >= 0.70 && strengthPattern.totalTasks >= 3) {
      recommendation = {
        priorityLevel: 5,
        problem: 'Sustain Peak Momentum',
        evidence: `Your peak operational window is ${strengthPattern.category} tasks created in the ${strengthPattern.timeBucket.toLowerCase()} (${Math.round(strengthPattern.completionRate * 100)}% completion).`,
        action: `Bundle new urgent administrative and focus items into the ${strengthPattern.timeBucket.toLowerCase()} block to leverage high-performance cognitive states.`
      };
    }
  }

  return {
    totalTasks: missions.length,
    completedCount: completed.length,
    missedCount: missed.length,
    ignoredRemindersCount: totalIgnoredCount,
    analyzedTimeRange,
    lastAnalysisTime: new Date().toISOString(),
    
    completionRateThisWeek,
    completionRateLastWeek,
    ignoredRemindersThisWeek: ignoredThisWeek,
    ignoredRemindersLastWeek: ignoredLastWeek,
    avgResponseTimeThisWeek,
    avgResponseTimeLastWeek,
    activeRiskCount,
    
    dangerZone,
    strengthPattern,
    escalationEffectiveness,
    riskForecast,
    blockerIntelligence,
    recommendation
  };
}

export function getLocalFallbackSummary(insights: AdvancedInsights): string {
  const compRateStr = `${Math.round((insights.completionRateThisWeek || 0) * 100)}%`;
  let summary = `This week, your task completion rate is ${compRateStr} across ${insights.totalTasks} analyzed tasks. `;
  
  if (insights.strengthPattern && insights.strengthPattern.totalTasks >= 3) {
    summary += `Your strongest pattern is completing ${insights.strengthPattern.category} tasks in the ${insights.strengthPattern.timeBucket.toLowerCase()}. `;
  }
  
  if (insights.dangerZone && insights.dangerZone.totalTasks >= 3) {
    summary += `Your biggest friction point seems to be ${insights.dangerZone.category} tasks in the ${insights.dangerZone.timeBucket.toLowerCase()}. `;
  }

  if (insights.recommendation) {
    summary += `Recommended next step: ${insights.recommendation.action}`;
  } else {
    summary += `What to try next: consider breaking down your upcoming focus items into smaller, bite-sized tasks.`;
  }
  return summary;
}
