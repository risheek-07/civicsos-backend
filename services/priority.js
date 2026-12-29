// ========================================
// CIVICSOS - PRIORITY ENGINE (transparent, rule-based)
// ========================================

const CATEGORY_POINTS = {
    fire: 40,
    medical: 40,
    accident: 35,
    electrical: 40,
    water: 25,
    pothole: 25,
    fallen_tree: 20,
    sanitation: 15,
    other: 15
};

const INJURY_POINTS = { yes: 25, unsure: 10, no: 0 };
const ROAD_BLOCKED_POINTS = 10;

const POINTS_PER_EXTRA_REPORT = 5;
const MAX_EXTRA_REPORT_POINTS = 15;

const POINTS_PER_10_MIN_WAITING = 5;
const MAX_WAITING_POINTS = 20;
const DELAYED_FLAG_POINTS = 10;

const MIN_AI_CONFIDENCE = 0.6;

const ACK_LIMIT_MINUTES = {
    Critical: 5,
    High: 15,
    Medium: 30,
    Low: 60
};

// Exact enum values allowed by models/Report.js
const VALID_CATEGORIES = new Set([
    "accident",
    "fire",
    "medical",
    "electrical",
    "pothole",
    "fallen_tree",
    "water",
    "sanitation",
    "other"
]);

// Maps directly to the 4 separate Authority Dashboards in the frontend:
// BBMP, BESCOM, BWSSB, Fire Department
const DEPARTMENTS = {
    accident: ["Fire Department"],
    fire: ["Fire Department", "BESCOM"],
    medical: ["Fire Department"],
    electrical: ["BESCOM", "Fire Department"],
    pothole: ["BBMP"],
    fallen_tree: ["BBMP"],
    sanitation: ["BBMP"],
    water: ["BWSSB"],
    other: ["BBMP"]
};

// Normalizes any AI category/synonym to a valid models/Report.js enum value
function normalizeCategory(raw, summaryText = "") {
    const val = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const combined = `${val} ${String(summaryText || "").toLowerCase()}`;

    if (VALID_CATEGORIES.has(val) && val !== "other") return val;

    if (/transformer|electric|spark|live.?wire|power.?line|short.?circuit|pole/.test(combined)) return "electrical";
    if (/fire|flame|smoke|blast|burn|gas.?leak/.test(combined)) return "fire";
    if (/sewage|sewer|drain|manhole|water|flood|waterlog|pipe.?burst|leak/.test(combined)) return "water";
    if (/tree|branch|fallen.?tree|log|uproot/.test(combined)) return "fallen_tree";
    if (/pothole|broken.?road|asphalt|crater|road.?damage/.test(combined)) return "pothole";
    if (/garbage|trash|waste|sanitation|dump/.test(combined)) return "sanitation";
    if (/accident|crash|collision/.test(combined)) return "accident";
    if (/medical|injur|ambulance|unconscious/.test(combined)) return "medical";

    return "other";
}

function severityFromScore(score) {
    if (score >= 70) return "Critical";
    if (score >= 45) return "High";
    if (score >= 25) return "Medium";
    return "Low";
}

function minutesWaiting(report, now = new Date()) {
    const start = new Date(report.createdAt || now);
    const end = report.acknowledgedAt ? new Date(report.acknowledgedAt) : now;
    return Math.max(0, Math.floor((end - start) / 60000));
}

// 1. Decide final category (AI-driven since citizens no longer pick emergency type manually)
function decideCategory(report) {
    const reasons = [];
    const ai = report.ai || {};

    if (report.categorySource === "authority") {
        return { category: report.category, source: "authority", needsVerification: false, reasons };
    }

    const normalized = normalizeCategory(ai.category, ai.summary);
    if (normalized !== "other") {
        const lowConf = ai.confidence !== null && ai.confidence !== undefined && ai.confidence < MIN_AI_CONFIDENCE;
        if (lowConf) reasons.push(`Low AI confidence (${Math.round(ai.confidence * 100)}%)`);
        return {
            category: normalized,
            source: "ai",
            needsVerification: lowConf,
            reasons
        };
    }

    reasons.push("AI analysis pending verification");
    return { category: "other", source: "none", needsVerification: true, reasons };
}

// 2. Calculate priority score
function calculatePriority(report, now = new Date()) {
    const breakdown = [];
    const add = (factor, points) => {
        if (points > 0) breakdown.push({ factor, points });
    };

    const category = report.category || "other";
    const user = report.userReported || {};

    add(`Category: ${category}`, CATEGORY_POINTS[category] ?? CATEGORY_POINTS.other);

    const injuries = user.injuries || "unsure";
    add(`Injuries reported: ${injuries}`, INJURY_POINTS[injuries] ?? 0);

    if (user.roadBlocked) add("Road blocked", ROAD_BLOCKED_POINTS);

    const extraReports = Math.max(0, (report.reportCount || 1) - 1);
    add(`${extraReports} other citizen(s) reported this`,
        Math.min(extraReports * POINTS_PER_EXTRA_REPORT, MAX_EXTRA_REPORT_POINTS));

    const waited = minutesWaiting(report, now);
    add(`Waited ${waited} min for acknowledgement`,
        Math.min(Math.floor(waited / 10) * POINTS_PER_10_MIN_WAITING, MAX_WAITING_POINTS));

    if (report.isDelayed) add("Delayed response flag", DELAYED_FLAG_POINTS);

    const total = breakdown.reduce((sum, item) => sum + item.points, 0);
    const score = Math.min(100, total);

    return { score, severity: severityFromScore(score), breakdown };
}

// 3. Pick target department among the 4 authority dashboards
function selectDepartments(report) {
    return [...(DEPARTMENTS[report.category] || ["BBMP"])];
}

// 4. Overdue check
function isOverdue(report, now = new Date()) {
    if (report.acknowledgedAt) return false;
    const limit = ACK_LIMIT_MINUTES[report.severity] ?? ACK_LIMIT_MINUTES.Low;
    return minutesWaiting(report, now) >= limit;
}

module.exports = {
    decideCategory,
    calculatePriority,
    selectDepartments,
    isOverdue,
    minutesWaiting,
    severityFromScore,
    ACK_LIMIT_MINUTES
};