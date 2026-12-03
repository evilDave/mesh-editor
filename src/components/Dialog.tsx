import { createContext, use, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface DialogProps {
  title: ReactNode;
  /** Names the dialog for screen readers when the title alone doesn't */
  label?: string;
  className?: string;
  /** Buttons beside the title, before the close button */
  headerActions?: ReactNode;
  /** Buttons along the bottom. Dialogs that have them get no close button in the header. */
  buttons?: ReactNode;
  /** Escape, a click outside and the close button all call this; the owner then stops rendering the dialog */
  onClose: () => void;
  children?: ReactNode;
}

/**
 * A modal dialog on the native <dialog> element. showModal puts it above everything and makes the rest of the page
 * inert, so focus stays inside. Focus starts on the element marked data-autofocus, if any, so Enter presses it.
 */
export function Dialog({ title, label, className, headerActions, buttons, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  // A layout effect, so the dialog is never painted before it is modal. Removing it from the page closes it.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  // Clicks on the backdrop land on the dialog element itself, outside its box
  const outside = (event: React.MouseEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return (
      event.target === ref.current &&
      (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
    );
  };

  return (
    <dialog
      ref={ref}
      className={className ? `dialog ${className}` : 'dialog'}
      aria-label={label}
      // Keep the dialog open until the owner stops rendering it
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Browsers may close it anyway, e.g. Chrome after repeated Escapes
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      // Only a click that also started outside, so dragging out of a text selection doesn't close it
      onPointerDown={(event) => (pressedOutsideRef.current = outside(event))}
      onClick={(event) => {
        if (pressedOutsideRef.current && outside(event)) onClose();
      }}
    >
      <header className="panel-header">
        <h2>{title}</h2>
        <div className="button-row">
          {headerActions}
          {!buttons && (
            <button type="button" className="icon-button" title="Close" onClick={onClose}>
              ×
            </button>
          )}
        </div>
      </header>
      {children}
      {buttons && <div className="dialog-buttons">{buttons}</div>}
    </dialog>
  );
}

interface MessageOptions {
  title: string;
  message: ReactNode;
  /** Label of the button that accepts: OK by default */
  confirmLabel?: string;
  /** Shows the accepting button in red, for actions that lose work */
  danger?: boolean;
}

interface Dialogs {
  /** Asks a question with Cancel and an accepting button; resolves to true only if it was accepted */
  confirm: (options: MessageOptions) => Promise<boolean>;
  /** Shows a message with one button; resolves when it is dismissed */
  alert: (options: MessageOptions) => Promise<void>;
}

const DialogsContext = createContext<Dialogs | null>(null);

/** The dialogs app code uses instead of window.confirm and window.alert */
export function useDialogs(): Dialogs {
  const dialogs = use(DialogsContext);
  if (!dialogs) throw new Error('useDialogs needs a DialogProvider');
  return dialogs;
}

interface Request extends MessageOptions {
  id: number;
  cancellable: boolean;
}

/** Shows one message dialog at a time for useDialogs; a new request cancels the one before */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const resolveRef = useRef<((accepted: boolean) => void) | null>(null);
  const nextIdRef = useRef(0);

  const answer = useCallback((accepted: boolean) => {
    resolveRef.current?.(accepted);
    resolveRef.current = null;
    setRequest(null);
  }, []);

  const dialogs = useMemo<Dialogs>(() => {
    const show = (options: MessageOptions, cancellable: boolean) =>
      new Promise<boolean>((resolve) => {
        resolveRef.current?.(false);
        resolveRef.current = resolve;
        setRequest({ ...options, cancellable, id: nextIdRef.current++ });
      });
    return {
      confirm: (options) => show(options, true),
      alert: (options) => show(options, false).then(() => undefined),
    };
  }, []);

  return (
    <DialogsContext value={dialogs}>
      {children}
      {request && (
        <Dialog
          // A new request gets a fresh dialog, so focus starts on its button again
          key={request.id}
          title={request.title}
          className="message-dialog"
          onClose={() => answer(false)}
          buttons={
            <>
              {request.cancellable && (
                <button type="button" onClick={() => answer(false)}>
                  Cancel
                </button>
              )}
              <button
                type="button"
                className={request.danger ? 'danger' : 'primary'}
                data-autofocus
                onClick={() => answer(true)}
              >
                {request.confirmLabel ?? 'OK'}
              </button>
            </>
          }
        >
          <p className="dialog-message">{request.message}</p>
        </Dialog>
      )}
    </DialogsContext>
  );
}
