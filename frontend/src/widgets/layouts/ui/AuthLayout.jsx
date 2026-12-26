import SimpleBar from "simplebar-react";
import { ArrowLeft } from "lucide-react";
import brandImage from "@shared/assets/logo/dump-icon.png";
import { APP_NAME } from "@shared/constants/auth.constants.js";

/**
 * AuthLayout — обгортка екранів авторизації (одна колонка, без поділу
 * екрана навпіл — однаково для входу, реєстрації, відновлення пароля).
 *
 * title — заголовок над формою, subtitle — підзаголовок під ним.
 * onBack — якщо передано, показує кнопку "Назад" над заголовком.
 */
export function AuthLayout({ children, title, subtitle, onBack }) {
  return (
    <div className="auth-root" data-theme="dark">
      {/* height (не maxHeight): SimpleBar рахує область скролу за фактичною
          висотою свого контенту лише тоді, коли сам корінь має явну висоту. */}
      <SimpleBar style={{ height: "100vh" }} autoHide={true}>
        <div className="container-fluid table w-full h-screen p-0">
          <div className="table-cell align-middle">
            <div className="auth-single">
              <div className="auth-panel">
                <a href="/" className="auth-logo">
                  <img src={brandImage} alt="" className="auth-logo-img" />
                  <span>{APP_NAME}</span>
                </a>

                {onBack && (
                  <button
                    type="button"
                    className="auth-back-btn"
                    onClick={onBack}
                  >
                    <ArrowLeft size={18} aria-hidden="true" />
                    <span>Назад</span>
                  </button>
                )}

                {(title || subtitle) && (
                  <div className="auth-heading">
                    {title && <h1 className="auth-title">{title}</h1>}
                    {subtitle && <p className="auth-subtitle">{subtitle}</p>}
                  </div>
                )}

                {children}
              </div>
            </div>
          </div>
        </div>
      </SimpleBar>
    </div>
  );
}
