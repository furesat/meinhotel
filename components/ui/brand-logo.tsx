// Brand master v1.1: original path-based SVG assets, no runtime fonts.
export function BrandLogo({ variant = "wordmark", className = "" }: {
  variant?: "wordmark" | "icon";
  className?: string;
}) {
  if (variant === "icon") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/brand/14-app-icon-navy.svg" alt="MeinHotel" width={512} height={512} className={className} />
    );
  }
  return (
    <picture className={`meinhotel-brand-wordmark ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/01-wordmark-primary-navy.svg" alt="MeinHotel" width={1653} height={267} className="meinhotel-brand-light block h-full w-auto max-w-full object-contain" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/02-wordmark-reverse-white.svg" alt="MeinHotel" width={1653} height={267} className="meinhotel-brand-dark hidden h-full w-auto max-w-full object-contain" />
    </picture>
  );
}
