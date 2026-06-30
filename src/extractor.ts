// =============================================================
// extractor.ts
// Intelligent task/reminder extraction — local NLP fallback +
// FIXED merge logic that trusts Gemini's output instead of
// discarding it.
//
// HOW TO WIRE THIS IN:
// 1. Delete `generateLocalFallbackExtraction` from App.tsx and
//    import it from here instead:
//      import { generateLocalFallbackExtraction, normalizeWithLocalIntelligence } from './extractor';
//
// 2. Replace the closure-based call sites:
//      OLD: generateLocalFallbackExtraction(text)
//      NEW: generateLocalFallbackExtraction(text, settings.fastMode)
//
// 3. Delete the `normalizeWithLocalIntelligence` function that
//    currently lives INSIDE handlePanicDumpSubmit, and replace
//    its call site:
//      OLD: normalizeWithLocalIntelligence(rawTask, originalInput)
//      NEW: normalizeWithLocalIntelligence(rawTask, originalInput, settings.fastMode)
//
// Everything else (buildProvisionalMission, the Gemini fetch call,
// etc.) stays exactly as-is — the return shape is unchanged and
// backward compatible (it just adds a `reminderRecurrence` field).
// =============================================================

// ----------------------- Types -----------------------

export type Priority = "Critical" | "High" | "Medium" | "Low";
export type Recurrence = "None" | "Daily" | "Weekly" | "Monthly" | "Custom";
export type ReminderRecurrence = "None" | "UntilDue"; // NEW: see section 7 below

export interface ExtractedTask {
  taskName: string;
  description: string;
  category: string;
  subCategory: string;
  priority: Priority;
  riskScore: number;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:MM or ""
  timeBlock: string;
  recurrence: Recurrence;          // does the TASK itself repeat (e.g. "drink water daily")
  reminderRecurrence: ReminderRecurrence; // does a ONE-TIME event get repeated reminders until it happens
  reminderType: "popup" | "email" | "call";
  blockers: string[];
  actionPlan: string[];
  suggestedReminderPlan: { type: string; triggerTimeOffsetMinutes: number; message: string }[];
  _sourceText: string;
  
  criticalness?: 'low' | 'medium' | 'high' | 'critical' | 'Critical' | 'High' | 'Medium' | 'Low';
  criticalnessReason?: string;
  criticalnessSource?: 'explicit_user_intent' | 'task_consequence' | 'default' | 'manual_user_edit';
  criticalnessLocked?: boolean;
}

// ----------------------- Small date/time helpers -----------------------

const pad = (n: number) => String(n).padStart(2, "0");
const formatDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const formatTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const isValidDate = (v: any) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [year, month, day] = v.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
};
const isValidTime = (v: any) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6
};

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

interface ParsedDue {
  dueDate: string;
  dueTime: string;
  relativeMinutes: number | null;
  timeBlock: string;
  hasExplicitDate: boolean;
  hasExplicitTime: boolean;
}

const DATE_SIGNAL =
  /\b(today|tomorrow|tonight|day after tomorrow|this (?:week|weekend|month)|next (?:week|weekend|month)|end of (?:the )?(?:day|week|month)|eod|cob|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)?(?:\s+of)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))\b/i;
const TIME_SIGNAL =
  /\b(noon|midnight|morning|afternoon|evening|tonight|breakfast|lunch|lunchtime|lunch time|dinner|dinner time|bedtime|eod|cob|(?:at|by|before|around)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?|\d{1,2}(?:[:.]\d{2})\s*(?:am|pm)|\d{1,2}\s*(?:am|pm)|half past \d{1,2}(?:\s*(?:am|pm))?|quarter (?:past|to) \d{1,2}(?:\s*(?:am|pm))?)\b/i;
const RELATIVE_SIGNAL =
  /\b(?:in|within|after)\s+(?:the\s+)?(?:next\s+)?(?:(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few)|\d{1,4})\s*(?:minutes?|mins?|min|hours?|hrs?|hr|days?|weeks?|months?)\b|\b(?:(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few)|\d{1,4})\s*(?:minutes?|mins?|min|hours?|hrs?|hr|days?|weeks?|months?)\s*(?:from now|later)\b|\b(?:half|quarter)\s+(?:an?\s+)?hour\s+(?:from now|later)\b|\b(?:in|within|after)\s+(?:half|quarter)\s+(?:an?\s+)?hour\b/i;
const NUMBER_AMOUNT_PATTERN =
  String.raw`a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few`;

function normalizeInput(value: string): string {
  return value
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.;!?])/g, "$1")
    .trim();
}

function parseNumberWord(value: string): number {
  const normalized = value.toLowerCase().replace(/\s+of$/, "");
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
  if (words[normalized] !== undefined) return words[normalized];
  return Number(normalized);
}

function matchRelativeDuration(value: string, unitPattern: string, maxDigits: number): RegExpMatchArray | null {
  const amount = `(${NUMBER_AMOUNT_PATTERN}|\\d{1,${maxDigits}})`;
  return (
    value.match(new RegExp(`\\b(?:in|within|after)\\s+(?:the\\s+)?(?:next\\s+)?${amount}\\s*(${unitPattern})\\b`, "i")) ||
    value.match(new RegExp(`\\b${amount}\\s*(${unitPattern})\\s*(?:from now|later)\\b`, "i"))
  );
}

function validLocalDate(year: number, month: number, day: number): Date | null {
  const result = new Date(year, month, day);
  return (
    result.getFullYear() === year &&
    result.getMonth() === month &&
    result.getDate() === day
  ) ? result : null;
}

function hasValidNumericDateSignal(value: string, fallbackYear: number): boolean {
  const iso = value.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso && validLocalDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))) return true;

  const dmy = value.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (!dmy) return false;
  let year = dmy[3] ? Number(dmy[3]) : fallbackYear;
  if (year < 100) year += 2000;
  return !!validLocalDate(year, Number(dmy[2]) - 1, Number(dmy[1]));
}

function addCalendarMonths(date: Date, months: number): Date {
  const day = date.getDate();
  const firstOfTarget = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
  return new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    Math.min(day, lastDay),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds()
  );
}

function hasTemporalSignal(value: string): boolean {
  return DATE_SIGNAL.test(value) || TIME_SIGNAL.test(value) || RELATIVE_SIGNAL.test(value);
}

function resolveWeekdayDate(phrase: string, now: Date): string {
  const lower = phrase.toLowerCase();
  for (const [day, dayNum] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${day}\\b`, "i").test(lower)) {
      const d = new Date(now);
      const currentDay = d.getDay();
      let diff = dayNum - currentDay;
      const isThisDay = new RegExp(`\\bthis\\s+${day}\\b`, "i").test(lower);
      const isNextDay = new RegExp(`\\bnext\\s+${day}\\b`, "i").test(lower);

      if (isThisDay) {
        if (diff < 0) diff += 7;
      } else {
        if (diff <= 0) diff += 7;
      }
      // "next Friday" means the Friday after the nearest upcoming Friday.
      if (isNextDay) {
        diff += 7;
      }
      d.setDate(d.getDate() + diff);
      return formatDate(d);
    }
  }
  return "";
}

function resolveOrdinalDate(phrase: string, now: Date): string {
  const lower = phrase.toLowerCase();
  const monthNames = Object.keys(MONTHS).join("|");

  // "1st of july", "1st july", "21st of august 2026"
  let m = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthNames})\\b(?:[, ]+(\\d{4}))?`, "i"));
  // "july 1st", "july 1", "august 21, 2026"
  if (!m) m = lower.match(new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:[, ]+(\\d{4}))?`, "i"));

  if (!m) return "";

  let day: number, monthKey: string, yearStr: string | undefined;
  if (MONTHS[m[1]] !== undefined) {
    monthKey = m[1]; day = Number(m[2]); yearStr = m[3];
  } else {
    day = Number(m[1]); monthKey = m[2]; yearStr = m[3];
  }
  const month = MONTHS[monthKey];
  const year = yearStr ? Number(yearStr) : now.getFullYear();
  let d = validLocalDate(year, month, day);
  if (!d) return "";
  // If no year was given and the date already passed this year, assume next year.
  if (!yearStr && d.getTime() < now.getTime() - 24 * 60 * 60 * 1000) {
    d = validLocalDate(year + 1, month, day);
    if (!d) return "";
  }
  return formatDate(d);
}

function getTimeBlock(dueTime: string, phrase: string, dueDate: string, now: Date): string {
  const lower = phrase.toLowerCase();
  if (/\btonight\b/.test(lower)) return "Tonight";
  if (/\bmorning\b/.test(lower)) return "Morning";
  if (/\bafternoon\b/.test(lower)) return "Afternoon";
  if (/\bevening\b/.test(lower)) return "Evening";

  if (dueTime) {
    const hour = Number(dueTime.split(":")[0]);
    if (hour >= 5 && hour < 12) return "Morning";
    if (hour >= 12 && hour < 17) return "Afternoon";
    if (hour >= 17 && hour < 20) return "Evening";
    return "Tonight";
  }

  const today = formatDate(now);
  if (dueDate === today) return "Anytime Today";
  const deadline = new Date(`${dueDate}T23:59:00`);
  const diffDays = Math.ceil((deadline.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  return diffDays <= 7 ? "This Week" : "Future";
}

function resolveExplicitDate(phrase: string, now: Date): string {
  const lower = phrase.toLowerCase();
  if (/\bday after tomorrow\b/.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 2);
    return formatDate(d);
  }
  if (/\btoday\b/.test(lower)) return formatDate(now);
  if (/\btomorrow\b/.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return formatDate(d);
  }

  const relativeCalendar = lower.match(
    /\b(?:in|within|after)\s+(?:the\s+)?(?:next\s+)?(a|an|one|\d{1,3})\s*(weeks?|months?)\b/
  );
  if (relativeCalendar) {
    const amount = parseNumberWord(relativeCalendar[1]);
    if (Number.isFinite(amount) && amount > 0) {
      if (relativeCalendar[2].startsWith("week")) {
        const d = new Date(now);
        d.setDate(d.getDate() + amount * 7);
        return formatDate(d);
      }
      return formatDate(addCalendarMonths(now, amount));
    }
  }

  const ordinal = resolveOrdinalDate(phrase, now);
  if (ordinal) return ordinal;

  const weekday = resolveWeekdayDate(phrase, now);
  if (weekday) return weekday;

  if (/\bthis weekend\b/.test(lower)) {
    const d = new Date(now);
    let diff = 6 - d.getDay();
    if (diff < 0) diff += 7;
    d.setDate(d.getDate() + diff);
    return formatDate(d);
  }
  if (/\bnext weekend\b/.test(lower)) {
    const d = new Date(now);
    let diff = 6 - d.getDay();
    if (diff === 0) diff = 7;
    else if (diff < 0) diff += 7;
    else diff += 7;
    d.setDate(d.getDate() + diff);
    return formatDate(d);
  }

  if (/\bend of (?:the )?week\b/.test(lower)) {
    const d = new Date(now);
    const diff = (7 - d.getDay()) % 7;
    d.setDate(d.getDate() + diff);
    return formatDate(d);
  }
  if (/\bend of (?:the )?month\b/.test(lower)) {
    return formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  }

  // "next week" with no specific weekday -> +7 days from now.
  if (/\bnext week\b/.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 7);
    return formatDate(d);
  }
  if (/\bnext month\b/.test(lower)) {
    return formatDate(addCalendarMonths(now, 1));
  }

  const isoMatch = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const d = validLocalDate(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    if (d) return formatDate(d);
  }

  // dd/mm or dd-mm(-yyyy)
  const dateMatch = lower.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    let year = dateMatch[3] ? Number(dateMatch[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    let d = validLocalDate(year, month - 1, day);
    if (d && !dateMatch[3] && d.getTime() < now.getTime() - 24 * 60 * 60 * 1000) {
      d = validLocalDate(year + 1, month - 1, day);
    }
    if (d) return formatDate(d);
  }

  // "on the 15th" / "by 3rd" -> current month if still upcoming, otherwise next month.
  const dayOnly = lower.match(/\b(?:on|by|before)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    let d = validLocalDate(now.getFullYear(), now.getMonth(), day);
    if (!d || d.getTime() < now.getTime() - 24 * 60 * 60 * 1000) {
      const nextMonth = addCalendarMonths(new Date(now.getFullYear(), now.getMonth(), 1), 1);
      d = validLocalDate(nextMonth.getFullYear(), nextMonth.getMonth(), day);
    }
    if (d) return formatDate(d);
  }

  return formatDate(now);
}

function resolveExplicitTime(phrase: string): string {
  const lower = phrase.toLowerCase();

  if (/\bmidnight\b/.test(lower)) return "00:00";
  if (/\bnoon\b|\blunch\s*time\b|\blunchtime\b/.test(lower)) return "12:00";
  if (/\b(?:eod|cob|close of business)\b/.test(lower)) return "17:00";
  if (/\bend of (?:the )?day\b/.test(lower)) return "23:59";
  if (/\bbreakfast(?:\s*time)?\b/.test(lower)) return "08:00";
  if (/\bdinner(?:\s*time)?\b/.test(lower)) return "19:00";
  if (/\bbedtime\b/.test(lower)) return "22:00";

  const conversational = lower.match(
    /\b(half|quarter)\s+(past|to)\s+(\d{1,2})(?:\s*(am|pm))?\b/
  );
  if (conversational) {
    let hour = Number(conversational[3]);
    let minute = conversational[1] === "half" ? 30 : 15;
    if (conversational[2] === "to") {
      hour -= 1;
      minute = 45;
    }
    if (hour <= 0) hour += 12;
    const meridiem = conversational[4];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (!meridiem) {
      if (/\b(afternoon|evening|tonight|dinner)\b/.test(lower) && hour < 12) hour += 12;
      if (/\bmorning\b/.test(lower) && hour === 12) hour = 0;
    }
    if (hour >= 0 && hour <= 23) return `${pad(hour)}:${pad(minute)}`;
  }

  const ampm =
    lower.match(/\b(?:at|by|before|around|from)?\s*(\d{1,2})(?::|\.)(\d{2})\s*(am|pm)\b/) ||
    lower.match(/\b(?:at|by|before|around|from)?\s*(\d{1,2})\s*(am|pm)\b/) ||
    lower.match(/\b(?:at|by|before|around)\s+(\d{1,2})(?::(\d{2}))\b/);

  if (ampm) {
    let hour = Number(ampm[1]);
    const hasMinutes = /^\d{2}$/.test(ampm[2] || "");
    const minute = hasMinutes ? Number(ampm[2]) : 0;
    const meridiem = hasMinutes ? ampm[3] : ampm[2];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (!meridiem) {
      if (/\b(afternoon|evening|tonight|dinner)\b/.test(lower) && hour < 12) hour += 12;
      if (/\bmorning\b/.test(lower) && hour === 12) hour = 0;
      if (/\b(?:by|before)\s+\d{1,2}(?::|\.)?\d{0,2}\b/.test(lower) && hour >= 1 && hour <= 7) hour += 12;
    }
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return `${pad(hour)}:${pad(minute)}`;
  }

  // 24-hour explicit time with no am/pm, e.g. "14:30", "at 18:00"
  const hr24 = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hr24) {
    const hour = Number(hr24[1]);
    const minute = Number(hr24[2]);
    return `${pad(hour)}:${pad(minute)}`;
  }

  // Compact 24-hour time, e.g. "1730".
  const compact = lower.match(/\b(?:at|by|before)\s+([01]\d|2[0-3])([0-5]\d)\b/);
  if (compact) return `${compact[1]}:${compact[2]}`;

  // "at 5" with a contextual day period.
  const contextualHour = lower.match(/\b(?:at|by|before|around)\s+(\d{1,2})\b/);
  if (contextualHour) {
    let hour = Number(contextualHour[1]);
    if (hour >= 1 && hour <= 12) {
      if (/\b(afternoon|evening|tonight|dinner)\b/.test(lower) && hour < 12) hour += 12;
      if (/\bmorning\b/.test(lower) && hour === 12) hour = 0;
      if (/\b(?:by|before)\s+\d{1,2}\b/.test(lower) && hour >= 1 && hour <= 7) hour += 12;
      return `${pad(hour)}:00`;
    }
  }

  return "";
}

function parseDue(phrase: string, now: Date): ParsedDue {
  const lower = phrase.toLowerCase();
  const explicitTimeSignal = TIME_SIGNAL.test(lower);

  const fractionHour =
    lower.match(/\b(?:in|within|after)\s+(half|quarter)\s+(?:an?\s+)?hour\b/) ||
    lower.match(/\b(half|quarter)\s+(?:an?\s+)?hour\s+(?:from now|later)\b/);
  if (fractionHour) {
    const minutes = fractionHour[1] === "half" ? 30 : 15;
    const d = new Date(now.getTime() + minutes * 60 * 1000);
    return {
      dueDate: formatDate(d),
      dueTime: formatTime(d),
      relativeMinutes: minutes,
      timeBlock: getTimeBlock(formatTime(d), phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: true
    };
  }

  const relMin = matchRelativeDuration(lower, "minutes?|mins?|min", 4);
  if (relMin) {
    const minutes = parseNumberWord(relMin[1]);
    const d = new Date(now.getTime() + minutes * 60 * 1000);
    return {
      dueDate: formatDate(d),
      dueTime: formatTime(d),
      relativeMinutes: minutes,
      timeBlock: getTimeBlock(formatTime(d), phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: true
    };
  }

  const relHr = matchRelativeDuration(lower, "hours?|hrs?|hr", 3);
  if (relHr) {
    const hours = parseNumberWord(relHr[1]);
    const d = new Date(now.getTime() + hours * 60 * 60 * 1000);
    return {
      dueDate: formatDate(d),
      dueTime: formatTime(d),
      relativeMinutes: hours * 60,
      timeBlock: getTimeBlock(formatTime(d), phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: true
    };
  }

  const relDays = matchRelativeDuration(lower, "days?", 3);
  if (relDays) {
    const days = parseNumberWord(relDays[1]);
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    const dueTime = resolveExplicitTime(phrase);
    return {
      dueDate: formatDate(d),
      dueTime,
      relativeMinutes: days * 24 * 60,
      timeBlock: getTimeBlock(dueTime, phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: !!dueTime
    };
  }

  const relWeeks = matchRelativeDuration(lower, "weeks?", 3);
  if (relWeeks) {
    const weeks = parseNumberWord(relWeeks[1]);
    const d = new Date(now);
    d.setDate(d.getDate() + weeks * 7);
    const dueTime = resolveExplicitTime(phrase);
    return {
      dueDate: formatDate(d),
      dueTime,
      relativeMinutes: weeks * 7 * 24 * 60,
      timeBlock: getTimeBlock(dueTime, phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: !!dueTime
    };
  }

  const relMonths = matchRelativeDuration(lower, "months?", 2);
  if (relMonths) {
    const months = parseNumberWord(relMonths[1]);
    const d = addCalendarMonths(now, months);
    const dueTime = resolveExplicitTime(phrase);
    return {
      dueDate: formatDate(d),
      dueTime,
      relativeMinutes: null,
      timeBlock: getTimeBlock(dueTime, phrase, formatDate(d), now),
      hasExplicitDate: true,
      hasExplicitTime: !!dueTime
    };
  }

  let dueDate = resolveExplicitDate(phrase, now);
  let dueTime = resolveExplicitTime(phrase);

  if (!dueTime) {
    if (/\bmorning\b/.test(lower)) dueTime = "09:00";
    else if (/\bafternoon\b/.test(lower)) dueTime = "14:00";
    else if (/\bevening\b/.test(lower)) dueTime = "18:00";
    else if (/\btonight\b/.test(lower)) dueTime = "21:00";
  }

  const withoutNumericDates = lower
    .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, "")
    .replace(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/g, "");
  const hasExplicitDateWord =
    DATE_SIGNAL.test(withoutNumericDates) ||
    hasValidNumericDateSignal(lower, now.getFullYear()) ||
    !!resolveOrdinalDate(phrase, now);

  if (dueTime && !hasExplicitDateWord) {
    const possibleDeadline = new Date(`${dueDate}T${dueTime}:00`);
    if (possibleDeadline.getTime() <= now.getTime()) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      dueDate = formatDate(d);
    }
  }

  return {
    dueDate,
    dueTime,
    relativeMinutes: null,
    timeBlock: getTimeBlock(dueTime, phrase, dueDate, now),
    hasExplicitDate: hasExplicitDateWord,
    hasExplicitTime: explicitTimeSignal || !!dueTime
  };
}

// ----------------------- Splitting multi-task dumps -----------------------

const TASK_VERBS = /\b(remind|remember|set|schedule|submit|complete|finish|pay|check|buy|purchase|watch|drink|call|text|message|take|attend|join|prepare|create|make|send|write|read|study|learn|practice|book|reserve|visit|go|clean|wash|cook|renew|upload|edit|record|start|meet|review|revise|file|apply|cancel|return|collect|pick up|drop off|deliver|order|refill|charge|install|update|backup|follow up|reply|respond|email|exercise|work out|stretch|meditate|water|feed|fix|repair|organize|sort|donate|plan|pack|print|sign|scan|download|research|draft|proofread|design|debug|summarize)\b/i;
const TASK_NOUNS = /\b(appointment|meeting|interview|exam|test|deadline|birthday|anniversary|wedding|flight|train|bus|bill|rent|emi|medicine|medication|assignment|homework|report|presentation|project|groceries|laundry|workout|gym|tax|invoice|subscription)\b/i;

function isOnlyReminderInstruction(part: string) {
  if (/^(?:(?:please\s+)?(?:don't|do not)\s+call\s+me|no\s+(?:phone\s+)?calls?|email\s+only|popup\s+only)$/i.test(part.trim())) {
    return true;
  }
  const cleaned = part.toLowerCase()
    .replace(/\b(i need|need|also|please|a|an|the|me|to|for)\b/g, "")
    .replace(/\s+/g, " ").trim();
  return /^(call reminder|reminder call|phone reminder|voice reminder|email reminder|mail reminder)$/.test(cleaned);
}

function isTaskLike(part: string) {
  if (isOnlyReminderInstruction(part)) return false;
  return TASK_VERBS.test(part) || TASK_NOUNS.test(part);
}

export function splitTasks(input: string): string[] {
  const original = normalizeInput(input);
  if (!original) return [];

  const lineParts = original
    .split(/\r?\n+/)
    .map(part => part.replace(/^\s*(?:[-*•–—]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  if (lineParts.length > 1 && lineParts.every(isTaskLike)) return lineParts;

  const semicolonParts = original
    .split(/\s*;\s*/)
    .map(part => part.trim())
    .filter(Boolean);
  if (semicolonParts.length > 1 && semicolonParts.every(isTaskLike)) return semicolonParts;

  const sentenceParts = original
    .split(/(?<=[.!?])\s+/)
    .map(part => part.replace(/[.!?]+$/, "").trim())
    .filter(Boolean);
  if (sentenceParts.length > 1 && sentenceParts.every(isTaskLike)) return sentenceParts;

  const normalized = original.replace(/\s+/g, " ").trim();
  const commaParts = normalized
    .split(/\s*,\s*(?=(?:and\s+)?(?:also\s+)?[a-z])/i)
    .map(part => part.replace(/^(?:and|also|then)\s+/i, "").trim())
    .filter(Boolean);
  if (commaParts.length > 1 && commaParts.every(isTaskLike)) return commaParts;

  const sequenceParts = normalized
    .split(/\s+(?:and then|then|also)\s+/i)
    .map(part => part.trim())
    .filter(Boolean);
  if (sequenceParts.length > 1 && sequenceParts.every(isTaskLike)) return sequenceParts;

  const andParts = normalized.split(/\s+\band\s+/i).map(p => p.trim()).filter(Boolean);
  // Only split on "and" if every segment after the first reads like its own task
  // (avoids wrongly splitting "salt and pepper" or "name and address").
  if (andParts.length > 1 && andParts.every(isTaskLike)) return andParts;

  return [normalized];
}

// ----------------------- Category -----------------------

export function inferCategory(phrase: string): string {
  const lower = phrase.toLowerCase();

  const rules: Array<{ category: string; weight: number; pattern: RegExp }> = [
    { category: "Urgent Deadlines", weight: 7, pattern: /\b(urgent|asap|immediately|emergency|critical deadline|due in \d+\s*(?:minutes?|hours?))\b/ },
    { category: "Appointments", weight: 6, pattern: /\b(appointment|dentist|doctor visit|consultation|therapy session|salon appointment|service appointment)\b/ },
    { category: "Finance", weight: 6, pattern: /\b(bill|payment|electricity|rent|bank|banking|tax|fee|invoice|budget|insurance|loan|mortgage|salary|refund|subscription|credit card|debit card|emi)\b/ },
    { category: "Health", weight: 6, pattern: /\b(medicine|medication|tablet|doctor|hospital|clinic|health|workout|exercise|gym|walk|run|yoga|meditate|water|sleep|vitamin|prescription|checkup)\b/ },
    { category: "Learning", weight: 6, pattern: /\b(assignment|homework|study|exam|test|quiz|paper|essay|college|school|class|course|learn|revision|revise|syllabus|lecture|tutorial|practice|research)\b/ },
    { category: "Travel", weight: 6, pattern: /\b(train|bus|flight|boarding|ticket|passport|visa|travel|trip|hotel|cab|taxi|uber|airport|station|itinerary|packing)\b/ },
    { category: "Family", weight: 6, pattern: /\b(mom|mum|mother|dad|father|family|sister|brother|parent|parents|son|daughter|wife|husband|spouse|grandmother|grandfather)\b/ },
    { category: "Content Creation", weight: 6, pattern: /\b(reel|video|thumbnail|upload|content|shorts|instagram|youtube|podcast|script|caption|post|blog|newsletter)\b/ },
    { category: "Shopping", weight: 5, pattern: /\b(grocery|groceries|shopping|buy|purchase|order|cart|store|market|pharmacy pickup)\b/ },
    { category: "Chores", weight: 5, pattern: /\b(clean|laundry|wash|cook|dish|dishes|chores|room|utensils|vessels|vacuum|mop|garbage|trash|declutter|iron clothes)\b/ },
    { category: "Social", weight: 5, pattern: /\b(wedding|marriage|engagement|anniversary|birthday|baby shower|housewarming|reception|party|function|social event|meet friends)\b/ },
    { category: "Entertainment", weight: 5, pattern: /\b(cricket|football|match|tournament|ipl|world cup|movie|series|netflix|show|concert|game|gaming|stream)\b/ },
    { category: "Personal Admin", weight: 5, pattern: /\b(renew|license|passport renewal|form|application|document|paperwork|registration|certificate|id card|address change|cancel subscription)\b/ },
    { category: "Habits", weight: 4, pattern: /\b(every day|daily|habit|routine|journal|meditate|drink water|wake up|sleep by|practice daily)\b/ },
    { category: "Home", weight: 4, pattern: /\b(home|house|garden|plant|repair|maintenance|plumber|electrician|furniture|room)\b/ },
    { category: "Work", weight: 4, pattern: /\b(report|email|meeting|interview|client|office|work|project|presentation|submit|manager|deadline|standup|sprint|deploy|release|code|database|proposal|invoice client)\b/ }
  ];

  const scores = new Map<string, number>();
  for (const rule of rules) {
    if (rule.pattern.test(lower)) {
      scores.set(rule.category, (scores.get(rule.category) || 0) + rule.weight);
    }
  }

  // Domain-specific tie breakers.
  if (/\b(buy|order|pick up)\b/.test(lower) && /\b(medicine|medication|prescription|tablet)\b/.test(lower)) {
    scores.set("Health", (scores.get("Health") || 0) + 5);
  }
  if (/\b(work|office|client|manager|team)\b/.test(lower) && /\bmeeting|presentation|report|email\b/.test(lower)) {
    scores.set("Work", (scores.get("Work") || 0) + 4);
  }
  if (/\bdoctor|dentist|therapy|consultation\b/.test(lower) && /\bappointment\b/.test(lower)) {
    scores.set("Appointments", (scores.get("Appointments") || 0) + 5);
  }

  let bestCategory = "Other";
  let bestScore = 0;
  for (const [category, score] of scores) {
    if (score > bestScore) {
      bestCategory = category;
      bestScore = score;
    }
  }
  return bestCategory;
}

export function inferSubCategory(phrase: string, category: string): string {
  const lower = phrase.toLowerCase();
  const options: Record<string, Array<[RegExp, string]>> = {
    Work: [
      [/\bmeeting|standup|sync|call\b/, "Meetings"],
      [/\breport|proposal|document|presentation\b/, "Deliverables"],
      [/\bemail|reply|respond|inbox\b/, "Communication"],
      [/\bcode|deploy|release|database|bug\b/, "Engineering"]
    ],
    Finance: [
      [/\btax\b/, "Taxes"],
      [/\bbill|electricity|water bill|gas bill\b/, "Bills"],
      [/\brent|mortgage|loan|emi\b/, "Payments"],
      [/\bbank|credit card|debit card\b/, "Banking"]
    ],
    Health: [
      [/\bmedicine|medication|tablet|prescription|vitamin\b/, "Medication"],
      [/\bworkout|exercise|gym|run|walk|yoga\b/, "Fitness"],
      [/\bwater|sleep|meal\b/, "Wellness"]
    ],
    Learning: [
      [/\bexam|test|quiz|revision|revise\b/, "Exam Preparation"],
      [/\bassignment|homework|essay|paper\b/, "Assignments"],
      [/\bclass|course|lecture|tutorial\b/, "Coursework"]
    ],
    Travel: [
      [/\bflight|airport|boarding\b/, "Flights"],
      [/\btrain|station\b/, "Train"],
      [/\bbus|cab|taxi|uber\b/, "Local Transport"],
      [/\bhotel|stay|booking\b/, "Accommodation"]
    ],
    Shopping: [
      [/\bgrocery|groceries\b/, "Groceries"],
      [/\bmedicine|pharmacy\b/, "Pharmacy"],
      [/\bclothes|shoes|outfit\b/, "Clothing"]
    ],
    Chores: [
      [/\blaundry|wash clothes|iron\b/, "Laundry"],
      [/\bclean|vacuum|mop|declutter\b/, "Cleaning"],
      [/\bcook|meal|dinner|lunch\b/, "Cooking"]
    ],
    "Content Creation": [
      [/\bvideo|reel|shorts|youtube\b/, "Video"],
      [/\bpost|caption|instagram\b/, "Social Media"],
      [/\bblog|newsletter|article\b/, "Writing"]
    ]
  };

  for (const [pattern, label] of options[category] || []) {
    if (pattern.test(lower)) return label;
  }
  return "";
}

// ----------------------- Recurrence intelligence -----------------------

const EVENT_NOUNS = /\b(wedding|function|exam|meeting|flight|trip|appointment|deadline|submission|match|party|birthday|anniversary|interview|presentation|event|renewal|due date)\b/i;
const REPEAT_REMINDER_PHRASING = /\b(remind me|send (?:me )?(?:a )?reminder|notify me|alert me).{0,30}\b(every|each|daily|weekly|monthly|until)\b|\bevery\s+\w+(?:\s+\w+)?\s+until\b/i;
const HABIT_PHRASING = /\b(every day|daily|everyday|each day|every week|weekly|each week|every month|monthly|each month|hourly|every \d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?)|weekdays|weekends|every other day|biweekly|fortnightly|yearly|annually|(?:twice|three times|\d+\s+times)\s+(?:a|per)\s+(?:day|week|month))\b/i;

export function inferRecurrence(phrase: string): { recurrence: Recurrence; reminderRecurrence: ReminderRecurrence } {
  const lower = phrase.toLowerCase();

  const hasEvent = EVENT_NOUNS.test(lower);
  const wantsRepeatedReminders = REPEAT_REMINDER_PHRASING.test(lower) || (hasEvent && HABIT_PHRASING.test(lower));

  // "Wedding next week, remind me every day" -> one-time event, reminder repeats until it happens.
  if (hasEvent && wantsRepeatedReminders) {
    return { recurrence: "None", reminderRecurrence: "UntilDue" };
  }

  if (/\b(hourly|every hour|every \d+\s*(?:hours?|hrs?|minutes?|mins?))\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }
  if (/\b(every other day|every \d+\s*days?)\b/.test(lower)) return { recurrence: "Custom", reminderRecurrence: "None" };
  if (/\b(?:twice|three times|\d+\s+times)\s+(?:a|per)\s+(?:day|week|month)\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }
  if (/\b(weekdays|every weekday|monday to friday|mon(?:day)?\s*(?:-|to)\s*fri(?:day)?)\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }
  if (/\b(weekends|every weekend)\b/.test(lower)) return { recurrence: "Custom", reminderRecurrence: "None" };
  if (/\b(every other week|biweekly|fortnightly|every \d+\s*weeks?)\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }
  if (/\b(every \d+\s*months?|quarterly|yearly|annually|every year)\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }

  // "Drink water every day" -> the task itself repeats.
  if (/\b(every day|daily|everyday|each day)\b/.test(lower)) return { recurrence: "Daily", reminderRecurrence: "None" };
  if (/\b(every week|weekly|each week)\b/.test(lower)) return { recurrence: "Weekly", reminderRecurrence: "None" };
  if (/\b(every month|monthly|each month)\b/.test(lower)) return { recurrence: "Monthly", reminderRecurrence: "None" };
  if (/\b(every monday|every tuesday|every wednesday|every thursday|every friday|every saturday|every sunday)\b/.test(lower)) {
    return { recurrence: "Custom", reminderRecurrence: "None" };
  }

  return { recurrence: "None", reminderRecurrence: "None" };
}

// ----------------------- Reminder channel -----------------------

export function inferReminderType(phrase: string, priority: Priority): "call" | "email" | "popup" {
  const lower = phrase.toLowerCase();
  const callsDisabled = /\b(don't|do not|no)\s+(?:phone\s+)?calls?\b/.test(lower);
  const emailsDisabled = /\b(don't|do not|no)\s+emails?\b/.test(lower);

  if (!callsDisabled && /\b(call reminder|reminder call|phone reminder|voice reminder|call me|phone call reminder|call notification|ring me)\b/.test(lower)) return "call";
  if (!emailsDisabled && /\b(email reminder|mail reminder|email me|send (?:me )?(?:an )?email|mail me)\b/.test(lower)) return "email";
  if (/\b(push notification|popup|in-app|in app|notify me|alert me)\b/.test(lower)) return "popup";
  if (callsDisabled && priority === "Critical") return emailsDisabled ? "popup" : "email";
  if (emailsDisabled && priority === "High") return "popup";
  if (priority === "Critical") return "call";
  if (priority === "High") return "email";
  return "popup";
}

// ----------------------- Title cleaning (generalized) -----------------------

// Instead of hardcoding "cricket match" / "football match" as one-offs, this
// captures ANY "<qualifier> <anchor>" pattern, so new event types work for free.
const ANCHOR_NOUNS = ["match", "wedding", "function", "party", "meeting", "interview", "exam", "presentation", "appointment", "flight", "trip"];
const STOPWORD_QUALIFIERS = new Set(["a", "an", "the", "my", "this", "that", "next", "upcoming", "his", "her", "their", "our"]);

function titleFromAnchor(lower: string): string {
  for (const anchor of ANCHOR_NOUNS) {
    const re = new RegExp(`\\b([a-z]+)\\s+${anchor}\\b`, "i");
    const m = lower.match(re);
    if (m) {
      const qualifier = m[1].toLowerCase();
      if (STOPWORD_QUALIFIERS.has(qualifier)) {
        return anchor.charAt(0).toUpperCase() + anchor.slice(1);
      }
      return `${qualifier.charAt(0).toUpperCase() + qualifier.slice(1)} ${anchor}`;
    }
    // bare anchor with no qualifier, e.g. "There's a wedding next week"
    if (new RegExp(`\\b${anchor}\\b`, "i").test(lower)) {
      return anchor.charAt(0).toUpperCase() + anchor.slice(1);
    }
  }
  return "";
}

function sentenceCase(value: string): string {
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (!cleaned) return "New task";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function stripTemporalLanguage(value: string): string {
  const monthNames = Object.keys(MONTHS).join("|");
  return value
    .replace(/\b(?:in|within|after)\s+(?:the\s+)?(?:next\s+)?(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few|\d{1,4})\s*(?:minutes?|mins?|min|hours?|hrs?|hr|days?|weeks?|months?)\b/gi, "")
    .replace(/\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple(?:\s+of)?|few|\d{1,4})\s*(?:minutes?|mins?|min|hours?|hrs?|hr|days?|weeks?|months?)\s*(?:from now|later)\b/gi, "")
    .replace(/\b(?:in|within|after)\s+(?:half|quarter)\s+(?:an?\s+)?hour\b/gi, "")
    .replace(/\b(?:half|quarter)\s+(?:an?\s+)?hour\s+(?:from now|later)\b/gi, "")
    .replace(/\b(day after tomorrow|today|tomorrow|tonight|this weekend|next weekend|this week|next week|next month|end of (?:the )?(?:day|week|month)|eod|cob)\b/gi, "")
    .replace(/\b(?:this|next|every)?\s*(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, "")
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${monthNames})(?:[, ]+\\d{4})?\\b`, "gi"), "")
    .replace(new RegExp(`\\b(?:${monthNames})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:[, ]+\\d{4})?\\b`, "gi"), "")
    .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, "")
    .replace(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/g, "")
    .replace(/\b(?:on|by|before)\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b/gi, "")
    .replace(/\b(?:at|by|before|around|from)\s+(?:half past |quarter (?:past|to) )?\d{1,2}(?:(?::|\.)\d{2})?\s*(?:am|pm)?\b/gi, "")
    .replace(/\b(?:half past|quarter (?:past|to))\s+\d{1,2}(?:\s*(?:am|pm))?\b/gi, "")
    .replace(/\b\d{1,2}(?:(?::|\.)\d{2})\s*(?:am|pm)?\b/gi, "")
    .replace(/\b\d{1,2}\s*(?:am|pm)\b/gi, "")
    .replace(/\b(noon|midnight|morning|afternoon|evening|lunchtime|lunch time|dinner time|bedtime)\b/gi, "")
    .replace(/\b(?:at|after|before)\s+(?:breakfast|lunch|dinner|bedtime)\b/gi, "")
    .replace(/\b(every day|daily|everyday|each day|every week|weekly|each week|every month|monthly|each month|hourly|every hour|weekdays|weekends|every other day|biweekly|fortnightly|quarterly|yearly|annually)\b/gi, "")
    .replace(/\bevery\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b/gi, "")
    .replace(/\b(?:twice|three times|\d+\s+times)\s+(?:a|per)\s+(?:day|week|month)\b/gi, "");
}

export function cleanTaskName(phrase: string): string {
  let cleaned = normalizeInput(phrase)
    .replace(/^(?:hey|hi|hello)[,!]?\s*/i, "")
    .replace(/^(?:please\s+)?(?:don't|do not)\s+call\s+me\s*,?\s*/i, "")
    .replace(/\b(?:because|since|as)\s+.+$/i, "")
    .replace(/\bbut\s+(?:i|we|my|the)\b.+$/i, "")
    .replace(/^(?:can|could|would|will)\s+you\s+(?:please\s+)?/i, "")
    .replace(/^(?:please\s+)?(?:set|create|add)\s+(?:up\s+)?(?:a\s+)?(?:reminder|task)\s+(?:for|to)\s+/i, "")
    .replace(/^(?:please\s+)?send\s+me\s+(?:an?\s+)?(?:email|mail|popup|push|call|phone|voice)\s+reminder\s+(?:to|for|about)\s+/i, "")
    .replace(/^(?:please\s+)?remind\s+me\s+(?:that\s+)?(?:i|we)\s+(?:need|have|want|must|should)\s+to\s+/i, "")
    .replace(/^(?:please\s+)?(?:remind|notify|alert)\s+me\s+(?:to|about|of)\s+/i, "")
    .replace(/^(?:don't|do not)\s+let\s+me\s+forget\s+(?:to|about)\s+/i, "")
    .replace(/^(?:remember|make sure)\s+(?:that\s+)?(?:i|we)\s+/i, "")
    .replace(/^(?:please\s+)?(?:need|have|want|must|should)\s+to\s+/i, "")
    .replace(/^(?:i|we)\s+(?:really\s+)?(?:need|have|want|must|should|gotta|have got)\s+to\s+/i, "")
    .replace(/^(?:i've|i have)\s+got\s+to\s+/i, "")
    .replace(/^(?:i|we)\s+(?:have|have got|got)\s+(?:an?\s+|the\s+)?(?=(?:(?:dentist|doctor|therapy|service)\s+)?appointment\b|(?:meeting|interview|exam|test|flight|train|bus|wedding|party|function|presentation)\b)/i, "")
    .replace(/^(?:also|then|and then)\s+/i, "")
    .replace(/\b(?:with|using)\s+(?:a\s+)?(?:call|email|popup|push notification)\s+reminder\b/gi, "")
    .replace(/\b(?:call|email|popup|push|voice|phone)\s+reminder\b/gi, "")
    .replace(/\bremind me\b/gi, "");

  const passive = cleaned.match(/^(.+?)\s+(?:needs?|has|have|must|should)\s+to\s+be\s+(submitted|completed|finished|paid|sent|renewed|booked|cancelled)\b/i);
  if (passive) {
    const verbs: Record<string, string> = {
      submitted: "Submit",
      completed: "Complete",
      finished: "Finish",
      paid: "Pay",
      sent: "Send",
      renewed: "Renew",
      booked: "Book",
      cancelled: "Cancel"
    };
    cleaned = `${verbs[passive[2].toLowerCase()]} ${passive[1]}`;
  }

  cleaned = stripTemporalLanguage(cleaned)
    .replace(/\b(?:urgent|urgently|asap|immediately|important|very important|critical|high priority)\b/gi, "")
    .replace(/\b(?:i am|i'm|im|we are|we're)\s+(?:stuck|blocked|worried|anxious|overwhelmed|confused|late)\b.*$/gi, "")
    .replace(/\b(?:needs?|has|have|must|should)\s+to\s+be\s+(?:completed|done|finished|submitted)\b/gi, "")
    .replace(/[()[\]{}"“”]/g, " ")
    .replace(/[.,!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:to|for|about)\s+/i, "")
    .replace(/\s+(?:on|by|at|before|around)$/i, "")
    .trim();

  const lower = cleaned.toLowerCase();
  if (!cleaned) return "New task";
  if (/^(?:the|my|our)?\s*(?:report|assignment|homework|application|form)\s+(?:is\s+)?due\b/.test(lower)) {
    return sentenceCase(`Submit ${cleaned
      .replace(/^(?:the|my|our)\s+/i, "")
      .replace(/\s+(?:is\s+)?due\b.*$/i, "")
      .trim()}`);
  }
  if (/\b(?:electricity|water|gas|phone|internet|credit card)\s+bill\b/.test(lower) && !/^pay\b/.test(lower)) {
    return sentenceCase(`Pay ${cleaned.replace(/^(?:the|my|our)\s+/i, "").replace(/\b(?:is|was)?\s*due\b.*$/i, "").trim()}`);
  }
  if (/^(?:my\s+)?(?:rent|emi|mortgage|invoice|tax)\b/.test(lower) && !/^(?:pay|file)\b/.test(lower)) {
    return sentenceCase(`${lower.includes("tax") ? "File" : "Pay"} ${cleaned.replace(/^my\s+/i, "").replace(/\s+(?:is\s+)?due.*$/i, "")}`);
  }
  if (/^(?:my\s+)?(?:medicine|medication|tablet|vitamin)\b/.test(lower) && !/^take\b/.test(lower)) {
    return sentenceCase(`Take ${cleaned.replace(/^my\s+/i, "")}`);
  }
  if (/\bappointment\b/.test(lower) && !/^(?:book|schedule|attend|cancel|reschedule)\b/.test(lower)) {
    return sentenceCase(`Attend ${cleaned.replace(/^my\s+/i, "")}`);
  }
  if (/^(?:meeting|interview|class|lecture|wedding|party|function|concert|match)\b/.test(lower)) {
    return sentenceCase(`Attend ${cleaned}`);
  }
  if (/^(?:report|assignment|homework|application|form)\b/.test(lower) && /\bsubmission|submit|due\b/.test(lower)) {
    return sentenceCase(`Submit ${cleaned.replace(/\b(?:submission|is due|due)\b.*$/i, "").trim()}`);
  }
  if (/^(?:groceries|grocery shopping)\b/.test(lower)) return "Buy groceries";
  if (/^(?:emails?|inbox)\b/.test(lower)) return "Check emails";

  // Remove trailing state descriptions while retaining the action and object.
  cleaned = cleaned
    .replace(/\s+(?:is|are)\s+due\b.*$/i, "")
    .replace(/\s+(?:needs?|must|should)\s+be\s+done\b.*$/i, "")
    .trim();

  const anchored = titleFromAnchor(cleaned.toLowerCase());
  if (anchored && !TASK_VERBS.test(cleaned)) return sentenceCase(anchored);
  return sentenceCase(cleaned).slice(0, 90).trim();
}

// ----------------------- Priority & Criticalness -----------------------

export function extractCriticalness(phrase: string, category?: string): {
  criticalness: 'Low' | 'Medium' | 'High' | 'Critical';
  reason: string;
  source: 'explicit_user_intent' | 'task_consequence' | 'default' | 'manual_user_edit';
} {
  const lower = phrase.toLowerCase();
  
  // 1. Explicit user intent for Critical
  const explicitCriticalMatch = lower.match(/\b(very important|must be done|at any cost|cannot miss|can't miss|critical|urgent and important|serious|mandatory|deadline submission)\b|important (for|to) (work|client|exam|payment|medicine)/i);
  if (explicitCriticalMatch) {
    return {
      criticalness: 'Critical',
      reason: `User explicitly indicated seriousness using: "${explicitCriticalMatch[0]}".`,
      source: 'explicit_user_intent'
    };
  }

  // 2. High when the task has a clear consequence
  const consequenceMatch = lower.match(/\b(bill|payment|pay|medicine|medication|client|demo|submission|submit|interview|rent|tax|appointment|exam|test|flight|doctor|hospital)\b/i);
  if (consequenceMatch) {
    return {
      criticalness: 'High',
      reason: `Task involves consequence: "${consequenceMatch[1]}".`,
      source: 'task_consequence'
    };
  }

  // 3. Low for optional/casual tasks
  const lowMatch = lower.match(/\b(watch series|watch episode|watch show|movie|casual reminder|entertainment|play game|play video game|youtube|netflix|read fiction|relax|chill|idle|play sports)\b/i);
  const isEntertainmentCategory = category?.toLowerCase() === 'entertainment' || category?.toLowerCase() === 'casual';
  if (lowMatch || isEntertainmentCategory) {
    return {
      criticalness: 'Low',
      reason: lowMatch 
        ? `Casual/optional task: "${lowMatch[1]}".` 
        : `Category indicates a casual task: "${category}".`,
      source: 'explicit_user_intent'
    };
  }

  // 4. Medium for normal useful tasks
  return {
    criticalness: 'Medium',
    reason: "Standard importance assigned for general tasks.",
    source: 'default'
  };
}

export function inferPriority(
  phrase: string, relativeMinutes: number | null, dueDate: string, dueTime: string,
  recurrence: Recurrence, category: string, now: Date, hasExplicitDate: boolean = true
): Priority {
  const lower = phrase.toLowerCase();
  
  // If there's a deadline time, check how much time is remaining
  let diffMinutes: number | null = relativeMinutes;
  if (dueDate) {
    const calcTime = dueTime || "23:59";
    const deadlineMs = new Date(`${dueDate}T${calcTime}:00`).getTime();
    if (Number.isFinite(deadlineMs)) {
      diffMinutes = Math.floor((deadlineMs - now.getTime()) / 60000);
    }
  }

  if (diffMinutes !== null) {
    if (diffMinutes < 0) return "Critical";
    if (diffMinutes <= 30) return "Critical";
    if (diffMinutes <= 24 * 60 * 1.5) return "High"; // due today or tomorrow
    if (diffMinutes <= 24 * 60 * 7) return "Medium"; // due this week
    return "Low"; // flexible / future
  }

  // Fallback if no specific due date/time is provided
  const today = formatDate(now);
  const tmrw = new Date(now); tmrw.setDate(tmrw.getDate() + 1);
  const tomorrow = formatDate(tmrw);

  if (dueDate === today || dueDate === tomorrow) {
    return "High";
  }
  
  if (dueDate) {
    const targetDate = new Date(dueDate);
    const endOfWeek = new Date(now);
    endOfWeek.setDate(now.getDate() + 7);
    if (targetDate.getTime() <= endOfWeek.getTime()) {
      return "Medium";
    }
    return "Low";
  }

  return "Medium";
}

export function riskFromPriority(priority: Priority): number {
  return priority === "Critical" ? 95 : priority === "High" ? 75 : priority === "Medium" ? 45 : 20;
}

// ----------------------- Blockers -----------------------

export function hasRealBlockerLanguage(phrase: string): boolean {
  return /\b(blocked|stuck|waiting|cannot|can't|unable|issue|problem|dependency|no access|don't have|do not have|missing|confused|not working|because|hasn't|haven't|delayed)\b/i.test(phrase);
}

export function extractBlockers(phrase: string): string[] {
  if (!hasRealBlockerLanguage(phrase)) return [];

  const normalized = normalizeInput(phrase);
  const candidates: string[] = [];
  const patterns = [
    /\bblocked by\s+([^.;!?]+)/gi,
    /\bwaiting (?:on|for)\s+([^.;!?]+)/gi,
    /\b(?:because|since)\s+([^.;!?]+)/gi,
    /\b(?:can't|cannot|unable to)\s+([^.;!?]+)/gi,
    /\b(?:don't|do not)\s+have\s+([^.;!?]+)/gi,
    /\bmissing\s+([^.;!?]+)/gi,
    /\b([^.;!?]+?)\s+(?:isn't|is not|aren't|are not|hasn't|has not|haven't|have not)\s+([^.;!?]+)/gi
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(normalized)) !== null) {
      const raw = match.slice(1).filter(Boolean).join(" ").trim();
      const cleaned = stripTemporalLanguage(raw)
        .replace(/^(?:that|the fact that)\s+/i, "")
        .replace(/\b(?:and|but)\s+(?:i|we)\s+(?:am|are|'m|'re)\s+(?:stuck|blocked|worried|anxious|overwhelmed).*$/i, "")
        .replace(/[.,;!?]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned.length >= 3 && cleaned.length <= 140) candidates.push(sentenceCase(cleaned));
    }
  }

  return [...new Set(candidates.map(value => value.toLowerCase()))]
    .map(lower => candidates.find(value => value.toLowerCase() === lower)!)
    .slice(0, 3);
}

// ----------------------- Action plans -----------------------

export function actionPlanFor(taskName: string, category: string, description: string = ""): string[] {
  const lower = `${taskName} ${description}`.toLowerCase();

  if (/\b(call|phone)\b/.test(lower)) {
    return ["Open the contact or dialer.", `Call the intended person about "${taskName.replace(/^Call\s+/i, "")}".`, "Record any follow-up action before closing the task."];
  }
  if (/\b(email|reply|respond|inbox)\b/.test(lower)) {
    return ["Open the relevant message or compose window.", "Write the essential response in clear bullet points.", "Review the recipient and send it."];
  }
  if (/\bmeeting|interview|appointment|consultation\b/.test(lower)) {
    return ["Confirm the time, location, and joining details.", "Prepare the documents or talking points you need.", "Join or arrive a few minutes early."];
  }
  if (/\bassignment|homework|essay|paper\b/.test(lower)) {
    return ["Open the instructions and identify the exact deliverable.", "Complete the smallest unfinished section first.", "Review the requirements and submit before the deadline."];
  }
  if (/\breport|proposal|presentation|slides?\b/.test(lower)) {
    return ["Open the working file and list the missing sections.", "Complete the highest-value section first.", "Review, export if needed, and submit or share it."];
  }
  if (/\bexam|test|quiz|study|revise|revision\b/.test(lower)) {
    return ["List the topics that matter most.", "Study one focused topic without switching tasks.", "Test recall with a short practice round."];
  }
  if (/\btax|return filing|file return\b/.test(lower)) {
    return ["Collect the required statements and receipts.", "Complete the missing filing sections.", "Review the totals and submit the return."];
  }
  if (/\bbill|rent|emi|invoice|payment\b/.test(lower) || category === "Finance") {
    return ["Open the payment app, bank, or bill portal.", "Verify the recipient, amount, and due date.", "Complete the payment and save the confirmation."];
  }
  if (/\bmedicine|medication|tablet|prescription|vitamin\b/.test(lower)) {
    return ["Check the medicine name and prescribed dose.", "Take it at the scheduled time.", "Mark it complete and prepare the next dose if needed."];
  }
  if (/\bworkout|exercise|gym|run|walk|yoga\b/.test(lower)) {
    return ["Change into suitable clothes and get your equipment ready.", "Start with a two-minute warm-up.", "Complete the planned session and cool down."];
  }
  if (/\bwater\b/.test(lower)) {
    return ["Drink one glass of water.", "Refill your bottle or glass.", "Mark the reminder complete."];
  }
  if (/\bflight|train|bus|trip|travel|airport|station\b/.test(lower) || category === "Travel") {
    return ["Confirm the booking, departure time, and location.", "Prepare identification, tickets, and essential luggage.", "Leave with enough buffer time for check-in or traffic."];
  }
  if (/\bbuy|purchase|order|groceries|shopping\b/.test(lower) || category === "Shopping") {
    return ["Check the exact items, quantity, and budget.", "Purchase or order the required items.", "Verify the order or receipt and mark it complete."];
  }
  if (/\bclean|laundry|wash|vacuum|mop|declutter\b/.test(lower) || category === "Chores") {
    return ["Gather the supplies and clear the immediate area.", "Complete one small section before moving to the next.", "Put supplies away and confirm the task is finished."];
  }
  if (/\bcook|meal|dinner|lunch\b/.test(lower)) {
    return ["Confirm the recipe or meal and available ingredients.", "Prepare the ingredients and begin cooking.", "Finish, serve, and clean the main workspace."];
  }
  if (/\bvideo|reel|podcast|blog|post|content|thumbnail\b/.test(lower) || category === "Content Creation") {
    return ["Define the single message or outcome for the content.", "Create the rough draft or first cut.", "Review, export, and publish or schedule it."];
  }
  if (/\brenew|application|form|registration|paperwork|document\b/.test(lower) || category === "Personal Admin") {
    return ["Open the correct portal or document checklist.", "Gather the required information and attachments.", "Complete, review, and submit the request."];
  }
  if (category === "Social") {
    return ["Confirm the date, time, venue, and people involved.", "Prepare travel, clothing, gift, or materials if needed.", "Leave or join on time."];
  }
  if (category === "Work" || category === "Urgent Deadlines") {
    return ["Open the relevant file, ticket, or workspace.", "Complete the smallest concrete deliverable first.", "Review the result and send, submit, or mark it complete."];
  }

  return [`Open what you need for "${taskName}".`, "Complete the smallest concrete action.", "Review the result and mark the task complete."];
}

// ----------------------- Reminder schedule -----------------------

export function reminderPlanFor(
  priority: Priority, taskName: string, reminderType: string, dueDate: string, dueTime: string,
  fastMode: boolean, now: Date
) {
  if (fastMode) {
    if (reminderType === "call") {
      return [
        { type: "popup_sent", triggerTimeOffsetMinutes: 10, message: `Reminder: ${taskName}` },
        { type: "call_triggered", triggerTimeOffsetMinutes: 25, message: `Call reminder: ${taskName}` }
      ];
    }
    if (reminderType === "email") {
      return [
        { type: "popup_sent", triggerTimeOffsetMinutes: 10, message: `Reminder: ${taskName}` },
        { type: "email_sent", triggerTimeOffsetMinutes: 25, message: `Follow-up reminder: ${taskName}` }
      ];
    }
    return [{ type: "popup_sent", triggerTimeOffsetMinutes: 20, message: `Reminder: ${taskName}` }];
  }

  let minutesUntilDeadline: number | null = null;
  if (isValidDate(dueDate) && isValidTime(dueTime)) {
    const deadlineMs = new Date(`${dueDate}T${dueTime}:00`).getTime();
    if (Number.isFinite(deadlineMs)) minutesUntilDeadline = Math.max(1, Math.floor((deadlineMs - now.getTime()) / 60000));
  }

  const firstReminderOffset = (minutesBefore: number, fallback: number) => {
    if (minutesUntilDeadline === null) return fallback;
    if (minutesUntilDeadline > minutesBefore + 2) return minutesUntilDeadline - minutesBefore;
    return Math.max(1, Math.floor(minutesUntilDeadline * 0.25));
  };

  const escalationOffset = (minutesBefore: number, fallback: number, firstOffset: number) => {
    if (minutesUntilDeadline === null) return Math.max(firstOffset + 1, fallback);
    const preferred = minutesUntilDeadline > Math.max(minutesBefore + 2, 30)
      ? minutesUntilDeadline - minutesBefore
      : Math.floor(minutesUntilDeadline * 0.75);
    return Math.min(
      Math.max(firstOffset + 1, preferred),
      Math.max(firstOffset + 1, minutesUntilDeadline - 1)
    );
  };

  let plan: any[] = [];
  if (reminderType === "call") {
    const firstOffset = firstReminderOffset(60, 10);
    plan = [
      { type: "popup_sent", triggerTimeOffsetMinutes: firstOffset, message: `Reminder: ${taskName}` },
      { type: "call_triggered", triggerTimeOffsetMinutes: escalationOffset(10, 20, firstOffset), message: `Call reminder: ${taskName}` }
    ];
  } else if (reminderType === "email") {
    const firstOffset = firstReminderOffset(60, 10);
    plan = [
      { type: "popup_sent", triggerTimeOffsetMinutes: firstOffset, message: `Reminder: ${taskName}` },
      { type: "email_sent", triggerTimeOffsetMinutes: escalationOffset(15, 20, firstOffset), message: `Follow-up reminder: ${taskName}` }
    ];
  } else if (priority === "Critical") {
    plan = [
      { type: "popup_sent", triggerTimeOffsetMinutes: 1, message: `Reminder: ${taskName}` },
      { type: "email_sent", triggerTimeOffsetMinutes: 5, message: `Follow-up reminder: ${taskName}` },
      { type: "call_triggered", triggerTimeOffsetMinutes: 10, message: `Call reminder: ${taskName}` }
    ];
  } else {
    plan = [{ type: "popup_sent", triggerTimeOffsetMinutes: firstReminderOffset(30, 10), message: `Reminder: ${taskName}` }];
  }

  const seen = new Set<number>();
  return plan
    .map(item => ({ ...item, triggerTimeOffsetMinutes: Math.max(1, Math.round(Number(item.triggerTimeOffsetMinutes) || 1)) }))
    .filter(item => {
      if (seen.has(item.triggerTimeOffsetMinutes)) item.triggerTimeOffsetMinutes += 1;
      seen.add(item.triggerTimeOffsetMinutes);
      return minutesUntilDeadline !== null ? item.triggerTimeOffsetMinutes < minutesUntilDeadline : true;
    })
    .sort((a, b) => a.triggerTimeOffsetMinutes - b.triggerTimeOffsetMinutes);
}

// ----------------------- Main local extractor (Gemini fallback) -----------------------

const hasExactTaskTiming = (task: any) =>
  isValidTime(task?.dueTime) || task?.hasExactTime === true;

function mergeParsedDueIntoTask(task: any, due: ParsedDue) {
  const next = { ...task };
  const alreadyHasExactTime = hasExactTaskTiming(next);

  if ((!isValidDate(next.dueDate) || !alreadyHasExactTime || due.hasExplicitDate) && due.dueDate) {
    next.dueDate = due.dueDate;
  }

  if (!alreadyHasExactTime && isValidTime(due.dueTime)) {
    next.dueTime = due.dueTime;
    next.hasExactTime = true;
    next.timeWasInferred = false;
  }

  if (!alreadyHasExactTime && due.timeBlock) {
    next.timeBlock = due.timeBlock;
  }

  return next;
}

function getTemporalSplitSignals(input: string, now: Date) {
  return splitTasks(input)
    .map((chunk, index) => ({
      chunk,
      index,
      due: parseDue(chunk, now),
      hasTemporal: hasTemporalSignal(chunk)
    }))
    .filter(signal => signal.hasTemporal);
}

export function assignSharedTimingToExtractedTasks(
  originalInput: string,
  extractedTasks: any[],
  referenceNow: Date = new Date()
) {
  if (!Array.isArray(extractedTasks) || extractedTasks.length <= 1) {
    return Array.isArray(extractedTasks) ? extractedTasks : [];
  }

  const now = new Date(referenceNow);
  const normalizedInput = normalizeInput(originalInput || "");
  if (!normalizedInput || !hasTemporalSignal(normalizedInput)) {
    return extractedTasks;
  }

  const temporalSignals = getTemporalSplitSignals(normalizedInput, now);
  const fullInputDue = parseDue(normalizedInput, now);

  return extractedTasks.map((task, index) => {
    const sourceText = normalizeInput(
      task?._sourceText || task?.description || task?.taskName || ""
    );

    if (sourceText && hasTemporalSignal(sourceText)) {
      return mergeParsedDueIntoTask(task, parseDue(sourceText, now));
    }

    if (temporalSignals.length === 1) {
      return mergeParsedDueIntoTask(task, fullInputDue);
    }

    const matchingSignal = temporalSignals[index];
    if (matchingSignal) {
      return mergeParsedDueIntoTask(task, matchingSignal.due);
    }

    return task;
  });
}

export function generateLocalFallbackExtraction(
  text: string,
  fastMode: boolean = false,
  referenceNow: Date = new Date()
) {
  const now = new Date(referenceNow);
  const normalizedText = normalizeInput(text || "");
  if (!normalizedText) return { tasks: [] as ExtractedTask[] };

  const chunks = splitTasks(normalizedText);
  const sharedDue = parseDue(normalizedText, now);
  const sharedRecurrence = inferRecurrence(normalizedText);
  const recurrenceAtEnd = /\b(?:every day|daily|every week|weekly|every month|monthly|hourly|every hour|every \d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?)|weekdays|weekends|every other day|biweekly|fortnightly|quarterly|yearly|annually|(?:twice|three times|\d+\s+times)\s+(?:a|per)\s+(?:day|week|month))\s*[.!?]*$/i.test(normalizedText);

  const mappedTasks: ExtractedTask[] = chunks.slice(0, 25).map((chunk) => {
    const chunkDue = parseDue(chunk, now);
    const due = !hasTemporalSignal(chunk) && hasTemporalSignal(normalizedText)
      ? sharedDue
      : chunkDue;
    const ownRecurrence = inferRecurrence(chunk);
    const { recurrence, reminderRecurrence } =
      chunks.length > 1 &&
      recurrenceAtEnd &&
      ownRecurrence.recurrence === "None" &&
      ownRecurrence.reminderRecurrence === "None"
        ? sharedRecurrence
        : ownRecurrence;
    const taskName = cleanTaskName(chunk);
    const category = inferCategory(chunk);
    const priority = inferPriority(
      chunk,
      due.relativeMinutes,
      due.dueDate,
      due.dueTime,
      recurrence,
      category,
      now,
      due.hasExplicitDate
    );
    const reminderType = inferReminderType(chunk, priority);
    const blockers = extractBlockers(chunk);

    const critObj = extractCriticalness(chunk, category);

    return {
      _sourceText: chunk,
      taskName,
      description: chunk,
      category,
      subCategory: inferSubCategory(chunk, category),
      priority,
      riskScore: riskFromPriority(priority),
      dueDate: due.dueDate,
      dueTime: due.dueTime,
      timeBlock: due.timeBlock,
      recurrence,
      reminderRecurrence,
      reminderType,
      blockers,
      actionPlan: actionPlanFor(taskName, category, chunk),
      suggestedReminderPlan: reminderPlanFor(priority, taskName, reminderType, due.dueDate, due.dueTime, fastMode, now),
      criticalness: critObj.criticalness,
      criticalnessReason: critObj.reason,
      criticalnessSource: critObj.source,
      criticalnessLocked: false
    };
  }).filter(task => task.taskName !== "New task");

  const seenTasks = new Set<string>();
  const tasks = mappedTasks.filter((task) => {
    const key = `${task.taskName.toLowerCase()}|${task.dueDate}|${task.dueTime}`;
    if (seenTasks.has(key)) return false;
    seenTasks.add(key);
    return true;
  });

  return { tasks };
}

// ----------------------- THE FIX: trust Gemini, use local logic only as backstop -----------------------

/**
 * Merge Gemini's raw extraction with local heuristics.
 *
 * Old behavior: local regex output won unconditionally whenever it produced
 * anything non-default — meaning Gemini's actual understanding was almost
 * always discarded. That's the real reason extraction "didn't feel smart."
 *
 * New behavior: Gemini's field wins whenever it's present and passes a basic
 * validity check. Local logic only fills in what Gemini left blank/invalid,
 * and is ALWAYS used for blocker safety (never trust an LLM to not invent
 * blockers) and for sanity-checking dates/times.
 */
export function normalizeWithLocalIntelligence(rawTask: any, originalInput: string, fastMode: boolean = false): ExtractedTask {
  const now = new Date();
  const todayStr = formatDate(now);

  const sourceText = rawTask?._sourceText || rawTask?.description || rawTask?.taskName || originalInput;
  const local = generateLocalFallbackExtraction(sourceText, fastMode).tasks[0];

  const rawContext = `${rawTask?.taskName || ""} ${rawTask?.description || ""} ${sourceText}`.trim();

  // Blockers: ALWAYS gated by hasRealBlockerLanguage, regardless of source.
  const rawBlockers = Array.isArray(rawTask?.blockers)
    ? rawTask.blockers.filter((b: any) => typeof b === "string" && b.trim()).slice(0, 3)
    : [];
  const blockers = hasRealBlockerLanguage(rawContext)
    ? (rawBlockers.length > 0 ? rawBlockers : local.blockers)
    : [];

  const taskName = typeof rawTask?.taskName === "string" && rawTask.taskName.trim() && rawTask.taskName !== "New task"
    ? rawTask.taskName.trim()
    : local.taskName;

  const category = typeof rawTask?.category === "string" && rawTask.category.trim()
    ? rawTask.category
    : local.category;

  const dueDate = isValidDate(rawTask?.dueDate) ? rawTask.dueDate : (isValidDate(local.dueDate) ? local.dueDate : todayStr);
  const dueTime = isValidTime(rawTask?.dueTime) ? rawTask.dueTime : (isValidTime(local.dueTime) ? local.dueTime : "");

  const priority: Priority = ["Critical", "High", "Medium", "Low"].includes(rawTask?.priority)
    ? rawTask.priority
    : local.priority;

  const reminderType = ["popup", "email", "call"].includes(rawTask?.reminderType)
    ? rawTask.reminderType
    : local.reminderType;

  // Recurrence nuance is subtle even for an LLM — only trust Gemini if it
  // actually returned BOTH fields, otherwise rely on local inference.
  const recurrence: Recurrence = rawTask?.recurrence && rawTask?.reminderRecurrence
    ? rawTask.recurrence
    : local.recurrence;
  const reminderRecurrence: ReminderRecurrence = rawTask?.recurrence && rawTask?.reminderRecurrence
    ? rawTask.reminderRecurrence
    : local.reminderRecurrence;

  const actionPlan = Array.isArray(rawTask?.actionPlan) && rawTask.actionPlan.length > 0
    ? rawTask.actionPlan
    : local.actionPlan;

  const suggestedReminderPlan = Array.isArray(rawTask?.suggestedReminderPlan) && rawTask.suggestedReminderPlan.length > 0
    ? rawTask.suggestedReminderPlan
    : local.suggestedReminderPlan;

  return {
    _sourceText: sourceText,
    taskName,
    description: rawTask?.description || sourceText,
    category,
    subCategory: rawTask?.subCategory || local.subCategory || "",
    priority,
    riskScore: typeof rawTask?.riskScore === "number"
      ? Math.max(0, Math.min(100, Math.round(rawTask.riskScore)))
      : riskFromPriority(priority),
    dueDate,
    dueTime,
    timeBlock: rawTask?.timeBlock || local.timeBlock || "Anytime Today",
    recurrence,
    reminderRecurrence,
    reminderType,
    blockers,
    actionPlan,
    suggestedReminderPlan,
    criticalness: rawTask?.criticalness || local?.criticalness || "Medium",
    criticalnessReason: rawTask?.criticalnessReason || local?.criticalnessReason || "Standard importance assigned for general tasks.",
    criticalnessSource: rawTask?.criticalnessSource || local?.criticalnessSource || "default",
    criticalnessLocked: rawTask?.criticalnessLocked || local?.criticalnessLocked || false
  };
}

// ----------------------- THE CALM PROFESSIONAL ESCALATION ENGINE -----------------------

export interface ReminderPlanInput {
  id?: string;
  taskName?: string;
  dueDate?: string;
  dueTime?: string;
  deadlineTime?: number;
  recurrence?: Recurrence;
  reminderType?: "popup" | "email" | "call";
  priority?: Priority;
  createdAt?: string;
  riskScore?: number;
  criticalness?: 'low' | 'medium' | 'high' | 'critical' | 'Critical' | 'High' | 'Medium' | 'Low';
  criticalnessLocked?: boolean;
}

export function resolveReminderChannel(reminder: any): "in_app" | "email" | "call" {
  if (reminder?.channel === "in_app" || reminder?.channel === "email" || reminder?.channel === "call") {
    return reminder.channel;
  }

  const type = String(reminder?.type || "").toLowerCase();
  if (type.includes("call") || type.includes("phone")) return "call";
  if (type.includes("email") || type.includes("mail")) return "email";
  return "in_app";
}

export function buildReminderPlan(
  task: ReminderPlanInput,
  userSettings: any,
  now: Date = new Date()
): any[] {
  const isFastMode = !!(userSettings?.demoFastMode ?? userSettings?.fastMode ?? false);
  const priority = (task.priority || "Medium").toLowerCase() as "low" | "medium" | "high" | "critical";
  const targetDate = isValidDate(task.dueDate) ? task.dueDate! : formatDate(now);
  const targetTime = isValidTime(task.dueTime) ? task.dueTime! : "";
  const taskName = task.taskName || "Untitled Task";
  const taskId = task.id || `task-${Date.now()}`;
  const parsedCreatedAt = task.createdAt ? new Date(task.createdAt) : now;
  const createdAt = Number.isFinite(parsedCreatedAt.getTime()) ? parsedCreatedAt : now;

  let deadlineTime = task.deadlineTime;
  if (!Number.isFinite(deadlineTime)) {
    const calcTime = targetTime || "23:59";
    deadlineTime = new Date(`${targetDate}T${calcTime}:00`).getTime();
  }
  if (!Number.isFinite(deadlineTime) || deadlineTime! <= now.getTime()) return [];

  type DefaultReminder = {
    channel: "in_app" | "email" | "call";
    fraction: number;
    reason: string;
    message: string;
  };

  const criticalness = (task.criticalness || "Medium").toLowerCase() as "low" | "medium" | "high" | "critical";

  const defaults: DefaultReminder[] = [];

  // Popups are always included. Priority decides the timing/fractions of popups.
  if (priority === 'low') {
    defaults.push({
      channel: "in_app",
      fraction: 0.5,
      reason: "Gentle reminder for a low-priority task.",
      message: `Gentle Reminder: '${taskName}' is active.`
    });
  } else if (priority === 'medium') {
    defaults.push(
      {
        channel: "in_app",
        fraction: 0.25,
        reason: "Early popup for a medium-priority task.",
        message: `Reminder: Start or continue '${taskName}'.`
      },
      {
        channel: "in_app",
        fraction: 0.7,
        reason: "Progress popup for a medium-priority task.",
        message: `Progress Check: '${taskName}' is approaching its deadline.`
      }
    );
  } else if (priority === 'high') {
    defaults.push(
      {
        channel: "in_app",
        fraction: 0.1,
        reason: "Early popup for a high-priority task.",
        message: `High Priority: '${taskName}' needs attention.`
      },
      {
        channel: "in_app",
        fraction: 0.5,
        reason: "Midpoint popup for a high-priority task.",
        message: `Progress Check: Continue '${taskName}'.`
      }
    );
  } else if (priority === 'critical') {
    defaults.push(
      {
        channel: "in_app",
        fraction: 0.05,
        reason: "Immediate popup for a critical task.",
        message: `Critical Alert: '${taskName}' requires immediate attention.`
      },
      {
        channel: "in_app",
        fraction: 0.4,
        reason: "Progress popup for a critical task.",
        message: `Critical Progress Check: Continue '${taskName}' now.`
      }
    );
  }

  // Criticalness decides escalation strength (email and call)
  if (criticalness === 'high') {
    let emailFraction = 0.8;
    if (priority === 'critical') emailFraction = 0.7;
    else if (priority === 'high') emailFraction = 0.8;
    else emailFraction = 0.85;

    defaults.push({
      channel: "email",
      fraction: emailFraction,
      reason: `Email escalation for a high-importance task (${priority} priority).`,
      message: `Email Reminder: '${taskName}' is nearing its deadline.`
    });
  } else if (criticalness === 'critical') {
    let emailFraction = 0.7;
    let callFraction = 0.9;

    if (priority === 'critical') {
      emailFraction = 0.6;
      callFraction = 0.85;
    } else if (priority === 'high') {
      emailFraction = 0.7;
      callFraction = 0.9;
    } else {
      emailFraction = 0.8;
      callFraction = 0.95;
    }

    defaults.push({
      channel: "email",
      fraction: emailFraction,
      reason: `Urgent email escalation for a critical task (${priority} priority).`,
      message: `Urgent Email: '${taskName}' is close to its deadline.`
    });

    defaults.push({
      channel: "call",
      fraction: callFraction,
      reason: `Final phone escalation for a critical task (${priority} priority).`,
      message: `Urgent Voice Reminder: '${taskName}' is due very soon.`
    });
  }
  const unitMs = isFastMode ? 1000 : 60 * 1000;
  const createdMs = createdAt.getTime();
  const remainingMs = deadlineTime! - now.getTime();
  const earliestOffset = Math.max(0, Math.ceil((now.getTime() - createdMs) / unitMs) + 1);
  const latestOffset = Math.floor((deadlineTime! - createdMs - 1000) / unitMs);
  if (latestOffset < earliestOffset) return [];

  const availableSlots = latestOffset - earliestOffset + 1;
  const reminderCount = Math.min(defaults.length, availableSlots);
  const selectedDefaults = defaults.slice(0, reminderCount);
  const usedOffsets = new Set<number>();
  const baseId = `rem-${taskId}-${Date.now()}`;
  const nowIso = now.toISOString();

  return selectedDefaults.map((item, rIdx) => {
    const idealTime = now.getTime() + Math.floor(remainingMs * item.fraction);
    let triggerTimeOffsetMinutes = Math.max(
      earliestOffset,
      Math.min(latestOffset, Math.round((idealTime - createdMs) / unitMs))
    );

    while (usedOffsets.has(triggerTimeOffsetMinutes) && triggerTimeOffsetMinutes < latestOffset) {
      triggerTimeOffsetMinutes += 1;
    }
    while (usedOffsets.has(triggerTimeOffsetMinutes) && triggerTimeOffsetMinutes > earliestOffset) {
      triggerTimeOffsetMinutes -= 1;
    }
    usedOffsets.add(triggerTimeOffsetMinutes);

    const scheduledAt = new Date(createdMs + triggerTimeOffsetMinutes * unitMs);
    return {
      id: `${baseId}-${rIdx}`,
      taskId,
      channel: item.channel,
      type: item.channel === "call" ? "call_triggered" : item.channel === "email" ? "email_sent" : "popup_sent",
      scheduledAt: scheduledAt.toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: null,
      sentAt: null,
      triggerTimeOffsetMinutes,
      status: "pending",
      escalationLevel: item.channel === "call" ? 3 : item.channel === "email" ? 2 : 1,
      reminderReason: item.reason,
      message: item.message,
      triggeredAt: null
    };
  });
}
