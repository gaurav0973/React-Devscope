// Just enough of react / react-native for `npm run typecheck:client`. Not shipped: an app
// type-checks DevScope's files against its own installed react-native types.
declare const __DEV__: boolean;
declare function require(id: string): any;

declare module 'react' {
  export function createElement(type: any, props?: any, ...children: any[]): any;
}
declare module 'react-native' {
  export const AppRegistry: { setWrapperComponentProvider(provider: () => any): void };
  export const AppState: { addEventListener(type: 'change', listener: (state: string) => void): { remove(): void } };
  export const Linking: {
    openURL(url: string): Promise<any>;
    getInitialURL(): Promise<string | null | undefined>;
    addEventListener(type: 'url', handler: (e: { url: string }) => void): { remove(): void };
  };
  export const NativeModules: { [name: string]: any };
  export const Platform: { OS: 'ios' | 'android' | 'web' | 'windows' | 'macos' };
  export const View: any;
}
