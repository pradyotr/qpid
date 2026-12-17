import { useWindowDimensions } from 'react-native';
import { useMe } from './session.web';

export const SIDE_BAR = 390;

/** On a wide screen, people with a profile see their letters in a bar on the left, next to every screen. */
export function useSideBar(): boolean {
  const { width } = useWindowDimensions();
  return !!useMe()?.profile && width >= 1000;
}
