import { Mail } from "lucide-react";
import { FloatingInput } from "@shared/ui/floating-input";
import { useState } from "react";
import { useForgotPasswordStore } from "@features/auth/forgot-password/model/useForgotPasswordStore.js";

export function ForgotPasswordForm({ onSuccess }) {
  const [email, setEmail] = useState("");
  const { loading, error, submit, clearError } = useForgotPasswordStore();

  const handleSubmit = (e) => {
    e.preventDefault();
    clearError();
    submit({ email }, () => onSuccess(email));
  };

  return (
    <form onSubmit={handleSubmit} role="form" className="auth-form">
      <div className="auth-fields">
        {error && <p className="text-(--ui-danger) mb-0">{error}</p>}

        <div>
          <FloatingInput
            id="emailInput"
            icon={<Mail size={18} />}
            type="email"
            label="Електронна пошта"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary w-full"
        >
          {loading ? "Відправляємо..." : "Відправити код"}
        </button>
      </div>
    </form>
  );
}
