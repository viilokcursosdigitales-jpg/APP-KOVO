import { useAuth } from '../auth/AuthContext';

/** Solo el dueño y los administradores guardan cambios en Marketing. */
export function useCanEdit() {
  const { roleTier } = useAuth();
  return roleTier === 'owner' || roleTier === 'admin';
}
