import { init, id, tx, lookup } from '@instantdb/core';
import schema from './schema';

const APP_ID = import.meta.env.VITE_INSTANTDB_APP_ID;

if (!APP_ID) {
	throw new Error('VITE_INSTANTDB_APP_ID environment variable is required');
}

export const db = init({ appId: APP_ID, schema });
export { id, tx, lookup };
