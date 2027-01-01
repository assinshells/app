import { GalleryRepository } from "../repositories/gallery.repository.js";
import { GallerySocialRepository as Repo } from "../repositories/gallerySocial.repository.js";
import { UserRepository } from "../repositories/user.repository.js";
import { BlockRepository } from "../repositories/block.repository.js";
import { AntiSpam } from "./antispam.js";
import {
  GALLERY_COMMENT_MAX_LENGTH,
  GALLERY_ERRORS,
  PHOTO_STATUS,
  canReviewPhotos,
} from "../constants/gallery.constants.js";
import {
  GalleryPhotoNotFoundException,
  GalleryValidationException,
  GalleryBlockedException,
} from "../exceptions/gallery.exceptions.js";
import { normalizeText } from "../modules/messaging/domain/text.js";
import { toFeedDto, toSocialDto } from "../dto/gallery.dto.js";

const isValidId = (id) => /^\d{1,18}$/.test(String(id));

// Реагувати й коментувати можна лише схвалені фото.
const requirePhoto = async (id) => {
  const photo = isValidId(id) ? await GalleryRepository.findMeta(id) : null;
  if (photo?.status !== PHOTO_STATUS.APPROVED) throw new GalleryPhotoNotFoundException();
  return photo;
};

const toCommentDto = (row, { viewerId, ownerId, reviewer }) => ({
  id: String(row.id),
  parentId: row.parent_id ? String(row.parent_id) : null,
  body: row.body,
  createdAt: row.created_at,
  author: { login: row.login, color: row.color },
  canDelete: reviewer || row.author_id === viewerId || ownerId === viewerId,
});

const context = async (photo, userId) => ({
  viewerId: Number(userId),
  ownerId: photo.owner_id,
  reviewer: canReviewPhotos(await UserRepository.findById(userId)),
});

export const GallerySocialService = {
  owners: () => Repo.ownerLogins(),

  async activity(userId) {
    return { unread: await Repo.totalUnread(Number(userId)) };
  },

  async threads(userId) {
    const rows = await Repo.listThreads(Number(userId));
    return rows.map((row) => ({
      ...toFeedDto(row),
      lastComment: { login: row.last_login, body: row.last_body },
    }));
  },

  async react({ id, userId, value }) {
    if (![-1, 0, 1].includes(value)) throw new GalleryValidationException();
    const photo = await requirePhoto(id);
    if (
      photo.owner_id !== Number(userId) &&
      (await BlockRepository.isBlockedEitherWay(Number(userId), photo.owner_id))
    ) {
      throw new GalleryBlockedException();
    }
    await Repo.setReaction(id, Number(userId), value);
    return toSocialDto(await Repo.stats(id, Number(userId)));
  },

  async listComments({ id, userId }) {
    const photo = await requirePhoto(id);
    const ctx = await context(photo, userId);
    const rows = await Repo.listComments(id);
    return { comments: rows.map((row) => toCommentDto(row, ctx)), ...toSocialDto(await Repo.stats(id, ctx.viewerId)) };
  },

  async addComment({ id, userId, text, parentId }) {
    const photo = await requirePhoto(id);
    const body = normalizeText(text);
    if (!body || body.length > GALLERY_COMMENT_MAX_LENGTH) {
      throw new GalleryValidationException(GALLERY_ERRORS.COMMENT_LENGTH, "GALLERY_COMMENT_INVALID");
    }
    const authorId = Number(userId);

    // Один рівень вкладеності: відповідь на відповідь чіпляється до кореня.
    let rootId = null;
    let repliedTo = null;
    if (parentId) {
      const parent = isValidId(parentId) ? await Repo.findComment(parentId) : null;
      if (!parent || String(parent.photo_id) !== String(id)) {
        throw new GalleryValidationException();
      }
      rootId = parent.parent_id ?? parent.id;
      repliedTo = parent.author_id;
    }

    for (const other of new Set([photo.owner_id, repliedTo])) {
      if (other && other !== authorId && (await BlockRepository.isBlockedEitherWay(authorId, other))) {
        throw new GalleryBlockedException();
      }
    }
    await AntiSpam.assertAllowed({ userId: authorId, scope: `photo:${id}`, text: body });

    await Repo.addComment({ photoId: id, authorId, parentId: rootId, body });
    return this.listComments({ id, userId });
  },

  async removeComment({ commentId, userId }) {
    const comment = isValidId(commentId) ? await Repo.findComment(commentId) : null;
    if (!comment) throw new GalleryPhotoNotFoundException();
    const photo = await requirePhoto(comment.photo_id);
    const ctx = await context(photo, userId);
    if (!ctx.reviewer && ctx.viewerId !== comment.author_id && ctx.viewerId !== ctx.ownerId) {
      throw new GalleryPhotoNotFoundException();
    }
    await Repo.deleteComment(commentId);
  },

  async markRead({ id, userId, lastId }) {
    await requirePhoto(id);
    if (!isValidId(lastId)) throw new GalleryValidationException();
    await Repo.markRead(Number(userId), id, String(lastId));
    return this.activity(userId);
  },
};
