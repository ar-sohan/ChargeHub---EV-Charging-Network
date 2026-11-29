import { MigrationInterface, QueryRunner } from 'typeorm';

export class Garages1795964557707 implements MigrationInterface {
  name = 'Garages1795964557707';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."bay_kind" AS ENUM('PARKING', 'CHARGING')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."connector_type" AS ENUM('TYPE2', 'CCS2', 'CHADEMO', 'GBT', 'TYPE1', 'SOCKET_3PIN')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."bay_status" AS ENUM('ACTIVE', 'OUT_OF_SERVICE', 'DISABLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "bays" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "garage_id" uuid NOT NULL, "label" character varying(30) NOT NULL, "kind" "public"."bay_kind" NOT NULL, "connector" "public"."connector_type", "power_kw" numeric(6,1), "price_per_hour" numeric(10,2) NOT NULL, "status" "public"."bay_status" NOT NULL DEFAULT 'ACTIVE', "notes" character varying(300), CONSTRAINT "ck_bays_charger_fields" CHECK (("kind" = 'PARKING') OR ("connector" IS NOT NULL AND "power_kw" IS NOT NULL)), CONSTRAINT "ck_bays_price_positive" CHECK ("price_per_hour" > 0), CONSTRAINT "PK_884565da9a418b01d1a2ef7306d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_36916d84bbaf1a9ae480d59899" ON "bays" ("garage_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_de0cc8f7eb10b2531153cbfdfb" ON "bays" ("status") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_bays_garage_label" ON "bays" ("garage_id", "label") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."garage_status" AS ENUM('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'SUSPENDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "garages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "owner_id" uuid NOT NULL, "name" character varying(120) NOT NULL, "description" text NOT NULL DEFAULT '', "address_line" character varying(200) NOT NULL, "area" character varying(80) NOT NULL, "city" character varying(80) NOT NULL DEFAULT 'Dhaka', "latitude" double precision NOT NULL, "longitude" double precision NOT NULL, "timezone" character varying(64) NOT NULL DEFAULT 'Asia/Dhaka', "contact_phone" character varying(20), "photos" text array NOT NULL DEFAULT '{}', "amenities" text array NOT NULL DEFAULT '{}', "opening_hours" jsonb NOT NULL DEFAULT '{"mon":{"open":"00:00","close":"24:00"},"tue":{"open":"00:00","close":"24:00"},"wed":{"open":"00:00","close":"24:00"},"thu":{"open":"00:00","close":"24:00"},"fri":{"open":"00:00","close":"24:00"},"sat":{"open":"00:00","close":"24:00"},"sun":{"open":"00:00","close":"24:00"}}', "status" "public"."garage_status" NOT NULL DEFAULT 'DRAFT', "review_note" character varying(500), "reviewed_at" TIMESTAMP WITH TIME ZONE, "reviewed_by_id" uuid, CONSTRAINT "PK_5aab32f702d77c87b2555553919" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9da6199e65856bb2f7b18ab127" ON "garages" ("owner_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2fbf4a761ee14e3d1a85ae3ccf" ON "garages" ("area") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ae3ac299167c9301450aea8248" ON "garages" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_garages_geo" ON "garages" ("latitude", "longitude") `,
    );
    await queryRunner.query(
      `ALTER TABLE "bays" ADD CONSTRAINT "FK_36916d84bbaf1a9ae480d598999" FOREIGN KEY ("garage_id") REFERENCES "garages"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "garages" ADD CONSTRAINT "FK_9da6199e65856bb2f7b18ab1273" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garages" DROP CONSTRAINT "FK_9da6199e65856bb2f7b18ab1273"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bays" DROP CONSTRAINT "FK_36916d84bbaf1a9ae480d598999"`,
    );
    await queryRunner.query(`DROP INDEX "public"."ix_garages_geo"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ae3ac299167c9301450aea8248"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2fbf4a761ee14e3d1a85ae3ccf"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9da6199e65856bb2f7b18ab127"`,
    );
    await queryRunner.query(`DROP TABLE "garages"`);
    await queryRunner.query(`DROP TYPE "public"."garage_status"`);
    await queryRunner.query(`DROP INDEX "public"."uq_bays_garage_label"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_de0cc8f7eb10b2531153cbfdfb"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_36916d84bbaf1a9ae480d59899"`,
    );
    await queryRunner.query(`DROP TABLE "bays"`);
    await queryRunner.query(`DROP TYPE "public"."bay_status"`);
    await queryRunner.query(`DROP TYPE "public"."connector_type"`);
    await queryRunner.query(`DROP TYPE "public"."bay_kind"`);
  }
}
