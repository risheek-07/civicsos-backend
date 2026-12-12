// ========================================
// CIVICSOS - REPORT MODEL
// ========================================

const mongoose = require("mongoose");

const CATEGORIES = [
    "fire",
    "accident",
    "electrical",
    "pothole",
    "garbage",
    "water_logging",
    "other"
];

const SEVERITIES = ["Low", "Medium", "High", "Critical"];

const STATUSES = [
    "Received",
    "Acknowledged",
    "Assigned",
    "In Progress",
    "Resolved",
    "Rejected"
];

const ReportSchema = new mongoose.Schema(
    {
        trackingCode: {
            type: String,
            unique: true,
            index: true
        },
        category: {
            type: String,
            enum: CATEGORIES,
            default: "other",
            index: true
        },
        categorySource: {
            type: String,
            enum: ["ai", "authority", "none"],
            default: "ai"
        },
        severity: {
            type: String,
            enum: SEVERITIES,
            default: "High",
            index: true
        },
        status: {
            type: String,
            enum: STATUSES,
            default: "Received",
            index: true
        },
        departments: {
            type: [String],
            default: ["BBMP"],
            index: true
        },
        description: {
            type: String,
            default: ""
        },
        imageUrls: {
            type: [String],
            default: []
        },
        imageUrl: {
            type: String,
            default: ""
        },
        locationMode: {
            type: String,
            enum: ["gps", "manual"],
            default: "manual"
        },
        latitude: {
            type: Number,
            default: null
        },
        longitude: {
            type: Number,
            default: null
        },
        area: {
            type: String,
            default: ""
        },
        street: {
            type: String,
            default: ""
        },
        location: {
            type: String,
            default: ""
        },
        pincode: {
            type: String,
            default: ""
        },
        landmark: {
            type: String,
            default: ""
        },
        userReported: {
            injuries: {
                type: String,
                enum: ["yes", "no", "unsure"],
                default: "unsure"
            },
            roadBlocked: {
                type: Boolean,
                default: false
            }
        },
        reporter: {
            userId: { type: String, default: "" },
            name: { type: String, default: "Citizen" },
            phone: { type: String, default: "" },
            email: { type: String, default: "" }
        },
        ai: {
            used: { type: Boolean, default: false },
            category: { type: String, default: "other" },
            confidence: { type: Number, default: null },
            severity: { type: String, default: null },
            departments: { type: [String], default: [] },
            summary: { type: String, default: "" },
            needsVerification: { type: Boolean, default: false },
            rejected: { type: Boolean, default: false },
            analysedAt: { type: Date, default: null },
            error: { type: String, default: "" }
        },
        reportCount: {
            type: Number,
            default: 1
        },
        isDelayed: {
            type: Boolean,
            default: false
        },
        acknowledgedAt: {
            type: Date,
            default: null
        },
        priorityScore: {
            type: Number,
            default: 50
        }
    },
    {
        timestamps: true
    }
);

const Report = mongoose.models.Report || mongoose.model("Report", ReportSchema);

module.exports = Report;
module.exports.CATEGORIES = CATEGORIES;
module.exports.SEVERITIES = SEVERITIES;
module.exports.STATUSES = STATUSES;
