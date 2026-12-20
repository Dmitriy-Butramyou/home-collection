import React from 'react';
import { ExternalLink, Tag, Users } from 'lucide-react';
import {
  formatPlayersRange,
  getItemNumericPrice,
  getPlayersFields,
  getPrimaryPriceField,
} from '../lib/cardFormatting';
import {
  formatCurrency,
  formatFieldValue,
  getAccentStyle,
  getCoverField,
  getPrimaryTitleField,
  renderCollectionIcon,
} from '../lib/collectionUi';
import type { CollectionDetail, CollectionItem } from '../types';
import { CoverImage } from './CoverImage';
import { MemberStatusTrackers } from './MemberStatusTrackers';

interface DynamicItemCardProps {
  collection: CollectionDetail;
  item: CollectionItem;
  viewMode: 'grid' | 'list';
  managePriceDisplay?: boolean;
  showPriceOnCover?: boolean;
  onOpen: () => void;
  onUpdateStatus: (
    itemId: string,
    userId: string,
    statusLabelId: string,
    completedAt?: string | null
  ) => Promise<void>;
}

export const DynamicItemCard: React.FC<DynamicItemCardProps> = ({
  collection,
  item,
  viewMode,
  managePriceDisplay = false,
  showPriceOnCover = false,
  onOpen,
  onUpdateStatus,
}) => {
  const titleField = getPrimaryTitleField(collection.fields);
  const coverField = getCoverField(collection.fields);
  const accent = getAccentStyle(collection.accentColor);

  const primaryPriceField = managePriceDisplay ? getPrimaryPriceField(collection.fields) : null;
  const numericPrice = managePriceDisplay ? getItemNumericPrice(item, primaryPriceField) : null;
  const formattedCoverPrice = numericPrice !== null ? formatCurrency(numericPrice) : null;
  const shouldShowPriceBadge = Boolean(
    managePriceDisplay && showPriceOnCover && formattedCoverPrice
  );

  const { minField: minPlayersField, maxField: maxPlayersField } = getPlayersFields(
    collection.fields
  );
  const hasPlayersOnCard = Boolean(
    (minPlayersField && minPlayersField.showOnCard) || (maxPlayersField && maxPlayersField.showOnCard)
  );
  const playersText = hasPlayersOnCard
    ? formatPlayersRange(
        minPlayersField ? item.data[minPlayersField.fieldKey] : null,
        maxPlayersField ? item.data[maxPlayersField.fieldKey] : null
      )
    : null;

  const titleText =
    (titleField && item.data[titleField.fieldKey]
      ? String(item.data[titleField.fieldKey])
      : '') || 'Untitled Item';

  const coverUrl =
    coverField && typeof item.data[coverField.fieldKey] === 'string'
      ? String(item.data[coverField.fieldKey])
      : '';

  const localCoverUrl =
    coverField && item.localImages?.[coverField.fieldKey]
      ? item.localImages[coverField.fieldKey]
      : undefined;

  const cardFields = collection.fields.filter(
    (f) =>
      f.showOnCard &&
      f.fieldKey !== titleField?.fieldKey &&
      f.fieldKey !== coverField?.fieldKey &&
      f.fieldType !== 'image' &&
      !(managePriceDisplay && f.fieldType === 'currency') &&
      !(
        hasPlayersOnCard &&
        (f.fieldKey === minPlayersField?.fieldKey || f.fieldKey === maxPlayersField?.fieldKey)
      ) &&
      item.data[f.fieldKey] !== null &&
      item.data[f.fieldKey] !== undefined &&
      String(item.data[f.fieldKey]).trim() !== ''
  );

  if (viewMode === 'list') {
    return (
      <div
        onClick={onOpen}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
        className="group bg-white border border-stone-200/90 hover:border-stone-300 rounded-2xl p-3.5 shadow-sm hover:shadow-md transition-all flex items-center gap-4 cursor-pointer"
      >
        {coverField && (
          <div className="w-14 h-18 rounded-xl overflow-hidden bg-stone-50 border border-stone-200/60 p-1 shrink-0 flex items-center justify-center">
            {localCoverUrl || coverUrl ? (
              <CoverImage
                localSrc={localCoverUrl}
                fallbackSrc={coverUrl}
                alt={titleText}
                loading="lazy"
                className="max-w-full max-h-full w-auto h-auto object-contain rounded-md"
              />
            ) : (
              <div className={`${accent.iconText} opacity-50`}>
                {renderCollectionIcon(collection.icon, 'w-5 h-5')}
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-stone-900 text-sm sm:text-base truncate group-hover:text-stone-700">
              {titleText}
            </h3>
            {shouldShowPriceBadge && formattedCoverPrice && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-900 text-amber-300 text-xs font-bold tabular-nums shrink-0">
                <Tag className="w-3 h-3 shrink-0" />
                <span>{formattedCoverPrice}</span>
              </span>
            )}
          </div>

          {(cardFields.length > 0 || playersText) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
              {playersText && (
                <span className="inline-flex items-center gap-1 font-semibold text-stone-700">
                  <Users className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{playersText}</span>
                </span>
              )}
              {cardFields.slice(0, 6).map((field) => {
                const formatted = formatFieldValue(field, item.data[field.fieldKey]);
                return (
                  <span key={field.fieldKey} className="inline-flex items-center gap-1 truncate max-w-[200px]">
                    <span className="text-stone-400">{field.label}:</span>
                    <span className="font-medium text-stone-700 truncate">{formatted}</span>
                  </span>
                );
              })}
            </div>
          )}

          {collection.statusTrackingEnabled && item.memberStatuses.length > 0 && (
            <MemberStatusTrackers
              trackerName={collection.statusTrackerName}
              statuses={item.memberStatuses}
              statusLabels={collection.statusLabels}
              canEdit={collection.canEdit}
              compact
              onUpdateStatus={(userId, statusLabelId, completedAt) =>
                onUpdateStatus(item.id, userId, statusLabelId, completedAt)
              }
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group min-w-0 bg-white border border-stone-200/90 hover:border-stone-300 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col cursor-pointer"
    >
      {coverField && (
        <div className="aspect-[4/5] bg-stone-50/90 p-2.5 sm:p-3 relative overflow-hidden flex items-center justify-center border-b border-stone-100">
          {localCoverUrl || coverUrl ? (
            <CoverImage
              localSrc={localCoverUrl}
              fallbackSrc={coverUrl}
              alt={titleText}
              loading="lazy"
              className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg shadow-sm group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : (
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center ${accent.iconBg} ${accent.iconText} opacity-75`}
            >
              {renderCollectionIcon(collection.icon, 'w-6 h-6')}
            </div>
          )}

          {shouldShowPriceBadge && formattedCoverPrice && (
            <span
              className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-900/85 backdrop-blur-sm text-amber-300 border border-stone-700/60 text-[11px] font-bold tabular-nums shadow-sm"
              title={
                primaryPriceField
                  ? `${primaryPriceField.label}: ${formattedCoverPrice}`
                  : formattedCoverPrice
              }
            >
              <Tag className="w-3 h-3 shrink-0" />
              <span>{formattedCoverPrice}</span>
            </span>
          )}
        </div>
      )}

      <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-2 sm:gap-2.5 min-w-0">
        <div className="space-y-1.5 sm:space-y-2 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-stone-900 text-sm sm:text-base leading-snug line-clamp-2 group-hover:text-stone-700">
              {titleText}
            </h3>
            {!coverField && shouldShowPriceBadge && formattedCoverPrice && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900 text-amber-300 text-[11px] font-bold tabular-nums shrink-0">
                <Tag className="w-2.5 h-2.5 shrink-0" />
                <span>{formattedCoverPrice}</span>
              </span>
            )}
          </div>

          {cardFields.length > 0 && (
            <div className="flex flex-wrap gap-1 sm:gap-1.5">
              {cardFields.slice(0, 5).map((field) => {
                const formatted = formatFieldValue(field, item.data[field.fieldKey]);
                if (field.fieldType === 'url') {
                  return (
                    <span
                      key={field.fieldKey}
                      className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px] sm:text-[11px] font-medium"
                    >
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      {field.label}
                    </span>
                  );
                }
                return (
                  <span
                    key={field.fieldKey}
                    className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] max-w-full truncate ${
                      field.fieldType === 'currency'
                        ? 'bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200/70'
                        : 'bg-stone-100/90 text-stone-700 font-medium'
                    }`}
                    title={`${field.label}: ${formatted}`}
                  >
                    <span className="truncate">{formatted}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {playersText && (
          <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800 truncate">
              <Users className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate">{playersText}</span>
            </span>
            <span className="text-[11px] font-medium text-stone-400 group-hover:text-stone-600 transition-colors shrink-0">
              Details &rarr;
            </span>
          </div>
        )}

        {collection.statusTrackingEnabled && item.memberStatuses.length > 0 && (
          <MemberStatusTrackers
            trackerName={collection.statusTrackerName}
            statuses={item.memberStatuses}
            statusLabels={collection.statusLabels}
            canEdit={collection.canEdit}
            compact
            onUpdateStatus={(userId, statusLabelId, completedAt) =>
              onUpdateStatus(item.id, userId, statusLabelId, completedAt)
            }
          />
        )}
      </div>
    </div>
  );
};
