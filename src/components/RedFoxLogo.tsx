export function RedFoxLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Left & Right Fox Ears */}
      <path d="M5 4L13 11L7.5 16L5 4Z" fill="#D92B3A" />
      <path d="M27 4L19 11L24.5 16L27 4Z" fill="#B91C2A" />
      {/* Inner Ear Highlight */}
      <path d="M7.2 7.5L11 11L8.4 13.4L7.2 7.5Z" fill="#FF7A66" />
      <path d="M24.8 7.5L21 11L23.6 13.4L24.8 7.5Z" fill="#F24957" />
      {/* Main Fox Face */}
      <path d="M7.5 15.5L16 11L24.5 15.5L16 28L7.5 15.5Z" fill="#E63946" />
      {/* Right Facet Shadow */}
      <path d="M16 11L24.5 15.5L16 28V11Z" fill="#C92332" />
      {/* Crisp White Fox Cheeks */}
      <path d="M7.5 15.5L13.2 20.4L16 28L7.5 15.5Z" fill="#F5F3F4" />
      <path d="M24.5 15.5L18.8 20.4L16 28L24.5 15.5Z" fill="#E5E1E6" />
      {/* Sharp Fox Nose */}
      <path d="M14.3 25.2L16 28L17.7 25.2H14.3Z" fill="#121014" />
    </svg>
  );
}
