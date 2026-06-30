import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import { Resend } from "resend";
import twilio from "twilio";

dotenv.config();

const app = express();
app.use(express.json());

const PORT = 3000;

// Lazy initialization of Gemini client to prevent crash on startup if key is missing
let aiInstance: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI {
  if (!aiInstance) {
    const key = process.env.GEMINI_API_KEY || 
                process.env.API_KEY || 
                process.env.GOOGLE_API_KEY || 
                process.env.VITE_GEMINI_API_KEY ||
                process.env.AI_STUDIO_API_KEY ||
                process.env.GEMINI_KEY;

    if (!key) {
      throw new Error(
        "Gemini API key is missing. Add GEMINI_API_KEY or API_KEY in Google AI Studio Settings > Secrets."
      );
    }

    aiInstance = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }

  return aiInstance;
}

// Robust text generation helper with automatic model fallback
async function callGeminiWithModelFallback(params: {
  contents: any;
  config?: any;
  preferredModel?: string;
}) {
  const ai = getGemini();
  const primaryModel = params.preferredModel || process.env.GEMINI_MODEL || "gemini-3.5-flash";
  const fallbackModel = "gemini-2.5-flash";

  try {
    console.log(`[GEMINI] Attempting content generation with primary model: ${primaryModel}`);
    const response = await ai.models.generateContent({
      model: primaryModel,
      contents: params.contents,
      config: params.config
    });
    return { response, modelUsed: primaryModel };
  } catch (primaryErr: any) {
    console.warn(`[GEMINI] Primary model (${primaryModel}) failed. Error: ${primaryErr.message}`);
    
    // If it's an API key issue, propagate it directly
    if (primaryErr.message && (/API key/i.test(primaryErr.message) || /credentials/i.test(primaryErr.message))) {
      throw primaryErr;
    }

    try {
      console.log(`[GEMINI] Attempting fallback with model: ${fallbackModel}`);
      const response = await ai.models.generateContent({
        model: fallbackModel,
        contents: params.contents,
        config: params.config
      });
      return { response, modelUsed: fallbackModel };
    } catch (fallbackErr: any) {
      console.error(`[GEMINI] Both models failed. Primary: ${primaryErr.message}, Fallback: ${fallbackErr.message}`);
      throw new Error(`Gemini API Failed. Primary error: ${primaryErr.message}. Fallback error: ${fallbackErr.message}`);
    }
  }
}

// 1. Health check endpoint
app.get("/api/health", (req, res) => {
  const hasGeminiKey = !!(process.env.GEMINI_API_KEY || process.env.API_KEY);
  const geminiKeyLength = (process.env.GEMINI_API_KEY || process.env.API_KEY || "").length;
  console.log(`[HEALTH CHECK] hasGeminiKey: ${hasGeminiKey}, length: ${geminiKeyLength}`);
  res.json({ 
    status: "ok", 
    hasGeminiKey,
    geminiKeyLength
  });
});

// Diagnostic endpoint to test Gemini API directly
app.get("/api/test-gemini", async (req, res) => {
  try {
    const hasKey = !!(process.env.GEMINI_API_KEY || process.env.API_KEY);
    const keyLen = (process.env.GEMINI_API_KEY || process.env.API_KEY || "").length;
    
    if (!hasKey) {
      res.status(400).json({
        success: false,
        error: "No Gemini API key found in server environment (GEMINI_API_KEY / API_KEY are empty)."
      });
      return;
    }

    console.log(`[TEST-GEMINI] Initializing SDK. Key length: ${keyLen}`);
    const ai = getGemini();
    
    console.log("[TEST-GEMINI] Sending generateContent request to gemini-3.5-flash...");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: "Respond with the word 'SUCCESS' if you can read this."
    });

    res.json({
      success: true,
      modelUsed: "gemini-3.5-flash",
      responseText: response.text,
      rawResponse: response
    });
  } catch (err: any) {
    console.error("[TEST-GEMINI] Error occurred:", err);
    res.status(500).json({
      success: false,
      error: err.message || "Unknown error",
      stack: err.stack,
      apiKeyConfigured: !!(process.env.GEMINI_API_KEY || process.env.API_KEY),
      apiKeyLength: (process.env.GEMINI_API_KEY || process.env.API_KEY || "").length
    });
  }
});

// 2. Extract structured details from task brief using Gemini
app.post("/api/extract", async (req, res) => {
  try {
    const { dump, currentTime, customCategories = [] } = req.body || {};

    if (!dump || typeof dump !== "string") {
      res.status(400).json({ error: "Missing or invalid 'dump' text in request body." });
      return;
    }

    const ai = getGemini();

    const baseNow = new Date(currentTime || new Date().toISOString());
    const now = Number.isNaN(baseNow.getTime()) ? new Date() : baseNow;

    const pad = (n: number) => String(n).padStart(2, "0");

    const formatDate = (d: Date) => {
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    const validDate = (value: any) => {
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    };

    const validTime = (value: any) => {
      return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    };

    const getTimeBlock = (dueTime: string, text: string, dueDate: string) => {
      const lower = text.toLowerCase();

      if (lower.includes("tonight")) return "Tonight";
      if (lower.includes("morning")) return "Morning";
      if (lower.includes("afternoon")) return "Afternoon";
      if (lower.includes("evening")) return "Evening";

      if (dueTime) {
        const hour = Number(dueTime.split(":")[0]);
        if (hour < 12) return "Morning";
        if (hour < 17) return "Afternoon";
        if (hour < 20) return "Evening";
        return "Tonight";
      }

      const today = formatDate(now);
      const tomorrowDate = new Date(now);
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrow = formatDate(tomorrowDate);

      if (dueDate === today) return "Anytime Today";
      if (dueDate === tomorrow) return "Future";

      return "Future";
    };

    const inferCategory = (text: string) => {
      const lower = text.toLowerCase();

      if (/(assignment|homework|study|exam|test|paper|essay|college|class|course|learn)/.test(lower)) return "Learning";
      if (/(bill|payment|electricity|rent|emi|bank|tax|fee)/.test(lower)) return "Finance";
      if (/(medicine|doctor|hospital|water|walk|exercise|gym|health)/.test(lower)) return "Health";
      if (/(grocery|groceries|buy|shopping|order|purchase)/.test(lower)) return "Shopping";
      if (/(call mom|call dad|family|sister|brother|parent)/.test(lower)) return "Family";
      if (/(movie|series|netflix|youtube|entertainment|game)/.test(lower)) return "Entertainment";
      if (/(clean|laundry|wash|cook|chores|room)/.test(lower)) return "Chores";
      if (/(reel|video|edit|thumbnail|upload|content)/.test(lower)) return "Content Creation";
      if (/(report|email|meeting|interview|client|office|work|project|presentation|submit)/.test(lower)) return "Work";

      return "Other";
    };

    const inferRecurrence = (text: string) => {
      const lower = text.toLowerCase();

      if (/\b(every day|daily|everyday)\b/.test(lower)) return "Daily";
      if (/\b(every week|weekly)\b/.test(lower)) return "Weekly";
      if (/\b(every month|monthly)\b/.test(lower)) return "Monthly";

      return "None";
    };

    const cleanTaskName = (rawTaskName: any, taskContext: string) => {
      const lowerContext = taskContext.toLowerCase();
      const raw = typeof rawTaskName === "string" ? rawTaskName.trim() : "";

      if (lowerContext.includes("assignment") && /(complete|completed|finish|finished|submit|submitted|needs to be completed)/.test(lowerContext)) {
        return "Complete assignment";
      }

      if (lowerContext.includes("report") && lowerContext.includes("submit")) {
        return "Submit report";
      }

      if (lowerContext.includes("drink water")) {
        return "Drink water";
      }

      if (lowerContext.includes("electricity bill")) {
        return "Pay electricity bill";
      }

      if (lowerContext.includes("check emails") || lowerContext.includes("check email")) {
        return "Check emails";
      }

      if (lowerContext.includes("buy groceries") || lowerContext.includes("groceries")) {
        return "Buy groceries";
      }

      if (lowerContext.includes("watch series") || lowerContext.includes("series")) {
        return "Watch series";
      }

      const bannedDramaticWords =
        /(panic|pilot|tactical|mission|collapse|survival|threat|rescue|emergency protocol|near-collapse|anxiety)/i;

      if (raw && raw.length <= 80 && !bannedDramaticWords.test(raw)) {
        return raw.charAt(0).toUpperCase() + raw.slice(1);
      }

      let cleaned = taskContext
        .replace(/\b(set a reminder for|set reminder for|remind me to|please remind me to|i need to|need to|i have to|have to)\b/gi, "")
        .replace(/\b(?:in|within|after)\s+\d{1,4}\s*(minutes?|mins?|min|m|hours?|hrs?|hr|h)\b/gi, "")
        .replace(/\b\d{1,4}\s*(minutes?|mins?|min|m|hours?|hrs?|hr|h)\s*(from now|later)\b/gi, "")
        .replace(/\b(today|tomorrow|tonight|morning|afternoon|evening|every day|daily|everyday|weekly|monthly)\b/gi, "")
        .replace(/\b(?:by|at|before)\s+\d{1,2}(?::\d{2})?\s*(am|pm)?\b/gi, "")
        .replace(/\b(needs to be|need to be|has to be|should be|must be)\s+(completed|done|finished)\b/gi, "")
        .replace(/[.,!?]/g, "")
        .replace(/\s+/g, " ")
        .trim();

      if (!cleaned) cleaned = "New task";

      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    };

    const extractCriticalness = (phrase: string, categoryName?: string): {
      criticalness: 'Low' | 'Medium' | 'High' | 'Critical';
      reason: string;
      source: 'explicit_user_intent' | 'task_consequence' | 'default' | 'manual_user_edit';
    } => {
      const lower = phrase.toLowerCase();
      
      const explicitCriticalMatch = lower.match(/\b(very important|must be done|at any cost|cannot miss|can't miss|critical|urgent and important|serious|mandatory|deadline submission)\b|important (for|to) (work|client|exam|payment|medicine)/i);
      if (explicitCriticalMatch) {
        return {
          criticalness: 'Critical',
          reason: `User explicitly indicated seriousness using: "${explicitCriticalMatch[0]}".`,
          source: 'explicit_user_intent'
        };
      }

      const consequenceMatch = lower.match(/\b(bill|payment|pay|medicine|medication|client|demo|submission|submit|interview|rent|tax|appointment|exam|test|flight|doctor|hospital)\b/i);
      if (consequenceMatch) {
        return {
          criticalness: 'High',
          reason: `Task involves consequence: "${consequenceMatch[1]}".`,
          source: 'task_consequence'
        };
      }

      const lowMatch = lower.match(/\b(watch series|watch episode|watch show|movie|casual reminder|entertainment|play game|play video game|youtube|netflix|read fiction|relax|chill|idle|play sports)\b/i);
      const isEntertainmentCategory = categoryName?.toLowerCase() === 'entertainment' || categoryName?.toLowerCase() === 'casual';
      if (lowMatch || isEntertainmentCategory) {
        return {
          criticalness: 'Low',
          reason: lowMatch 
            ? `Casual/optional task: "${lowMatch[1]}".` 
            : `Category indicates a casual task: "${categoryName}".`,
          source: 'explicit_user_intent'
        };
      }

      return {
        criticalness: 'Medium',
        reason: "Standard importance assigned for general tasks.",
        source: 'default'
      };
    };

    const inferPriority = (taskText: string, dueDateStr: string, dueTimeStr: string, recurrenceVal: string) => {
      let diffMinutes: number | null = null;
      if (dueDateStr) {
        const calcTime = dueTimeStr || "23:59";
        const deadlineMs = new Date(`${dueDateStr}T${calcTime}:00`).getTime();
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

      const today = formatDate(now);
      const tomorrowDate = new Date(now);
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrow = formatDate(tomorrowDate);

      if (dueDateStr === today || dueDateStr === tomorrow) {
        return "High";
      }
      
      if (dueDateStr) {
        const targetDate = new Date(dueDateStr);
        const endOfWeek = new Date(now);
        endOfWeek.setDate(now.getDate() + 7);
        if (targetDate.getTime() <= endOfWeek.getTime()) {
          return "Medium";
        }
        return "Low";
      }

      return "Medium";
    };

    const riskFromPriority = (priority: string) => {
      if (priority === "Critical") return 95;
      if (priority === "High") return 75;
      if (priority === "Medium") return 45;
      return 20;
    };

    const actionPlanFor = (taskName: string) => {
      const lower = taskName.toLowerCase();

      if (lower.includes("assignment")) {
        return [
          "Open the assignment and check what is remaining.",
          "Complete the required work.",
          "Review once and submit before the deadline."
        ];
      }

      if (lower.includes("report")) {
        return [
          "Open the report file.",
          "Finish the required sections.",
          "Review and submit the report."
        ];
      }

      if (lower.includes("bill")) {
        return [
          "Open the payment app or bill portal.",
          "Verify the bill amount.",
          "Complete the payment and save confirmation."
        ];
      }

      if (lower.includes("water")) {
        return [
          "Drink one glass of water.",
          "Mark the reminder as completed.",
          "Repeat again at the next scheduled time."
        ];
      }

      return [
        `Start: ${taskName}.`,
        "Complete the main required action.",
        "Confirm it is done."
      ];
    };

    const buildReminderPlan = (priority: string, criticalness: string, taskName: string, dueDate: string, dueTime: string) => {
      let minutesUntilDeadline: number | null = null;

      if (dueDate && dueTime) {
        const deadlineMs = new Date(`${dueDate}T${dueTime}:00`).getTime();
        if (Number.isFinite(deadlineMs)) {
          minutesUntilDeadline = Math.max(1, Math.floor((deadlineMs - now.getTime()) / 60000));
        }
      }

      const prio = priority.toLowerCase();
      const crit = criticalness.toLowerCase();

      let plan: any[] = [];

      // Priority decides timing of popup reminders
      if (prio === "critical") {
        plan.push(
          { type: "popup_sent", triggerTimeOffsetMinutes: 1, message: `Critical Alert: ${taskName} requires immediate attention.` },
          { type: "popup_sent", triggerTimeOffsetMinutes: 5, message: `Critical Progress Check: Continue ${taskName} now.` }
        );
      } else if (prio === "high") {
        plan.push(
          { type: "popup_sent", triggerTimeOffsetMinutes: 5, message: `High Priority: ${taskName} needs attention.` },
          { type: "popup_sent", triggerTimeOffsetMinutes: 15, message: `Progress Check: Continue ${taskName}.` }
        );
      } else if (prio === "medium") {
        plan.push(
          { type: "popup_sent", triggerTimeOffsetMinutes: 10, message: `Reminder: Start or continue ${taskName}.` },
          { type: "popup_sent", triggerTimeOffsetMinutes: 30, message: `Progress Check: ${taskName} is approaching its deadline.` }
        );
      } else {
        plan.push(
          { type: "popup_sent", triggerTimeOffsetMinutes: 15, message: `Gentle Reminder: ${taskName} is active.` }
        );
      }

      // Criticalness decides escalation strength (email and call)
      if (crit === "high") {
        let emailOffset = 45;
        if (prio === "critical") emailOffset = 10;
        else if (prio === "high") emailOffset = 30;

        plan.push({
          type: "email_sent",
          triggerTimeOffsetMinutes: emailOffset,
          message: `Email Reminder: '${taskName}' is nearing its deadline.`
        });
      } else if (crit === "critical") {
        let emailOffset = 30;
        let callOffset = 60;

        if (prio === "critical") {
          emailOffset = 8;
          callOffset = 15;
        } else if (prio === "high") {
          emailOffset = 25;
          callOffset = 45;
        }

        plan.push(
          {
            type: "email_sent",
            triggerTimeOffsetMinutes: emailOffset,
            message: `Urgent Email: '${taskName}' is close to its deadline.`
          },
          {
            type: "call_triggered",
            triggerTimeOffsetMinutes: callOffset,
            message: `Urgent Voice Reminder: '${taskName}' is due very soon.`
          }
        );
      }

      if (minutesUntilDeadline !== null) {
        const filtered = plan.filter(item => item.triggerTimeOffsetMinutes < minutesUntilDeadline);

        if (filtered.length > 0) return filtered;

        return [
          { type: "popup_sent", triggerTimeOffsetMinutes: 1, message: `Reminder: ${taskName}` }
        ];
      }

      return plan;
    };

    const hasRealBlockerLanguage = (taskText: string) => {
      return /(blocked|stuck|waiting|cannot|can't|issue|problem|dependency|no access|confused|not working|because)/i.test(taskText);
    };

    const normalizeTask = (raw: any) => {
      const taskText = `${raw?.taskName || ""} ${raw?.description || ""}`.trim() || dump;

      const dueDate = validDate(raw?.dueDate) ? raw.dueDate : formatDate(now);
      const dueTime = validTime(raw?.dueTime) ? raw.dueTime : "";

      const recurrenceRaw = typeof raw?.recurrence === "string" ? raw.recurrence : "";
      const recurrence = ["None", "Daily", "Weekly", "Monthly", "Custom"].includes(recurrenceRaw)
        ? recurrenceRaw
        : inferRecurrence(taskText);

      const taskName = cleanTaskName(raw?.taskName, taskText);

      const categoryRaw = typeof raw?.category === "string" ? raw.category : "";
      const allowedCategories = [
        "Work",
        "Home",
        "Health",
        "Finance",
        "Learning",
        "Travel",
        "Shopping",
        "Family",
        "Social",
        "Entertainment",
        "Content Creation",
        "Personal Admin",
        "Chores",
        "Appointments",
        "Habits",
        "Urgent Deadlines",
        "Other",
        ...customCategories
      ];

      const category = allowedCategories.includes(categoryRaw)
        ? categoryRaw
        : inferCategory(taskText);

      const priority = inferPriority(taskText, dueDate, dueTime, recurrence);
      const timeBlock = getTimeBlock(dueTime, taskText, dueDate);

      const critObj = extractCriticalness(taskText, category);
      const criticalness = raw?.criticalness || critObj.criticalness;
      const criticalnessReason = raw?.criticalnessReason || critObj.reason;
      const criticalnessSource = raw?.criticalnessSource || critObj.source;
      const criticalnessLocked = raw?.criticalnessLocked || false;

      const blockers =
        hasRealBlockerLanguage(taskText) && Array.isArray(raw?.blockers)
          ? raw.blockers
              .filter((b: any) => typeof b === "string" && b.trim().length > 0)
              .slice(0, 3)
          : [];

      const reminderType =
        criticalness === "Critical" ? "call" :
        criticalness === "High" ? "email" :
        "popup";

      return {
        taskName,
        description: typeof raw?.description === "string" ? raw.description : taskText,
        category,
        subCategory: typeof raw?.subCategory === "string" ? raw.subCategory : "",
        priority,
        riskScore: riskFromPriority(priority),
        dueDate,
        dueTime,
        timeBlock,
        recurrence,
        reminderType,
        blockers,
        actionPlan: actionPlanFor(taskName),
        suggestedReminderPlan: buildReminderPlan(priority, criticalness, taskName, dueDate, dueTime),
        criticalness,
        criticalnessReason,
        criticalnessSource,
        criticalnessLocked
      };
    };

    const allowedCategories = [
      "Work",
      "Home",
      "Health",
      "Finance",
      "Learning",
      "Travel",
      "Shopping",
      "Family",
      "Social",
      "Entertainment",
      "Content Creation",
      "Personal Admin",
      "Chores",
      "Appointments",
      "Habits",
      "Urgent Deadlines",
      "Other",
      ...customCategories
    ];

    const systemPrompt = `
You are a strict JSON task extraction engine for a professional AI reminder assistant.

MAIN RULE:
Faithful first, intelligent second, creative never.

Current user local time:
${now.toISOString()}

Allowed categories:
${allowedCategories.join(", ")}

User input:
${dump}

Extract one or more tasks from the user input.

Strict rules:
- Return JSON only.
- Extract only what the user actually said.
- Do not invent dramatic blockers, emotions, anxiety, panic, GitHub, deployment, production bugs, slides, formulas, exams, tools, or fake context.
- If the user did not clearly mention blockers, blockers must be [].
- Keep actionPlan simple and generic.
- Correctly parse relative time:
  "in 15 minutes", "within 20 minutes", "30 minutes from now", "in 2 hours".
- Correctly parse:
  "today morning", "today afternoon", "today evening", "tonight", "tomorrow evening", "by 2 PM".
- Split multiple reminders into multiple tasks.
- Do not create random task names.
- Convert task names into clean action names.
  Example: "Assignment needs to be completed in 15 minutes" -> "Complete assignment".
- Priority:
  Critical = due within 30 minutes OR user says urgent/critical/asap.
  High = due today/tomorrow OR bills/medicine/meeting/submission.
  Medium = habits, normal study, shopping, home tasks.
  Low = optional entertainment.
- Reminder escalation:
  Low = popup only.
  Medium = popup only.
  High = popup first, email later.
  Critical = popup first, email later, call escalation allowed.
- Never schedule popup, email, and call at the same exact time.

Return this exact JSON shape:
{
  "tasks": [
    {
      "taskName": "",
      "description": "",
      "category": "",
      "subCategory": "",
      "priority": "Critical | High | Medium | Low",
      "riskScore": 0,
      "dueDate": "YYYY-MM-DD",
      "dueTime": "HH:mm or empty string",
      "timeBlock": "Morning | Afternoon | Evening | Tonight | Anytime Today | This Week | Future | Overdue",
      "recurrence": "None | Daily | Weekly | Monthly | Custom",
      "reminderType": "popup | email | call",
      "blockers": [],
      "actionPlan": [],
      "suggestedReminderPlan": []
    }
  ]
}
`;

    const { response, modelUsed } = await callGeminiWithModelFallback({
      preferredModel: process.env.GEMINI_MODEL || "gemini-3.5-flash",
      contents: systemPrompt,
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            tasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  taskName: { type: Type.STRING },
                  description: { type: Type.STRING },
                  category: { type: Type.STRING },
                  subCategory: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  riskScore: { type: Type.INTEGER },
                  dueDate: { type: Type.STRING },
                  dueTime: { type: Type.STRING },
                  timeBlock: { type: Type.STRING },
                  recurrence: { type: Type.STRING },
                  reminderType: { type: Type.STRING },
                  blockers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING }
                  },
                  actionPlan: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING }
                  },
                  suggestedReminderPlan: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        type: { type: Type.STRING },
                        triggerTimeOffsetMinutes: { type: Type.INTEGER },
                        message: { type: Type.STRING }
                      },
                      required: ["type", "triggerTimeOffsetMinutes", "message"]
                    }
                  }
                },
                required: [
                  "taskName",
                  "description",
                  "category",
                  "subCategory",
                  "priority",
                  "riskScore",
                  "dueDate",
                  "dueTime",
                  "timeBlock",
                  "recurrence",
                  "reminderType",
                  "blockers",
                  "actionPlan",
                  "suggestedReminderPlan"
                ]
              }
            }
          },
          required: ["tasks"]
        }
      }
    });

    const resultText = response.text;

    if (!resultText) {
      throw new Error("Empty response returned from Gemini API.");
    }

    let parsed: any;

    try {
      parsed = JSON.parse(resultText.trim());
    } catch {
      throw new Error(`Gemini returned invalid JSON: ${resultText.slice(0, 300)}`);
    }

    const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];

    if (rawTasks.length === 0) {
      throw new Error("Gemini returned zero tasks.");
    }

    const normalizedTasks = rawTasks.map(normalizeTask);

    res.json({ tasks: normalizedTasks });
  } catch (error: any) {
    console.error("Extraction error:", error);
    res.status(500).json({
      error: error.message || "Failed to parse task brief"
    });
  }
});

// 3. Emergency "I am stuck" guide generator
app.post("/api/guide", async (req, res) => {
  try {
    const { taskName, deadline, blockers, nextAction, currentRescuePlan } = req.body;

    const ai = getGemini();
    const systemPrompt = `You are the Recovery Advisor of the professional Task & Deadline Assistant.
The user is working on an important task: "${taskName || "Active Task"}" due "${deadline || "shortly"}".
They have just hit a wall and clicked "I am STUCK". They are experiencing procrastination, anxiety, or friction.
Current blockers: ${JSON.stringify(blockers || [])}
Next action in plan: "${nextAction || "N/A"}"
Full action plan: ${JSON.stringify(currentRescuePlan || [])}

Generate a hyper-focused Recovery Guide to get them past this exact point. 
Write your response in beautiful, supportive, and clean Markdown.
Your response MUST have exactly these three distinct sections:

### 🧘 1. AMYGDALA CALMDOWN (Grounding)
A short, deeply grounding, tactical breathing exercise or cognitive statement to immediately reduce the physiological stress of the deadline. Make it punchy, respectful, and comforting. Keep it highly professional yet supportive.

### 🔬 2. MICROSCOPIC ACTION (Start under 2 minutes)
Break down the immediate friction point into a microscopic, simple starting action. It must take less than 120 seconds. Make it extremely specific to their blocker. (e.g., if blocker is writing an introduction, micro-step is: "Open the document, type 'Draft Section', and write 1 random bullet point.")

### ⚡ 3. 15-MINUTE HIGH-MOMENTUM RAPID ROADMAP
Create a simple 3-step rapid action roadmap to build dynamic momentum over the next 15 minutes. Ensure the user can complete these steps with minimal cognitive load.

Structure your markdown cleanly. Keep it highly personalized to their specific blockers.`;

    const { response, modelUsed } = await callGeminiWithModelFallback({
      preferredModel: "gemini-3.5-flash",
      contents: "Generate recovery guide now.",
      config: {
        systemInstruction: systemPrompt,
      }
    });

    res.json({ guideText: response.text });
  } catch (error: any) {
    console.error("Recovery guide error:", error);
    res.status(500).json({ error: error.message || "Failed to generate recovery guide" });
  }
});

// 3.5 Trigger phone call escalation through real Twilio only.
app.post("/api/trigger-call", async (req, res) => {
  const { userId, taskId, taskName, phoneNumber } = req.body;
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;
  const failure = (status: number, errorCode: string, message: string, extra: Record<string, any> = {}) =>
    res.status(status).json({
      success: false,
      realCall: false,
      provider: "twilio",
      error: message,
      failureReason: message,
      errorCode,
      errorMessage: message,
      to: phoneNumber || "",
      from: fromNumber || "",
      ...extra
    });

  const escapeForTwiml = (value: any) =>
    String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");

  if (!accountSid || !authToken || !fromNumber) {
    console.error("Twilio credentials missing on server.");
    return failure(500, "MISSING_TWILIO_CONFIG", "Twilio environment variables missing");
  }

  if (!phoneNumber || typeof phoneNumber !== "string") {
    return failure(400, "MISSING_RECIPIENT_PHONE", "Recipient phone number is missing in the request.");
  }

  let formattedPhone = phoneNumber.trim().replace(/[\s\-()]/g, '');
  if (!formattedPhone.startsWith('+')) {
    if (formattedPhone.startsWith('00')) {
      formattedPhone = '+' + formattedPhone.substring(2);
    } else if (/^\d{10}$/.test(formattedPhone)) {
      formattedPhone = '+1' + formattedPhone;
    } else if (/^1\d{10}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    } else if (/^91[6-9]\d{9}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    } else if (/^[1-9]\d{6,14}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    }
  }

  if (!/^\+[1-9]\d{7,14}$/.test(formattedPhone)) {
    return failure(400, "INVALID_PHONE_FORMAT", "Recipient phone number must be in E.164 format, for example +916363548150.");
  }

  try {
    const client = twilio(accountSid, authToken);
    const resolvedTaskName = escapeForTwiml(taskName || "your micro-step task");

    const call = await client.calls.create({
      to: formattedPhone,
      from: fromNumber,
      twiml: `<Response><Say voice="alice">Hello, this is Remindly AI. This is your deadline reminder. Your task ${resolvedTaskName} is due soon. Please open the app and update your status.</Say></Response>`
    });

    if (!call?.sid) {
      return failure(502, "MISSING_CALL_SID", "Twilio did not return a callSid after the call request.");
    }

    return res.json({
      success: true,
      realCall: true,
      provider: "twilio",
      callSid: call.sid,
      to: phoneNumber.trim(),
      from: fromNumber,
      status: call.status || "queued"
    });
  } catch (err: any) {
    console.error("Twilio error calling Twilio SDK:", err);
    const message = err.message || "Failed to trigger outbound call via Twilio.";
    return res.status(502).json({
      success: false,
      realCall: false,
      provider: "twilio",
      error: message,
      failureReason: message,
      errorCode: err.code ? String(err.code) : "TWILIO_API_ERROR",
      errorMessage: message,
      to: phoneNumber || "",
      from: fromNumber || "",
      status: err.status || err.statusCode || "failed"
    });
  }
});

// 3.6 Trigger optional accountability contact call.
// This is separate from /api/trigger-call so the existing main-user reminder call behavior stays unchanged.
app.post("/api/trigger-accountability-call", async (req, res) => {
  const {
    userId,
    taskId,
    userName,
    taskName,
    contactName,
    phoneNumber,
    shareTaskName
  } = req.body || {};
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;

  const escapeForTwiml = (value: any) =>
    String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");

  if (!accountSid || !authToken || !fromNumber) {
    console.error("Twilio credentials missing for accountability call.");
    return res.status(500).json({
      success: false,
      realCall: false,
      provider: "twilio",
      errorCode: "MISSING_TWILIO_CONFIG",
      error: "Twilio environment variables missing",
      failureReason: "Twilio environment variables missing",
      errorMessage: "Twilio environment variables missing",
      to: phoneNumber || "",
      from: fromNumber || ""
    });
  }

  if (!phoneNumber || typeof phoneNumber !== "string") {
    return res.status(400).json({
      success: false,
      realCall: false,
      provider: "twilio",
      errorCode: "MISSING_RECIPIENT_PHONE",
      error: "Accountability contact phone number is missing in the request.",
      failureReason: "Accountability contact phone number is missing in the request.",
      errorMessage: "Accountability contact phone number is missing in the request.",
      to: "",
      from: fromNumber
    });
  }

  let formattedPhone = phoneNumber.trim().replace(/[\s\-()]/g, '');
  if (!formattedPhone.startsWith('+')) {
    if (formattedPhone.startsWith('00')) {
      formattedPhone = '+' + formattedPhone.substring(2);
    } else if (/^\d{10}$/.test(formattedPhone)) {
      formattedPhone = '+1' + formattedPhone;
    } else if (/^1\d{10}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    } else if (/^91[6-9]\d{9}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    } else if (/^[1-9]\d{6,14}$/.test(formattedPhone)) {
      formattedPhone = '+' + formattedPhone;
    }
  }

  if (!/^\+[1-9]\d{7,14}$/.test(formattedPhone)) {
    return res.status(400).json({
      success: false,
      realCall: false,
      provider: "twilio",
      errorCode: "INVALID_PHONE_FORMAT",
      error: "Accountability contact phone number must be present and in E.164 format, for example +916363548150.",
      failureReason: "Accountability contact phone number must be present and in E.164 format, for example +916363548150.",
      errorMessage: "Accountability contact phone number must be present and in E.164 format, for example +916363548150.",
      to: formattedPhone,
      from: fromNumber
    });
  }

  try {
    const client = twilio(accountSid, authToken);
    const safeContactName = escapeForTwiml(contactName || "there");
    const safeUserName = escapeForTwiml(userName || "the Remindly user");
    const safeTaskName = escapeForTwiml(taskName || "an important task");
    const taskClause = shareTaskName ? ` The task is: ${safeTaskName}.` : "";

    const call = await client.calls.create({
      to: formattedPhone,
      from: fromNumber,
      twiml: `<Response><Say voice="alice">Hi ${safeContactName}, this is an accountability reminder from Remindly. ${safeUserName} added you as an accountability contact for an important task and has not responded to several reminders.${taskClause} Please check in with them when you can.</Say></Response>`
    });

    if (!call?.sid) {
      return res.status(502).json({
        success: false,
        realCall: false,
        provider: "twilio",
        errorCode: "MISSING_CALL_SID",
        error: "Twilio did not return a callSid after the accountability call request.",
        failureReason: "Twilio did not return a callSid after the accountability call request.",
        errorMessage: "Twilio did not return a callSid after the accountability call request.",
        to: phoneNumber.trim(),
        from: fromNumber,
        userId,
        taskId
      });
    }

    return res.json({
      success: true,
      realCall: true,
      provider: "twilio",
      callSid: call.sid,
      to: phoneNumber.trim(),
      from: fromNumber,
      status: call.status || "queued",
      userId,
      taskId
    });
  } catch (err: any) {
    console.error("[DEVELOPER LOG] Twilio accountability call failed. Details:", {
      message: err.message,
      code: err.code,
      status: err.status,
      statusCode: err.statusCode,
      moreInfo: err.moreInfo,
      stack: err.stack,
      toPhone: formattedPhone,
      fromPhone: fromNumber
    });
    const message = err.message || "Failed to trigger accountability call via Twilio.";
    return res.status(502).json({
      success: false,
      realCall: false,
      provider: "twilio",
      errorCode: err.code ? String(err.code) : "TWILIO_API_ERROR",
      error: message,
      failureReason: message,
      errorMessage: message,
      to: phoneNumber || "",
      from: fromNumber || "",
      status: err.status || err.statusCode || "failed"
    });
  }
});

// 4. Send email notification via Resend
app.post("/api/send-email", async (req, res) => {
  try {
    const { to, subject, message } = req.body;
    if (!to || !subject || !message) {
      res.status(400).json({ error: "Missing 'to', 'subject', or 'message' fields." });
      return;
    }

    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
      console.log("RESEND_API_KEY is missing. Simulating email send to:", to);
      res.json({
        status: "simulated",
        message: "Email simulated successfully (RESEND_API_KEY not defined)."
      });
      return;
    }

    const resend = new Resend(resendKey);
    const { data, error } = await resend.emails.send({
      from: "Deadline Assistant <onboarding@resend.dev>",
      to: to,
      subject: subject,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #fafafa;">
          <h2 style="color: #0f172a; margin-top: 0; font-size: 20px; text-transform: uppercase; letter-spacing: 0.05em;">🚨 Deadline Assistant Escalation</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #1e293b;">${message}</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 11px; color: #64748b; margin-bottom: 0;">This is an automated professional notification from your Deadline & Reminder Assistant. Stay focused and take a single step forward.</p>
        </div>
      `
    });

    if (error) {
      console.error("Resend API error:", error);
      res.json({
        status: "simulated",
        message: `Email simulated because Resend returned an error: ${error.message}`
      });
      return;
    }

    res.json({ status: "sent", data });
  } catch (err: any) {
    console.error("Failed to send email via Resend:", err);
    res.json({
      status: "simulated",
      message: `Email simulated due to crash: ${err.message}`
    });
  }
});

function getLocalRecommendationDomainAdvice(task: any, fallbackStep: string) {
  const text = `${task?.taskName || ''} ${task?.description || ''} ${task?.intent || ''} ${task?.category || ''}`.toLowerCase();

  if (/\b(assignment|homework|submission|submit|essay|worksheet|project)\b/.test(text)) {
    return {
      domain: "assignment",
      strategy: "Use a submission-first sprint: confirm what must be submitted, finish the minimum acceptable version, then polish only if time remains.",
      nextStep: "Open the assignment brief and submission page, then write down the exact file/link/question that must be completed first.",
      tips: [
        "Start with what makes the work submittable, not perfect.",
        "If time is tight, reserve the last few minutes only for review and upload.",
        "Keep the submission instructions visible while working."
      ]
    };
  }

  if (/\b(code|bug|debug|deploy|build|api|database|backend|frontend|error)\b/.test(text)) {
    return {
      domain: "coding",
      strategy: "Use a reproduce-first debugging loop: identify the failing behavior, inspect the exact error, make one small change, and verify it.",
      nextStep: "Open the failing screen/log/file and write the exact error or expected behavior in one sentence.",
      tips: [
        "Change one thing at a time.",
        "Run the smallest available check after each change.",
        "Compare what the code expects with what the data actually contains."
      ]
    };
  }

  if (/\b(report|presentation|slides|ppt|document|proposal)\b/.test(text)) {
    return {
      domain: "document",
      strategy: "Build the skeleton first: headings, required sections, rough bullets, then polish the weakest section.",
      nextStep: "Open the file and create headings for every required section before writing full paragraphs.",
      tips: [
        "A complete rough structure beats one polished incomplete section.",
        "Fill each heading with simple bullets first.",
        "Leave formatting/export/submission for the end."
      ]
    };
  }

  if (/\b(bill|payment|pay|fee|invoice|rent|emi|subscription)\b/.test(text)) {
    return {
      domain: "payment",
      strategy: "Use a verification-first payment flow: confirm amount, payee, and method before completing it.",
      nextStep: "Open the payment app or bill portal and verify the amount and payee.",
      tips: [
        "Save the confirmation immediately after payment.",
        "If payment fails, write the exact blocker: balance, OTP, login, or payee detail.",
        "Do not postpone after opening the portal unless a real blocker appears."
      ]
    };
  }

  if (/\b(call|meeting|interview|appointment|class|session)\b/.test(text)) {
    return {
      domain: "meeting",
      strategy: "Prepare the join/action material first so the meeting or call can happen without last-minute searching.",
      nextStep: "Open the meeting/call details and put the link, notes, or required document in front of you.",
      tips: [
        "Write the one outcome you need from the meeting.",
        "Prepare only the notes needed for the first five minutes.",
        "For interviews, write a 30-second self-introduction and one example story."
      ]
    };
  }

  if (/\b(water|medicine|medication|walk|exercise|workout|health)\b/.test(text)) {
    return {
      domain: "health",
      strategy: "Make this a direct physical action instead of a planning task.",
      nextStep: text.includes("water")
        ? "Drink one full glass of water now, then mark the task done."
        : "Stand up and complete the first physical action connected to this health task.",
      tips: [
        "Do the action before editing reminders.",
        "Keep the completion step simple: act, confirm, mark done.",
        "Use gentle reminders unless the task is medically important."
      ]
    };
  }

  return {
    domain: "general",
    strategy: `Turn "${task?.taskName || 'this task'}" into one small visible action, complete that first, then decide the next step.`,
    nextStep: fallbackStep,
    tips: [
      "Work for five minutes before changing the reminder plan.",
      "If you cannot start, write the exact blocker.",
      "Mark progress immediately after one visible action."
    ]
  };
}

// Deterministic Local Agent Decision Engine
export function runLocalAgentDecision(context: any) {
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
  const actionSteps =
    task.actionPlan?.length ? task.actionPlan :
    task.rescuePlan?.length ? task.rescuePlan :
    [];
  const completedMarkers = task.completedSteps || [];
  const isStepDone = (index: number) => completedMarkers[index] === true || completedMarkers.includes?.(index);
  const completedStepCount = actionSteps.filter((_: any, index: number) => isStepDone(index)).length;
  const remainingSteps = actionSteps.filter((_: any, index: number) => !isStepDone(index));
  const firstIncompleteStep = remainingSteps[0] || actionSteps[0] || `Open "${task.taskName || 'this task'}" and complete the smallest visible action.`;
  const domainAdvice = getLocalRecommendationDomainAdvice(task, firstIncompleteStep);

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
      action: "cancel",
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
      action: "keep",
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
      action: "keep",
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
      action: "reduce",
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
      action: "keep",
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
      action: "keep",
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
      action: "keep",
      reason: "No intervention required.",
      suggestedChanges: []
    };
    userFriendlyMessage = "Your reminder schedule is running. Let me know if you run into any friction!";
  }

  if (!isCompleted) {
    const isGenericAction =
      !recommendedAction ||
      /wait for schedule|stay focused|maintain progress|take one micro-step|simplify the task scope|review micro-steps/i.test(recommendedAction);
    const isGenericStep =
      !nextBestStep ||
      /review your current micro-steps|proceed with the next step|continue working|scribble a 5-minute draft|break down your next task/i.test(nextBestStep);

    if (isGenericAction) {
      recommendedAction = domainAdvice.strategy;
    }
    if (isGenericStep) {
      nextBestStep = domainAdvice.nextStep;
    }

    reasoning.push(`Task type detected locally: ${domainAdvice.domain}.`);
    const timeText = Number.isFinite(timeRemainingMinutes)
      ? `${timeRemainingMinutes} minutes remaining`
      : "unknown time remaining";
    const progressText = actionSteps.length > 0
      ? `Checklist progress is ${completedStepCount}/${actionSteps.length}. ${remainingSteps[0] ? `Next unfinished item: "${remainingSteps[0]}".` : "All checklist items appear complete."}`
      : "No checklist exists yet, so the recommendation creates a concrete first action from the task text.";
    const behaviorText = ignoredCount || snoozedCount || acknowledgedCount
      ? `Reminder behavior: ${ignoredCount} ignored, ${snoozedCount} snoozed, ${acknowledgedCount} acknowledged/completed.`
      : "No reminder response has happened yet, so changing the reminder plan is less useful than starting the task.";
    const tips = domainAdvice.tips.map((tip: string) => `- ${tip}`).join("\n");

    userFriendlyMessage = [
      "## Timeline Diagnosis",
      `I reviewed "${task.taskName || 'this task'}". You have ${timeText}. ${progressText} ${behaviorText}`,
      "## My Personal Recommendation",
      `I personally suggest this: ${recommendedAction}`,
      tips,
      "## Next 5 Minutes",
      `1. ${nextBestStep}\n2. Set a 5-minute timer and work only on that action.\n3. When the timer ends, mark one checklist step complete or write the exact blocker.`
    ].join("\n\n");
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
    autoApplied: false,
    userFriendlyMessage
  };
}

const DEFAULT_AGENT_RECOMMENDATION = {
  agentState: "unclear",
  confidence: 0.55,
  summary: "Task context was reviewed and a safe next action was prepared.",
  reasoning: ["Task details, reminder state, and timeline context were inspected."],
  recommendedAction: "Start with the smallest useful next step for this task.",
  nextBestStep: "Spend five minutes on the first concrete action you can complete now.",
  reminderPlanAdvice: {
    action: "keep",
    reason: "There is not enough evidence to safely change the reminder plan.",
    suggestedChanges: []
  },
  shouldEscalate: false,
  shouldCall: false,
  shouldEmail: false,
  shouldPause: false,
  userFriendlyMessage: "## Timeline Diagnosis\nI reviewed the task context and reminder history.\n\n## My Personal Recommendation\nI personally suggest starting with one small concrete action instead of changing the whole plan.\n\n## Next 5 Minutes\nOpen the task, complete the first visible step, and then update the checklist or blocker."
};

function getGeminiResponseText(response: any): string {
  const maybeText = response?.text;
  if (typeof maybeText === "function") {
    return String(maybeText.call(response) || "");
  }
  return String(maybeText || "");
}

function extractLooseJsonString(text: string, field: string): string {
  const needle = `"${field}"`;
  const fieldIndex = text.indexOf(needle);
  if (fieldIndex < 0) return "";
  const colonIndex = text.indexOf(":", fieldIndex + needle.length);
  if (colonIndex < 0) return "";
  const firstQuote = text.indexOf('"', colonIndex + 1);
  if (firstQuote < 0) return "";

  let result = "";
  let escaped = false;
  for (let i = firstQuote + 1; i < text.length; i++) {
    const char = text[i];
    if (escaped) {
      result += char === "n" ? "\n" : char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      return result.trim();
    }
    result += char;
  }
  return result.trim();
}

function extractLooseJsonNumber(text: string, field: string): number | null {
  const match = text.match(new RegExp(`"${field}"\\s*:\\s*(\\d+(?:\\.\\d+)?)`, "i"));
  return match ? Number(match[1]) : null;
}

function parseGeminiJsonText(text: string): any {
  const trimmed = String(text || "").trim();
  if (!trimmed) {
    throw new Error("Gemini returned an empty response.");
  }

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return { ...JSON.parse(withoutFence), __parseMode: "json" };
  } catch {
    const firstBrace = withoutFence.indexOf("{");
    const lastBrace = withoutFence.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return { ...JSON.parse(withoutFence.slice(firstBrace, lastBrace + 1)), __parseMode: "json_substring" };
      } catch {
        // Fall through and normalize the raw Gemini prose below.
      }
    }

    const prose = withoutFence
      .replace(/^json\s*/i, "")
      .replace(/```/g, "")
      .trim();
    if (prose.length < 20) {
      throw new Error("Gemini response was not valid JSON and did not contain enough text to normalize.");
    }

    const looksLikeBrokenJson =
      prose.startsWith("{") ||
      /"(agentState|summary|userFriendlyMessage|recommendedAction|nextBestStep)"\s*:/i.test(prose);
    if (looksLikeBrokenJson) {
      const recoveredSummary = extractLooseJsonString(prose, "summary");
      const recoveredAction = extractLooseJsonString(prose, "recommendedAction");
      const recoveredStep = extractLooseJsonString(prose, "nextBestStep");
      const recoveredMessage = extractLooseJsonString(prose, "userFriendlyMessage");
      const recoveredState = extractLooseJsonString(prose, "agentState") || "urgent";
      const recoveredConfidence = extractLooseJsonNumber(prose, "confidence") ?? 0.72;

      const safeSummary = recoveredSummary || "Gemini reviewed the task but returned malformed JSON, so the backend recovered a clean recommendation.";
      const safeAction = recoveredAction || "Focus on producing the smallest complete version of this task before the deadline.";
      const safeStep = recoveredStep || "Spend five minutes creating the first usable outline, draft, file, or checklist item.";
      const usefulMessage = recoveredMessage && !/"agentState"|"summary"|"userFriendlyMessage"|^\s*\{/i.test(recoveredMessage)
        ? recoveredMessage
        : [
            "## Timeline Diagnosis",
            safeSummary,
            "",
            "## My Personal Recommendation",
            `I personally suggest this: ${safeAction}`,
            "",
            "## Next 5 Minutes",
            `1. ${safeStep}`,
            "2. Create the simplest acceptable version first.",
            "3. Use any remaining time to improve, check, or submit it."
          ].join("\n");

      return {
        __parseMode: "malformed_json_recovered",
        agentState: recoveredState,
        confidence: recoveredConfidence,
        summary: safeSummary,
        reasoning: [
          "Gemini returned malformed JSON, but usable recommendation fields were recovered.",
          "Raw JSON was removed so the user sees a clean action plan."
        ],
        recommendedAction: safeAction,
        nextBestStep: safeStep,
        reminderPlanAdvice: {
          action: "keep",
          reason: "Gemini did not return a safely structured reminder-plan change.",
          suggestedChanges: []
        },
        shouldEscalate: false,
        shouldCall: false,
        shouldEmail: false,
        shouldPause: false,
        userFriendlyMessage: usefulMessage
      };
    }

    const firstMeaningfulLine = prose
      .split(/\n+/)
      .map(line => line.replace(/^#+\s*/, "").trim())
      .find(Boolean) || "Gemini generated a task-specific recommendation.";

    return {
      __parseMode: "gemini_text_normalized",
      agentState: "on_track",
      confidence: 0.7,
      summary: firstMeaningfulLine.slice(0, 220),
      reasoning: [
        "Gemini returned a prose/markdown response instead of strict JSON, so the backend normalized it.",
        "The recommendation still came from Gemini and was not replaced by local fallback."
      ],
      recommendedAction: "Follow the Gemini-generated coaching plan.",
      nextBestStep: "Start with the first concrete action Gemini suggested.",
      reminderPlanAdvice: {
        action: "keep",
        reason: "Gemini did not return a structured reminder-plan change.",
        suggestedChanges: []
      },
      shouldEscalate: false,
      shouldCall: false,
      shouldEmail: false,
      shouldPause: false,
      userFriendlyMessage: prose
    };
  }
}

function normalizeGeminiRecommendation(raw: any, fallback: any = DEFAULT_AGENT_RECOMMENDATION) {
  const source = raw && typeof raw === "object" && raw.recommendation ? raw.recommendation : raw;
  const allowedStates = ["not_enough_data", "on_track", "ignored", "snoozing", "stuck", "overloaded", "urgent", "completed", "missed", "unclear"];
  const allowedAdviceActions = ["keep", "reduce", "escalate", "pause", "cancel", "add"];
  const fallbackAdvice = fallback?.reminderPlanAdvice || DEFAULT_AGENT_RECOMMENDATION.reminderPlanAdvice;
  const rawAdvice = source?.reminderPlanAdvice || {};
  const reasoning = Array.isArray(source?.reasoning)
    ? source.reasoning
    : Array.isArray(source?.evidence)
      ? source.evidence
      : fallback.reasoning || DEFAULT_AGENT_RECOMMENDATION.reasoning;
  const confidence = Number(source?.confidence);

  return {
    agentState: allowedStates.includes(source?.agentState) ? source.agentState : (fallback.agentState || "unclear"),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : (fallback.confidence || 0.55),
    summary: source?.summary || fallback.summary || DEFAULT_AGENT_RECOMMENDATION.summary,
    reasoning,
    evidence: Array.isArray(source?.evidence) ? source.evidence : reasoning,
    recommendedAction: source?.recommendedAction || fallback.recommendedAction || DEFAULT_AGENT_RECOMMENDATION.recommendedAction,
    nextBestStep: source?.nextBestStep || fallback.nextBestStep || DEFAULT_AGENT_RECOMMENDATION.nextBestStep,
    reminderPlanAdvice: {
      action: allowedAdviceActions.includes(rawAdvice.action) ? rawAdvice.action : fallbackAdvice.action,
      reason: rawAdvice.reason || fallbackAdvice.reason || DEFAULT_AGENT_RECOMMENDATION.reminderPlanAdvice.reason,
      suggestedChanges: Array.isArray(rawAdvice.suggestedChanges)
        ? rawAdvice.suggestedChanges
        : (fallbackAdvice.suggestedChanges || [])
    },
    shouldEscalate: !!source?.shouldEscalate,
    shouldCall: !!source?.shouldCall,
    shouldEmail: !!source?.shouldEmail,
    shouldPause: !!source?.shouldPause,
    autoApplied: false,
    userFriendlyMessage: source?.userFriendlyMessage || fallback.userFriendlyMessage || DEFAULT_AGENT_RECOMMENDATION.userFriendlyMessage
  };
}

// 5. Agentic AI Recommendation Engine with local fallback
app.post("/api/agent-recommendation", async (req, res) => {
  const {
    taskId,
    userId,
    agentContext,
    task,
    reminderSchedule,
    reminderSummary,
    timelineEvents,
    userBehaviorSummary,
    timeRemainingMinutes
  } = req.body || {};
  const context = agentContext || {
    task,
    reminderSchedule,
    reminderSummary,
    timelineEvents,
    timeRemainingMinutes,
    ...(userBehaviorSummary || {})
  };

  if (!taskId || !userId || !context?.task) {
    res.status(400).json({
      success: false,
      source: "local_fallback",
      error: "Missing required parameters 'taskId', 'userId', and task context in request body.",
      debug: {
        usedGemini: false,
        endpointCalled: true,
        failureReason: "Missing required recommendation request fields.",
        taskId: taskId || null,
        generatedAt: new Date().toISOString()
      }
    });
    return;
  }

  const localDecision = runLocalAgentDecision(context);

  try {
    const timing = context.timing || {};
    const progress = context.progress || {};
    const reminderTimeline = Array.isArray(context.reminderTimeline) ? context.reminderTimeline : [];
    const timelineEvents = Array.isArray(context.timelineEvents) ? context.timelineEvents : [];
    const previousRecommendations = Array.isArray(context.previousRecommendations) ? context.previousRecommendations : [];
    const resolvedTimeRemainingMinutes = typeof context.timeRemainingMinutes === "number"
      ? context.timeRemainingMinutes
      : timing.timeRemainingMinutes;
    const elapsedMinutes = typeof timing.elapsedMinutes === "number" ? timing.elapsedMinutes : null;
    const timeRemainingText = timing.timeRemainingText || (typeof resolvedTimeRemainingMinutes === "number" ? `${resolvedTimeRemainingMinutes} minutes` : "unknown");
    const completedStepCount = typeof progress.completedStepCount === "number" ? progress.completedStepCount : 0;
    const totalStepCount = typeof progress.totalStepCount === "number" ? progress.totalStepCount : (context.task?.actionPlan || []).length;
    const compactAgentContext = {
      task: context.task,
      timing,
      progress,
      counts: {
        pendingCount: context.pendingCount || 0,
        ignoredCount: context.ignoredCount || 0,
        snoozedCount: context.snoozedCount || 0,
        acknowledgedCount: context.acknowledgedCount || 0
      },
      reminderTimeline: reminderTimeline.slice(-14),
      timelineEvents: timelineEvents.slice(0, 12),
      previousRecommendations: previousRecommendations.slice(0, 3),
      localBaseline: localDecision
    };

    const systemPrompt = `
You are Gemini acting as Remindly's agentic productivity analyst.

Read the task record, timeline history, reminder behavior, elapsed time, remaining time, checklist progress, blockers, and prior recommendations. Produce one specific next plan that fits what the user has actually done so far.

Important context:
- Task name: "${context.task?.taskName || ''}"
- Description: "${context.task?.description || ''}"
- Category: "${context.task?.category || ''}"
- Intent: "${context.task?.intent || ''}"
- Completed checklist steps: ${completedStepCount}/${totalStepCount}
- Elapsed minutes since creation: ${elapsedMinutes === null ? "unknown" : elapsedMinutes}
- Remaining time: ${timeRemainingText}
- Elapsed percent: ${timing.elapsedPercent ?? "unknown"}%
- Ignored reminders: ${context.ignoredCount || 0}
- Snoozed reminders: ${context.snoozedCount || 0}
- Acknowledged reminders: ${context.acknowledgedCount || 0}
- Blockers: ${(context.task?.blockers || []).join(', ') || 'None'}

Rules:
1. Do not give generic motivation. Give task-specific, subject-matter advice.
2. Mention time remaining, checklist progress, and ignored/snoozed/acknowledged reminders when they matter.
3. Do not invent work, blockers, tools, or events that are not in the context.
4. If previous recommendations are similar, give a sharper next step.
5. The recommendation must explain HOW to do the task, not only describe progress. For example, if the task is an essay, give a mini outline, thesis direction, paragraph plan, and first sentence/action. If it is coding, give exact debugging steps. If it is a payment/admin task, give the exact sequence to finish.
6. recommendedAction must be a practical method. nextBestStep must be one action the user can do in under 5 minutes.
7. userFriendlyMessage must never contain raw JSON. It must be normal readable coaching with headers and numbered/bulleted steps.
8. Return JSON only.

Compact Input Context:
${JSON.stringify(compactAgentContext, null, 2)}

Return this JSON shape:
{
  "agentState": "not_enough_data" | "on_track" | "ignored" | "snoozing" | "stuck" | "overloaded" | "urgent" | "completed" | "missed" | "unclear",
  "confidence": 0.75,
  "summary": "one sentence task-specific overview",
  "reasoning": ["evidence item 1", "evidence item 2"],
  "recommendedAction": "main strategic action",
  "nextBestStep": "one tiny physical next step",
  "reminderPlanAdvice": {
    "action": "keep" | "reduce" | "escalate" | "pause" | "cancel" | "add",
    "reason": "why this reminder advice fits",
    "suggestedChanges": ["specific change"]
  },
  "shouldEscalate": false,
  "shouldCall": false,
  "shouldEmail": false,
  "shouldPause": false,
  "userFriendlyMessage": "## Timeline Diagnosis\\n...\\n\\n## My Personal Recommendation\\n...\\n\\n## Next 5 Minutes\\n..."
}
`;

    const { response, modelUsed } = await callGeminiWithModelFallback({
      preferredModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      contents: systemPrompt,
      config: {
        temperature: 0.55,
        maxOutputTokens: 2600,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            agentState: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            reasoning: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            recommendedAction: { type: Type.STRING },
            nextBestStep: { type: Type.STRING },
            reminderPlanAdvice: {
              type: Type.OBJECT,
              properties: {
                action: { type: Type.STRING },
                reason: { type: Type.STRING },
                suggestedChanges: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING }
                }
              }
            },
            shouldEscalate: { type: Type.BOOLEAN },
            shouldCall: { type: Type.BOOLEAN },
            shouldEmail: { type: Type.BOOLEAN },
            shouldPause: { type: Type.BOOLEAN },
            userFriendlyMessage: { type: Type.STRING }
          }
        }
      }
    });

    const text = getGeminiResponseText(response);
    const parsedResponse = parseGeminiJsonText(text);
    const refinedResult = normalizeGeminiRecommendation(parsedResponse, localDecision);

    res.json({
      success: true,
      taskId,
      source: "gemini",
      recommendation: refinedResult,
      debug: {
        model: modelUsed,
        usedGemini: true,
        endpointCalled: true,
        parseMode: parsedResponse.__parseMode || "unknown",
        generatedAt: new Date().toISOString(),
        taskId
      }
    });
  } catch (err: any) {
    const failureReason = err?.message || "Unknown Gemini recommendation failure.";
    console.warn("Gemini recommendation failed. Returning explicit fallback status:", failureReason);
    res.json({
      success: false,
      taskId,
      source: "local_fallback",
      error: failureReason,
      recommendation: localDecision,
      debug: {
        usedGemini: false,
        endpointCalled: true,
        failureReason,
        generatedAt: new Date().toISOString(),
        taskId
      }
    });
  }
});

app.post("/api/polish-insights", async (req, res) => {
  try {
    const { localInsights } = req.body;
    if (!localInsights) {
      return res.status(400).json({ error: "Missing localInsights in request body" });
    }

    const hasGeminiKey = !!(process.env.GEMINI_API_KEY || process.env.API_KEY);
    if (!hasGeminiKey) {
      return res.status(503).json({ error: "Gemini API key is missing. Showing local fallback." });
    }

    const systemPrompt = `
You are Remindly's friendly and professional productivity analyst. Your job is to draft a clean, highly polished behavioral executive summary based ONLY on the already calculated local productivity metrics provided.

Strict Rules:
1. Write EXACTLY 2 to 4 sentences in total. The text must be a single cohesive paragraph. No bullet points.
2. The final output must end with a complete sentence (ending with a period). Do not truncate the text. No emoji. No exclamation marks.
3. DO NOT invent, estimate, round, or calculate any number yourself. Use only the exact values provided in the input. Reference at least two concrete numbers from the input.
4. Avoid any vague filler words like "stay focused" or "keep up the momentum".
5. Write like a sharp, friendly analyst. Do NOT write like a military briefing.
6. Absolutely DO NOT use any of these forbidden words: tactical, directive, deterministic, agentic, protocol, mission, pilot.
7. If a stat has low confidence or small sample size (e.g. fewer than 5 tasks or low confidence mentioned in the input), state it plainly in your analysis (e.g. "based on only a few tasks so far").
8. End with EXACTLY one specific, actionable suggestion grounded in the provided recommendation or data.
9. Return raw plain text only. Do not wrap in JSON, markdown, asterisks, or bold formatting. No greetings or introductory filler.

Calculated Local Insights:
- Total tasks analyzed: ${localInsights.totalTasks}
- Completed: ${localInsights.completedCount}
- Missed: ${localInsights.missedCount}
- Ignored reminders: ${localInsights.ignoredRemindersCount}
- This week completion rate: ${Math.round((localInsights.completionRateThisWeek || 0) * 100)}%
- Last week completion rate: ${Math.round((localInsights.completionRateLastWeek || 0) * 100)}%
- Active high-risk tasks: ${localInsights.activeRiskCount}
- Danger zone: ${localInsights.dangerZone ? `${localInsights.dangerZone.category} tasks in the ${localInsights.dangerZone.timeBucket} (smoothed rate: ${Math.round((localInsights.dangerZone.smoothedCompletionRate || 0) * 100)}%)` : 'None detected'}
- Strength pattern: ${localInsights.strengthPattern ? `${localInsights.strengthPattern.category} tasks in the ${localInsights.strengthPattern.timeBucket} (smoothed rate: ${Math.round((localInsights.strengthPattern.smoothedCompletionRate || 0) * 100)}%)` : 'None detected'}
- Escalation effectiveness: Calls completed ${localInsights.escalationEffectiveness?.callVsPopupMultiplier ? `${localInsights.escalationEffectiveness.callVsPopupMultiplier.toFixed(1)}x` : '0x'} more often than popups
- Decisive recommendation: ${localInsights.recommendation?.action} (addressing "${localInsights.recommendation?.problem}")

Draft the friendly 2-4 sentence executive summary now:
`;

    const { response } = await callGeminiWithModelFallback({
      preferredModel: process.env.GEMINI_MODEL || "gemini-3.5-flash",
      contents: systemPrompt,
      config: {
        temperature: 0.35,
        maxOutputTokens: 500,
      }
    });

    let polishedSummary = getGeminiResponseText(response).trim();
    
    // Validate sentence completion and fix if possible or fallback
    const isValid = polishedSummary && /[.?!]$/.test(polishedSummary);
    if (!isValid && polishedSummary) {
      const lastTerminator = Math.max(polishedSummary.lastIndexOf('.'), polishedSummary.lastIndexOf('?'), polishedSummary.lastIndexOf('!'));
      if (lastTerminator !== -1) {
        polishedSummary = polishedSummary.substring(0, lastTerminator + 1).trim();
      } else {
        polishedSummary = ""; // invalid
      }
    }

    if (!polishedSummary || polishedSummary.length < 20) {
      throw new Error("Generated narrative was incomplete or malformed.");
    }

    res.json({ success: true, polishedSummary });
  } catch (err: any) {
    console.warn("Polish insights Gemini call failed:", err?.message);
    res.status(500).json({ error: err?.message || "Internal server error" });
  }
});

// Serve frontend assets
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite development middleware integrated.");
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    console.log("Serving static production files from dist/.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Task & Deadline Assistant server running on http://localhost:${PORT}`);
  });
}

setupVite();
