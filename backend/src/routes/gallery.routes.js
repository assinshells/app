import { Router, json } from "express";
import { GalleryController, GallerySocialController as social } from "../controllers/gallery.controller.js";
import { authGuard } from "../guards/auth.guard.js";
import { csrfProtection } from "../middlewares/csrf.middleware.js";
import { RateLimitProvider } from "../providers/rateLimit.provider.js";
import { GALLERY_ERRORS, GALLERY_LIMITS } from "../constants/gallery.constants.js";
import { GalleryValidationException } from "../exceptions/gallery.exceptions.js";

const router = Router();

// Власний JSON-парсер з підвищеним лімітом (глобальний — 100 КБ). Цей
// роутер підключається в app.js ДО глобального express.json(), інакше
// фото відхилялось би ще там. Помилки парсера (завеликий/битий JSON)
// перетворюємо на наш виняток — інакше globalExceptionHandler віддав би 500.
const createParser = (limit) => {
  const jsonParser = json({ limit });
  return (req, res, next) =>
    jsonParser(req, res, (err) => {
    if (!err) return next();
    const tooLarge = err.type === "entity.too.large";
    next(
      new GalleryValidationException(
        tooLarge ? GALLERY_ERRORS.TOO_LARGE : GALLERY_ERRORS.INVALID_BODY,
        tooLarge ? "GALLERY_TOO_LARGE" : "GALLERY_INVALID_BODY",
      ),
    );
  });
};
const parseBody = createParser(GALLERY_LIMITS.MAX_BODY);
const parseSmall = createParser("10kb");

router.get("/", authGuard, GalleryController.list);
// Статичні шляхи — ДО "/:id", інакше "public"/"review" сприйнялись би як id.
router.get("/public", authGuard, GalleryController.listPublic);
router.get("/review", authGuard, GalleryController.listReview);
router.get("/owners", authGuard, social.owners);
router.get("/activity", authGuard, social.activity);
router.get("/threads", authGuard, social.threads);
router.delete("/comments/:commentId", authGuard, csrfProtection, social.removeComment);
router.get("/:id/comments", authGuard, social.listComments);
router.post("/:id/comments", authGuard, csrfProtection, parseSmall, social.addComment);
router.post("/:id/comments/read", authGuard, csrfProtection, parseSmall, social.markRead);
router.put("/:id/reaction", authGuard, csrfProtection, parseSmall, social.react);
router.post(
  "/",
  authGuard,
  csrfProtection,
  RateLimitProvider.galleryUpload,
  parseBody,
  GalleryController.upload,
);
router.post("/:id/approve", authGuard, csrfProtection, GalleryController.approve);
router.get("/:id/thumb", authGuard, GalleryController.getThumb);
router.get("/:id", authGuard, GalleryController.getFull);
router.delete("/:id", authGuard, csrfProtection, GalleryController.remove);

export default router;
