import { GalleryService } from "../services/gallery.service.js";
import { GallerySocialService } from "../services/gallerySocial.service.js";
import { HTTP_STATUS } from "../constants/auth.constants.js";

const sendFile = (res, { mime, data }) => {
  // id незмінний (фото не редагується) — можна кешувати надовго, але
  // лише в браузері користувача (запит йде з Authorization).
  res.set({
    "Content-Type": mime,
    "Content-Length": data.length,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  });
  res.status(HTTP_STATUS.OK).end(data);
};

const handle = (action) => async (req, res, next) => {
  try {
    res.status(HTTP_STATUS.OK).json({ success: true, ...(await action(req)) });
  } catch (err) {
    next(err);
  }
};

export const GallerySocialController = {
  owners: handle(async () => ({ logins: await GallerySocialService.owners() })),
  activity: handle((req) => GallerySocialService.activity(req.userId)),
  threads: handle(async (req) => ({ photos: await GallerySocialService.threads(req.userId) })),
  react: handle((req) =>
    GallerySocialService.react({ id: req.params.id, userId: req.userId, value: req.body?.value })),
  listComments: handle((req) =>
    GallerySocialService.listComments({ id: req.params.id, userId: req.userId })),
  addComment: handle((req) =>
    GallerySocialService.addComment({
      id: req.params.id,
      userId: req.userId,
      text: req.body?.text,
      parentId: req.body?.parentId,
    })),
  removeComment: handle((req) =>
    GallerySocialService.removeComment({ commentId: req.params.commentId, userId: req.userId })),
  markRead: handle((req) =>
    GallerySocialService.markRead({ id: req.params.id, userId: req.userId, lastId: req.body?.lastId })),
};

export const GalleryController = {
  list: async (req, res, next) => {
    try {
      const result = await GalleryService.list(req.userId);
      res.status(HTTP_STATUS.OK).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  upload: async (req, res, next) => {
    try {
      const photo = await GalleryService.upload({
        userId: req.userId,
        image: req.body?.image,
        thumb: req.body?.thumb,
      });
      res.status(HTTP_STATUS.CREATED).json({ success: true, photo });
    } catch (err) {
      next(err);
    }
  },

  listPublic: async (req, res, next) => {
    try {
      const result = await GalleryService.listPublic({
        before: req.query.before,
        limit: req.query.limit,
        search: req.query.q,
        owner: req.query.owner,
        viewerId: req.userId,
      });
      res.status(HTTP_STATUS.OK).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  listReview: async (req, res, next) => {
    try {
      const result = await GalleryService.listReview({
        userId: req.userId,
        before: req.query.before,
        limit: req.query.limit,
        search: req.query.q,
      });
      res.status(HTTP_STATUS.OK).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  approve: async (req, res, next) => {
    try {
      await GalleryService.approve({ id: req.params.id, userId: req.userId });
      res.status(HTTP_STATUS.OK).json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  getFull: async (req, res, next) => {
    try {
      sendFile(
        res,
        await GalleryService.getFile({ id: req.params.id, userId: req.userId, variant: "full" }),
      );
    } catch (err) {
      next(err);
    }
  },

  getThumb: async (req, res, next) => {
    try {
      sendFile(
        res,
        await GalleryService.getFile({ id: req.params.id, userId: req.userId, variant: "thumb" }),
      );
    } catch (err) {
      next(err);
    }
  },

  remove: async (req, res, next) => {
    try {
      await GalleryService.remove({ id: req.params.id, userId: req.userId });
      res.status(HTTP_STATUS.OK).json({ success: true });
    } catch (err) {
      next(err);
    }
  },
};
