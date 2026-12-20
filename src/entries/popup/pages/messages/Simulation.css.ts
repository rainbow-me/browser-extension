import { keyframes, style } from '@vanilla-extract/css';

const fade = keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

export const reveal = style({
  animation: `${fade} 180ms ease-out`,
  '@media': { '(prefers-reduced-motion: reduce)': { animation: 'none' } },
});

export const row = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  width: '100%',
  whiteSpace: 'nowrap',
});

export const label = style({
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  gap: 12,
});

export const iconSlot = style({
  display: 'grid',
  placeItems: 'center',
  width: 16,
  height: 16,
  flexShrink: 0,
});

export const quote = style([reveal, { width: 0, flexGrow: 1 }]);

export const asset = style({
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
  gap: 6,
});
