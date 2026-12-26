import { Bold, ChevronDown, Italic, Palette } from "lucide-react";

import {
  COLOR_OPTIONS,
  getColorLabel,
  getEffectiveColorHex,
} from "@shared/constants/color.constants.js";
import { useIsDarkTheme } from "@shared/lib/theme.js";

// Стать на реєстрації. "unknown" — «Не вказувати», обрано за замовчуванням.
// Значення збігаються з GENDER_VALUES на бекенді.
const GENDER_CHOICES = Object.freeze([
  { value: "unknown", label: "Не вказувати" },
  { value: "male", label: "Чоловік" },
  { value: "female", label: "Жінка" },
]);

// "Білий" у палітрі реєстрації не показуємо: типовий "чорний" на темній
// темі вже малюється світлим відтінком (hexDark), а на світлій білий
// не читається, тож білий свотч виглядав би дублем. Значення "white" лишається дійсним —
// його можна змінити пізніше в Налаштуваннях -> Зовнішній вигляд.
const REGISTRATION_COLORS = COLOR_OPTIONS.filter((o) => o.value !== "white");

/**
 * ChatStylePicker — блок кроку реєстрації. Візуально повторює
 * Налаштування -> Зовнішній вигляд (AppearanceView.jsx):
 *  - розкривне меню «Змінити колір тексту» з палітрою;
 *  - перемикачі «Курсив» і «Жирний текст»;
 * усе в одній рамці; обраний вигляд видно одразу в заголовку «Змінити колір тексту».
 * Окремо над нею, у власній рамці, — вибір статі (радіокнопки).
 *
 * Контрольований компонент: стан живе у CompleteRegistrationForm.
 * value: { color, bold, italic, gender }
 * onChange: (patch) => void
 */
export function ChatStylePicker({ value, onChange, disabled }) {
  const { color, bold, italic, gender } = value;
  const isDark = useIsDarkTheme();
  const colorHex = getEffectiveColorHex(color, isDark);
  const textStyle = {
    color: colorHex,
    fontWeight: bold ? 700 : undefined,
    fontStyle: italic ? "italic" : undefined,
  };

  return (
    <div className="reg-style">
      <div
        className="reg-style-frame reg-gender"
        role="radiogroup"
        aria-labelledby="regGenderLabel"
      >
        <div className="reg-style-title" id="regGenderLabel">
          Стать
        </div>
        <div className="reg-gender-options">
          {GENDER_CHOICES.map((option) => {
            const id = `regGender-${option.value}`;
            return (
              <div key={option.value} className="form-check mb-0">
                <input
                  type="radio"
                  className="form-check-input"
                  name="registrationGender"
                  id={id}
                  value={option.value}
                  checked={gender === option.value}
                  disabled={disabled}
                  onChange={() => onChange({ gender: option.value })}
                />
                <label className="form-check-label" htmlFor={id}>
                  {option.label}
                </label>
              </div>
            );
          })}
        </div>
      </div>

      <div className="reg-style-frame">
        <details className="app-panel-details">
          <summary className="app-panel-summary">
            <Palette size={18} style={{ color: colorHex }} />
            <span className="app-panel-summary-label" style={textStyle}>
              Змінити колір тексту
              <span className="app-appearance-color-name">
                {" "}
                · {getColorLabel(color)}
              </span>
            </span>
            <ChevronDown size={16} className="app-panel-summary-chevron" />
          </summary>

          <div className="app-appearance-color-body">
            <div
              className="color-radio-options"
              role="radiogroup"
              aria-label="Колір тексту"
            >
              {REGISTRATION_COLORS.map((option) => (
                <label
                  key={option.value}
                  className="color-radio-option"
                  style={{
                    "--swatch-color": option.hex,
                    "--swatch-color-dark": option.hexDark ?? option.hex,
                  }}
                  title={option.label}
                >
                  {/* input — ПЕРЕД кружком (див. _color-picker.css) */}
                  <input
                    className="color-radio-input"
                    type="radio"
                    name="registrationColor"
                    value={option.value}
                    checked={color === option.value}
                    disabled={disabled}
                    onChange={() => onChange({ color: option.value })}
                    aria-label={option.label}
                  />
                  <span className="color-radio-swatch" aria-hidden="true" />
                </label>
              ))}
            </div>
          </div>
        </details>

        <label className="app-switch-row">
          <Italic size={18} />
          <span>Курсив</span>
          <span className="form-check form-switch ms-auto mb-0">
            <input
              type="checkbox"
              role="switch"
              className="form-check-input"
              checked={italic}
              disabled={disabled}
              onChange={(e) => onChange({ italic: e.target.checked })}
            />
          </span>
        </label>

        <label className="app-switch-row">
          <Bold size={18} />
          <span>Жирний текст</span>
          <span className="form-check form-switch ms-auto mb-0">
            <input
              type="checkbox"
              role="switch"
              className="form-check-input"
              checked={bold}
              disabled={disabled}
              onChange={(e) => onChange({ bold: e.target.checked })}
            />
          </span>
        </label>

      </div>
    </div>
  );
}
