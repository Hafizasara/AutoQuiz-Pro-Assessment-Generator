import { useEffect, useRef } from 'react';
import type React from 'react';

type DismissCallback = () => void;

const escapeStack: Array<{ id: number; callback: DismissCallback }> = [];
let nextStackId = 1;
let listenerAttached = false;

function handleGlobalEscapeKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.stopPropagation();
  top.callback();
}

function ensureGlobalEscapeListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', handleGlobalEscapeKey);
  listenerAttached = true;
}

/**
 * Registers a modal/drawer/detail-card close handler on a LIFO Escape stack.
 * Pressing Escape closes ONLY the topmost open overlay.
 */
export function useEscapeDismiss(isOpen: boolean, onClose: DismissCallback) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    ensureGlobalEscapeListener();
    const id = nextStackId++;
    escapeStack.push({ id, callback: () => closeRef.current() });
    return () => {
      const idx = escapeStack.findIndex((item) => item.id === id);
      if (idx !== -1) escapeStack.splice(idx, 1);
    };
  }, [isOpen]);
}

/**
 * Handles click-outside backdrop dismissal safely:
 * closes only when both mousedown and click originated on the backdrop itself,
 * so dragging to select text inside a modal and releasing outside won't close it.
 */
export function handleOverlayBackdropClick(
  e: React.MouseEvent<HTMLElement>,
  onClose: DismissCallback
) {
  if (e.target === e.currentTarget) {
    onClose();
  }
}

export function useBackdropDismiss(onClose: DismissCallback) {
  const mouseDownOnBackdropRef = useRef(false);
  return {
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
      mouseDownOnBackdropRef.current = e.target === e.currentTarget;
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) {
        onClose();
      }
      mouseDownOnBackdropRef.current = false;
    },
  };
}
