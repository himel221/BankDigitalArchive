import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { takeFlash, useAuth } from '../auth/AuthContext';
import { useFeedback } from './Feedback';

/** Shows a message carried across a navigation (e.g. "Welcome back") once the signed-in app is on screen. */
export function FlashToast() {
  const { me } = useAuth();
  const { toast } = useFeedback();
  const location = useLocation();
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!me || location.pathname === '/login') return;
    const flash = takeFlash();
    if (flash && shown.current !== flash.message) {
      shown.current = flash.message;
      toast(flash.message, flash.type);
    }
  }, [me, location.pathname, toast]);
  return null;
}
