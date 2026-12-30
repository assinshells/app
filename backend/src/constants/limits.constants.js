// Ліміти сокет-команд на одного користувача: burst — скільки можна одразу,
// refill — скільки відновлюється за секунду. Це захист від флуду; правила
// самого чату (антиспам) діють окремо й суворіші.
const limit = (burst, refill) => Object.freeze({ burst, refill });

export const DEFAULT_COMMAND_LIMIT = limit(10, 1);

export const COMMAND_LIMITS = Object.freeze({
  connect: limit(20, 0.2),
  "room:join": limit(10, 1),
  "message:send": limit(20, 2),
  "room:history": limit(10, 2),
  "dm:history": limit(10, 2),
  "status:update": limit(10, 0.5),
  "color:update": limit(10, 0.5),
  "textStyle:update": limit(10, 0.5),
  "dm:open": limit(20, 2),
  "dm:list": limit(10, 0.5),
  "dm:read": limit(30, 5),
  "dm:send": limit(20, 2),
  "block:list": limit(10, 1),
  "block:add": limit(10, 0.5),
  "block:remove": limit(10, 0.5),
  "friend:list": limit(10, 1),
  "friend:add": limit(10, 0.5),
  "friend:remove": limit(10, 0.5),
});
