import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
const ICONS = {
  success: 'fa-circle-check',
  error: 'fa-circle-exclamation',
  warning: 'fa-triangle-exclamation',
  info: 'fa-circle-info',
};
const FeedbackContext = createContext(null);
export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const seq = useRef(0);
  const toast = useCallback((message, type = 'info') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, type, message }]);
    const life = type === 'error' || type === 'warning' ? 7000 : 4500;
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x))), life);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), life + 250);
  }, []);
  const confirm = useCallback((options) => new Promise((resolve) => setDialog({ ...options, resolve })), []);
  const close = (value) => {
    dialog?.resolve(value);
    setDialog(null);
  };
  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type} ${t.leaving ? 'out' : ''}`} role="status">
            <i className={`fa-solid ${ICONS[t.type]}`} />
            <div>{t.message}</div>
          </div>
        ))}
      </div>
      {dialog && (
        <Modal
          open
          size="sm"
          onClose={() => close(false)}
          title={dialog.title}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => close(false)}>
                Cancel
              </button>
              <button
                className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => close(true)}
                autoFocus
              >
                {dialog.confirmLabel ?? 'Confirm'}
              </button>
            </>
          }
        >
          {dialog.danger !== false && (
            <div
              className="confirm-icon"
              style={dialog.danger ? undefined : { background: 'var(--primary-soft)', color: 'var(--primary)' }}
            >
              <i
                className={`fa-solid ${dialog.icon ?? (dialog.danger ? 'fa-triangle-exclamation' : 'fa-circle-question')}`}
              />
            </div>
          )}
          <div className="text-2">{dialog.message}</div>
        </Modal>
      )}
    </FeedbackContext.Provider>
  );
}
export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider');
  return ctx;
}
export function Modal({ open, title, onClose, children, footer, size = 'md', headerExtra }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="modal open"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`modal-dialog ${size === 'md' ? '' : size}`}>
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          {headerExtra}
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
