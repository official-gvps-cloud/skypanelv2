export const BASE_TAX_COUNTRIES = [
  { value: "*", label: "Default (*)" },
  { value: "US", label: "United States" },
  { value: "GB", label: "United Kingdom" },
  { value: "CA", label: "Canada" },
  { value: "AU", label: "Australia" },
  { value: "DE", label: "Germany" },
  { value: "FR", label: "France" },
  { value: "IE", label: "Ireland" },
  { value: "NL", label: "Netherlands" },
  { value: "IN", label: "India" },
  { value: "SG", label: "Singapore" },
  { value: "JP", label: "Japan" },
] as const;

export function mergeTaxCountries(extra: string[] = []): { value: string; label: string }[] {
  const labels = new Map<string, string>(
    BASE_TAX_COUNTRIES.map((country) => [country.value, country.label]),
  );
  for (const raw of extra) {
    const value = String(raw ?? "").trim().toUpperCase();
    if (value === "*" || /^[A-Z]{2}$/.test(value)) {
      if (!labels.has(value)) labels.set(value, value);
    }
  }
  return Array.from(labels.entries()).map(([value, label]) => ({ value, label }));
}
