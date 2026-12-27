import { CircleDot, CircleHelp, Images, Moon, Palette, ShieldCheck, UserPen, UserRound } from "lucide-react";

export const GALLERY_SECTIONS = [
  { id: "common", label: "Загальна галерея", icon: Images },
  { id: "mine", label: "Мої фото", icon: UserRound },
];

export const SETTINGS_SECTIONS = [
  { id: "profile", label: "Інформація профілю", icon: UserPen },
  { id: "status", label: "Статус", icon: CircleDot },
  { id: "dark-mode", label: "Темний режим", icon: Moon },
  { id: "appearance", label: "Зовнішній вигляд", icon: Palette },
  { id: "security", label: "Безпека", icon: ShieldCheck },
  { id: "help", label: "Допомога", icon: CircleHelp },
];
