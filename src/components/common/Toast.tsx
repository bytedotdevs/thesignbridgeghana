import React from 'react';
import { X } from 'lucide-react';
import { useFavorites } from '../../context/FavoritesContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useFavorites();
  return (
    <div className="toasts" role="status">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast on-dark toast-${toast.type}`}>
          <span>{toast.text}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss message"
            onClick={() => dismissToast(toast.id)}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
};
