import { ChevronDown } from "lucide-react";

import {
  AppearanceView,
  DarkModeView,
  HelpView,
  ProfileEditView,
  SecurityView,
} from "@widgets/side-panel";
import { useSidebarStore } from "@shared/lib/sidebarStore.js";
import { SETTINGS_SECTIONS } from "../model/sections.js";

const VIEWS = {
  profile: ProfileEditView,
  "dark-mode": DarkModeView,
  appearance: AppearanceView,
  security: SecurityView,
  help: HelpView,
};

/** SettingsList — розділи налаштувань, що розкриваються прямо в сайдбарі. */
export function SettingsList({ onColorChange, onTextStyleChange }) {
  const open = useSidebarStore((state) => state.settingsSection);

  return (
    <div className="app-settings">
      {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => {
        const isOpen = open === id;
        const View = VIEWS[id];
        return (
          <div key={id}>
            <button
              type="button"
              className={`app-sidebar-theme-btn app-sidebar-section${isOpen ? " is-active" : ""}`}
              aria-expanded={isOpen}
              onClick={() =>
                useSidebarStore.setState({
                  settingsSection: isOpen ? null : id,
                })
              }
            >
              <Icon size={18} />
              <span>{label}</span>
              <ChevronDown
                size={16}
                className={`app-panel-group-chevron ms-auto${isOpen ? " is-open" : ""}`}
              />
            </button>
            {isOpen && (
              <div className="app-settings-body">
                <View
                  {...(id === "appearance" && {
                    onColorChange,
                    onTextStyleChange,
                  })}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
