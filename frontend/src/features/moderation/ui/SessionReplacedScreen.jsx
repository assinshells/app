/**
 * SessionReplacedScreen — показується, коли той самий акаунт відкрито
 * в іншому браузері/вкладці і сервер витіснив це з'єднання (одна
 * активна сесія на акаунт, див. backend/src/sockets/singleSession.js).
 */
export function SessionReplacedScreen({ onReclaim, onLogout }) {
  return (
    <div className="flex items-center justify-center h-screen text-center p-6">
      <div>
        <h4 className="mb-4">Чат відкрито в іншому місці</h4>
        <p className="text-(--ui-secondary-color) mb-4">
          Ваш акаунт увійшов у чат з іншого браузера або вкладки. Одночасно
          можна користуватися чатом лише з одного місця.
        </p>
        <button type="button" className="btn btn-primary font-bold me-2" onClick={onReclaim}>
          Використовувати тут
        </button>
        {onLogout && (
          <button type="button" className="btn btn-outline-secondary font-bold" onClick={onLogout}>
            Вийти з акаунту
          </button>
        )}
      </div>
    </div>
  );
}
