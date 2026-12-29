// CIVICSOS - AI VISION CLIENT (Gemini Vision)
const fs = require("fs");
const path = require("path");

const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const CATEGORY_TO_DEPARTMENTS = {
    electrical: ["BESCOM", "Fire Department"],
    fire: ["Fire Department", "BESCOM"],
    water: ["BWSSB"],
    sewage: ["BWSSB", "BBMP"],
    road: ["BBMP"],
    pothole: ["BBMP"],
    garbage: ["BBMP"],
    tree: ["BBMP"],
    other: ["BBMP"],
};

function getMimeType(filePath) {
    const ext = path.extname(filePath || "").toLowerCase();
    if (ext === ".png") return "image/png";
    if (ext === ".webp") return "image/webp";
    if (ext === ".gif") return "image/gif";
    return "image/jpeg";
}

function fileToInlinePart(file) {
    const filePath = file.path || file;
    const buffer = fs.readFileSync(filePath);
    return {
        inlineData: {
            mimeType: file.mimetype || getMimeType(filePath),
            data: buffer.toString("base64"),
        },
    };
}

function safeParseJson(text) {
    if (!text) return null;
    const cleaned = text.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
    try {
        return JSON.parse(cleaned);
    } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (!match) return null;
        try {
            return JSON.parse(match[0]);
        } catch {
            return null;
        }
    }
}

function normalizeResult(raw) {
    const category = String(raw.category || "other").toLowerCase().trim();
    const severityRaw = String(raw.severity || "Medium").trim();
    const allowedSeverities = ["Critical", "High", "Medium", "Low"];
    const severity =
        allowedSeverities.find((s) => s.toLowerCase() === severityRaw.toLowerCase()) ||
        "Medium";

    let departments = Array.isArray(raw.departments)
        ? raw.departments.map((d) => String(d).trim()).filter(Boolean)
        : [];

    if (!departments.length) {
        departments = CATEGORY_TO_DEPARTMENTS[category] || ["BBMP"];
    }

    return {
        category,
        severity,
        departments,
        assignedAuthority: departments.join(", "),
        summary: raw.summary || `Detected ${category} issue (${severity} priority).`,
        confidence: typeof raw.confidence === "number" ? raw.confidence : 0.9,
        source: "gemini-vision",
    };
}

async function analyseWithGemini(files, context = {}) {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || apiKey === "your_real_key_from_aistudio") {
        throw new Error("GEMINI_API_KEY is missing or still a placeholder in .env");
    }

    const model = (process.env.GEMINI_VISION_MODEL || DEFAULT_MODEL).trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const prompt = [
        "You are CivicSOS, an emergency civic-issue image classifier for Bengaluru, India.",
        "Inspect the attached image(s) directly from the pixels—do NOT guess from filenames.",
        "Classify the primary hazard into one category: electrical, fire, water, sewage, road, pothole, garbage, tree, or other.",
        "Routing rules:",
        "- Electrical transformer blast, sparking pole, live wire, burning transformer -> category: 'electrical', severity: 'Critical', departments: ['BESCOM', 'Fire Department'].",
        "- Building/vehicle/general fire or heavy smoke -> category: 'fire', severity: 'Critical', departments: ['Fire Department', 'BESCOM'].",
        "- Water pipe burst, leakage, flooding -> category: 'water', departments: ['BWSSB'].",
        "- Sewage overflow, manhole, drain blockage -> category: 'sewage', departments: ['BWSSB', 'BBMP'].",
        "- Pothole, broken road, fallen tree, overflowing garbage -> category: 'road'/'pothole'/'tree'/'garbage', departments: ['BBMP'].",
        context.description ? `Reporter note: ${context.description}` : "",
        'Respond ONLY with valid JSON: {"category":"...","severity":"Critical|High|Medium|Low","departments":["..."],"summary":"short 1-sentence description","confidence":0.0}',
    ]
        .filter(Boolean)
        .join("\n");

    const parts = [{ text: prompt }];
    for (const file of files || []) {
        parts.push(fileToInlinePart(file));
    }

    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json",
            },
        }),
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Gemini HTTP ${response.status}: ${errText.slice(0, 300)}`);
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = safeParseJson(text);
    if (!parsed) {
        throw new Error(`Could not parse Gemini JSON response: ${text.slice(0, 200)}`);
    }

    const result = normalizeResult(parsed);
    console.log(
        `✅ Gemini Vision (${model}) classified as: ${result.category} | ${result.assignedAuthority} | ${result.severity}`
    );
    return result;
}

function fallbackAnalyse(files, context = {}, reason = "vision API unavailable") {
    const text = `${context.description || ""} ${(files || [])
        .map((f) => f.originalname || f.filename || "")
        .join(" ")}`.toLowerCase();

    if (/transformer|spark|electric|wire|pole|bescom|shock|short.?circuit/.test(text)) {
        return {
            category: "electrical",
            severity: "Critical",
            departments: ["BESCOM", "Fire Department"],
            assignedAuthority: "BESCOM, Fire Department",
            summary: `Electrical hazard detected (${reason}). Routed to BESCOM and Fire Department.`,
            confidence: 0.6,
            source: "fallback",
        };
    }

    if (/fire|flame|smoke|burn|blast/.test(text)) {
        return {
            category: "fire",
            severity: "Critical",
            departments: ["Fire Department", "BESCOM"],
            assignedAuthority: "Fire Department, BESCOM",
            summary: `Fire hazard detected (${reason}). Routed to Fire Department and BESCOM.`,
            confidence: 0.6,
            source: "fallback",
        };
    }

    if (/sewage|drain|gutter|manhole|bwssb|water|pipe|leak/.test(text)) {
        return {
            category: "sewage",
            severity: "High",
            departments: ["BWSSB"],
            assignedAuthority: "BWSSB",
            summary: `Water/sewage issue detected (${reason}). Routed to BWSSB.`,
            confidence: 0.6,
            source: "fallback",
        };
    }

    return {
        category: "other",
        severity: "Medium",
        departments: ["BBMP"],
        assignedAuthority: "BBMP",
        summary: `Could not auto-classify this photo automatically (${reason}). Please verify department manually.`,
        confidence: 0.2,
        source: "fallback",
    };
}

async function analyseImages(files, context = {}) {
    if (!files || !files.length) {
        return fallbackAnalyse(files, context, "no image uploaded");
    }

    try {
        const vision = await analyseWithGemini(files, context);
        if (vision) return vision;
    } catch (err) {
        console.warn("⚠️ Gemini Vision failed:", err.message);
    }

    return fallbackAnalyse(files, context, "vision API unavailable");
}

function getGeminiKey() {
    const key = (process.env.GEMINI_API_KEY || "").trim();
    return key && key !== "your_real_key_from_aistudio" ? key : "";
}

function getModel() {
    return (process.env.GEMINI_VISION_MODEL || DEFAULT_MODEL).trim();
}

module.exports = { analyseImages, fallbackAnalyse, getGeminiKey, getModel };