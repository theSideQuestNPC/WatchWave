type WatchWaveLogoProps = {
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  draggable?: boolean;
};

export function WatchWaveLogo({
  alt,
  className,
  width = 1376,
  height = 768,
  draggable = false,
}: WatchWaveLogoProps) {
  return (
    <picture>
      <source
        media="(max-width: 639px)"
        srcSet="/assets/icon-128.png"
      />
      <img
        src="/assets/wlogonobg.png"
        alt={alt}
        width={width}
        height={height}
        className={className}
        draggable={draggable}
      />
    </picture>
  );
}
