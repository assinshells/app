import { ArrowLeft } from "lucide-react";

import { CommonGalleryPanel, GalleryView } from "@widgets/side-panel";
import { AppScrollbar } from "@shared/ui/scrollbar";
import { useSidebarStore } from "@shared/lib/sidebarStore.js";
import { GALLERY_SECTIONS } from "../model/sections.js";

/** SectionView — розділ галереї на місці чату. */
export function SectionView({ section }) {
  const title = GALLERY_SECTIONS.find((item) => item.id === section)?.label;

  // "Назад": на телефоні — до списку розділів.
  const back = () =>
    useSidebarStore.setState({ gallerySection: "common", mobileOpen: true });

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
      </div>
    </div>
  );
}
