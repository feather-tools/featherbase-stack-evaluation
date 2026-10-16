import { init } from '@instantdb/react-native';
import { schema } from './schema';

const APP_ID = process.env.EXPO_PUBLIC_INSTANT_APP_ID || 'YOUR_INSTANTDB_APP_ID'; // placeholder: the original app id was removed for publication

export const db = init({ appId: APP_ID, schema });

