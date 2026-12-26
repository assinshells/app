import { Lock } from "lucide-react";
import { FloatingInput } from "@shared/ui/floating-input";
import { useState } from "react";
import { useResetPasswordStore } from "@features/auth/reset-password/model/useResetPasswordStore.js";

export function ResetPasswordForm({ verifiedToken, onSuccess }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const { loading, error, reset, clearError } = useResetPasswordStore();

  const handleSubmit = (e) => {
    e.preventDefault();
    clearError();
    reset({ verifiedToken, password, confirmPassword }, onSuccess);
  };

  return (
    <form onSubmit={handleSubmit} role="form" className="auth-form">
      <div className="auth-fields">
        {error && <p className="text-(--ui-danger) mb-0">{error}</p>}

        <div>
          <FloatingInput
            id="passwordInput"
            icon={<Lock size={18} />}
            type="password"
            label="Новий пароль"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <div>
          <FloatingInput
            id="confirmPasswordInput"
            icon={<Lock size={18} />}
            type="password"
            label="Повторіть пароль"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary w-full"
        >
          {loading ? "Зберігаємо..." : "Зберегти"}
        </button>
      </div>
    </form>
  );
}
