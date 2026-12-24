export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'select'
  | 'boolean'
  | 'url'
  | 'image';

export const ALLOWED_FIELD_TYPES: readonly FieldType[] = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'select',
  'boolean',
  'url',
  'image',
] as const;

export type StatusColor = 'stone' | 'amber' | 'emerald' | 'sky' | 'rose' | 'violet';

export const ALLOWED_STATUS_COLORS: readonly StatusColor[] = [
  'stone',
  'amber',
  'emerald',
  'sky',
  'rose',
  'violet',
] as const;

export interface StandardFieldCatalogEntry {
  key: string;
  label: string;
  fieldType: FieldType;
  isFilterable: boolean;
  showOnCard: boolean;
  suggestedHiddenFromGuests: boolean;
  defaultRequired?: boolean;
  defaultOptions?: string[];
  description: string;
}

export interface CollectionFieldDefinition {
  id?: string;
  fieldKey: string;
  catalogKey?: string | null;
  label: string;
  fieldType: FieldType;
  options: string[];
  isRequired: boolean;
  hiddenFromGuests: boolean;
  showOnCard: boolean;
  isFilterable: boolean;
  sortOrder: number;
}

export interface StatusLabelPreset {
  label: string;
  color: StatusColor;
  isDefault: boolean;
  tracksCompletionDate: boolean;
}

export interface CollectionPreset {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: StatusColor;
  fieldKeys: string[];
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  statusLabels: StatusLabelPreset[];
}

export const STANDARD_FIELD_CATALOG: readonly StandardFieldCatalogEntry[] = [
  {
    key: 'name',
    label: 'Name / Title',
    fieldType: 'text',
    isFilterable: false,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    defaultRequired: true,
    description: 'Primary item title shown on cards and lists.',
  },
  {
    key: 'cover',
    label: 'Cover Image',
    fieldType: 'image',
    isFilterable: false,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Photo upload or external cover image URL.',
  },
  {
    key: 'author',
    label: 'Author',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Book or publication author.',
  },
  {
    key: 'artist_or_band',
    label: 'Artist or Band',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Musician, band, or creator.',
  },
  {
    key: 'album_title',
    label: 'Album Title',
    fieldType: 'text',
    isFilterable: false,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Album or release name.',
  },
  {
    key: 'genre',
    label: 'Genre',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Genre or style tag.',
  },
  {
    key: 'group',
    label: 'Group / Category',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Shelf, series, or organizational group.',
  },
  {
    key: 'language',
    label: 'Language',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Original or edition language.',
  },
  {
    key: 'country',
    label: 'Country',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'Country of origin or pressing.',
  },
  {
    key: 'created_date',
    label: 'Created / Release Date',
    fieldType: 'date',
    isFilterable: false,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'Exact publication, release, or acquisition date.',
  },
  {
    key: 'year',
    label: 'Release Year',
    fieldType: 'number',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Four-digit release or publication year.',
  },
  {
    key: 'price',
    label: 'Price',
    fieldType: 'currency',
    isFilterable: false,
    showOnCard: true,
    suggestedHiddenFromGuests: true,
    description: 'Purchase price or valuation (suggested hidden from Guests).',
  },
  {
    key: 'description',
    label: 'Description',
    fieldType: 'textarea',
    isFilterable: false,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'Longer synopsis or summary.',
  },
  {
    key: 'min_players',
    label: 'Min Players',
    fieldType: 'number',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Minimum number of players.',
  },
  {
    key: 'max_players',
    label: 'Max Players',
    fieldType: 'number',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Maximum number of players.',
  },
  {
    key: 'avg_time_min',
    label: 'Average Time (Min)',
    fieldType: 'number',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Typical play time or runtime in minutes.',
  },
  {
    key: 'publisher',
    label: 'Publisher / Label',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'Book publisher, record label, or game studio.',
  },
  {
    key: 'format',
    label: 'Format',
    fieldType: 'text',
    isFilterable: true,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'Hardcover, 2xLP, Blu-ray, box edition, etc.',
  },
  {
    key: 'condition',
    label: 'Condition',
    fieldType: 'select',
    isFilterable: true,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    defaultOptions: ['Mint', 'Near Mint', 'Very Good', 'Good', 'Fair', 'Poor'],
    description: 'Physical condition grade.',
  },
  {
    key: 'isbn',
    label: 'ISBN / Catalog #',
    fieldType: 'text',
    isFilterable: false,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'ISBN, UPC, or label catalog number.',
  },
  {
    key: 'rating',
    label: 'Rating (1–5)',
    fieldType: 'number',
    isFilterable: true,
    showOnCard: true,
    suggestedHiddenFromGuests: false,
    description: 'Personal or household rating from 1 to 5.',
  },
  {
    key: 'notes',
    label: 'Notes',
    fieldType: 'textarea',
    isFilterable: false,
    showOnCard: false,
    suggestedHiddenFromGuests: true,
    description: 'Private household notes (suggested hidden from Guests).',
  },
  {
    key: 'link',
    label: 'Reference URL',
    fieldType: 'url',
    isFilterable: false,
    showOnCard: false,
    suggestedHiddenFromGuests: false,
    description: 'External link (Goodreads, Discogs, BGG, IMDb, etc.).',
  },
] as const;

export const STANDARD_FIELD_MAP = new Map<string, StandardFieldCatalogEntry>(
  STANDARD_FIELD_CATALOG.map((entry) => [entry.key, entry])
);

export const DYNAMIC_SELECT_FIELD_KEYS: ReadonlySet<string> = new Set([
  'genre',
  'language',
]);

export function isDynamicSelectField(
  field: Pick<CollectionFieldDefinition, 'fieldKey' | 'catalogKey' | 'fieldType'>
): boolean {
  if (field.fieldType !== 'text') return false;
  const effectiveKey = (field.catalogKey?.trim() || field.fieldKey).trim();
  return DYNAMIC_SELECT_FIELD_KEYS.has(effectiveKey);
}

export const COLLECTION_PRESETS: readonly CollectionPreset[] = [
  {
    id: 'books',
    name: 'Books Library',
    description: 'Track books, authors, genres, languages, and per-member reading progress.',
    icon: 'book-open',
    accentColor: 'amber',
    fieldKeys: ['name', 'cover', 'author', 'genre', 'language', 'year', 'publisher', 'isbn', 'price', 'description', 'notes'],
    statusTrackingEnabled: true,
    statusTrackerName: 'Reading Status',
    statusLabels: [
      { label: 'Not Read', color: 'stone', isDefault: true, tracksCompletionDate: false },
      { label: 'Reading Now', color: 'amber', isDefault: false, tracksCompletionDate: false },
      { label: 'Finished', color: 'emerald', isDefault: false, tracksCompletionDate: true },
    ],
  },
  {
    id: 'vinyls',
    name: 'Vinyl Records',
    description: 'Catalog artists, albums, pressings, genres, and condition.',
    icon: 'disc-3',
    accentColor: 'rose',
    fieldKeys: ['name', 'cover', 'artist_or_band', 'album_title', 'genre', 'year', 'country', 'format', 'condition', 'price', 'notes'],
    statusTrackingEnabled: false,
    statusTrackerName: 'Listening Status',
    statusLabels: [
      { label: 'Unplayed', color: 'stone', isDefault: true, tracksCompletionDate: false },
      { label: 'Spun', color: 'emerald', isDefault: false, tracksCompletionDate: true },
    ],
  },
  {
    id: 'board_games',
    name: 'Board Games',
    description: 'Filter by player count, playtime, category, and track who has played.',
    icon: 'dice-5',
    accentColor: 'emerald',
    fieldKeys: ['name', 'cover', 'group', 'min_players', 'max_players', 'avg_time_min', 'year', 'publisher', 'rating', 'price', 'description', 'notes'],
    statusTrackingEnabled: true,
    statusTrackerName: 'Play Status',
    statusLabels: [
      { label: 'Unplayed', color: 'stone', isDefault: true, tracksCompletionDate: false },
      { label: 'Played', color: 'emerald', isDefault: false, tracksCompletionDate: true },
      { label: 'Favorite', color: 'amber', isDefault: false, tracksCompletionDate: false },
    ],
  },
  {
    id: 'movies',
    name: 'Movies & Shows',
    description: 'Organize films and box sets with release year, format, and watch status.',
    icon: 'film',
    accentColor: 'violet',
    fieldKeys: ['name', 'cover', 'genre', 'year', 'avg_time_min', 'language', 'format', 'rating', 'description', 'link'],
    statusTrackingEnabled: true,
    statusTrackerName: 'Watch Status',
    statusLabels: [
      { label: 'To Watch', color: 'stone', isDefault: true, tracksCompletionDate: false },
      { label: 'Watching', color: 'sky', isDefault: false, tracksCompletionDate: false },
      { label: 'Watched', color: 'emerald', isDefault: false, tracksCompletionDate: true },
    ],
  },
  {
    id: 'blank',
    name: 'Start From Scratch',
    description: 'Begin with just Name and Cover, then toggle any fields you need.',
    icon: 'layers',
    accentColor: 'sky',
    fieldKeys: ['name', 'cover'],
    statusTrackingEnabled: false,
    statusTrackerName: 'Status',
    statusLabels: [
      { label: 'Wishlist', color: 'stone', isDefault: true, tracksCompletionDate: false },
      { label: 'In Progress', color: 'amber', isDefault: false, tracksCompletionDate: false },
      { label: 'Completed', color: 'emerald', isDefault: false, tracksCompletionDate: true },
    ],
  },
] as const;

export function buildFieldsFromPreset(preset: CollectionPreset): CollectionFieldDefinition[] {
  return preset.fieldKeys
    .map((key) => STANDARD_FIELD_MAP.get(key))
    .filter((entry): entry is StandardFieldCatalogEntry => Boolean(entry))
    .map((entry, idx) => ({
      fieldKey: entry.key,
      catalogKey: entry.key,
      label: entry.label,
      fieldType: entry.fieldType,
      options: entry.defaultOptions ? [...entry.defaultOptions] : [],
      isRequired: Boolean(entry.defaultRequired),
      hiddenFromGuests: entry.suggestedHiddenFromGuests,
      showOnCard: entry.showOnCard,
      isFilterable: entry.isFilterable,
      sortOrder: idx,
    }));
}

export function generateCustomFieldKey(label: string, existingKeys: Iterable<string>): string {
  const taken = new Set(existingKeys);
  const baseSlug = label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'field';

  let candidate = `custom_${baseSlug}`;
  let counter = 2;
  while (taken.has(candidate)) {
    candidate = `custom_${baseSlug}_${counter}`;
    counter += 1;
  }
  return candidate;
}

const SAFE_LOCAL_UPLOAD_PATH_REGEX =
  /^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === 'metadata' ||
    host === 'instance-data' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // Block literal private/reserved IPv4
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return true;
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
  }

  // Block IPv6 loopback / local / unspecified
  if (host === '::' || host === '::1' || host.startsWith('::ffff:') || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) {
    return true;
  }

  return false;
}

export function isValidSafeUrl(rawUrl: string, allowLocalUpload: boolean): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (allowLocalUpload && SAFE_LOCAL_UPLOAD_PATH_REGEX.test(trimmed)) {
    return true;
  }
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return false;
  }
  return true;
}

export interface ItemValidationResult {
  valid: boolean;
  data: Record<string, string | number | boolean | null>;
  errors: Record<string, string>;
}

/**
 * Validate and normalize an item's dynamic JSONB `data` payload against the collection's
 * defined `CollectionFieldDefinition[]`. Unknown keys are stripped.
 */
export function validateItemDataAgainstFields(
  rawData: unknown,
  fields: readonly CollectionFieldDefinition[],
  options: { imageUrlValidator?: (url: string) => boolean } = {}
): ItemValidationResult {
  const input: Record<string, unknown> =
    rawData && typeof rawData === 'object' && !Array.isArray(rawData)
      ? (rawData as Record<string, unknown>)
      : {};

  const data: Record<string, string | number | boolean | null> = {};
  const errors: Record<string, string> = {};
  const validateImageUrl =
    options.imageUrlValidator ?? ((url: string) => isValidSafeUrl(url, true));

  for (const field of fields) {
    const raw = input[field.fieldKey];

    // Check empty values
    const isEmpty =
      raw === undefined ||
      raw === null ||
      (typeof raw === 'string' && raw.trim() === '');

    if (isEmpty) {
      if (field.isRequired) {
        errors[field.fieldKey] = `${field.label} is required.`;
      } else {
        data[field.fieldKey] = null;
      }
      continue;
    }

    switch (field.fieldType) {
      case 'text':
      case 'textarea': {
        const str = String(raw).trim();
        const maxLen = field.fieldType === 'textarea' ? 10_000 : 500;
        if (str.length > maxLen) {
          errors[field.fieldKey] = `${field.label} exceeds maximum length of ${maxLen} characters.`;
        } else {
          data[field.fieldKey] = str;
        }
        break;
      }

      case 'number':
      case 'currency': {
        const cleaned = typeof raw === 'string' ? raw.trim().replace(',', '.') : raw;
        const num = typeof cleaned === 'number' ? cleaned : Number(cleaned);
        if (!Number.isFinite(num)) {
          errors[field.fieldKey] = `${field.label} must be a valid number.`;
        } else {
          data[field.fieldKey] =
            field.fieldType === 'currency' ? Math.round(num * 100) / 100 : num;
        }
        break;
      }

      case 'date': {
        const str = String(raw).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(str) || Number.isNaN(Date.parse(`${str}T00:00:00Z`))) {
          errors[field.fieldKey] = `${field.label} must be a valid date (YYYY-MM-DD).`;
        } else {
          data[field.fieldKey] = str;
        }
        break;
      }

      case 'select': {
        const str = String(raw).trim();
        if (field.options.length > 0 && !field.options.includes(str)) {
          errors[field.fieldKey] = `${field.label} must be one of: ${field.options.join(', ')}.`;
        } else {
          data[field.fieldKey] = str;
        }
        break;
      }

      case 'boolean': {
        if (typeof raw === 'boolean') {
          data[field.fieldKey] = raw;
        } else if (raw === 'true' || raw === '1' || raw === 1) {
          data[field.fieldKey] = true;
        } else if (raw === 'false' || raw === '0' || raw === 0) {
          data[field.fieldKey] = false;
        } else {
          errors[field.fieldKey] = `${field.label} must be true or false.`;
        }
        break;
      }

      case 'url': {
        const str = String(raw).trim();
        if (!isValidSafeUrl(str, false)) {
          errors[field.fieldKey] = `${field.label} must be a valid HTTP or HTTPS URL.`;
        } else {
          data[field.fieldKey] = str.startsWith('//') ? `https:${str}` : str;
        }
        break;
      }

      case 'image': {
        const str = String(raw).trim();
        if (!validateImageUrl(str)) {
          errors[field.fieldKey] = `${field.label} must be a valid external image URL or uploaded photo.`;
        } else {
          data[field.fieldKey] = str.startsWith('//') ? `https:${str}` : str;
        }
        break;
      }

      default:
        data[field.fieldKey] = String(raw).trim();
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    data,
    errors,
  };
}

/**
 * Strip all fields marked `hiddenFromGuests` as well as any unknown keys from an item's data object.
 */
export function sanitizeItemForGuest(
  itemData: Record<string, unknown> | null | undefined,
  fields: readonly Pick<CollectionFieldDefinition, 'fieldKey' | 'hiddenFromGuests'>[]
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  if (!itemData || typeof itemData !== 'object') return sanitized;

  for (const field of fields) {
    if (field.hiddenFromGuests) continue;
    if (Object.prototype.hasOwnProperty.call(itemData, field.fieldKey)) {
      sanitized[field.fieldKey] = itemData[field.fieldKey];
    }
  }
  return sanitized;
}
