/**
 * Fixed colour per category so a category never changes hue between charts or filters.
 * The eight most common spending categories take eight distinct hues tuned for dark surfaces;
 * the long tail shares neutral greys and relies on its label (identity is never colour-alone).
 */
const SLOT_COLORS: Record<string, string> = {
  groceries: '#3ee0d3',
  dining: '#ff6b6b',
  transport: '#5b8cff',
  housing: '#ffc857',
  shopping: '#f47bd0',
  subscriptions: '#b28cff',
  utilities: '#7ce38b',
  insurance: '#ff9b4a'
}
const NEUTRALS = ['#8a90a3', '#a3a9bb', '#6f7589', '#bcc1d0', '#585e72', '#cdd1dc']

export function categoryColor(id: string): string {
  if (SLOT_COLORS[id]) return SLOT_COLORS[id]
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return NEUTRALS[hash % NEUTRALS.length]
}
