import { AuthLayout } from "@widgets/layouts";
import { ForgotPasswordForm } from "@features/auth/forgot-password/ui/ForgotPasswordForm.jsx";
import { AUTH_SCREENS } from "@shared/constants/auth.constants.js";
import { useRandomHeading } from "@shared/lib/useRandomHeading.js";

export function ForgotPasswordPage({ onNavigate }) {
  const heading = useRandomHeading(AUTH_SCREENS.FORGOT);
  return (
    <AuthLayout
      title={heading.title}
      subtitle={heading.subtitle}
      onBack={() => onNavigate(AUTH_SCREENS.LOGIN)}
    >
      <ForgotPasswordForm
        onSuccess={(email) => onNavigate(AUTH_SCREENS.OTP, { email })}
      />
    </AuthLayout>
  );
}