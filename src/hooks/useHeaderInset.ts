import { useContext } from 'react';
import { NavigationRouteContext } from '@react-navigation/native';
import { headerInsetFor } from '../utils/headerInset';

/** `headerInsetFor` the screen this is drawn in. */
export function useHeaderInset(): number {
  return headerInsetFor(useContext(NavigationRouteContext)?.name);
}
