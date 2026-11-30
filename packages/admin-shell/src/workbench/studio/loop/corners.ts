/** How round a theme's buttons read: the Brand step says it in words, never as a raw radius. */
export type CornerShape = 'square' | 'slight' | 'rounded' | 'very' | 'round';

/** From the control radius in px. At 20 or more a 40 to 44 px button is a pill. */
export function cornerShape(radius: number): CornerShape {
  if (radius <= 0) return 'square';
  if (radius <= 4) return 'slight';
  if (radius <= 12) return 'rounded';
  if (radius < 20) return 'very';
  return 'round';
}
