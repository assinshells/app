import { ArrowLeft } from "lucide-react";

import {
  AppearanceView,
  CommonGalleryPanel,
  DarkModeView,
  GalleryView,
  HelpView,
  ProfileEditView,
  SecurityView,
  StatusView,
} from "@widgets/side-panel";
import { AppScrollbar } from "@shared/ui/scrollbar";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";
import { GALLERY_SECTIONS, SETTINGS_SECTIONS } from "../model/sections.js";

/** SectionView — розділ галереї або налаштувань на місці чату. */
export function SectionView({ tab, section, onColorChange, onTextStyleChange, onStatusChange }) {
  const isGallery = tab === SIDEBAR_TABS.GALLERY;
  const items = isGallery ? GALLERY_SECTIONS : SETTINGS_SECTIONS;
  const title = items.find((item) => item.id === section)?.label;

  // "Назад": на телефоні — до списку розділів, у налаштуваннях — ще й до чату.
  const back = () =>
    useSidebarStore.setState(
      isGallery
        ? { gallerySection: "common", mobileOpen: true }
        : { settingsSection: null, mobileOpen: true },
    );

  return (
    <div className="private-view">
      <header className="chat-header">
        <div className="chat-header-inner">
          <div className="chat-header-start">
            <button type="button" className="chat-header-btn" title="Назад" aria-label="Назад" onClick={back}>
              <ArrowLeft size={20} />
            </button>
            <h2 className="chat-brand-title">{title}</h2>
          </div>
        </div>
      </header>

      <div className="section-body" key={section}>
        {section === "common" && (
          <AppScrollbar>
            <CommonGalleryPanel />
          </AppScrollbar>
        )}
        {section === "mine" && <GalleryView onBack={back} />}
        {section === "profile" && <ProfileEditView onBack={back} />}
        {section === "status" && <StatusView onBack={back} onStatusChange={onStatusChange} />}
        {section === "dark-mode" && <DarkModeView onBack={back} />}
        {section === "appearance" && (
          <AppearanceView onBack={back} onColorChange={onColorChange} onTextStyleChange={onTextStyleChange} />
        )}
        {section === "security" && <SecurityView onBack={back} />}
        {section === "help" && <HelpView onBack={back} />}
      </div>
    </div>
  );
}
