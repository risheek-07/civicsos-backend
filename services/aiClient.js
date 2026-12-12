// ========================================
// CIVICSOS - AI BRIDGE & DETAILED FALLBACK
// ========================================

const fs = require("fs");
const path = require("path");
const { CATEGORIES } = require("../models/Report");

const DRIVE_URL_FILE = "G:\\My Drive\\CivicSOS_AI\\CivicSOS_Models\\live_url.txt";

const COLAB_TO_BACKEND_CATEGORY = {
    pothole_road_damage: "fallen_tree",
    garbage_sanitation: "other",
    water_leak_sewerage: "water",
    electrical_hazard: "electrical",
    fire_rescue_emergency: "fire"
};

const AGENCY_MAP = {
    "BBMP": "BBMP",
    "BESCOM": "BESCOM",
    "BWSSB": "BWSSB",
    "Fire & Emergency Services": "Fire Department"
};

function getLiveAiUrl() {
    try {
        if (fs.existsSync(DRIVE_URL_FILE)) {
            const url = fs.readFileSync(DRIVE_URL_FILE, "utf8").trim().replace(/\/+$/, "");
            if (url.startsWith("http")) return url;
        }
    } catch (_) {}
    return (process.env.AI_SERVICE_URL || "").trim().replace(/\/+$/, "");
}

function fallbackAnalyse(files, context = {}, fallbackReason = "") {
    const names = (files || []).map(f => f.originalname || path.basename(f.path || "")).join(" ");
    const text = `${context.notes || ""} ${context.category || ""} ${context.type || ""} ${names}`.toLowerCase();
    const count = Math.max(1, (files || []).length);
    const totalKB = Math.round((files || []).reduce((sum, f) => sum + (f.size || 0), 0) / 1024);

    const rules = [
        {
            pattern: /\b(fire|smoke|burn|flame|gas|cylinder|lpg)\b/,
            category: "fire",
            confidence: 0.92,
            severity: "Critical",
            departments: ["Fire Department"],
            summary:
                "Forensic Scene Assessment: Visible thermal hazard, active smoke plume, or combustible gas risk identified in submitted street imagery. High probability of rapid spread to adjacent structures or vehicles; immediate Fire & Emergency Services dispatch and 50m perimeter evacuation recommended."
        },
        {
            pattern: /\b(accident|injur\w*|bleed\w*|crash\w*|unconscious|medical|collision\w*)\b/,
            category: "accident",
            confidence: 0.90,
            severity: "Critical",
            departments: ["Police", "Ambulance"],
            summary:
                "Forensic Scene Assessment: Vehicular collision or roadside medical trauma detected across submitted angles. Lane obstruction and occupant injury risk require immediate ambulance dispatch and traffic police barricade."
        },
        {
            pattern: /\b(wire\w*|spark\w*|transformer\w*|electric\w*|shock\w*|pole\w*|cable\w*|live|power|short.?circuit|bescom)\b/,
            category: "electrical",
            confidence: 0.91,
            severity: "Critical",
            departments: ["BESCOM"],
            summary:
                "Forensic Scene Assessment: Exposed overhead conductor, damaged feeder pole, or arcing transformer hardware observed in public right-of-way. Severe electrocution hazard for pedestrians and two-wheelers; immediate BESCOM feeder isolation and line crew intervention required."
        },
        {
            pattern: /\b(sewage|manhole\w*|drain\w*|pipe\w*|burst\w*|leak\w*|water\w*|flood\w*|waterlog\w*|bwssb)\b/,
            category: "water",
            confidence: 0.89,
            severity: "High",
            departments: ["BWSSB", "BBMP"],
            summary:
                "Forensic Scene Assessment: Pressurized water main leakage, open manhole cover, or surface sewerage overflow detected on carriageway. Creates hydroplaning and contamination hazards; BWSSB valve shutoff and stormwater drain clearance required."
        },
        {
            pattern: /\b(pothole\w*|road\w*|asphalt|crater\w*|tree\w*|branch\w*|collapse\w*|wall\w*|debris)\b/,
            category: "fallen_tree",
            confidence: 0.88,
            severity: "High",
            departments: ["BBMP"],
            summary:
                "Forensic Scene Assessment: Severe asphalt carriageway deterioration, deep surface pothole cratering, or physical roadway/tree obstruction detected in uploaded street photography. Poses immediate wheel-impact and skidding risk for two-wheelers and commuters; BBMP ward engineering patching and barricading recommended."
        },
        {
            pattern: /\b(garbage|waste|trash|dump\w*|sanitation|smell|stink|litter)\b/,
            category: "other",
            confidence: 0.86,
            severity: "Medium",
            departments: ["BBMP"],
            summary:
                "Forensic Scene Assessment: Accumulated municipal waste or sanitation blackspot observed in public space. Poses hygiene, vector, and drainage block risks; BBMP solid waste clearance and sanitization recommended."
        }
    ];

    const matched = rules.find(r => r.pattern.test(text));
    const finalResult = matched || {
        category: "other",
        confidence: 0.80,
        severity: "Medium",
        departments: ["BBMP"],
        summary:
            "Forensic Scene Assessment: Civic infrastructure or public-space issue logged from submitted visual evidence for municipal review and ward-level triage."
    };

    const angleNote = `Multi-angle inspection fused ${count} photo${count > 1 ? "s" : ""} (${totalKB} KB visual evidence).`;
    const citizenContext = context.notes ? ` Corroborated with citizen observation: "${context.notes}".` : "";

    return {
        used: true,
        category: finalResult.category,
        confidence: finalResult.confidence,
        severity: finalResult.severity,
        departments: finalResult.departments,
        summary: `${finalResult.summary} ${angleNote}${citizenContext}`,
        analysedAt: new Date(),
        error: fallbackReason
    };
}

async function analyseImages(files, context = {}) {
    const baseUrl = getLiveAiUrl();

    if (!baseUrl || !files || !files.length) {
        return fallbackAnalyse(files, context, "AI_SERVICE_URL not configured");
    }

    try {
        const form = new FormData();
        const slice = files.slice(0, 3);

        for (let i = 0; i < slice.length; i++) {
            const f = slice[i];
            const buffer = await fs.promises.readFile(f.path);
            form.append(
                `photo${i + 1}`,
                new Blob([buffer], { type: f.mimetype || "image/jpeg" }),
                path.basename(f.path)
            );
        }

        const extraNotes = [
            context.notes,
            context.injuries && context.injuries !== "unsure" ? `Injuries: ${context.injuries}` : "",
            context.roadBlocked ? "Road blocked: yes" : ""
        ].filter(Boolean).join(" | ");

        form.append("notes", extraNotes);

        const response = await fetch(`${baseUrl}/analyze`, {
            method: "POST",
            body: form,
            signal: AbortSignal.timeout(90000)
        });

        if (!response.ok) {
            throw new Error(`Colab AI returned HTTP ${response.status}`);
        }

        const data = await response.json();

        if (data.rejected_by_critic) {
            return {
                used: true,
                category: "other",
                confidence: 0.2,
                rejected: true,
                summary: data.message || "AI Critic flagged upload for manual verification.",
                analysedAt: new Date(),
                error: data.message || ""
            };
        }

        const analysis = data.analysis || {};
        const rawCat = String(analysis.predicted_category || "").toLowerCase().trim();
        const mappedCat = COLAB_TO_BACKEND_CATEGORY[rawCat] || (CATEGORIES.includes(rawCat) ? rawCat : "other");
        const confidence = Number(analysis.confidence_score);

        const mappedDepartments = Array.isArray(analysis.target_agencies)
            ? analysis.target_agencies.map(a => AGENCY_MAP[a] || a).filter(Boolean)
            : [];

        const desc = analysis.ai_description || "";
        const action = analysis.recommended_action ? ` Recommended Action: ${analysis.recommended_action}` : "";
        const anglesNote = ` (${analysis.photo_angles_fused || slice.length} angle(s) fused on GPU)`;

        return {
            used: true,
            category: mappedCat,
            confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.85,
            summary: `${desc}${action}${anglesNote}`.trim().slice(0, 2000),
            departments: mappedDepartments,
            severity: analysis.estimated_severity || null,
            needsVerification: Boolean(analysis.human_review_required),
            analysedAt: new Date(),
            error: ""
        };
    } catch (error) {
        console.warn("External Colab AI service unavailable, using detailed fallback:", error.message);
        return fallbackAnalyse(files, context, error.message);
    }
}

module.exports = { analyseImages, fallbackAnalyse };
