/** Transient notifications. */
export type ToastKind = 'info' | 'error' | 'success';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

let sequence = 0;

class Toasts {
  items = $state<Toast[]>([]);

  push(kind: ToastKind, message: string, durationMs = kind === 'error' ? 9000 : 4500): void {
    const id = ++sequence;
    this.items = [...this.items, { id, kind, message }];
    setTimeout(() => this.dismiss(id), durationMs);
  }

  dismiss(id: number): void {
    this.items = this.items.filter((toast) => toast.id !== id);
  }
}

export const toasts = new Toasts();
export const notify = (message: string) => toasts.push('info', message);
export const notifyError = (message: string) => toasts.push('error', message);
export const notifySuccess = (message: string) => toasts.push('success', message);

/**
 * How many native modal dialogs are open. A dialog renders its own toast copy
 * inside itself (dialogs live in the browser's top layer, above any page
 * z-index, so a page-level toast would hide behind the backdrop). The page-level
 * copy in Toasts.svelte hides while any dialog is open — otherwise a toast
 * exists twice and the page copy peeks out around the dialog.
 */
export const openDialogs = $state({ count: 0 });
