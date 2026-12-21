// Scripts that run inside the CRM page. They are plain strings because the server is
// type-checked without the DOM library, so that no server code can reach for `document`.
// Each one is an expression; values that vary are passed through JSON.stringify by the caller.

/**
 * Installs the visible cursor and the highlight box. Runs before the page's own scripts on every
 * document (the context has `bypassCSP`, which the demo's Content Security Policy would
 * otherwise forbid). Both elements hang off <html>, so the application re-rendering <body>
 * does not remove them.
 */
export const OVERLAY_SCRIPT = `(() => {
  if (window.__agentOverlay) {
    return;
  }
  const make = (css) => {
    const element = document.createElement("div");
    element.setAttribute("aria-hidden", "true");
    element.style.cssText =
      "position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;" + css;
    return element;
  };
  let cursor = null;
  let ring = null;
  let ringTimer = 0;
  const ensure = () => {
    if (!cursor) {
      cursor = make(
        "width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;" +
          "background:rgba(255,90,0,0.35);border:2px solid #ff5a00;" +
          "box-shadow:0 0 0 4px rgba(255,90,0,0.15);" +
          "transition:transform 0.3s ease-out;transform:translate(640px,400px)",
      );
      ring = make(
        "border:3px solid #ff5a00;border-radius:6px;box-shadow:0 0 0 4px rgba(255,90,0,0.25);" +
          "transition:opacity 0.3s;opacity:0",
      );
    }
    if (!cursor.isConnected) {
      document.documentElement.append(ring, cursor);
    }
  };
  window.__agentOverlay = {
    move(x, y) {
      ensure();
      cursor.style.transform = "translate(" + x + "px," + y + "px)";
    },
    highlight(x, y, width, height, milliseconds) {
      ensure();
      ring.style.transform = "translate(" + (x - 4) + "px," + (y - 4) + "px)";
      ring.style.width = width + 8 + "px";
      ring.style.height = height + 8 + "px";
      ring.style.opacity = "1";
      clearTimeout(ringTimer);
      ringTimer = setTimeout(() => {
        ring.style.opacity = "0";
      }, milliseconds);
    },
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ensure);
  } else {
    ensure();
  }
})()`;

/**
 * What EspoCRM did after Save was clicked: the record view, its duplicate dialog, or a
 * validation message. False while none of the three is on screen yet.
 */
export const SAVE_OUTCOME_SCRIPT = `(() => {
  const text = (root, selector) => {
    const element = root.querySelector(selector);
    return element && element.textContent ? element.textContent.trim() : "";
  };
  const view = /^#Contact\\/view\\/([A-Za-z0-9]{1,24})$/.exec(window.location.hash);
  if (view) {
    return { kind: "saved", id: view[1] };
  }
  const rows = [...document.querySelectorAll(".modal-dialog tr[data-id]")];
  if (rows.length > 0 && document.querySelector('.modal-dialog button[data-name="cancel"]')) {
    return {
      kind: "duplicate",
      message: text(document, ".modal-dialog .modal-body h4"),
      existing: rows.map((row) => ({
        id: row.getAttribute("data-id") || "",
        name: text(row, 'td[data-name="name"]'),
        account: text(row, 'td[data-name="account"]'),
        email: text(row, 'td[data-name="emailAddress"]'),
      })),
    };
  }
  const message = text(document, ".popover .popover-content");
  if (message !== "") {
    return {
      kind: "validation",
      message,
      fields: [...document.querySelectorAll(".record .cell.has-error")].map(
        (cell) => cell.getAttribute("data-name") || "",
      ),
    };
  }
  return false;
})()`;

/** Removes validation popovers left from an earlier attempt, so a new one is not mistaken. */
export const CLEAR_POPOVERS_SCRIPT = `document.querySelectorAll(".popover").forEach((popover) => popover.remove())`;

export function moveCursorScript(x: number, y: number): string {
  return `window.__agentOverlay && window.__agentOverlay.move(${Math.round(x)}, ${Math.round(y)})`;
}

export function highlightScript(
  box: { x: number; y: number; width: number; height: number },
  milliseconds: number,
): string {
  const values = [box.x, box.y, box.width, box.height, milliseconds].map(Math.round).join(", ");
  return `window.__agentOverlay && window.__agentOverlay.highlight(${values})`;
}

export function setHashScript(hash: string): string {
  return `window.location.hash = ${JSON.stringify(hash)}`;
}
