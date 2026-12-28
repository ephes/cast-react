// The few drawings the app needs besides words.

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export function VolumeIcon() {
  return <Icon path="M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4.5 4.5 0 010 6M18 6.5a8 8 0 010 11" />;
}

export function MutedIcon() {
  return <Icon path="M4 9.5v5h3.5L12 19V5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" />;
}

export function CloseIcon() {
  return <Icon path="M6 6l12 12M18 6L6 18" />;
}

export function BackIcon() {
  return <Icon path="M20 12H5M11 6l-6 6 6 6" />;
}

export function ForwardIcon() {
  return <Icon path="M4 12h15M13 6l6 6-6 6" />;
}

export function PlayPauseIcon() {
  return (
    <>
      <svg className="cr-i-play" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 3.5v17L21 12z" />
      </svg>
      <svg className="cr-i-pause" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.5 4h4.6v16H5.5zM13.9 4h4.6v16h-4.6z" />
      </svg>
    </>
  );
}
