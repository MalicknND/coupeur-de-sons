/** Pictogrammes au trait, 1,6 px, héritant de la couleur du texte. */
type P = { size?: number };
const base = (size: number) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.6,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export const IconMusic = ({ size = 26 }: P) => (
  <svg {...base(size)}><path d="M9 18V5l10-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" /></svg>
);
export const IconAlert = ({ size = 26 }: P) => (
  <svg {...base(size)}><path d="M12 3 2 20h20L12 3Z" /><path d="M12 9v5" /><path d="M12 17h.01" /></svg>
);
export const IconLock = ({ size = 14 }: P) => (
  <svg {...base(size)}><rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
);
export const IconScissors = ({ size = 18 }: P) => (
  <svg {...base(size)}><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><path d="M8 7.5 20 18M20 6 8 16.5" /></svg>
);
export const IconSplit = ({ size = 18 }: P) => (
  <svg {...base(size)}><path d="M12 3v18" /><path d="M7 8 3 12l4 4" /><path d="m17 8 4 4-4 4" /></svg>
);
export const IconMerge = ({ size = 18 }: P) => (
  <svg {...base(size)}><path d="M5 4v6a4 4 0 0 0 4 4h6" /><path d="M19 4v6a4 4 0 0 1-4 4H9" /><path d="m12 11 0 9" /></svg>
);
export const IconSpeed = ({ size = 18 }: P) => (
  <svg {...base(size)}><path d="M4 16a8 8 0 1 1 16 0" /><path d="m12 16 4-5" /></svg>
);
export const IconPlay = ({ size = 16 }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none"><path d="M8 5v14l11-7z" /></svg>
);
export const IconPlayRange = ({ size = 16 }: P) => (
  <svg {...base(size)}><path d="M4 5v14" /><path d="M20 5v14" /><path d="M9 7.5v9l6-4.5z" fill="currentColor" stroke="none" /></svg>
);
export const IconStop = ({ size = 16 }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none"><rect x="6" y="6" width="12" height="12" rx="1" /></svg>
);
export const IconShare = ({ size = 16 }: P) => (
  <svg {...base(size)}><path d="M12 15V4" /><path d="m8 8 4-4 4 4" /><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>
);
export const IconSave = ({ size = 16 }: P) => (
  <svg {...base(size)}><path d="M12 4v11" /><path d="m8 11 4 4 4-4" /><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>
);
export const IconCheck = ({ size = 16 }: P) => (
  <svg {...base(size)}><path d="m5 13 4 4L19 7" /></svg>
);
export const IconSliders = ({ size = 18 }: P) => (
  <svg {...base(size)}><path d="M4 8h10M18 8h2M4 16h3M11 16h9" /><circle cx="16" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></svg>
);
export const IconChevron = ({ size = 18 }: P) => (
  <svg {...base(size)}><path d="m6 9 6 6 6-6" /></svg>
);
export const IconLoop = ({ size = 14 }: P) => (
  <svg {...base(size)}><path d="M17 2l4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></svg>
);
