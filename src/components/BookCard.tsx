import React from 'react';
import { Book, ReadingStatus } from '../types';
import { BookCover } from './BookCover';
import { CheckCircle2, Bookmark, Clock, Calendar } from 'lucide-react';

interface BookCardProps {
  book: Book;
  onSelect: (book: Book) => void;
  onUpdateStatus?: (bookId: string, user: 'dima' | 'masha', newStatus: ReadingStatus) => void;
  activeUserContext?: 'all' | 'dima' | 'masha';
  viewMode?: 'grid' | 'list';
  isGuest?: boolean;
}

const statusConfig: Record<ReadingStatus, { label: string; bg: string; text: string; icon: React.FC<{ className?: string }> }> = {
  'Not Read': {
    label: 'To Read',
    bg: 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700',
    text: 'text-stone-600 dark:text-stone-400',
    icon: Clock,
  },
  'Reading Now': {
    label: 'Reading Now',
    bg: 'bg-amber-100/90 border-amber-300 dark:bg-amber-950/60 dark:border-amber-800',
    text: 'text-amber-800 dark:text-amber-300',
    icon: Bookmark,
  },
  'Finished': {
    label: 'Finished',
    bg: 'bg-emerald-100/90 border-emerald-300 dark:bg-emerald-950/60 dark:border-emerald-800',
    text: 'text-emerald-800 dark:text-emerald-300',
    icon: CheckCircle2,
  },
};

export const BookCard: React.FC<BookCardProps> = ({
  book,
  onSelect,
  onUpdateStatus,
  activeUserContext = 'all',
  viewMode = 'grid',
  isGuest = false,
}) => {
  const handleQuickCycleStatus = (
    e: React.MouseEvent,
    user: 'dima' | 'masha',
    currentStatus: ReadingStatus
  ) => {
    e.stopPropagation();
    if (!onUpdateStatus) return;
    const nextStatus: Record<ReadingStatus, ReadingStatus> = {
      'Not Read': 'Reading Now',
      'Reading Now': 'Finished',
      'Finished': 'Not Read',
    };
    onUpdateStatus(book.id, user, nextStatus[currentStatus]);
  };

  const dimaCfg = statusConfig[book.dimaStatus || 'Not Read'];
  const mashaCfg = statusConfig[book.mashaStatus || 'Not Read'];

  // List View
  if (viewMode === 'list') {
    return (
      <div
        id={`book-list-item-${book.id}`}
        onClick={() => onSelect(book)}
        className="group relative flex items-center justify-between p-3.5 bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 hover:border-stone-400 dark:hover:border-stone-600 hover:shadow-sm transition-all duration-200 cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1 pr-3">
          <BookCover
            title={book.title}
            author={book.author}
            coverUrl={book.coverUrl}
            externalCoverUrl={book.externalCoverUrl}
            localCoverPath={book.localCoverPath}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-xs px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-medium border border-stone-200 dark:border-stone-700">
                {book.language || 'Russian'}
              </span>
              {book.genre && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-medium border border-amber-200/60 dark:border-amber-900/60">
                  {book.genre}
                </span>
              )}
            </div>
            <h3 className="font-editorial font-bold text-stone-900 dark:text-stone-100 text-base leading-snug line-clamp-1 group-hover:text-amber-800 dark:group-hover:text-amber-300 transition-colors">
              {book.title}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-1 font-medium mt-0.5">
              {book.author}
            </p>
          </div>
        </div>

        {/* User Status Pills (Owner Only) */}
        {!isGuest && (
          <div className="flex items-center gap-2 shrink-0">
            {(activeUserContext === 'all' || activeUserContext === 'dima') && (
              <button
                type="button"
                id={`btn-dima-status-${book.id}`}
                onClick={(e) => handleQuickCycleStatus(e, 'dima', book.dimaStatus || 'Not Read')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-transform active:scale-95 ${dimaCfg.bg} ${dimaCfg.text}`}
                title="Click to cycle status: Not Read → Reading Now → Finished"
              >
                <span className="font-medium opacity-70">D:</span>
                <span>{dimaCfg.label}</span>
              </button>
            )}

            {(activeUserContext === 'all' || activeUserContext === 'masha') && (
              <button
                type="button"
                id={`btn-masha-status-${book.id}`}
                onClick={(e) => handleQuickCycleStatus(e, 'masha', book.mashaStatus || 'Not Read')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-transform active:scale-95 ${mashaCfg.bg} ${mashaCfg.text}`}
                title="Click to cycle status: Not Read → Reading Now → Finished"
              >
                <span className="font-medium opacity-70">M:</span>
                <span>{mashaCfg.label}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Grid / Gallery View
  return (
    <div
      id={`book-card-${book.id}`}
      onClick={() => onSelect(book)}
      className="group relative flex flex-col justify-between p-3.5 bg-white dark:bg-stone-900 rounded-xl border border-stone-200/90 dark:border-stone-800 hover:border-stone-400 dark:hover:border-stone-600 hover:shadow-md transition-all duration-200 cursor-pointer overflow-hidden"
    >
      <div>
        {/* Cover image / spine centered */}
        <div className="flex justify-center mb-3">
          <BookCover
            title={book.title}
            author={book.author}
            coverUrl={book.coverUrl}
            externalCoverUrl={book.externalCoverUrl}
            localCoverPath={book.localCoverPath}
            size="md"
          />
        </div>

        {/* Tags */}
        <div className="flex items-center gap-1.5 mb-2 flex-wrap">
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-medium border border-stone-200 dark:border-stone-700">
            {book.language || 'Russian'}
          </span>
          {book.genre && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-medium border border-amber-200/60 dark:border-amber-900/60 truncate max-w-[120px]">
              {book.genre}
            </span>
          )}
        </div>

        {/* Title and Author */}
        <h3 className="font-editorial font-bold text-stone-900 dark:text-stone-100 text-base leading-snug line-clamp-2 mb-1 group-hover:text-amber-800 dark:group-hover:text-amber-300 transition-colors">
          {book.title}
        </h3>
        <p className="text-xs text-stone-500 dark:text-stone-400 font-medium line-clamp-1 mb-3">
          {book.author}
        </p>
      </div>

      {/* Interactive Status Controls for Dima & Masha (Owner Only) */}
      {!isGuest && (
        <div className="pt-2.5 border-t border-stone-100 dark:border-stone-800/80 space-y-1.5">
          {(activeUserContext === 'all' || activeUserContext === 'dima') && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500 dark:text-stone-400 font-medium">Dima:</span>
              <button
                type="button"
                id={`card-dima-status-${book.id}`}
                onClick={(e) => handleQuickCycleStatus(e, 'dima', book.dimaStatus || 'Not Read')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-transform active:scale-95 ${dimaCfg.bg} ${dimaCfg.text}`}
                title="Click to cycle status"
              >
                <dimaCfg.icon className="w-3 h-3" />
                <span>{dimaCfg.label}</span>
              </button>
            </div>
          )}

          {book.dimaStatus === 'Finished' && book.dimaDateFinished && activeUserContext === 'dima' && (
            <div className="flex items-center gap-1 text-[10px] text-stone-400 justify-end">
              <Calendar className="w-3 h-3" />
              <span>Finished: {book.dimaDateFinished}</span>
            </div>
          )}

          {(activeUserContext === 'all' || activeUserContext === 'masha') && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500 dark:text-stone-400 font-medium">Masha:</span>
              <button
                type="button"
                id={`card-masha-status-${book.id}`}
                onClick={(e) => handleQuickCycleStatus(e, 'masha', book.mashaStatus || 'Not Read')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-transform active:scale-95 ${mashaCfg.bg} ${mashaCfg.text}`}
                title="Click to cycle status"
              >
                <mashaCfg.icon className="w-3 h-3" />
                <span>{mashaCfg.label}</span>
              </button>
            </div>
          )}

          {book.mashaStatus === 'Finished' && book.mashaDateFinished && activeUserContext === 'masha' && (
            <div className="flex items-center gap-1 text-[10px] text-stone-400 justify-end">
              <Calendar className="w-3 h-3" />
              <span>Finished: {book.mashaDateFinished}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
