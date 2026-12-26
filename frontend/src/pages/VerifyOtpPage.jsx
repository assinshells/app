import { AuthLayout } from "@widgets/layouts";
import { OtpForm } from "@features/auth/verify-otp/ui/OtpForm.jsx";
import { AUTH_SCREENS } from "@shared/constants/auth.constants.js";
import { useRandomHeading } from "@shared/lib/useRandomHeading.js";

export function VerifyOtpPage({ onNavigate, email }) {
  const heading = useRandomHeading(AUTH_SCREENS.OTP);
  return (
    <AuthLayout
      title={heading.title}
      subtitle={heading.subtitle}
      onBack={() => onNavigate(AUTH_SCREENS.LOGIN)}
    >
      <OtpForm
        email={email}
        onSuccess={(verifiedToken) =>
          onNavigate(AUTH_SCREENS.RESET, { verifiedToken })
        }
      />
    </AuthLayout>
  );
}