// Makes user text safe inside a search pattern.
// Example: "." or "*" are treated as normal letters, so they cannot break the search.
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");