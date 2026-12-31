const VIDEO_URL = 'https://youtu.be/kCfeckcNkO4';

export function VideoDemoLink({ children }: { children?: React.ReactNode }) {
  return (
    <a
      href={VIDEO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={children ? 'login-video-link' : 'video-demo'}
      aria-label={children ? `${typeof children === 'string' ? children : 'LANDCROS'} — Tonton video demo` : 'Tonton video demo di YouTube'}
      title="Video demo"
    >
      {children ?? <svg viewBox="0 0 28 20" width={34} height={24} aria-hidden="true">
        <path fill="#FF0033" d="M27.4 3.1A3.5 3.5 0 0 0 24.9.6C22.7 0 14 0 14 0S5.3 0 3.1.6A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9a3.5 3.5 0 0 0 2.5 2.5C5.3 20 14 20 14 20s8.7 0 10.9-.6a3.5 3.5 0 0 0 2.5-2.5C28 14.7 28 10 28 10s0-4.7-.6-6.9Z" />
        <path fill="#FFFFFF" d="M11.2 14.2 18.5 10l-7.3-4.2Z" />
      </svg>}
    </a>
  );
}
