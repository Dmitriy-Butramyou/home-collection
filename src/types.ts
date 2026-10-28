export interface Book {
  id: string;
  title: string;
  author: string;
  language: string; // Defaults to "Russian" if empty
  genre: string;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  description?: string;
  dimaStatus?: ReadingStatus;
  mashaStatus?: ReadingStatus;
  dimaDateFinished?: string;
  mashaDateFinished?: string;
  isbn?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type ReadingStatus = 'Not Read' | 'Reading Now' | 'Finished';

export type UserProfile = 'all' | 'dima' | 'masha';

export type GroupByOption = 'none' | 'language' | 'genre' | 'author';
export type SortByOption = 'author_asc' | 'author_desc' | 'title_asc' | 'title_desc' | 'recent';
export type ViewMode = 'grid' | 'list';

export interface AuthUser {
  id: string;
  name: string;
  role: 'admin' | 'member' | 'guest';
}

export interface Vinyl {
  id: string;
  artist: string;
  title: string;
  price?: number | null;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  dateAdded: string; // ISO date string
  createdAt: string;
  updatedAt: string;
}

export type VinylSortOption = 'artist_asc' | 'artist_desc' | 'title_asc' | 'price_desc' | 'price_asc' | 'recent';

export interface Game {
  id: string;
  title: string;
  minPlayers: number;
  maxPlayers: number;
  playingTime: number; // in minutes (average session)
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export type GameSortOption = 'title_asc' | 'title_desc' | 'time_asc' | 'time_desc' | 'players_asc' | 'players_desc' | 'recent';
