// React Native boot file: what to hook, read from the app's package.json.
import fs from 'node:fs';
import path from 'node:path';
import { NATIVE_TEMPLATES_DIR } from '../../paths.mjs';

// In boot-file order. An SDK with `analytics` joins the single ds.attachAnalytics({...}) call,
// which goes where the first analytics SDK is.
const SDKS = [
  { dep: 'axios', label: 'axios', imports: [`import axios from 'axios';`], hooks: [`  ds.attachAxios(axios); // global axios (instances from axios.create are attached where they are made)`] },
  { dep: '@react-native-firebase/messaging', label: 'Firebase messaging', imports: [`import messaging from '@react-native-firebase/messaging';`], hooks: [`  ds.attachFirebaseMessaging(messaging());`] },
  { dep: '@notifee/react-native', label: 'Notifee', imports: [`import notifee from '@notifee/react-native';`], hooks: [`  ds.attachNotifee(notifee);`] },
  {
    dep: '@react-native-firebase/analytics', label: 'Firebase Analytics',
    imports: [`import * as firebaseAnalytics from '@react-native-firebase/analytics';`],
    hooks: [`  const fa: any = firebaseAnalytics;`],
    analytics: 'firebase: fa.getAnalytics ? fa.getAnalytics() : fa.default()',
  },
  { dep: 'react-native-fbsdk-next', label: 'Facebook AppEvents', imports: [`import { AppEventsLogger } from 'react-native-fbsdk-next';`], hooks: [], analytics: 'facebook: AppEventsLogger' },
  { dep: 'react-native-webengage', label: 'WebEngage', imports: [`import WebEngage from 'react-native-webengage';`], hooks: [`  ds.attachWebEngageClass(WebEngage);`] },
  { dep: 'react-native-customui', label: 'Razorpay (customui)', imports: [`import Razorpay from 'react-native-customui';`], hooks: [`  ds.attachRazorpay(Razorpay);`] },
  { dep: 'react-native-razorpay', label: 'Razorpay', imports: [`import RazorpayCheckout from 'react-native-razorpay';`], hooks: [`  ds.attachRazorpay(RazorpayCheckout);`] },
];

/** @returns {{ src: string, found: string[] }} boot.ts source and the SDKs it hooks */
export function nativeBoot(deps) {
  const used = SDKS.filter(s => deps[s.dep]);
  const analytics = used.filter(s => s.analytics);
  const imports = used.flatMap(s => s.imports);
  const hooks = [];
  for (const s of used) {
    hooks.push(...s.hooks);
    if (s === analytics[analytics.length - 1]) hooks.push(`  ds.attachAnalytics({ ${analytics.map(a => a.analytics).join(', ')} });`);
  }
  const src = fs.readFileSync(path.join(NATIVE_TEMPLATES_DIR, 'boot.ts'), 'utf8')
    .replace('//@@IMPORTS', imports.join('\n') || '// (no SDKs to hook)')
    .replace('//@@HOOKS', hooks.join('\n') || '  // (no SDKs to hook)');
  return { src, found: used.map(s => s.label) };
}
