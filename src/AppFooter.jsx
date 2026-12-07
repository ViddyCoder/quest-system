import { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { APP_VERSION } from "./version";

// How often an open app asks the server for a newer version.
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

function checkForUpdate(registration) {
  if (registration && navigator.onLine) {
    registration.update().catch(() => {});
  }
}

// The app version, a "Check for updates" button and the update and offline prompts.
// The service worker (see VitePWA in vite.config.js) exists only in builds, so under
// `npm run dev` this shows just the version.
export default function AppFooter() {
  const registrationRef = useRef(null);
  const [canCheck, setCanCheck] = useState(false);
  // "", "checking", "downloading", "current" or "failed": the result of a manual check.
  const [checkStatus, setCheckStatus] = useState("");
  const [promptDismissed, setPromptDismissed] = useState(false);

  const {
    needRefresh: [updateReady],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) {
        return;
      }
      registrationRef.current = registration;
      setCanCheck(true);
      setInterval(() => checkForUpdate(registration), UPDATE_CHECK_INTERVAL);
    },
  });

  // An installed app is often resumed rather than reopened, so check when it comes back too.
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        checkForUpdate(registrationRef.current);
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  async function handleCheckForUpdate() {
    const registration = registrationRef.current;
    if (!registration) {
      return;
    }
    setCheckStatus("checking");
    try {
      await registration.update();
      // A newer version installs in the background, then shows the update prompt.
      setCheckStatus(registration.installing || registration.waiting ? "downloading" : "current");
    } catch {
      setCheckStatus("failed");
    }
  }

  // Quests are saved to the browser on every change, so reloading keeps them.
  function handleUpdate() {
    updateServiceWorker(true);
  }

  const statusMessage = updateReady
    ? ""
    : {
        checking: "Checking…",
        downloading: "Downloading the new version…",
        current: "You have the latest version.",
        failed: "Couldn't check for updates. Are you offline?",
      }[checkStatus] || "";

  return (
    <>
      <footer className="app-footer">
        <span>Quest Maker v{APP_VERSION}</span>
        {updateReady ? (
          <button className="app-footer-button" type="button" onClick={handleUpdate}>
            Update now
          </button>
        ) : (
          canCheck && (
            <button
              className="app-footer-button"
              type="button"
              disabled={checkStatus === "checking" || checkStatus === "downloading"}
              onClick={handleCheckForUpdate}
            >
              Check for updates
            </button>
          )
        )}
        <span className="app-footer-status" aria-live="polite">
          {statusMessage}
        </span>
      </footer>

      {updateReady && !promptDismissed && (
        <div className="app-toast" role="status">
          <span>A new version of Quest Maker is available.</span>
          <button className="app-toast-primary" type="button" onClick={handleUpdate}>
            Reload
          </button>
          <button
            className="app-toast-secondary"
            type="button"
            onClick={() => setPromptDismissed(true)}
          >
            Later
          </button>
        </div>
      )}
      {!updateReady && offlineReady && (
        <div className="app-toast" role="status">
          <span>Quest Maker is ready to work offline.</span>
          <button
            className="app-toast-secondary"
            type="button"
            onClick={() => setOfflineReady(false)}
          >
            OK
          </button>
        </div>
      )}
    </>
  );
}
