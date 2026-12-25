export function RedFoxLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden shrink-0 ${className}`}
      aria-hidden="true"
    >
      <img
        src="/foxcut-logo.png"
        alt="FoxCut RED FOX"
        draggable={false}
        className="w-full h-full object-contain scale-[1.65] select-none pointer-events-none"
      />
    </span>
  );
}
