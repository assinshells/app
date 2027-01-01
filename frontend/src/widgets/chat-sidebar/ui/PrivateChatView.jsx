import { useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";

import { useDmStore } from "@features/dm";
import { DeleteChatDialog, PrivateChat } from "@widgets/private-chat";
import { getEffectiveColorHex } from "@shared/constants/color.constants.js";
import { useIsDarkTheme } from "@shared/lib/theme.js";
import { useSidebarStore } from "@shared/lib/sidebarStore.js";

/** PrivateChatView — приватний діалог на місці загального чату. */
export function PrivateChatView({ login }) {
  const close = useDmStore((state) => state.closeConversation);
  const color = useDmStore((state) => state.conversations[login]?.color);
  const isDarkTheme = useIsDarkTheme();
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="private-view">
      <header className="chat-header">
        <div className="chat-header-inner">
          <div className="chat-header-start">
            <button
              type="button"
              className="chat-header-btn chat-header-back"
              title="До списку діалогів"
              aria-label="До списку діалогів"
              onClick={() => {
                close();
                useSidebarStore.setState({ mobileOpen: true });
              }}
            >
              <ArrowLeft size={20} />
            </button>
            <span
              className="chat-brand-title"
              style={{ color: getEffectiveColorHex(color, isDarkTheme) }}
            >
              {login}
            </span>
          </div>
          <button
            type="button"
            className="chat-header-btn"
            title="Видалити чат"
            aria-label="Видалити чат"
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={18} />
          </button>
        </div>
      </header>
      <PrivateChat key={login} login={login} />
      {deleting && <DeleteChatDialog login={login} onClose={() => setDeleting(false)} />}
    </div>
  );
}
