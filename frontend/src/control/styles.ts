import type { CSSProperties } from 'react';
import { ds } from '../design-system/ds';

export const smallInput: CSSProperties = {
  boxSizing: 'border-box',
  padding: '7px 9px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 13,
};
