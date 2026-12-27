import { ArrowLeft } from "lucide-react";

import { useDmStore } from "@features/dm";
import { PrivateChat } from "@widgets/private-chat";
import { HeaderActions } from "@widgets/chat-header";
import { getEffectiveColorHex } from "@shared/constants/color.constants.js";
import { useIsDarkTheme } from "@shared/lib/theme.js";

/** PrivateChatView — приватний діалог на місці загального чату. */
export function PrivateChatView({ login }) {
  const close = useDmStore((state) => state.closeConversation);
  const color = useDmStore((state) => state.conversations[login]?.color);
  const isDarkTheme = useIsDarkTheme();

  return (
    <div className="private-view">
      <header className="chat-header">
        <div className="chat-header-inner">
          <div className="chat-header-start">
            <button
              type="button"
              className="chat-header-btn"
              title="До загального чату"
              aria-label="До загального чату"
              onClick={close}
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
          <HeaderActions />
        </div>
      </header>
      <PrivateChat key={login} login={login} />
    </div>
  );
}
