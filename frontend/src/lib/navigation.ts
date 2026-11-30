import { NavigateFunction } from 'react-router-dom';

/**
 * Navigate back to the exact previous route in React Router history when available,
 * falling back to `fallbackPath` only if opened directly with no in-app history.
 */
export function navigateBack(navigate: NavigateFunction, fallbackPath = '/dashboard'): void {
  const hasAppHistory =
    typeof window !== 'undefined' &&
    typeof window.history?.state?.idx === 'number' &&
    window.history.state.idx > 0;

  if (hasAppHistory) {
    navigate(-1);
    return;
  }

  navigate(fallbackPath, { replace: true });
}
