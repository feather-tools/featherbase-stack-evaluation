import { dropDisposableDatabase, stopApp } from './app';

export default async function globalTeardown() {
  await stopApp();
  await dropDisposableDatabase();
}
