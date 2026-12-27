const COLUMNS = new Set([
  "kids", "drinking", "smoking", "exercise", "diet", "chronotype",
  "education", "religion", "politics", "ethnicity", "languages", "zodiac",
]);

/** Build the same OR-within / AND-across preference constraints for both
 * discovery and advanced search. Column names are restricted to this list. */
export function discoveryPreferenceFilters(raw: string): { clauses: string[]; params: string[] } {
  const grouped = new Map<string, string[]>();
  for (const tag of raw.split(",").slice(0, 40)) {
    const [column, ...rest] = tag.split(":");
    const value = rest.join(":").trim();
    if (!COLUMNS.has(column) || !/^[a-z0-9_]+$/i.test(value)) continue;
    const values = grouped.get(column) || [];
    if (!values.includes(value)) values.push(value);
    grouped.set(column, values);
  }
  const clauses: string[] = [], params: string[] = [];
  for (const [column, values] of grouped) {
    if (column === "languages") {
      clauses.push(`(${values.map(() => "p.languages LIKE ? ESCAPE '\\'").join(" OR ")})`);
      params.push(...values.map((value) => `%"${value.replace(/[\\%_]/g, "\\$&")}"%`));
    } else {
      clauses.push(`p.${column} IN (${values.map(() => "?").join(", ")})`);
      params.push(...values);
    }
  }
  return { clauses, params };
}
