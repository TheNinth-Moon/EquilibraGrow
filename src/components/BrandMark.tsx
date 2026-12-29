interface BrandMarkProps {
  size?: number;
  className?: string;
}

/** 图式生长标识：三点相连，中间一段像脉搏一样起伏。 */
export function BrandMark({ size = 24, className }: BrandMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M5.5 22C9.5 22 9.8 10.5 16 10.5C22.2 10.5 22.5 22 26.5 22"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="5.5" cy="22" r="2.2" fill="currentColor" />
      <circle cx="16" cy="10.5" r="2.5" fill="currentColor" />
      <circle cx="26.5" cy="22" r="2.2" fill="currentColor" />
      <circle cx="16" cy="22" r="1.15" fill="currentColor" opacity="0.55" />
      <path d="M16 12.8V20.8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" opacity="0.4" />
    </svg>
  );
}
