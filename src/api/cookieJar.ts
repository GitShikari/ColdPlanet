import AsyncStorage from '@react-native-async-storage/async-storage';
import { CookieJarCore } from './cookieJarCore';

export * from './cookieJarCore';

export const clientCookieJar = new CookieJarCore(AsyncStorage);
