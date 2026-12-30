import { useState } from "react";

import { useCurrentUserStore } from "@shared/lib/currentUserStore.js";
import { confirmEmail, updateEmail } from "@shared/api/profile.api.js";
import { SubPanelView } from "./SubPanelView.jsx";

const MAX_EMAIL_LENGTH = 255;

// Той самий шаблон, що й на бекенді (validators/auth.validator.js).
const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * EmailView — вкладена панель "Ел. адреса": поле вводу (з поточним email,
 * якщо його вказано), валідація, підказка про призначення адреси і кнопка
 * "Зберегти" внизу (активна, коли адреса змінена і дійсна).
 */
export function EmailView({ onBack }) {
  const email = useCurrentUserStore((state) => state.email);
  const setEmail = useCurrentUserStore((state) => state.setEmail);

  const savedEmail = (email ?? "").trim();
  const [text, setText] = useState(() => email ?? "");
  const [touched, setTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Адреса, на яку надіслано код; null — крок введення адреси.
  const [pending, setPending] = useState(null);
  const [code, setCode] = useState("");

  const trimmed = text.trim();
  const isValid = isValidEmail(trimmed);
  const isChanged = trimmed !== savedEmail;
  const showInvalid = touched && trimmed !== "" && !isValid;

  const handleSave = async () => {
    if (!isChanged || !isValid || !password || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await updateEmail(trimmed, password);
      setPending(result.email);
      setSaving(false);
    } catch (err) {
      setError(err?.message || "Не вдалося зберегти. Спробуйте ще раз.");
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!code || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await confirmEmail(code);
      setEmail(result.email);
      onBack();
    } catch (err) {
      setError(err?.message || "Не вдалося підтвердити. Спробуйте ще раз.");
      setSaving(false);
    }
  };

  if (pending) {
    return (
      <SubPanelView
        title="Ел. адреса"
        onBack={() => setPending(null)}
        footer={
          <button type="button" className="btn btn-primary font-bold w-full" disabled={!code || saving} onClick={handleConfirm}>
            {saving ? "Перевіряємо..." : "Підтвердити"}
          </button>
        }
      >
        <div className="p-4">
          <label htmlFor="email-code" className="mb-2 text-(--ui-secondary-color) text-[0.875em] block">
            Код із листа, надісланого на {pending}
          </label>
          <input
            id="email-code"
            className="form-control"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
          {error && <div className="text-(--ui-danger) text-[0.875em] mt-2">{error}</div>}
        </div>
      </SubPanelView>
    );
  }

  return (
    <SubPanelView
      title="Ел. адреса"
      onBack={onBack}
      footer={
        <button
          type="button"
          className="btn btn-primary font-bold w-full"
          disabled={!isChanged || !isValid || !password || saving}
          onClick={handleSave}
        >
          {saving ? "Зберігаємо..." : "Зберегти"}
        </button>
      }
    >
      <div className="p-4">
        <label htmlFor="email-input" className="mb-2 text-(--ui-secondary-color) text-[0.875em] block">
          Ваша ел. адреса
        </label>

        <input
          id="email-input"
          type="email"
          className={`form-control ${showInvalid ? "is-invalid" : ""}`}
          maxLength={MAX_EMAIL_LENGTH}
          placeholder="name@example.com"
          autoComplete="email"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={showInvalid}
        />

        {showInvalid && (
          <div className="invalid-feedback block">
            Введіть дійсну ел. адресу
          </div>
        )}

        <label htmlFor="email-password" className="mt-4 mb-2 text-(--ui-secondary-color) text-[0.875em] block">
          Поточний пароль
        </label>
        <input
          id="email-password"
          type="password"
          className="form-control"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <div className="text-(--ui-secondary-color) text-[0.875em] mt-2">
          Ел. адреса потрібна лише для відновлення пароля і ніде не
          відображається.
        </div>

        {error && <div className="text-(--ui-danger) text-[0.875em] mt-2">{error}</div>}
      </div>
    </SubPanelView>
  );
}
