interface BrandLogoProps {
  className?: string;
  alt?: string;
  eager?: boolean;
}

export default function BrandLogo({ className = '', alt = 'Lucubra Electronics', eager = false }: BrandLogoProps) {
  return (
    <img
      src="/lucubra-logo.png"
      alt={alt}
      width={512}
      height={512}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={`shrink-0 rounded-full object-cover ${className}`}
    />
  );
}
