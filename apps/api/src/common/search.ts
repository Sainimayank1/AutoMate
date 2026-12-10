/** Prisma's `contains` is a LIKE pattern: escaped, `%`, `_` and `\` are searched for as typed. */
export const literal = (text: string) => text.replace(/[\\%_]/g, "\\$&");
