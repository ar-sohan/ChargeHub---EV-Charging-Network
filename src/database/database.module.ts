import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { errorMappers } from '../setup-app';
import { buildDataSourceOptions } from './data-source-options';
import { databaseErrorMapper } from './database-errors';

errorMappers.push(databaseErrorMapper);

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        ...buildDataSourceOptions({
          DATABASE_URL: config.get('DATABASE_URL'),
          DB_HOST: config.get('DB_HOST'),
          DB_PORT: config.get('DB_PORT'),
          DB_USER: config.get('DB_USER'),
          DB_PASSWORD: config.get('DB_PASSWORD'),
          DB_NAME: config.get('DB_NAME'),
          DB_SSL: config.get('DB_SSL'),
          DB_LOGGING: config.get('DB_LOGGING'),
          DB_RUN_MIGRATIONS: config.get('DB_RUN_MIGRATIONS'),
          DB_POOL_SIZE: config.get('DB_POOL_SIZE'),
        }),
        autoLoadEntities: true,
      }),
    }),
  ],
})
export class DatabaseModule {}
