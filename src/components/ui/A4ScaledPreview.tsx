import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';

// Dimensi presisi kertas A4 Portrait pada 96 DPI (210mm x 297mm)
const A4_WIDTH_PX = 794;
const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.25];

interface A4ScaledPreviewProps {
  children: ReactNode;
  pageCount?: number;
  className?: string;
}

/**
 * Menampilkan pratinjau dokumen dalam skala kertas A4 sesungguhnya (210 × 297 mm)
 * dengan margin identik terhadap `@page` saat dicetak (`12mm 14mm 14mm 14mm`),
 * otomatis menyesuaikan lebar kontainer agar seluruh halaman terlihat utuh.
 */
export function A4ScaledPreview({
  children,
  pageCount = 1,
  className = '',
}: A4ScaledPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [fitScale, setFitScale] = useState(0.85);
  const [manualScale, setManualScale] = useState<number | null>(null);
  const [naturalHeight, setNaturalHeight] = useState(1123);

  const activeScale = manualScale ?? fitScale;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateFit = () => {
      // Beri bantalan visual kiri-kanan agar bingkai kertas A4 terlihat utuh
      const availableWidth = Math.max(240, container.clientWidth - 32);
      const nextFit = Math.min(1, Number((availableWidth / A4_WIDTH_PX).toFixed(3)));
      setFitScale(nextFit);
    };

    updateFit();
    const ro = new ResizeObserver(updateFit);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const measureHeight = () => {
      const h = content.scrollHeight || 1123;
      setNaturalHeight(h);
    };

    measureHeight();
    const ro = new ResizeObserver(measureHeight);
    ro.observe(content);
    return () => ro.disconnect();
  }, [children, pageCount]);

  const handleZoomOut = () => {
    const current = activeScale;
    const lower = [...ZOOM_STEPS].reverse().find((s) => s < current - 0.02);
    setManualScale(lower ?? ZOOM_STEPS[0]);
  };

  const handleZoomIn = () => {
    const current = activeScale;
    const higher = ZOOM_STEPS.find((s) => s > current + 0.02);
    setManualScale(higher ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  };

  const handleFit = () => {
    setManualScale(null);
  };

  const scaledHeight = Math.ceil(naturalHeight * activeScale);
  const scaledWidth = Math.ceil(A4_WIDTH_PX * activeScale);

  return (
    <div className={`rounded-xl border border-[#BAE6FD] bg-[#E0F2FE]/55 ${className}`}>
      {/* Toolbar Zoom Pratinjau A4 */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#BAE6FD] bg-white px-4 py-2.5 rounded-t-xl">
        <div className="text-xs text-[#475569] tabular-nums">
          <span className="font-semibold text-[#0C4A6E]">Pratinjau A4</span>
          <span className="mx-1.5 text-[#BAE6FD]">·</span>
          <span>210 × 297 mm</span>
          <span className="mx-1.5 text-[#BAE6FD]">·</span>
          <span>Margin 12 / 14 mm</span>
          {pageCount > 1 && (
            <>
              <span className="mx-1.5 text-[#BAE6FD]">·</span>
              <span>{pageCount} halaman</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleFit}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              manualScale === null
                ? 'border-[#0EA5E9] bg-[#E0F2FE] text-[#0284C7]'
                : 'border-[#BAE6FD] bg-white text-[#475569] hover:bg-[#F0F9FF]'
            }`}
          >
            <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
            Sesuaikan
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Perkecil pratinjau A4"
            className="rounded-lg border border-[#BAE6FD] bg-white p-1 text-[#0369A1] hover:bg-[#F0F9FF]"
          >
            <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <span className="w-12 text-center text-xs font-medium text-[#0C4A6E] tabular-nums">
            {Math.round(activeScale * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Perbesar pratinjau A4"
            className="rounded-lg border border-[#BAE6FD] bg-white p-1 text-[#0369A1] hover:bg-[#F0F9FF]"
          >
            <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Kanvas Skala A4 */}
      <div
        ref={containerRef}
        className="overflow-x-auto px-4 py-6 print:overflow-visible print:p-0"
      >
        <div
          className="mx-auto print:mx-0 print:!h-auto print:!w-full"
          style={{
            width: `${scaledWidth}px`,
            height: `${scaledHeight}px`,
          }}
        >
          <div
            ref={contentRef}
            className="origin-top-left print:!transform-none print:!w-full"
            style={{
              width: `${A4_WIDTH_PX}px`,
              transform: `scale(${activeScale})`,
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
