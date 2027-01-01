import { ArrowLeft } from "lucide-react";

import {
  AppearanceView,
  CommentsView,
  CommonGalleryPanel,
  DarkModeView,
  GalleryView,
  HelpView,
  ProfileEditView,
  SecurityView,
} from "@widgets/side-panel";
import { AppScrollbar } from "@shared/ui/scrollbar";
import { SIDEBAR_TABS, useSidebarStore } from "@shared/lib/sidebarStore.js";
import { GALLERY_SECTIONS, SETTINGS_SECTIONS } from "../model/sections.js";

/** SectionView — розділ галереї чи налаштувань на місці чату. */
export function SectionView({ tab, section, onColorChange, onTextStyleChange }) {
  const isSettings = tab === SIDEBAR_TABS.SETTINGS;
  const sections = isSettings ? SETTINGS_SECTIONS : GALLERY_SECTIONS;
  const title = sections.find((item) => item.id === section)?.label;

  // "Назад" є лише на телефоні: відкриває список розділів.
  const back = () => useSidebarStore.setState({ mobileOpen: true });

  return (
    <div className="private-view">
      <header className="chat-header">
        <div className="chat-header-inner">
          <div className="chat-header-start">
            <button type="button" className="chat-header-btn chat-header-back" title="Назад" aria-label="Назад" onClick={back}>
              <ArrowLeft size={20} />
            </button>
            <h2 className="chat-brand-title">{title}</h2>
          </div>
        </div>
      </header>

      <div className={`section-body${isSettings ? " is-settings" : ""}`} key={section}>
        {section === "common" && (
          <AppScrollbar>
            <CommonGalleryPanel />
          </AppScrollbar>
        )}
        {section === "comments" && <CommentsView />}
        {section === "mine" && <GalleryView onBack={back} />}
        {section === "profile" && <ProfileEditView onBack={back} />}
        {section === "dark-mode" && <DarkModeView onBack={back} />}
        {section === "appearance" && (
          <AppearanceView
            onBack={back}
            onColorChange={onColorChange}
            onTextStyleChange={onTextStyleChange}
          />
        )}
        {section === "security" && <SecurityView onBack={back} />}
        {section === "help" && <HelpView onBack={back} />}
      </div>
    </div>
  );
}
