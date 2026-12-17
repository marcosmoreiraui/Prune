import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Tooltip } from '../arc/tooltip/tooltip';
import styles from './controls.module.css';

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
  size?: 'sm' | 'md';
  pressed?: boolean;
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
  noTooltip?: boolean;
  /** the tooltip's text when it says more than the name (the name stays the accessible label) */
  tooltip?: string;
  children: ReactNode;
}

/** Icon-only button: aria-label with the name, tooltip with name and shortcut. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, shortcut, size = 'md', pressed, tooltipSide = 'top', noTooltip, tooltip, children, ...rest }, ref,
) {
  const button = (
    <button ref={ref} type="button" className={styles.iconButton} data-size={size} aria-label={label} aria-keyshortcuts={shortcut}
      aria-pressed={pressed === undefined ? undefined : pressed} {...rest}>
      {children}
    </button>
  );
  if (noTooltip) return button;
  return <Tooltip side={tooltipSide} content={<span className={styles.tooltipLabel}>{tooltip || label}{shortcut && <Kbd>{shortcut}</Kbd>}</span>}>{button}</Tooltip>;
});

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'ghost' | 'secondary' | 'accent';
  size?: 'xs' | 'sm' | 'md';
  wide?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'ghost', size = 'sm', wide, className, children, ...rest }, ref,
) {
  return <button ref={ref} type="button" className={[styles.button, styles[variant], className].filter(Boolean).join(' ')} data-size={size} data-wide={wide || undefined} {...rest}>{children}</button>;
});

export function Separator() {
  return <span className={styles.separator} aria-hidden="true" />;
}
