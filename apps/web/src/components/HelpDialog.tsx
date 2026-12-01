import { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";

const HELP_EVENT = "fms:open-help";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

export function HelpButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(HELP_EVENT))}
      className="flex h-9 w-9 items-center justify-center rounded-md border border-base-700 bg-base-900 text-ink-300 transition-colors hover:border-base-600 hover:text-ink-100"
      aria-label="Help and keyboard shortcuts"
      title="Help and keyboard shortcuts (?)"
    >
      <span className="font-display text-sm font-semibold">?</span>
    </button>
  );
}

export default function HelpDialog() {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useFocusTrap(open, dialogRef, {
    initialFocusRef: closeRef,
    onEscape: () => setOpen(false),
  });

  useEffect(() => {
    function show() {
      setOpen(true);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key === "?" && !isTypingTarget(event.target)) {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener(HELP_EVENT, show);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener(HELP_EVENT, show);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/70 p-4 pt-[10vh]" onMouseDown={() => setOpen(false)}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-lg rounded-xl border border-base-700 bg-base-900 p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-brand">Platform help</div>
            <h2 id="help-title" className="mt-1 text-lg font-semibold text-ink-100">
              Move around the platform
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-base-600 px-1.5 py-0.5 text-[11px] text-ink-500 hover:text-ink-100"
          >
            Esc
          </button>
        </div>

        <div className="mt-4 space-y-2 text-sm">
          {[
            ["Ctrl / ⌘ + K", "Open platform search and quick actions"],
            ["↑ / ↓", "Move through search results"],
            ["Enter", "Open the selected result or run an action"],
            ["Esc", "Close search, notifications, menus and dialogs"],
            ["?", "Open this help panel"],
            ["Tab", "Move focus; use the skip link to jump to page content"],
          ].map(([keys, description]) => (
            <div key={keys} className="flex items-center justify-between gap-4 border-b border-base-800 py-1.5 last:border-0">
              <span className="text-ink-300">{description}</span>
              <kbd className="shrink-0 rounded border border-base-600 bg-base-950 px-1.5 py-0.5 font-data text-[11px] text-ink-300">
                {keys}
              </kbd>
            </div>
          ))}
        </div>

        <p className="mt-4 text-xs text-ink-500">
          Search covers the vehicles, devices, drivers, fuel cards, exceptions and pages your role can access. Quick
          actions are permission-gated and high-risk device commands ask for confirmation.
        </p>

        <div className="mt-5 flex justify-end">
          <button type="button" className="btn-primary" onClick={() => setOpen(false)}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
