import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@app/ui/styles.css";
import "./styles.css";
import "./theme.css";
import "./premium.css";
import "./onboarding.css";
import "./polish.css";
import "./growth.css";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* offline shell is a progressive enhancement */
    });
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
