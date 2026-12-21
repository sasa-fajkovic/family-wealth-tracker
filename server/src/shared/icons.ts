export const iconIds = [
  'house', 'key', 'bolt', 'water', 'heat', 'wifi', 'phone', 'tv', 'radio', 'tools', 'sofa', 'trash',
  'basket', 'utensils', 'bread', 'coffee', 'shopping', 'shirt', 'scissors', 'heart', 'baby', 'book', 'pets', 'health', 'medicine', 'fitness', 'gift', 'flowers',
  'car', 'fuel', 'bus', 'train', 'bike', 'plane', 'travel', 'beach',
  'briefcase', 'banknote', 'bank', 'card', 'wallet', 'receipt', 'savings', 'invest', 'insurance', 'emergency', 'repeat', 'coins',
  'movie', 'music', 'games', 'tickets', 'camera', 'laptop', 'cloud', 'tag',
] as const

export type IconId = typeof iconIds[number]
