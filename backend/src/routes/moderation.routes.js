import { Router } from "express";
import { authGuard } from "../guards/auth.guard.js";
import { UserRepository } from "../repositories/user.repository.js";
import { ReportRepository } from "../repositories/report.repository.js";
import { ModActionRepository } from "../repositories/modAction.repository.js";
import { ReportService } from "../services/report.service.js";
import { isAdmin } from "../modules/moderation/domain/moderationPolicy.js";
import { BaseException } from "../exceptions/base.exception.js";

const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

// Черга й журнал — лише admin/superadmin; роль читається наживо з БД.
const adminOnly = [authGuard, async (req, _res, next) => {
  try {
    const allowed = isAdmin((await UserRepository.findById(req.userId))?.role);
    next(allowed ? undefined : new BaseException("Недостатньо прав", 403, "FORBIDDEN"));
  } catch (err) {
    next(err);
  }
}];

router.get("/reports", adminOnly, handle(async (req, res) => {
  const status = ["open", "resolved", "dismissed"].includes(req.query.status) ? req.query.status : "open";
  res.json({ success: true, reports: await ReportRepository.list(status) });
}));

router.get("/reports/:id/image", adminOnly, handle(async (req, res) => {
  const image = /^\d{1,18}$/.test(req.params.id) && (await ReportRepository.image(req.params.id));
  if (!image) throw new BaseException("Зображення не знайдено", 404, "IMAGE_NOT_FOUND");
  res.set({ "Content-Type": image.mime, "Cache-Control": "private, no-store" }).send(image.data);
}));

router.post("/reports/:id/resolve", adminOnly, handle(async (req, res) => {
  await ReportService.resolve({
    userId: req.userId, reportId: req.params.id, action: req.body?.action, io: req.app.get("io"),
  });
  res.json({ success: true });
}));

router.get("/log", adminOnly, handle(async (req, res) => {
  const before = /^\d{1,18}$/.test(req.query.before ?? "") ? req.query.before : null;
  res.json({ success: true, actions: await ModActionRepository.list(before) });
}));

export default router;
