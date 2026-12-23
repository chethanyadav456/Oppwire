export type BuiltInRoute = 'today' | 'feed' | 'calendar' | 'saved' | 'sources' | 'ai' | 'prefs' | 'onboarding';
export type Route = BuiltInRoute | `custom:${string}`;
