/* Ícones desenhados para o YouTune (traço de 1,6 px em grade de 20). */
const P: Record<string, string> = {
  plus: 'M10 4v12M4 10h12',
  home: 'M3.5 9 10 3.8 16.5 9v7.2h-4.3v-4.4H7.8v4.4H3.5z',
  folder: 'M2.8 5.5c0-.6.5-1 1-1h4l1.6 1.8h6.8c.6 0 1 .4 1 1v8.2c0 .6-.4 1-1 1H3.8c-.5 0-1-.4-1-1z',
  library: 'M4 3.5v13M7.5 3.5v13M11 4l3.8 12.2M16.4 15.8 12.6 3.6',
  settings: 'M10 12.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM16 10.8l1.4 1.1-1.5 2.6-1.7-.6a5.6 5.6 0 0 1-1.5.9l-.3 1.8H9.4l-.3-1.8a5.6 5.6 0 0 1-1.5-.9l-1.7.6-1.5-2.6 1.4-1.1a5.4 5.4 0 0 1 0-1.7L4.4 8.1l1.5-2.6 1.7.6c.4-.4 1-.7 1.5-.9l.3-1.8h3l.3 1.8c.6.2 1.1.5 1.5.9l1.7-.6 1.5 2.6L16 9.2c.1.5.1 1.1 0 1.6z',
  play: 'M6.5 4.2v11.6L15.5 10z',
  pause: 'M6.5 4.5v11M13.5 4.5v11',
  stop: 'M5.5 5.5h9v9h-9z',
  toStart: 'M5 4.5v11M15 4.8v10.4L7.6 10z',
  loop: 'M4 9.2V8a2.5 2.5 0 0 1 2.5-2.5h9M13 3l2.5 2.5L13 8M16 10.8V12a2.5 2.5 0 0 1-2.5 2.5h-9M7 17l-2.5-2.5L7 12',
  upload: 'M10 13V3.8M6.3 7.3 10 3.6l3.7 3.7M3.5 12.5v2.7c0 .6.4 1 1 1h11c.6 0 1-.4 1-1v-2.7',
  download: 'M10 3.5v9.2M6.3 9 10 12.7 13.7 9M3.5 12.5v2.7c0 .6.4 1 1 1h11c.6 0 1-.4 1-1v-2.7',
  mic: 'M10 12.6a2.6 2.6 0 0 0 2.6-2.6V5.4a2.6 2.6 0 1 0-5.2 0V10a2.6 2.6 0 0 0 2.6 2.6zM5 9.6a5 5 0 0 0 10 0M10 14.6v2.6',
  file: 'M5 2.8h6.5L15 6.3v10.9H5zM11.3 2.8v3.7H15',
  more: 'M5 10h.01M10 10h.01M15 10h.01',
  trash: 'M4 5.5h12M8 5.5V3.8h4v1.7M5.5 5.5l.8 10.7h7.4l.8-10.7',
  edit: 'M12.6 4.2l3.2 3.2-8.6 8.6H4v-3.2z',
  copy: 'M7 7h9v9H7zM13 7V4H4v9h3',
  search: 'M9 14.2A5.2 5.2 0 1 0 9 3.8a5.2 5.2 0 0 0 0 10.4zM12.8 12.8l3.7 3.7',
  close: 'M5 5l10 10M15 5 5 15',
  check: 'M4.5 10.5 8.3 14l7.2-8',
  chevronDown: 'M5.5 8 10 12.5 14.5 8',
  chevronLeft: 'M12 5 7 10l5 5',
  chevronRight: 'M8 5l5 5-5 5',
  power: 'M10 3.5V10M6.2 5.8a6 6 0 1 0 7.6 0',
  undo: 'M7.5 4.5 4 8l3.5 3.5M4.5 8h7a4.5 4.5 0 0 1 0 9H8',
  redo: 'M12.5 4.5 16 8l-3.5 3.5M15.5 8h-7a4.5 4.5 0 0 0 0 9H12',
  reset: 'M4 10a6 6 0 1 0 1.8-4.3M4 3.5v3.3h3.3',
  volume: 'M3.5 7.5h3l4-3.3v11.6l-4-3.3h-3zM13.5 7.2a3.6 3.6 0 0 1 0 5.6M15.6 5.2a6.4 6.4 0 0 1 0 9.6',
  mute: 'M3.5 7.5h3l4-3.3v11.6l-4-3.3h-3zM13.5 8l4 4M17.5 8l-4 4',
  zoomIn: 'M9 14.2A5.2 5.2 0 1 0 9 3.8a5.2 5.2 0 0 0 0 10.4zM12.8 12.8l3.7 3.7M9 6.8v4.4M6.8 9h4.4',
  zoomOut: 'M9 14.2A5.2 5.2 0 1 0 9 3.8a5.2 5.2 0 0 0 0 10.4zM12.8 12.8l3.7 3.7M6.8 9h4.4',
  fit: 'M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13',
  info: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 9v4.5M10 6.5h.01',
  wave: 'M2.5 10h1.5M6 6.5v7M9 3.5v13M12 7v6M15 5v10M17.5 9v2',
  record: 'M10 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  target: 'M10 16.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM10 12.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  history: 'M3.5 10A6.5 6.5 0 1 0 5.4 5.4M3.5 3.8v3h3M10 6.5V10l2.5 1.8',
  save: 'M4 3.5h9.5L16.5 6.5v10H4zM7 3.5v4h6v-4M7 16.5v-5h6v5',
  headphones: 'M3.5 13v-2.5a6.5 6.5 0 0 1 13 0V13M3.5 12.5h2.8v4.3H4.5a1 1 0 0 1-1-1zM16.5 12.5h-2.8v4.3h1.8a1 1 0 0 0 1-1z',
  sort: 'M6.5 4v12M3.8 13.3l2.7 2.7 2.7-2.7M13.5 16V4M10.8 6.7l2.7-2.7 2.7 2.7',
  external: 'M11 4h5v5M16 4l-7 7M14 11.5V16H4V6h4.5',
  sliders: 'M4 5.5h6M14 5.5h2M4 10h2M10 10h6M4 14.5h8M16 14.5h0M12 3.8v3.4M8 8.3v3.4M14 12.8v3.4',
  sun: 'M10 13.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM10 2.8v1.6M10 15.6v1.6M2.8 10h1.6M15.6 10h1.6M4.9 4.9l1.1 1.1M14 14l1.1 1.1M4.9 15.1 6 14M14 6l1.1-1.1',
  moon: 'M15.8 12.3A6.5 6.5 0 0 1 7.7 4.2a6.5 6.5 0 1 0 8.1 8.1z',
  call: 'M4.5 3.5h3l1.5 3.8-2 1.3a9 9 0 0 0 4.4 4.4l1.3-2 3.8 1.5v3a1.5 1.5 0 0 1-1.6 1.5A13.5 13.5 0 0 1 3 5.1a1.5 1.5 0 0 1 1.5-1.6z',
  user: 'M10 10a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM4 16.5a6 6 0 0 1 12 0',
  music: 'M7.5 14.5V4.5l9-1.5v10M7.5 14.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM16.5 13a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7.5 7.5l9-1.5',
  disc: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 11.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM5.8 10A4.2 4.2 0 0 1 10 5.8M14.2 10a4.2 4.2 0 0 1-4.2 4.2',
  keys: 'M3 4.5h14v11H3zM6.5 10.5v5M10 4.5v11M13.5 10.5v5M5.5 4.5v6h2v-6M12.5 4.5v6h2v-6',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18, className, stroke = 1.6, title }: { name: IconName; size?: number; className?: string; stroke?: number; title?: string }) {
  const filled = name === 'play' || name === 'stop' || name === 'record';
  const round = name === 'more';
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" className={className} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={round ? 2.6 : stroke} strokeLinecap="round" strokeLinejoin="round">
      {title && <title>{title}</title>}
      <path d={P[name]} />
    </svg>
  );
}

/** Dois ícones no mesmo lugar: ao trocar, um encolhe e some enquanto o outro aparece. */
export function SwapIcon({ on, a, b, size, stroke }: { on: boolean; a: IconName; b: IconName; size?: number; stroke?: number }) {
  return (
    <span className="icon-swap" data-on={on}>
      <Icon name={a} size={size} stroke={stroke} />
      <Icon name={b} size={size} stroke={stroke} />
    </span>
  );
}

/** Marca do app: um diapasão (o garfo de metal que dá a nota para afinar) em forma de Y. Segue as cores do tema. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 5.5C12.5 19 16 27 24 27S35.5 19 35.5 5.5M24 27v12" stroke="currentColor" strokeWidth="5.4" />
      <path className="logo-wave" d="M4.5 7.5v9M43.5 7.5v9" stroke="var(--accent)" strokeWidth="3.6" />
      <circle cx="24" cy="41" r="4.6" fill="var(--accent)" />
    </svg>
  );
}
