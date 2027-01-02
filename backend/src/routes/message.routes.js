import { Router } from "express";
import { MessageController } from "../controllers/message.controller.js";
import { MessageRemoval } from "../services/messageRemoval.service.js";
import { authGuard } from "../guards/auth.guard.js";

const router = Router();

router.get("/", authGuard, MessageController.getHistory);

const remove = (kind) => async (req, res, next) => {
  try {
    await MessageRemoval[kind]({ id: req.params.id, userId: req.userId, io: req.app.get("io") });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

router.delete("/dm/:id", authGuard, remove("direct"));
router.delete("/:id", authGuard, remove("room"));

export default router;