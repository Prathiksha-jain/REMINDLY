import React from 'react';

export function LogoIcon({ className = 'w-10 h-10', ...props }: React.ComponentPropsWithoutRef<'svg'>) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <linearGradient id="bellGrad" x1="10" y1="10" x2="90" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#c084fc" /> {/* light purple */}
          <stop offset="50%" stopColor="#a855f7" /> {/* purple */}
          <stop offset="100%" stopColor="#6366f1" /> {/* indigo */}
        </linearGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000000" floodOpacity="0.5" />
        </filter>
      </defs>
      
      {/* Bell shape */}
      <path
        d="M50 14C46.5 14 43.5 17 43.5 20.5V22C31.5 23.8 23 34 23 46V63L16 70V74H84V70L77 63V46C77 34 68.5 23.8 56.5 22V20.5C56.5 17 53.5 14 50 14Z"
        fill="url(#bellGrad)"
      />
      
      {/* Bell Clapper / bottom ball */}
      <path
        d="M50 86C55 86 59 82 59 77H41C41 82 45 86 50 86Z"
        fill="url(#bellGrad)"
        opacity="0.9"
      />
      
      {/* Clock Face in center of Bell */}
      <circle cx="50" cy="50" r="14" fill="#090d16" />
      <circle cx="50" cy="50" r="14" stroke="white" strokeWidth="2.5" strokeOpacity="0.9" />
      {/* Clock hands matching the logo image */}
      <line x1="50" y1="50" x2="50" y2="42" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="50" y1="50" x2="58" y2="54" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
      
      {/* Overlapping Checkmark on the bottom-right flare of the bell */}
      <g filter="url(#shadow)">
        <circle cx="72" cy="66" r="13" fill="#a855f7" />
        <circle cx="72" cy="66" r="13" stroke="#090d16" strokeWidth="3" />
        <path
          d="M66 66L70 70L78 62"
          stroke="white"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export function Logo({
  className = '',
  iconClassName = 'w-10 h-10',
  textClassName = 'text-3xl font-extrabold tracking-tight text-white'
}: {
  className?: string;
  iconClassName?: string;
  textClassName?: string;
}) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <LogoIcon className={iconClassName} />
      <span className={textClassName}>
        Remind<span className="text-violet-400">ly</span>
      </span>
    </div>
  );
}
