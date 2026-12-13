import { PostgresStore } from '@mastra/pg';

export const pStore = new PostgresStore({
  id: 'postiz-store',
  connectionString: process.env.POSTIZ_MASTRA_DATABASE_URL || process.env.DATABASE_URL!,
  schemaName: process.env.POSTIZ_DATABASE_SCHEMA || undefined,
});
