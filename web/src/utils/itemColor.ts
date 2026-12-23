export function itemColor(item?: { icon_color?: string | null }, category?: { color: string }) {
  return item?.icon_color || category?.color
}
