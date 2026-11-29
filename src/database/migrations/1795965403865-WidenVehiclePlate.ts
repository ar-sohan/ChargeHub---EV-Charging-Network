import { MigrationInterface, QueryRunner } from 'typeorm';

export class WidenVehiclePlate1795965403865 implements MigrationInterface {
  name = 'WidenVehiclePlate1795965403865';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // In-place type change keeps existing plates (no drop/re-add).
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "vehicle_plate" TYPE character varying(32)`,
    );
    // Opening-hours default now lives in code; a jsonb default made every
    // generated migration re-emit it.
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" DROP DEFAULT`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" SET DEFAULT '{"mon":{"open":"00:00","close":"24:00"},"tue":{"open":"00:00","close":"24:00"},"wed":{"open":"00:00","close":"24:00"},"thu":{"open":"00:00","close":"24:00"},"fri":{"open":"00:00","close":"24:00"},"sat":{"open":"00:00","close":"24:00"},"sun":{"open":"00:00","close":"24:00"}}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "vehicle_plate" TYPE character varying(20)`,
    );
  }
}
