// Entry point for the TypeORM CLI (npm run migration:*). Not used at runtime.
import 'dotenv/config';
import { DataSource } from 'typeorm';

import { buildDataSourceOptions } from './data-source-options';

export default new DataSource({
  ...buildDataSourceOptions(process.env),
  migrationsRun: false,
});
