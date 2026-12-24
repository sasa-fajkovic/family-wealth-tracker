// Convert a human-readable name into a URL-safe slug used as an entity id.
// MODEL-01 / MODEL-02: ids are immutable after create.
export function toSlug(name: string): string {
  return name.toLowerCase().replace(/đ/g, 'd').replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
