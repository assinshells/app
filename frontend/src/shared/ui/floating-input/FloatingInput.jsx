/**
 * FloatingInput — єдине поле вводу екранів авторизації: необов'язкова
 * іконка зліва, label слугує placeholder (і підписом для скрін-рідерів).
 *
 * suffix — елемент усередині поля праворуч (напр. «показати пароль»).
 * Решта пропсів передається в <input>.
 */
export function FloatingInput({ id, label, icon, suffix, className = "", ...props }) {
  return (
    <div className="auth-field">
      {icon && <span aria-hidden="true">{icon}</span>}
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        placeholder={label}
        className={`auth-field-input ${className}`}
        {...props}
      />
      {suffix}
    </div>
  );
}
