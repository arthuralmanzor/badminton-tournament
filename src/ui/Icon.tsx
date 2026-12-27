const PATHS = {
  back: 'm15 5-7 7 7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H8',
  rotate: 'M3 3h8v11H3zM15 13h6v8H9v-3M15 4a5 5 0 0 1 5 5m0 0-2.2-2.2M20 9l2.2-2.2',
  swap: 'M4 8h15l-4-4M20 16H5l4 4',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  close: 'm6 6 12 12M18 6 6 18',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  import: 'M12 4v11M8 11l4 4 4-4M5 13v7h14v-7',
  sync: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3M20 14v.01M20 18v2h-2M14 20h.01',
  later: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  absent: 'M10 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM3 20c0-4 3-6 7-6 1.5 0 2.8.3 4 .9M16 16l5 5M21 16l-5 5',
  matches: 'M4 6h10M4 12h16M4 18h13',
  standings: 'M5 20v-7M12 20V5M19 20v-10',
  setup: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg class={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
