import { createContext, useContext, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';

const Width = createContext<number | null>(null);

/** Tells everything inside that it has only this much width, for example beside a side bar. */
export function Pane({ width, children }: { width: number; children: ReactNode }) {
  return <Width.Provider value={width}>{children}</Width.Provider>;
}

/** The space that a screen has. Use it instead of useWindowDimensions. */
export function usePane(): { width: number; height: number } {
  const { width, height } = useWindowDimensions();
  return { width: useContext(Width) ?? width, height };
}
