// Допоміжні дані для рендеру системних повідомлень (вхід/перехід/
// вихід) — див. widgets/chat-conversation/ui/ChatConversation.jsx.
//
// Форма дієслова залежить від статі користувача (поле gender події).
export const SYSTEM_EVENTS = Object.freeze({
  JOIN: "join",
  SWITCH: "switch",
  LEAVE: "leave",
});

// Значення gender збігаються з backend GENDER_VALUES.
const SYSTEM_VERBS = Object.freeze({
  [SYSTEM_EVENTS.JOIN]: { male: "зайшов", female: "зайшла", unknown: "влізло" },
  [SYSTEM_EVENTS.SWITCH]: { male: "перейшов", female: "перейшла", unknown: "перелізло" },
  [SYSTEM_EVENTS.LEAVE]: { male: "вийшов", female: "вийшла", unknown: "виповзло" },
});

export function getSystemVerb(event, gender) {
  const forms = SYSTEM_VERBS[event];
  return forms?.[gender] ?? forms?.unknown;
}

/**
 * hasRoomLink — для яких подій у повідомленні є клікабельна назва
 * кімнати. Для 'join' (вхід у чат) назву кімнати не показуємо —
 * достатньо привітання, кімната і так видна з контексту відкритої
 * вкладки; для 'switch' назва — це і є суть повідомлення (куди
 * перейшов), тому вона показується і клікабельна; для 'leave' назва
 * кімнати в тексті не згадується.
 */
export function hasRoomLink(event) {
  return event === SYSTEM_EVENTS.SWITCH;
}
