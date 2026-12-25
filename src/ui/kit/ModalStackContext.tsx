import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface ModalStackEntry {
  id: string;
  onEscape?: () => void;
}

interface ModalStackContextValue {
  stack: string[];
  registerModal: (id: string, onEscape?: () => void) => () => void;
  isTopModal: (id: string) => boolean;
}

const ModalStackContext = createContext<ModalStackContextValue | null>(null);

/**
 * Stack-based screen & modal coordinator aligned with `game-ui-ux` skill:
 *  - Tracks open modals in strict LIFO order
 *  - Routes `Escape` key exclusively to the topmost dismissible modal
 *  - Preserves focus restoration when modals pop off the stack
 */
export function ModalStackProvider({ children }: { children: ReactNode }) {
  const entriesRef = useRef<ModalStackEntry[]>([]);
  const [stack, setStack] = useState<string[]>([]);

  const registerModal = useCallback((id: string, onEscape?: () => void) => {
    const prevActive =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    entriesRef.current = [...entriesRef.current.filter((e) => e.id !== id), { id, onEscape }];
    setStack(entriesRef.current.map((e) => e.id));

    return () => {
      entriesRef.current = entriesRef.current.filter((e) => e.id !== id);
      setStack(entriesRef.current.map((e) => e.id));
      if (prevActive && typeof prevActive.focus === 'function' && document.contains(prevActive)) {
        prevActive.focus();
      }
    };
  }, []);

  const isTopModal = useCallback(
    (id: string) => {
      if (stack.length === 0) return true;
      return stack[stack.length - 1] === id;
    },
    [stack]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = entriesRef.current[entriesRef.current.length - 1];
      if (!top?.onEscape) return;
      e.preventDefault();
      e.stopPropagation();
      top.onEscape();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const contextValue = useMemo(
    () => ({ stack, registerModal, isTopModal }),
    [stack, registerModal, isTopModal]
  );

  return (
    <ModalStackContext.Provider value={contextValue}>
      {children}
    </ModalStackContext.Provider>
  );
}

export function useModalStack(id: string, isOpen: boolean, onEscape?: () => void): {
  isTop: boolean;
  depth: number;
} {
  const ctx = useContext(ModalStackContext);
  const registerModal = ctx?.registerModal;
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!registerModal || !isOpen) return;
    return registerModal(id, () => escapeRef.current?.());
  }, [registerModal, id, isOpen]);

  if (!ctx) return { isTop: true, depth: 0 };
  const idx = ctx.stack.indexOf(id);
  return {
    isTop: ctx.isTopModal(id),
    depth: idx >= 0 ? idx : 0,
  };
}
