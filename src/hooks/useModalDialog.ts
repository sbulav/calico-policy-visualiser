import { useCallback, useEffect, useRef } from 'react';

/**
 * Modal `<dialog>` behavior for a component that is mounted only while open.
 *
 * Opens the dialog with `showModal()` on mount. On unmount it closes the
 * dialog and moves focus back to the element that had it before.
 * Escape and backdrop clicks call `onClose`. A click counts as a backdrop
 * click only when the press and release both land on the dialog element
 * itself, so a text selection dragged out of an input does not close it.
 * The dialog's content must fill the dialog box for this to work.
 */
export function useModalDialog(onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOnBackdropRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();

    return () => {
      if (dialog.open) dialog.close();
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDialogElement>) => {
    pressedOnBackdropRef.current = e.target === e.currentTarget;
  }, []);

  const handleClick = useCallback((e: React.MouseEvent<HTMLDialogElement>) => {
    const pressedOnBackdrop = pressedOnBackdropRef.current;
    pressedOnBackdropRef.current = false;
    if (pressedOnBackdrop && e.target === e.currentTarget) {
      onClose();
    }
  }, [onClose]);

  const handleCancel = useCallback((e: React.SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    onClose();
  }, [onClose]);

  return {
    dialogProps: {
      ref: dialogRef,
      onPointerDown: handlePointerDown,
      onClick: handleClick,
      onCancel: handleCancel,
    },
  };
}
