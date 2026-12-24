export interface CreatableSelectState {
  normalizedOptions: string[];
  filteredOptions: string[];
  trimmedInput: string;
  exactMatch: string | null;
  canCreate: boolean;
}

/**
 * Derive normalized options, case-insensitive substring matches, exact match detection,
 * and inline-create eligibility for a creatable select combobox.
 */
export function getCreatableSelectState(
  options: readonly string[],
  inputValue: string
): CreatableSelectState {
  const seenLower = new Set<string>();
  const normalizedOptions: string[] = [];

  for (const rawOption of options) {
    const trimmed = rawOption.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    normalizedOptions.push(trimmed);
  }

  const trimmedInput = inputValue.trim();
  if (!trimmedInput) {
    return {
      normalizedOptions,
      filteredOptions: [...normalizedOptions],
      trimmedInput: '',
      exactMatch: null,
      canCreate: false,
    };
  }

  const inputLower = trimmedInput.toLowerCase();
  const filteredOptions = normalizedOptions.filter((opt) =>
    opt.toLowerCase().includes(inputLower)
  );
  const exactMatch =
    normalizedOptions.find((opt) => opt.toLowerCase() === inputLower) ?? null;

  return {
    normalizedOptions,
    filteredOptions,
    trimmedInput,
    exactMatch,
    canCreate: exactMatch === null,
  };
}
