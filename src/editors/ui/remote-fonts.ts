// Whether this build may fetch fonts from a remote catalog (not in F-Droid, see __REMOTE_FONTS__ in vite.config.ts).
declare const __REMOTE_FONTS__: boolean | undefined;

export function remoteFontsInBuild(): boolean {
  return typeof __REMOTE_FONTS__ === "boolean" ? __REMOTE_FONTS__ : true;
}
