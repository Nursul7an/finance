import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 22): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
});

export const IconEye = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
export const IconEyeOff = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6" /></svg>;
export const IconMountain = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 20l6-9 4 5 3-4 5 8z" /></svg>;
export const IconList = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M4 7h16M4 12h16M4 17h10" /></svg>;
export const IconPlus = ({ size = 24, ...p }: P) => <svg {...base(size)} strokeWidth={2.4} {...p}><path d="M12 5v14M5 12h14" /></svg>;
export const IconBriefcase = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M9 8V5h6v3" /></svg>;
export const IconSpark = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z" /></svg>;
export const IconBack = ({ size, ...p }: P) => <svg {...base(size)} strokeWidth={2.2} {...p}><path d="M15 5l-7 7 7 7" /></svg>;
export const IconClose = ({ size, ...p }: P) => <svg {...base(size)} strokeWidth={2.2} {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const IconChevron = ({ size = 18, ...p }: P) => <svg {...base(size)} strokeWidth={2} {...p}><path d="M9 5l7 7-7 7" /></svg>;
export const IconSearch = ({ size, ...p }: P) => <svg {...base(size)} strokeWidth={2} {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>;
export const IconCamera = ({ size = 26, ...p }: P) => <svg {...base(size)} {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
export const IconMic = ({ size = 26, ...p }: P) => <svg {...base(size)} {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
export const IconSend = ({ size, ...p }: P) => <svg {...base(size)} strokeWidth={2.2} {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
export const IconGear = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const IconInfo = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>;
export const IconCloudOff = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 3l18 18M8 7.5A5.5 5.5 0 0 1 17.5 10H18a4 4 0 0 1 2 7.5M16 19H7a4 4 0 0 1-1.6-7.7" /></svg>;
export const IconCheck = ({ size = 18, ...p }: P) => <svg {...base(size)} strokeWidth={2.4} {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const IconCard = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10.5h18M7 15h4" /></svg>;
export const IconDebt = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M4 9h15l-4-4M20 15H5l4 4" /></svg>;
export const IconHand = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 20s-7.5-4.4-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" /></svg>;
