// =============================================================
// timeUtils.ts
// Single source of truth for precise local time operations.
// =============================================================

/**
 * Returns YYYY-MM-DD using local timezone, NOT UTC.
 */
export function formatLocalDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns HH:mm using local timezone.
 */
export function formatLocalTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

const RELATIVE_AMOUNT_PATTERN =
  String.raw`\d{1,4}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few`;

function parseRelativeAmount(value: string): number | null {
  const normalized = value.toLowerCase().trim().replace(/\s+of$/, "");
  if (/^\d+$/.test(normalized)) return Number(normalized);
  if (normalized === "a" || normalized === "an" || normalized === "one") return 1;
  const words: Record<string, number> = {
    two: 2,
    couple: 2,
    three: 3,
    few: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12
  };
  return words[normalized] ?? null;
}

/**
 * Returns exact timestamp in milliseconds from dueDate, dueTime, and timeBlock.
 * Safely handles missing values, fallback, and inference rules.
 */
export function calculateDeadlineTime(dueDate: string, dueTime: string, timeBlock: string, now: Date): number {
  const dateToUse = dueDate || formatLocalDate(now);
  let timeToUse = "23:59";

  if (dueTime) {
    timeToUse = dueTime;
  } else if (timeBlock) {
    const tb = timeBlock.toLowerCase();
    if (tb.includes("morning")) timeToUse = "09:00";
    else if (tb.includes("afternoon")) timeToUse = "14:00";
    else if (tb.includes("evening")) timeToUse = "18:00";
    else if (tb.includes("tonight")) timeToUse = "21:00";
  }

  const [year, month, day] = dateToUse.split('-').map(Number);
  const [hours, minutes] = timeToUse.split(':').map(Number);
  
  // Construct Date object in local time
  const targetDateObj = new Date(year, month - 1, day, hours, minutes, 0, 0);
  return targetDateObj.getTime();
}

/**
 * Returns remaining milliseconds.
 */
export function getTimeRemaining(deadlineTime: number, now: Date): number {
  return deadlineTime - now.getTime();
}

/**
 * Returns a user-friendly countdown string.
 */
export function formatCountdown(deadlineTime: number, now: Date): string {
  const diffMs = deadlineTime - now.getTime();
  if (diffMs <= 0) {
    return "Overdue";
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);

  if (days > 0) {
    return `${days}d ${totalHours % 24}h remaining`;
  }
  if (totalHours > 0) {
    return `${totalHours}h ${totalMinutes % 60}m remaining`;
  }
  if (totalMinutes > 0) {
    return `${totalMinutes}m ${totalSeconds % 60}s remaining`;
  }
  return `${totalSeconds}s remaining`;
}

/**
 * Normalizes any raw task's timing parameters to ensure consistency.
 * Guarantees properties: dueDate, dueTime, timeBlock, deadlineTime, hasExactTime, timeWasInferred.
 */
export function normalizeTaskTiming(rawTask: any, originalInput: string, now: Date) {
  let dueDate = rawTask?.dueDate || "";
  let dueTime = rawTask?.dueTime || "";
  let timeBlock = rawTask?.timeBlock || "";

  // Check if relative time phrase was used in the original input
  const lowerInput = originalInput.toLowerCase();
  
  // Terms: "in 15 minutes", "within 20 minutes", "one hour from now",
  // "after 1 hour", "in an hour", "in two hours", "half an hour", etc.
  const amount = `(${RELATIVE_AMOUNT_PATTERN})`;
  const fractionHour =
    lowerInput.match(/\b(?:in|within|after)\s+(half|quarter)\s+(?:an?\s+)?hour\b/) ||
    lowerInput.match(/\b(half|quarter)\s+(?:an?\s+)?hour\s+(?:from now|later)\b/);

  const relMin =
    lowerInput.match(new RegExp(`\\b(?:in|within|after)\\s+(?:the\\s+)?(?:next\\s+)?${amount}\\s*(minutes?|mins?|min|m)\\b`, "i")) ||
    lowerInput.match(new RegExp(`\\b${amount}\\s*(minutes?|mins?|min|m)\\s*(from now|later)\\b`, "i"));
  
  const relHr =
    lowerInput.match(new RegExp(`\\b(?:in|within|after)\\s+(?:the\\s+)?(?:next\\s+)?${amount}\\s*(hours?|hrs?|hr|h)\\b`, "i")) ||
    lowerInput.match(new RegExp(`\\b${amount}\\s*(hours?|hrs?|hr|h)\\s*(from now|later)\\b`, "i"));

  let calculatedDeadlineTime: number | null = null;
  let hasExactTime = false;
  let timeWasInferred = false;

  if (fractionHour) {
    const minutes = fractionHour[1] === "half" ? 30 : 15;
    const d = new Date(now.getTime() + minutes * 60 * 1000);
    dueDate = formatLocalDate(d);
    dueTime = formatLocalTime(d);
    calculatedDeadlineTime = d.getTime();
    hasExactTime = true;
    timeWasInferred = false;
    timeBlock = "Anytime Today";
  } else if (relMin) {
    const minutes = parseRelativeAmount(relMin[1]) || 0;
    const d = new Date(now.getTime() + minutes * 60 * 1000);
    dueDate = formatLocalDate(d);
    dueTime = formatLocalTime(d);
    calculatedDeadlineTime = d.getTime();
    hasExactTime = true;
    timeWasInferred = false;
    timeBlock = "Anytime Today"; // or keep existing
  } else if (relHr) {
    const hours = parseRelativeAmount(relHr[1]) || 0;
    const d = new Date(now.getTime() + hours * 60 * 60 * 1000);
    dueDate = formatLocalDate(d);
    dueTime = formatLocalTime(d);
    calculatedDeadlineTime = d.getTime();
    hasExactTime = true;
    timeWasInferred = false;
    timeBlock = "Anytime Today";
  } else {
    // Standard parse checking
    if (dueTime) {
      hasExactTime = true;
      timeWasInferred = false;
    } else {
      hasExactTime = false;
      // Is there a time block?
      if (timeBlock && timeBlock !== "Anytime Today" && timeBlock !== "This Week" && timeBlock !== "Future") {
        timeWasInferred = true;
      } else {
        timeWasInferred = false;
      }
    }
  }

  if (!dueDate) {
    dueDate = formatLocalDate(now);
  }

  if (!calculatedDeadlineTime) {
    calculatedDeadlineTime = calculateDeadlineTime(dueDate, dueTime, timeBlock, now);
  }

  // Get current local timezone offset
  const tzOffset = -now.getTimezoneOffset();
  const tzHours = Math.floor(Math.abs(tzOffset) / 60);
  const tzMins = Math.abs(tzOffset) % 60;
  const sign = tzOffset >= 0 ? "+" : "-";
  const timezone = `UTC${sign}${String(tzHours).padStart(2, "0")}:${String(tzMins).padStart(2, "0")}`;

  return {
    dueDate,
    dueTime,
    timeBlock,
    deadlineTime: calculatedDeadlineTime,
    timezone,
    hasExactTime,
    timeWasInferred
  };
}

/**
 * Returns a user-friendly preview string based on the task timing and current time.
 */
export function getTimingPreviewText(prov: any, now: Date): string {
  if (!prov.deadlineTime) return "No timing selected.";
  
  const diffMs = prov.deadlineTime - now.getTime();
  
  if (prov.hasExactTime) {
    if (diffMs <= 0) {
      return `Overdue (was due at ${prov.dueTime || 'selected time'} on ${prov.dueDate})`;
    }
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) {
      return `Due in ${mins} minutes (at ${prov.dueTime} today)`;
    }
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
      return `Due today at ${prov.dueTime} (in ${hours}h ${mins % 60}m)`;
    }
    return `Due at ${prov.dueTime} on ${prov.dueDate} (${formatCountdown(prov.deadlineTime, now)})`;
  } else {
    // No exact time selected
    const dateStr = prov.dueDate || formatLocalDate(now);
    const todayStr = formatLocalDate(now);
    if (dateStr === todayStr) {
      return "No exact time selected — using end of day for reminder planning.";
    }
    return `No exact time selected — using end of day on ${dateStr} for reminder planning.`;
  }
}
