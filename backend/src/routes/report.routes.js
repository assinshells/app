import { Router } from "express";
import { authGuard } from "../guards/auth.guard.js";
import { ReportService } from "../services/report.service.js";

const router = Router();

router.post("/", authGuard, async (req, res, next) => {
  try {
    const { type, id, login, reason, comment } = req.body ?? {};
    const result = await ReportService.create({ userId: req.userId, type, id, login, reason, comment });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

export default router;
