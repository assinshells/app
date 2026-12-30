import { BaseException } from "./base.exception.js";
import { HTTP_STATUS } from "../constants/auth.constants.js";
import { CHAT_ERRORS, DM_ERRORS, BLOCK_ERRORS, FRIEND_ERRORS, IMAGE_ERRORS } from "../constants/chat.constants.js";

export class MessageValidationException extends BaseException {
  constructor(message = CHAT_ERRORS.MESSAGE_EMPTY) {
    super(message, HTTP_STATUS.BAD_REQUEST, "MESSAGE_VALIDATION_FAILED");
  }
}

export class PrivateMessageValidationException extends BaseException {
  constructor(message = DM_ERRORS.MESSAGE_EMPTY, code = "PRIVATE_MESSAGE_VALIDATION_FAILED") {
    super(message, HTTP_STATUS.BAD_REQUEST, code);
  }
}

/**
 * PrivateMessageBlockedException — окремий (від звичайної валідації)
 * виняток для випадку "відправлення заборонене через блокування" (див.
 * services/privateMessage.service.js: перевіряється в обидва боки —
 * відправник заблокував одержувача або одержувач заблокував
 * відправника). Власний code ("PRIVATE_MESSAGE_BLOCKED"), щоб фронтенд
 * міг відрізнити цю відмову від, наприклад, порожнього тексту.
 */
export class PrivateMessageBlockedException extends BaseException {
  constructor(message = DM_ERRORS.BLOCKED) {
    super(message, HTTP_STATUS.FORBIDDEN, "PRIVATE_MESSAGE_BLOCKED");
  }
}

/**
 * BlockValidationException — помилки самої дії (не)блокування
 * (block:add/block:remove, див. services/block.service.js) —
 * самоблокування, неіснуючий користувач, повторна (не)дія тощо.
 */
export class BlockValidationException extends BaseException {
  constructor(message = BLOCK_ERRORS.USER_NOT_FOUND) {
    super(message, HTTP_STATUS.BAD_REQUEST, "BLOCK_VALIDATION_FAILED");
  }
}

/**
 * FriendValidationException — помилки самої дії (не)додавання до друзів
 * (friend:add/friend:remove, див. services/friend.service.js) —
 * додавання самого себе, неіснуючий користувач, повторна (не)дія тощо.
 */
export class FriendValidationException extends BaseException {
  constructor(message = FRIEND_ERRORS.USER_NOT_FOUND) {
    super(message, HTTP_STATUS.BAD_REQUEST, "FRIEND_VALIDATION_FAILED");
  }
}

/**
 * ImageValidationException — відхилене вкладення (невірний тип, завелике,
 * тощо). Власні коди, за якими фронтенд підбирає
 * підказку (див. shared/lib/chatErrorMessages.js).
 */
export class ImageValidationException extends BaseException {
  constructor(code = "IMAGE_INVALID_TYPE", message = IMAGE_ERRORS.INVALID_TYPE) {
    super(message, HTTP_STATUS.BAD_REQUEST, code);
  }
}

export class RoomLockedException extends BaseException {
  constructor() {
    super("Кімната закрита", HTTP_STATUS.FORBIDDEN, "ROOM_LOCKED");
  }
}

export class ImageExpiredException extends BaseException {
  constructor() {
    super("Зображення видалено за давністю", 410, "IMAGE_EXPIRED");
  }
}

export class ImageNotFoundException extends BaseException {
  constructor() {
    super(IMAGE_ERRORS.NOT_FOUND, HTTP_STATUS.NOT_FOUND, "IMAGE_NOT_FOUND");
  }
}

export class ToxicMessageException extends BaseException {
  constructor(message) {
    super(message, 422, "TOXIC_MESSAGE");
  }
}
