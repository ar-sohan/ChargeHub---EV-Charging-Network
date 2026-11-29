import { MigrationInterface, QueryRunner } from 'typeorm';

export class Payments1795965214979 implements MigrationInterface {
  name = 'Payments1795965214979';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."payout_status" AS ENUM('REQUESTED', 'PAID', 'REJECTED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payouts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "owner_id" uuid NOT NULL, "amount" numeric(12,2) NOT NULL, "method" "public"."payout_method" NOT NULL, "account" character varying(60) NOT NULL, "status" "public"."payout_status" NOT NULL DEFAULT 'REQUESTED', "reference" character varying(64), "note" character varying(300), "processed_at" TIMESTAMP WITH TIME ZONE, "processed_by_id" uuid, CONSTRAINT "PK_76855dc4f0a6c18c72eea302e87" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e76417c291df777a709a973ffe" ON "payouts" ("owner_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3f32ee6d2385d9a8bc0cc92af5" ON "payouts" ("status") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_method" AS ENUM('CARD', 'BKASH', 'NAGAD')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_status" AS ENUM('INITIATED', 'AWAITING_VERIFICATION', 'CAPTURED', 'VERIFIED', 'FAILED', 'REJECTED', 'CANCELLED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "reference" character varying(16) NOT NULL, "booking_id" uuid NOT NULL, "driver_id" uuid NOT NULL, "amount" numeric(10,2) NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'BDT', "method" "public"."payment_method" NOT NULL, "status" "public"."payment_status" NOT NULL, "gateway_session_id" character varying(64), "gateway_txn_id" character varying(64), "instrument" character varying(40), "wallet_txn_id" character varying(40), "payer_account" character varying(20), "failure_reason" character varying(300), "verified_at" TIMESTAMP WITH TIME ZONE, "verified_by_id" uuid, "rejection_reason" character varying(300), "refund_due_amount" numeric(10,2) NOT NULL DEFAULT '0', "refunded_amount" numeric(10,2) NOT NULL DEFAULT '0', "refunded_at" TIMESTAMP WITH TIME ZONE, "refund_reference" character varying(64), "idempotency_key" character varying(64), CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_reference" ON "payments" ("reference") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e86edf76dc2424f123b9023a2b" ON "payments" ("booking_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1011df5653b62cccb53aa1d007" ON "payments" ("driver_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_32b41cdb985a296213e9a928b5" ON "payments" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_754e2dd4e37d9f81016138bf7d" ON "payments" ("gateway_session_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_idempotency" ON "payments" ("driver_id", "idempotency_key") WHERE idempotency_key IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_wallet_txn" ON "payments" ("method", "wallet_txn_id") WHERE wallet_txn_id IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_live_per_booking" ON "payments" ("booking_id") WHERE status IN ('INITIATED','AWAITING_VERIFICATION','CAPTURED','VERIFIED','REFUND_PENDING','PARTIALLY_REFUNDED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ledger_entry_type" AS ENUM('EARNING', 'PAYOUT', 'PAYOUT_REVERSAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ledger_entries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "owner_id" uuid NOT NULL, "type" "public"."ledger_entry_type" NOT NULL, "amount" numeric(12,2) NOT NULL, "booking_id" uuid, "payout_id" uuid, "description" character varying(200) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6efcb84411d3f08b08450ae75d5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_ledger_booking_earning" ON "ledger_entries" ("booking_id", "type") WHERE booking_id IS NOT NULL AND type = 'EARNING'`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_ledger_owner_created" ON "ledger_entries" ("owner_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" SET DEFAULT '{"mon":{"open":"00:00","close":"24:00"},"tue":{"open":"00:00","close":"24:00"},"wed":{"open":"00:00","close":"24:00"},"thu":{"open":"00:00","close":"24:00"},"fri":{"open":"00:00","close":"24:00"},"sat":{"open":"00:00","close":"24:00"},"sun":{"open":"00:00","close":"24:00"}}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" ADD CONSTRAINT "FK_e76417c291df777a709a973ffe9" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_e86edf76dc2424f123b9023a2b2" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_1011df5653b62cccb53aa1d0079" FOREIGN KEY ("driver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_entries" ADD CONSTRAINT "FK_cea15d62f81ba5fbd86d987946e" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ledger_entries" DROP CONSTRAINT "FK_cea15d62f81ba5fbd86d987946e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "FK_1011df5653b62cccb53aa1d0079"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "FK_e86edf76dc2424f123b9023a2b2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" DROP CONSTRAINT "FK_e76417c291df777a709a973ffe9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garages" ALTER COLUMN "opening_hours" SET DEFAULT '{"fri": {"open": "00:00", "close": "24:00"}, "mon": {"open": "00:00", "close": "24:00"}, "sat": {"open": "00:00", "close": "24:00"}, "sun": {"open": "00:00", "close": "24:00"}, "thu": {"open": "00:00", "close": "24:00"}, "tue": {"open": "00:00", "close": "24:00"}, "wed": {"open": "00:00", "close": "24:00"}}'`,
    );
    await queryRunner.query(`DROP INDEX "public"."ix_ledger_owner_created"`);
    await queryRunner.query(`DROP INDEX "public"."uq_ledger_booking_earning"`);
    await queryRunner.query(`DROP TABLE "ledger_entries"`);
    await queryRunner.query(`DROP TYPE "public"."ledger_entry_type"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_payments_live_per_booking"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_payments_wallet_txn"`);
    await queryRunner.query(`DROP INDEX "public"."uq_payments_idempotency"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_754e2dd4e37d9f81016138bf7d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_32b41cdb985a296213e9a928b5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1011df5653b62cccb53aa1d007"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e86edf76dc2424f123b9023a2b"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_payments_reference"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TYPE "public"."payment_status"`);
    await queryRunner.query(`DROP TYPE "public"."payment_method"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3f32ee6d2385d9a8bc0cc92af5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e76417c291df777a709a973ffe"`,
    );
    await queryRunner.query(`DROP TABLE "payouts"`);
    await queryRunner.query(`DROP TYPE "public"."payout_status"`);
  }
}
