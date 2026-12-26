import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "simplebar-react/dist/simplebar.min.css";
import "@app/styles/tailwind.css";

import App from "@app/App.jsx";
import { initTheme } from "@shared/lib/theme.js";
import { initUiControls } from "@shared/lib/uiControls.js";

initTheme();
initUiControls();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
