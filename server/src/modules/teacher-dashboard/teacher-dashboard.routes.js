const express = require("express");
const { authorize } = require("../../shared/middleware/auth.middleware");
const asyncHandler = require("express-async-handler");
const TeacherDashboardService = require("./teacher-dashboard.service");

// The educator dashboard's summary (3 Dec 2026), mounted at /api/teacher-portal/dashboard with
// protect + attachOwnRecords (app.js): an educator's own session only (req.ownTeacher).
const router = express.Router();

router.get("/", authorize("teacher"), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await TeacherDashboardService.build(req) });
}));

module.exports = router;
