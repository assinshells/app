/**
 * FloatingInput — поле з плаваючим підписом (варіант floating_outlined):
 * у порожньому полі підпис стоїть замість placeholder, а при фокусі чи
 * заповненні переїжджає на верхню рамку.
 *
 * placeholder=" " обов'язковий: на ньому тримається :placeholder-shown.
 * suffix — елемент усередині поля праворуч (напр. «показати пароль»).
 * icon — якщо передано, замість плаваючого підпису малюється поле з
 * іконкою зліва, а label стає placeholder (екран входу).
 * Решта пропсів передається в <input>.
 */
export function FloatingInput({ id, label, icon, suffix, className = "", ...props }) {
  const invalid = props["aria-invalid"];

  if (icon) {
    return (
      <div className="auth-field">
        <span aria-hidden="true">{icon}</span>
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

  return (
    <div className="relative">
      <input
        id={id}
        placeholder=" "
        className={`peer block w-full appearance-none rounded-(--ui-border-radius) border-0 bg-transparent px-2.5 py-1.5 text-sm text-(--auth-text) autofill:shadow-[inset_0_0_0_1000px_var(--auth-card-bg)] autofill:[-webkit-text-fill-color:var(--auth-text)] disabled:cursor-not-allowed disabled:opacity-60 ${
          suffix ? "pr-10" : ""
        } ${className}`}
        {...props}
      />
      {/* Рамка окремо від поля: legend робить у ній розрив під підписом,
          тому фон підпису прозорий і лінія його не перекреслює. */}
      <fieldset
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 -top-2 bottom-0 m-0 min-w-0 rounded-(--ui-border-radius) border px-1.5 py-0 peer-disabled:opacity-60 peer-placeholder-shown:[&>legend]:max-w-[0.01px] peer-placeholder-shown:[&>legend]:px-0 peer-focus:[&>legend]:max-w-full peer-focus:[&>legend]:px-1 peer-autofill:[&>legend]:max-w-full peer-autofill:[&>legend]:px-1 ${
          invalid
            ? "border-(--auth-danger)"
            : "border-(--auth-border) peer-focus:border-(--auth-primary)"
        }`}
      >
        <legend className="invisible h-4 max-w-full overflow-hidden whitespace-nowrap px-1 text-xs leading-4">
          {label}
        </legend>
      </fieldset>
      <label
        htmlFor={id}
        className={`pointer-events-none absolute left-[7px] top-0 z-10 max-w-[calc(100%-1rem)] -translate-y-1/2 truncate bg-transparent px-1 text-xs leading-4 transition-all duration-200 motion-reduce:transition-none peer-placeholder-shown:top-1/2 peer-placeholder-shown:text-sm peer-focus:top-0 peer-focus:text-xs peer-autofill:top-0 peer-autofill:text-xs peer-disabled:opacity-60 ${
          invalid
            ? "text-(--auth-danger)"
            : "text-(--auth-muted) peer-focus:text-(--auth-link)"
        }`}
      >
        {label}
      </label>
      {suffix}
    </div>
  );
}
