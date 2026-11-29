import { MigrationInterface, QueryRunner } from 'typeorm';

export class Maintenance1795965597362 implements MigrationInterface {
  name = 'Maintenance1795965597362';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_type" AS ENUM('FAULT', 'UPGRADE', 'INSPECTION')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_category" AS ENUM('CHARGER', 'ELECTRICAL', 'PARKING_SPACE', 'NETWORK', 'SAFETY', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_severity" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_status" AS ENUM('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "maintenance_tickets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "reference" character varying(12) NOT NULL, "garage_id" uuid NOT NULL, "bay_id" uuid, "type" "public"."ticket_type" NOT NULL, "category" "public"."ticket_category" NOT NULL, "severity" "public"."ticket_severity" NOT NULL, "title" character varying(140) NOT NULL, "description" text NOT NULL, "photos" text array NOT NULL DEFAULT '{}', "status" "public"."ticket_status" NOT NULL DEFAULT 'OPEN', "reported_by_id" uuid NOT NULL, "reporter_role" "public"."user_role" NOT NULL, "technician_id" uuid, "takes_bay_offline" boolean NOT NULL DEFAULT false, "expected_back_at" TIMESTAMP WITH TIME ZONE, "assigned_at" TIMESTAMP WITH TIME ZONE, "started_at" TIMESTAMP WITH TIME ZONE, "resolved_at" TIMESTAMP WITH TIME ZONE, "closed_at" TIMESTAMP WITH TIME ZONE, "resolution_note" text, "parts_used" jsonb NOT NULL DEFAULT '[]', "labor_hours" numeric(5,1), "checklist" jsonb, CONSTRAINT "PK_6864618af429f4de6b8aede5afa" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_tickets_reference" ON "maintenance_tickets" ("reference") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1357e7591fb2ccdd70698b14ae" ON "maintenance_tickets" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_tickets_technician_status" ON "maintenance_tickets" ("technician_id", "status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_tickets_garage_status" ON "maintenance_tickets" ("garage_id", "status") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_event_kind" AS ENUM('CREATED', 'STATUS', 'ASSIGNED', 'NOTE', 'BAY_OFFLINE', 'BAY_ONLINE', 'BOOKING_MOVED', 'BOOKING_CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "maintenance_ticket_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ticket_id" uuid NOT NULL, "actor_id" uuid, "kind" "public"."ticket_event_kind" NOT NULL, "to_status" "public"."ticket_status", "note" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_932f9e8a262ba2c1f0da3d86d78" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1adb8fd8bc904baab26988d8fd" ON "maintenance_ticket_events" ("ticket_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "FK_e51eb049180d9da336d53eba1a7" FOREIGN KEY ("garage_id") REFERENCES "garages"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "FK_13fd66fd53e916493d5f390052c" FOREIGN KEY ("bay_id") REFERENCES "bays"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "FK_811850b3aa93a48b90cbcbe91f9" FOREIGN KEY ("reported_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "FK_64fbb7bc8e5fb03f466b161e21b" FOREIGN KEY ("technician_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_ticket_events" ADD CONSTRAINT "FK_1adb8fd8bc904baab26988d8fd3" FOREIGN KEY ("ticket_id") REFERENCES "maintenance_tickets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_ticket_events" ADD CONSTRAINT "FK_5c58ea2396bff74375764bddce5" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "maintenance_ticket_events" DROP CONSTRAINT "FK_5c58ea2396bff74375764bddce5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_ticket_events" DROP CONSTRAINT "FK_1adb8fd8bc904baab26988d8fd3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" DROP CONSTRAINT "FK_64fbb7bc8e5fb03f466b161e21b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" DROP CONSTRAINT "FK_811850b3aa93a48b90cbcbe91f9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" DROP CONSTRAINT "FK_13fd66fd53e916493d5f390052c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tickets" DROP CONSTRAINT "FK_e51eb049180d9da336d53eba1a7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1adb8fd8bc904baab26988d8fd"`,
    );
    await queryRunner.query(`DROP TABLE "maintenance_ticket_events"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_event_kind"`);
    await queryRunner.query(`DROP INDEX "public"."ix_tickets_garage_status"`);
    await queryRunner.query(
      `DROP INDEX "public"."ix_tickets_technician_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1357e7591fb2ccdd70698b14ae"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_tickets_reference"`);
    await queryRunner.query(`DROP TABLE "maintenance_tickets"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_status"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_severity"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_category"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_type"`);
  }
}
