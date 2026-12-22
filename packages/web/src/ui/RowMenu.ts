import {
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

/** One entry of a row's menu. */
export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export interface RowMenuProps {
  /** The name of the button that opens the menu, naming its row. */
  readonly label: string;
  /** The visible text of that button. */
  readonly text: string;
  readonly items: readonly MenuItem[];
}

/**
 * The More menu of a row (specs/workflows-screen-redesign, AC-10): a button that opens a list of actions. Enter, Space or
 * the arrow keys open it, the arrow keys, Home and End move through it, Enter or Space chooses, and Escape closes it and
 * gives focus back. The list is drawn in the page body, so a table cell cannot cut it off.
 */
export function RowMenu(props: RowMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ readonly top: number; readonly right: number }>({ top: 0, right: 0 });
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const id = useId();

  const enabled = (): HTMLElement[] => [
    ...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []),
  ];

  const show = useCallback(() => {
    const rect = button.current?.getBoundingClientRect();
    if (rect !== undefined) {
      setAt({ top: rect.bottom + 4, right: Math.max(0, window.innerWidth - rect.right) });
    }
    setOpen(true);
  }, []);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      button.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (open) {
      list.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    }
  }, [open]);

  // A press outside, or a scroll of the page, closes the menu without moving focus.
  useEffect(() => {
    if (!open) {
      return;
    }
    const outside = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && !list.current?.contains(target) && !button.current?.contains(target)) {
        setOpen(false);
      }
    };
    const away = (): void => setOpen(false);
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [open]);

  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      show();
    }
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [
      ...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []),
    ];
    const index = items.findIndex((item) => item === item.ownerDocument.activeElement);
    const focus = (next: number): void => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        focus(index + 1);
        break;
      case 'ArrowUp':
        focus(index < 0 ? items.length - 1 : index - 1);
        break;
      case 'Home':
        focus(0);
        break;
      case 'End':
        focus(items.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        close(true);
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
    }
  };

  return h(
    'span',
    { className: 'row-menu' },
    h(
      'button',
      {
        ref: button,
        type: 'button',
        'aria-label': props.label,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
        onClick: () => (open ? close(false) : show()),
        onKeyDown: onButtonKey,
      },
      `${props.text} ▾`,
    ),
    open
      ? createPortal(
          h(
            'div',
            {
              ref: list,
              id,
              role: 'menu',
              'aria-label': props.label,
              className: 'row-menu-list',
              style: { top: at.top, right: at.right },
              onKeyDown: onMenuKey,
            },
            ...props.items.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  role: 'menuitem',
                  disabled: item.disabled === true,
                  onClick: () => {
                    close(true);
                    item.onSelect();
                  },
                },
                item.label,
              ),
            ),
          ),
          document.body,
        )
      : null,
  );
}
