import type { ReactNode } from 'react';

/*
 * Ícones próprios dos jogos: traço grosso e pontas redondas, no mesmo peso dos botões chunky.
 * Mesma API de tamanho dos ícones antigos (size), para trocar sem mexer nas telas.
 */
interface IconProps {
  size?: number;
  strokeWidth?: number;
  fill?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}

function Glyph({ size = 20, strokeWidth = 3.6, fill = 'none', children, ...aria }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={aria['aria-hidden'] ?? true}>
      {children}
    </svg>
  );
}

export const ArrowLeft = (props: IconProps) => (<Glyph {...props}><path d="M20 12H5"/><path d="m11.5 5.5-6.5 6.5 6.5 6.5"/></Glyph>);
export const ChevronLeft = (props: IconProps) => (<Glyph {...props}><path d="m15 5-7 7 7 7"/></Glyph>);
export const ChevronRight = (props: IconProps) => (<Glyph {...props}><path d="m9 5 7 7-7 7"/></Glyph>);
export const Play = (props: IconProps) => (<Glyph {...props} strokeWidth={props.strokeWidth ?? 2.4}><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z"/></Glyph>);
export const Check = (props: IconProps) => (<Glyph {...props}><path d="m4.5 12.5 5 5L19.5 7"/></Glyph>);
export const X = (props: IconProps) => (<Glyph {...props}><path d="m6 6 12 12"/><path d="M18 6 6 18"/></Glyph>);
export const AlertTriangle = (props: IconProps) => (<Glyph {...props}><path d="M12 4 3 19.5h18Z"/><path d="M12 10v4.5"/><path d="M12 17.2v.1"/></Glyph>);
export const LoaderCircle = (props: IconProps) => (<Glyph {...props}><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/></Glyph>);
export const LockKeyhole = (props: IconProps) => (<Glyph {...props}><rect x="5" y="11" width="14" height="9.5" rx="3"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/><path d="M12 14.8v2"/></Glyph>);
export const RefreshCcw = (props: IconProps) => (<Glyph {...props}><path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L19.5 9"/><path d="M19.5 4v5h-5"/><path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4.5 15"/><path d="M4.5 20v-5h5"/></Glyph>);
