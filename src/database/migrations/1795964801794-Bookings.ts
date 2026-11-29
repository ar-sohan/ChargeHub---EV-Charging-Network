import { MigrationInterface, QueryRunner } from 'typeorm';

export class Bookings1795964801794 implements MigrationInterface {
  name = 'Bookings1795964801794';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Lets the exclusion constraint combine uuid equality with range overlap.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);
    await queryRunner.query(
      `CREATE TYPE "public"."booking_status" AS ENUM('PENDING_PAYMENT', 'PAYMENT_REVIEW', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'NO_SHOW')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."cancelled_by" AS ENUM('DRIVER', 'OWNER', 'ADMIN', 'SYSTEM')`,
    );
    await queryRunner.query(
      `CREATE TABLE "bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "reference" character varying(12) NOT NULL, "driver_id" uuid NOT NULL, "bay_id" uuid NOT NULL, "garage_id" uuid NOT NULL, "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL, "ends_at" TIMESTAMP WITH TIME ZONE NOT NULL, "status" "public"."booking_status" NOT NULL DEFAULT 'PENDING_PAYMENT', "hold_expires_at" TIMESTAMP WITH TIME ZONE, "vehicle_plate" character varying(20), "vehicle_model" character varying(60), "hourly_rate" numeric(10,2) NOT NULL, "duration_minutes" integer NOT NULL, "amount" numeric(10,2) NOT NULL, "platform_fee" numeric(10,2) NOT NULL, "owner_earning" numeric(10,2) NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'BDT', "checked_in_at" TIMESTAMP WITH TIME ZONE, "checked_out_at" TIMESTAMP WITH TIME ZONE, "energy_kwh" numeric(8,2), "overstay_minutes" integer NOT NULL DEFAULT '0', "cancelled_at" TIMESTAMP WITH TIME ZONE, "cancelled_by" "public"."cancelled_by", "cancellation_reason" character varying(300), CONSTRAINT "ck_bookings_window" CHECK ("ends_at" > "starts_at"), CONSTRAINT "ex_bookings_no_overlap" EXCLUDE USING gist ("bay_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&) WHERE ("status" IN ('PENDING_PAYMENT','PAYMENT_REVIEW','CONFIRMED','CHECKED_IN')), CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_bookings_reference" ON "bookings" ("reference") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_48b267d894e32a25ebde4b207a" ON "bookings" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_bookings_garage_starts" ON "bookings" ("garage_id", "starts_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_bookings_driver_created" ON "bookings" ("driver_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_bookings_bay_window" ON "bookings" ("bay_id", "starts_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" SET DEFAULT '{"mon":{"open":"00:00","close":"24:00"},"tue":{"open":"00:00","close":"24:00"},"wed":{"open":"00:00","close":"24:00"},"thu":{"open":"00:00","close":"24:00"},"fri":{"open":"00:00","close":"24:00"},"sat":{"open":"00:00","close":"24:00"},"sun":{"open":"00:00","close":"24:00"}}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_79817be127e277ffc640593de6e" FOREIGN KEY ("driver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_0ff6d093923e87a27f2667b902e" FOREIGN KEY ("bay_id") REFERENCES "bays"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_676abd262f19e781194ae949345" FOREIGN KEY ("garage_id") REFERENCES "garages"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_676abd262f19e781194ae949345"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_0ff6d093923e87a27f2667b902e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_79817be127e277ffc640593de6e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" SET DEFAULT '{"fri": {"open": "00:00", "close": "24:00"}, "mon": {"open": "00:00", "close": "24:00"}, "sat": {"open": "00:00", "close": "24:00"}, "sun": {"open": "00:00", "close": "24:00"}, "thu": {"open": "00:00", "close": "24:00"}, "tue": {"open": "00:00", "close": "24:00"}, "wed": {"open": "00:00", "close": "24:00"}}'`,
    );
    await queryRunner.query(`DROP INDEX "public"."ix_bookings_bay_window"`);
    await queryRunner.query(`DROP INDEX "public"."ix_bookings_driver_created"`);
    await queryRunner.query(`DROP INDEX "public"."ix_bookings_garage_starts"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_48b267d894e32a25ebde4b207a"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_bookings_reference"`);
    await queryRunner.query(`DROP TABLE "bookings"`);
    await queryRunner.query(`DROP TYPE "public"."cancelled_by"`);
    await queryRunner.query(`DROP TYPE "public"."booking_status"`);
  }
}
