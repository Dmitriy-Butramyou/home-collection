import React, { useEffect, useState } from 'react';

interface CoverImageProps {
  localSrc?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}

/**
 * Renders a locally cached volume image first and automatically falls back
 * to the external source URL if no local copy exists or if the local copy fails to load.
 */
export const CoverImage: React.FC<CoverImageProps> = ({
  localSrc,
  fallbackSrc,
  alt,
  className,
  loading,
}) => {
  const primarySrc = localSrc || fallbackSrc || '';
  const secondarySrc = localSrc && fallbackSrc && localSrc !== fallbackSrc ? fallbackSrc : '';
  const [useFallback, setUseFallback] = useState(false);

  useEffect(() => {
    setUseFallback(false);
  }, [localSrc, fallbackSrc]);

  const activeSrc = useFallback && secondarySrc ? secondarySrc : primarySrc;
  if (!activeSrc) return null;

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={loading}
      className={className}
      onError={() => {
        if (!useFallback && secondarySrc) {
          setUseFallback(true);
        }
      }}
    />
  );
};
