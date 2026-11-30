import React, { createContext, useContext, useState, useCallback, useRef } from 'react';

// Tiny navigation + global app state, no external nav dependency.
export type Route =
  | 'splash' | 'welcome' | 'login' | 'register'
  | 'permissions' | 'coupleStart' | 'createCouple' | 'joinCouple' | 'pairingSuccess'
  | 'dashboard' | 'apps' | 'location' | 'analytics' | 'partner' | 'settings'
  | 'coupleManage' | 'restricted' | 'otp';

type NavState = { stack: { route: Route; params?: any }[] };

type User = { uid: string; name: string; email: string; role?: string; coupleId?: string | null };
type Couple = any;

type Ctx = {
  user: User | null;
  couple: Couple | null;
  route: Route;
  params: any;
  go: (route: Route, params?: any) => void;
  reset: (route: Route, params?: any) => void;
  back: () => void;
  setUser: (u: User | null) => void;
  setCouple: (c: Couple | null) => void;
};

const AppCtx = createContext<Ctx>({} as Ctx);
export const useApp = () => useContext(AppCtx);

export const AppProvider: React.FC<{ children: React.ReactNode; initialRoute: Route }> = ({ children, initialRoute }) => {
  const [nav, setNav] = useState<NavState>({ stack: [{ route: initialRoute }] });
  const [user, setUser] = useState<User | null>(null);
  const [couple, setCouple] = useState<Couple | null>(null);
  const navRef = useRef(nav);
  navRef.current = nav;

  const go = useCallback((route: Route, params?: any) => {
    setNav((n) => ({ stack: [...n.stack, { route, params }] }));
  }, []);
  const reset = useCallback((route: Route, params?: any) => {
    setNav({ stack: [{ route, params }] });
  }, []);
  const back = useCallback(() => {
    setNav((n) => (n.stack.length > 1 ? { stack: n.stack.slice(0, -1) } : n));
  }, []);

  const top = nav.stack[nav.stack.length - 1];
  return (
    <AppCtx.Provider value={{ user, couple, route: top.route, params: top.params, go, reset, back, setUser, setCouple }}>
      {children}
    </AppCtx.Provider>
  );
};
