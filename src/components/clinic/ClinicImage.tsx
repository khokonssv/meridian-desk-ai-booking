import { useState } from 'react';
import { Leaf } from 'lucide-react';

interface ClinicImageProps {
  src: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  fallbackLabel?: string;
  loading?: 'eager' | 'lazy';
}

export function ClinicImage({
  src,
  alt,
  className = '',
  containerClassName = '',
  fallbackLabel,
  loading = 'lazy',
}: ClinicImageProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative overflow-hidden bg-[#DCEAE3]/60 ${containerClassName}`}
    >
      {failed ? (
        <div
          className="w-full h-full min-h-[200px] flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#DCEAE3] via-[#FAF9F5] to-[#E4E9E5]"
          role="img"
          aria-label={alt}
        >
          <Leaf className="w-7 h-7 text-[#164E52]/50 mb-3" strokeWidth={1.5} />
          <p className="text-xs text-[#596B70] max-w-[22ch] leading-relaxed">
            {fallbackLabel || alt}
          </p>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${className}`}
        />
      )}
    </div>
  );
}
