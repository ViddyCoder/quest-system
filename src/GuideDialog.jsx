import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faXmark } from "@fortawesome/free-solid-svg-icons";

// The guide (src/quest-system.md) and its Markdown renderer load on first open, so they stay
// out of the main bundle. The service worker precaches them, so the guide also works offline.
async function loadGuideHtml() {
  const [{ marked }, { default: markdown }] = await Promise.all([
    import("marked"),
    import("./quest-system.md?raw"),
  ]);
  // The guide is this project's own file, so its HTML is trusted.
  return marked.parse(markdown);
}

// A modal with "The Quest System" guide. Closes with the × button, Escape or a click outside.
export default function GuideDialog({ open, onClose }) {
  const dialogRef = useRef(null);
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector(".guide-body")?.scrollTo(0, 0);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (open && !html) {
      loadGuideHtml()
        .then(setHtml)
        .catch(() => setError("The guide could not be loaded. Check your connection and try again."));
    }
  }, [open, html]);

  return (
    <dialog
      ref={dialogRef}
      className="guide-dialog"
      aria-label="The Quest System guide"
      onClose={onClose}
      // The dialog has no padding and .guide-body fills it, so only a click on the backdrop
      // lands on the dialog element itself.
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="guide-body">
        <button
          className="guide-close map-cell-icon-button"
          type="button"
          aria-label="Close guide"
          title="Close"
          onClick={onClose}
        >
          <FontAwesomeIcon icon={faXmark} />
        </button>
        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : html ? (
          <div className="guide-content" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <p className="guide-loading">Loading the guide…</p>
        )}
      </div>
    </dialog>
  );
}
