import { useState } from "react";
import { AUTH_HEADINGS } from "@shared/constants/authHeadings.constants.js";

/**
 * useRandomHeading — випадкова пара { title, subtitle } для екрана.
 * Обирається один раз при відкритті сторінки, тому текст не змінюється,
 * поки користувач заповнює форму.
 */
export function useRandomHeading(screen) {
  const [heading] = useState(() => {
    const list = AUTH_HEADINGS[screen];
    return list[Math.floor(Math.random() * list.length)];
  });
  return heading;
}
