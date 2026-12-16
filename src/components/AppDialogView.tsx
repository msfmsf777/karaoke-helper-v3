import React, { useEffect, useRef } from 'react';
import i18n from '../i18n';

export interface AppConfirmOptions {
    /** Text of the confirm button. Defaults to "Confirm". */
    confirmLabel?: string;
    /** Red confirm button, focus on Cancel. For deleting or removing things. */
    danger?: boolean;
}

export interface DialogRequest {
    id: number;
    message: string;
    kind: 'confirm' | 'alert';
    options: AppConfirmOptions;
    resolve: (ok: boolean) => void;
}

/** The dialog drawn by appConfirm / appAlert (see AppDialog.tsx). */
const AppDialogView: React.FC<{ request: DialogRequest; onDone: (ok: boolean) => void }> = ({ request, onDone }) => {
    const { message, kind, options } = request;
    const t = i18n.t.bind(i18n);
    const confirmRef = useRef<HTMLButtonElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        (options.danger ? cancelRef.current : confirmRef.current)?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onDone(kind === 'alert');
            }
        };
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('keydown', onKey, true);
            previous?.focus?.();
        };
    }, [kind, onDone, options.danger]);

    const button: React.CSSProperties = {
        padding: '7px 14px',
        borderRadius: '8px',
        cursor: 'pointer',
        fontSize: '13px',
    };

    return (
        <div className="kh-backdrop"
            onClick={() => onDone(kind === 'alert')}
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.6)',
                zIndex: 20000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            <div className="kh-dialog"
                role={kind === 'alert' ? 'alertdialog' : 'dialog'}
                aria-modal="true"
                aria-describedby="app-dialog-message"
                data-testid="app-dialog"
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--n-2a2a2a)',
                    padding: '20px',
                    borderRadius: '12px',
                    border: '1px solid var(--n-444444)',
                    minWidth: '340px',
                    maxWidth: '460px',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                    fontFamily: 'var(--font-family)',
                }}
            >
                <p
                    id="app-dialog-message"
                    style={{ margin: '0 0 20px', color: 'var(--n-dddddd)', fontSize: '13.5px', lineHeight: 1.55, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}
                >
                    {message}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                    {kind === 'confirm' && (
                        <button
                            ref={cancelRef}
                            type="button"
                            onClick={() => onDone(false)}
                            style={{ ...button, background: 'transparent', border: '1px solid var(--n-555555)', color: 'var(--n-cccccc)' }}
                        >
                            {t('common.cancel')}
                        </button>
                    )}
                    <button
                        ref={confirmRef}
                        type="button"
                        onClick={() => onDone(true)}
                        style={{
                            ...button,
                            border: 'none',
                            fontWeight: 700,
                            background: options.danger ? '#e5484d' : 'var(--accent-color)',
                            color: options.danger ? 'var(--n-ffffff)' : 'var(--n-000000)',
                        }}
                    >
                        {kind === 'alert' ? t('common.close') : options.confirmLabel ?? t('common.confirm')}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AppDialogView;
