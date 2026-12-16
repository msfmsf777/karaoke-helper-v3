import { createRoot, Root } from 'react-dom/client';
import AppDialogView, { AppConfirmOptions, DialogRequest } from './AppDialogView';

export type { AppConfirmOptions };

/**
 * In-app replacements for window.confirm and window.alert. They follow the app's palette and language, where the
 * Windows dialogs don't. Esc cancels; Enter confirms, except on a dangerous confirm (delete, remove), where the
 * focus starts on Cancel so Enter can't delete by accident.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const queue: DialogRequest[] = [];
let nextId = 1;

function render(): void {
    if (!host) {
        host = document.createElement('div');
        host.setAttribute('data-app-dialog-host', '');
        document.body.appendChild(host);
        root = createRoot(host);
    }
    const current = queue[0];
    root!.render(current ? <AppDialogView key={current.id} request={current} onDone={finish} /> : null);
}

function finish(ok: boolean): void {
    const done = queue.shift();
    render();
    done?.resolve(ok);
}

function open(message: string, kind: DialogRequest['kind'], options: AppConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
        queue.push({ id: nextId++, message, kind, options, resolve });
        if (queue.length === 1) render();
    });
}

/** Ask a yes/no question. Resolves true when the user confirms. */
export function appConfirm(message: string, options: AppConfirmOptions = {}): Promise<boolean> {
    return open(message, 'confirm', options);
}

/** Show a message with a single Close button. */
export function appAlert(message: string): Promise<void> {
    return open(message, 'alert', {}).then(() => undefined);
}
