import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { X, Camera, Barcode, Search, AlertCircle, Check, Loader2, BookOpen } from 'lucide-react';
import { BookCover } from './BookCover';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBookScannedAndAdded: (bookData: {
    title: string;
    author: string;
    isbn?: string;
    coverUrl?: string;
    language?: string;
    genre?: string;
  }) => Promise<void>;
  authToken?: string;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onBookScannedAndAdded,
  authToken,
}) => {
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualIsbn, setManualIsbn] = useState('');
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [scannedResult, setScannedResult] = useState<{
    title: string;
    author: string;
    isbn: string;
    coverUrl?: string;
    language?: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerId = 'interactive-barcode-scanner';

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        await scannerRef.current.clear();
      } catch (e) {
        console.warn('Error stopping scanner:', e);
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  const startScanner = async () => {
    setCameraError(null);
    setFeedback(null);
    try {
      const html5QrCode = new Html5Qrcode(scannerContainerId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
        ],
        verbose: false,
      });
      scannerRef.current = html5QrCode;

      const config = {
        fps: 10,
        qrbox: { width: 260, height: 160 },
        aspectRatio: 1.0,
      };

      await html5QrCode.start(
        { facingMode: 'environment' },
        config,
        (decodedText) => {
          handleDetectedIsbn(decodedText);
        },
        () => {
          // ignore frame errors
        }
      );
      setIsScanning(true);
    } catch (err: any) {
      console.error('Camera start error:', err);
      setCameraError(
        'Unable to access camera. Please allow camera permissions or enter the ISBN manually below.'
      );
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    // Start scanner after container mounts
    const timer = setTimeout(() => {
      startScanner();
    }, 200);

    return () => {
      clearTimeout(timer);
      stopScanner();
    };
  }, [isOpen]);

  const handleDetectedIsbn = async (rawIsbn: string) => {
    const cleanIsbn = rawIsbn.replace(/[^0-9X]/gi, '');
    if (!cleanIsbn) return;

    // Pause scanner once detected
    await stopScanner();
    lookupIsbn(cleanIsbn);
  };

  const lookupIsbn = async (isbn: string) => {
    setIsLoadingDetails(true);
    setFeedback(`Looking up ISBN: ${isbn}...`);
    try {
      const token =
        authToken ||
        sessionStorage.getItem('home_library_auth_token') ||
        localStorage.getItem('home_library_auth_token');
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/lookup-isbn?isbn=${encodeURIComponent(isbn)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setScannedResult({
          title: data.title || 'Unknown Title',
          author: data.author || 'Unknown Author',
          isbn,
          coverUrl: data.coverUrl,
          language: data.language || 'Russian',
        });
        setFeedback('Book details found!');
      } else {
        setScannedResult({
          title: '',
          author: '',
          isbn,
          language: 'Russian',
        });
        setFeedback('No automatic metadata found for this ISBN. Please enter Title and Author.');
      }
    } catch (err: any) {
      setFeedback('Error contacting book database: ' + err.message);
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualIsbn.trim()) return;
    lookupIsbn(manualIsbn.trim());
  };

  const handleConfirmAdd = async () => {
    if (!scannedResult || !scannedResult.title.trim() || !scannedResult.author.trim()) {
      setFeedback('Title and Author are mandatory.');
      return;
    }

    try {
      setIsLoadingDetails(true);
      await onBookScannedAndAdded({
        title: scannedResult.title.trim(),
        author: scannedResult.author.trim(),
        isbn: scannedResult.isbn,
        coverUrl: scannedResult.coverUrl,
        language: scannedResult.language || 'Russian',
      });
      await stopScanner();
      onClose();
    } catch {
      setFeedback('Failed to save book to library.');
    } finally {
      setIsLoadingDetails(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="barcode-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-xs overflow-y-auto"
      onClick={() => {
        stopScanner();
        onClose();
      }}
    >
      <div
        id="barcode-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/80">
          <div className="flex items-center gap-2">
            <Barcode className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100">
              Scan Book ISBN
            </h2>
          </div>
          <button
            type="button"
            id="btn-close-barcode-modal"
            onClick={() => {
              stopScanner();
              onClose();
            }}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Camera Viewport */}
          {!scannedResult && (
            <div>
              <div className="relative overflow-hidden rounded-xl bg-stone-950 border border-stone-800 min-h-[200px] flex items-center justify-center">
                <div id={scannerContainerId} className="w-full" />

                {!isScanning && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-stone-900/90 text-stone-300">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                    <span className="text-xs">Initializing camera...</span>
                  </div>
                )}

                {cameraError && (
                  <div className="p-4 text-center text-xs text-rose-300 flex flex-col items-center gap-2">
                    <AlertCircle className="w-6 h-6 text-rose-400" />
                    <span>{cameraError}</span>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-stone-500 text-center mt-2">
                Point your phone camera at the barcode on the back cover of the book
              </p>
            </div>
          )}

          {/* Scanned result confirmation card */}
          {scannedResult && (
            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-3 animate-in fade-in">
              <div className="flex items-start gap-3">
                <BookCover
                  title={scannedResult.title || 'New Book'}
                  author={scannedResult.author || 'Author'}
                  coverUrl={scannedResult.coverUrl}
                  size="sm"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] uppercase font-bold tracking-wider text-amber-800 dark:text-amber-400 mb-0.5">
                    ISBN: {scannedResult.isbn}
                  </div>
                  <input
                    type="text"
                    value={scannedResult.title}
                    onChange={(e) => setScannedResult({ ...scannedResult, title: e.target.value })}
                    placeholder="Book Title *"
                    className="w-full px-2 py-1 text-sm font-bold bg-white dark:bg-stone-900 border border-amber-300 dark:border-amber-800 rounded-md text-stone-900 dark:text-stone-100 mb-1 font-editorial"
                  />
                  <input
                    type="text"
                    value={scannedResult.author}
                    onChange={(e) => setScannedResult({ ...scannedResult, author: e.target.value })}
                    placeholder="Author *"
                    className="w-full px-2 py-1 text-xs bg-white dark:bg-stone-900 border border-amber-300 dark:border-amber-800 rounded-md text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-amber-200/80 dark:border-amber-900/80">
                <button
                  type="button"
                  onClick={() => {
                    setScannedResult(null);
                    setFeedback(null);
                    startScanner();
                  }}
                  className="text-xs text-stone-500 hover:text-stone-800 underline"
                >
                  Scan another
                </button>

                <button
                  type="button"
                  id="btn-confirm-scanned-book"
                  onClick={handleConfirmAdd}
                  disabled={isLoadingDetails || !scannedResult.title || !scannedResult.author}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-800 hover:bg-amber-900 text-white rounded-lg shadow-sm transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save to Library</span>
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <p className="text-xs text-amber-800 dark:text-amber-400 text-center font-medium">
              {feedback}
            </p>
          )}

          {/* Manual ISBN Input Fallback */}
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800">
            <label htmlFor="manual-isbn-input" className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              Or type ISBN number manually:
            </label>
            <form onSubmit={handleManualSearch} className="flex gap-2">
              <input
                id="manual-isbn-input"
                type="text"
                value={manualIsbn}
                onChange={(e) => setManualIsbn(e.target.value)}
                placeholder="e.g. 9780141439518"
                className="flex-1 px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
              />
              <button
                type="submit"
                id="btn-search-manual-isbn"
                disabled={isLoadingDetails || !manualIsbn.trim()}
                className="px-4 py-2 text-xs font-semibold bg-stone-900 hover:bg-stone-800 text-white rounded-xl transition-colors disabled:opacity-50"
              >
                Search
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
