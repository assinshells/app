import { AuthLayout } from "@widgets/layouts";
import { ResetPasswordForm } from "@features/auth/reset-password/ui/ResetPasswordForm.jsx";
import { AUTH_SCREENS } from "@shared/constants/auth.constants.js";
import { useRandomHeading } from "@shared/lib/useRandomHeading.js";

export function ResetPasswordPage({ onNavigate, verifiedToken }) {
  const heading = useRandomHeading(AUTH_SCREENS.RESET);
  return (
    <AuthLayout
      title={heading.title}
      subtitle={heading.subtitle}
      onBack={() => onNavigate(AUTH_SCREENS.LOGIN)}
    >
      <ResetPasswordForm
        verifiedToken={verifiedToken}
        onSuccess={() => onNavigate(AUTH_SCREENS.LOGIN)}
      />
    </AuthLayout>
  );
}