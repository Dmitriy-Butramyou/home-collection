import React, { useRef, useState } from 'react';
import { Camera, ImageIcon, Link2, Loader2, Trash2, Upload } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import { isLocalGuestSessionActive } from '../lib/localGuestStore';
import { CoverImage } from './CoverImage';

interface ImageFieldInputProps {
  collectionId: string;
  value: string;
  localPreviewUrl?: string;
  onChange: (nextUrl: string) => void;
  disabled?: boolean;
}

export const ImageFieldInput: React.FC<ImageFieldInputProps> = ({
  collectionId,
  value,
  localPreviewUrl,
  onChange,
  disabled = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const isLocalGuest = isLocalGuestSessionActive();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setUploading(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxDimension: isLocalGuest ? 600 : 1000,
        quality: isLocalGuest ? 0.75 : 0.84,
      });
      const res = await apiRequest<{ url: string }>(`/api/uploads/${collectionId}`, {
        method: 'POST',
        body: { dataUrl },
      });
      onChange(res.url);
    } catch (err) {
      setUploadError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to upload image.'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col sm:flex-row gap-3 items-start">
        {/* Preview box */}
        <div className="w-24 h-28 rounded-xl border border-stone-200 bg-stone-50 p-1.5 overflow-hidden shrink-0 flex items-center justify-center relative">
          {value ? (
            <>
              <CoverImage
                localSrc={localPreviewUrl}
                fallbackSrc={value}
                alt="Item preview"
                className="max-w-full max-h-full w-auto h-auto object-contain rounded-md"
              />
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange('')}
                  className="absolute top-1 right-1 p-1 rounded-lg bg-stone-900/75 text-white hover:bg-rose-600 transition-colors cursor-pointer"
                  title="Remove image"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </>
          ) : (
            <ImageIcon className="w-6 h-6 text-stone-300" />
          )}
        </div>

        {/* Controls */}
        <div className="flex-1 w-full space-y-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              disabled={disabled || uploading}
              className="hidden"
            />
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              {uploading ? 'Optimizing...' : 'Upload / Take Photo'}
            </button>

            <span className="inline-flex items-center gap-1 text-[11px] text-stone-400 self-center">
              <Camera className="w-3 h-3" />
              {isLocalGuest ? 'Saved locally in this browser' : 'Saved as optimized WebP'}
            </span>
          </div>

          <div className="relative">
            <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={value}
              onChange={(e) => {
                setUploadError(null);
                onChange(e.target.value);
              }}
              disabled={disabled || uploading}
              placeholder="Or paste an image URL (https://...)"
              className="w-full pl-8 pr-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
            />
          </div>

          {uploadError && (
            <p className="text-xs text-rose-600 font-medium">{uploadError}</p>
          )}
        </div>
      </div>
    </div>
  );
};
