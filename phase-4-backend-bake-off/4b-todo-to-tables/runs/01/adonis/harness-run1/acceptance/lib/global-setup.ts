import { createDisposableDatabase, runScript, startApp } from './app';

export default async function globalSetup() {
  const { databaseUrl } = await createDisposableDatabase();
  runScript('migrate', databaseUrl);
  await startApp();
}
