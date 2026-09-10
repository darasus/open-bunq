/**
 * Fixed colour per category so a category never changes hue between charts or filters.
 * The eight most common spending categories take the eight validated categorical slots;
 * the long tail shares neutral greys and relies on its label (identity is never colour-alone).
 */
const SLOT_COLORS: Record<string, string> = {
  groceries: '#2a78d6',
  dining: '#eb6834',
  transport: '#1baf7a',
  housing: '#eda100',
  shopping: '#e87ba4',
  subscriptions: '#008300',
  utilities: '#4a3aa7',
  insurance: '#e34948'
}
const NEUTRALS = ['#8a8a86', '#a5a5a1', '#6f6f6b', '#bdbdb8', '#55554f', '#cfcfcb']

export function categoryColor(id: string): string {
  if (SLOT_COLORS[id]) return SLOT_COLORS[id]
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return NEUTRALS[hash % NEUTRALS.length]
}
