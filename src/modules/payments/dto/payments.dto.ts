import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { BD_PHONE } from '../../auth/dto/auth.dto';
import {
  MANUAL_METHODS,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
} from '../payment.enums';

export class CheckoutDto {
  @ApiProperty()
  @IsUUID()
  bookingId!: string;

  @ApiPropertyOptional({
    description: 'Retries with the same key return the same checkout',
  })
  @IsOptional()
  @IsString()
  @Length(8, 64)
  idempotencyKey?: string;
}

export class ManualPaymentDto {
  @ApiProperty()
  @IsUUID()
  bookingId!: string;

  @ApiProperty({ enum: MANUAL_METHODS })
  @IsIn(MANUAL_METHODS)
  method!: PaymentMethod.BKASH | PaymentMethod.NAGAD;

  @ApiProperty({
    example: '9KD7XQ2M1A',
    description: 'TrxID from the bKash/Nagad SMS',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z0-9]{8,20}$/, {
    message: 'Enter the transaction ID exactly as in the SMS',
  })
  walletTxnId!: string;

  @ApiProperty({
    example: '01712345678',
    description: 'The number you sent the money from',
  })
  @Matches(BD_PHONE, { message: 'Enter the wallet number you paid from' })
  payerAccount!: string;
}

export class SandboxPayDto {
  @ApiProperty({ example: '4242 4242 4242 4242' })
  @IsString()
  @MaxLength(23)
  number!: string;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  expMonth!: number;

  @ApiProperty({ example: 2030 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2100)
  expYear!: number;

  @ApiProperty({ example: '123' })
  @IsString()
  @Length(3, 4)
  cvc!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;
}

export class ListPaymentsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional({
    description: 'Payment/booking reference, TrxID or payer number',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class RejectPaymentDto {
  @ApiProperty({ example: 'No matching transaction on the merchant statement' })
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason!: string;
}

export class RefundPaymentDto {
  @ApiPropertyOptional({
    description: 'Defaults to the amount due (or the full remaining amount)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount?: number;

  @ApiPropertyOptional({
    description: 'Required for bKash/Nagad: the refund transfer id',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  reference?: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class RequestPayoutDto {
  @ApiPropertyOptional({
    description: 'Defaults to the whole available balance',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount?: number;
}

export class ProcessPayoutDto {
  @ApiPropertyOptional({
    description: 'Transfer id; required when marking paid',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  reference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ListPayoutsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PayoutStatus })
  @IsOptional()
  @IsEnum(PayoutStatus)
  status?: PayoutStatus;
}
