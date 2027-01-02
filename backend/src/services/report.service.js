import { ReportRepository } from "../repositories/report.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { GalleryRepository } from "../repositories/gallery.repository.js";
import { ModActionRepository } from "../repositories/modAction.repository.js";
import { AttemptCounterRepository } from "../repositories/attemptCounter.repository.js";
import { RoomAccess } from "../modules/rooms/application/roomAccess.js";
import { MessageRemoval } from "./messageRemoval.service.js";
import { BaseException } from "../exceptions/base.exception.js";
import { canReviewPhotos } from "../constants/gallery.constants.js";

const TYPES = ["message", "dm", "photo", "profile"];
const REASONS = ["spam", "abuse", "sexual", "minor", "other"];
const REPORTS_PER_HOUR = 20;

const invalid = () => new BaseException("Некоректна скарга", 400, "REPORT_INVALID");
const notFound = () => new BaseException("Об'єкт скарги не знайдено", 404, "REPORT_TARGET_NOT_FOUND");
const isId = (id) => /^\d{1,18}$/.test(String(id));

export const ReportService = {
  /** Поскаржитися можна лише на чуже і лише на те, що сам бачиш. */
  async create({ userId, type, id, login, reason, comment }) {
    if (!TYPES.includes(type) || !REASONS.includes(reason)) throw invalid();
    const count = await AttemptCounterRepository.increment(`reports:${userId}`, 3600);
    if (count > REPORTS_PER_HOUR) {
      throw new BaseException("Забагато скарг, спробуйте пізніше", 429, "REPORT_RATE_LIMIT");
    }

    const targetId =
      type === "profile"
        ? (typeof login === "string" && (await UserRepository.findByLogin(login))?.id)
        : id;
    if (!targetId || !isId(targetId)) throw notFound();

    const source = await ReportRepository.findTarget(type, targetId);
    const uid = Number(userId);
    if (!source || source.owner_id === uid) throw notFound();
    if (type === "dm" && source.recipient_id !== uid) throw notFound();
    if (type === "message") await RoomAccess.assertCanRead(userId, source.room);
    if (
      type === "photo" &&
      source.status !== "approved" &&
      !canReviewPhotos(await UserRepository.findById(userId))
    ) {
      throw notFound();
    }

    const created = await ReportRepository.create({
      reporterId: userId, type, targetId, targetUserId: source.owner_id, reason,
      comment: String(comment ?? "").trim().slice(0, 500), source,
    });
    return { duplicate: !created };
  },

  /** action: "delete" — прибрати вміст, "done" — закрити (заходи вжито), "dismiss" — відхилити. */
  async resolve({ userId, reportId, action, io }) {
    if (!isId(reportId) || !["delete", "done", "dismiss"].includes(action)) throw invalid();
    const report = await ReportRepository.close(
      reportId, action === "dismiss" ? "dismissed" : "resolved", userId,
    );
    if (!report) throw new BaseException("Скаргу вже розглянуто", 409, "REPORT_CLOSED");

    const { target_type: type, target_id: targetId } = report;
    if (action === "delete" && type !== "profile") {
      // Вміст могли вже прибрати (автор, інша скарга) — це не помилка.
      const gone = (err) => {
        if (err.code !== "MESSAGE_DELETE_FORBIDDEN") throw err;
      };
      if (type === "message") await MessageRemoval.room({ id: targetId, userId, io }).catch(gone);
      if (type === "dm") await MessageRemoval.direct({ id: targetId, userId, io, byReport: true }).catch(gone);
      if (type === "photo") await GalleryRepository.deleteById(targetId);
      await ReportRepository.closeByTarget(type, targetId, userId);
    }

    await ModActionRepository.add({
      actorId: userId, action: `report:${action}`, targetUserId: report.target_user_id,
      details: { reportId: String(report.id), type, targetId: String(targetId) },
    });
  },
};
