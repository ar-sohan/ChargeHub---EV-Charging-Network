import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { BookingStatus } from '../booking.enums';

export class QuoteQuery {
  @ApiProperty()
  @IsUUID()
  bayId!: string;

  @ApiProperty({ example: '2026-12-01T10:00:00+06:00' })
  @IsISO8601({ strict: true })
  startsAt!: string;

  @ApiProperty({ example: '2026-12-01T12:00:00+06:00' })
  @IsISO8601({ strict: true })
  endsAt!: string;
}

export class CreateBookingDto extends QuoteQuery {
  @ApiPropertyOptional({ example: 'DHAKA METRO GA 11-2345' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  vehiclePlate?: string;

  @ApiPropertyOptional({ example: 'BYD Atto 3' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  vehicleModel?: string;
}

export class CancelBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class OwnerCancelBookingDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason!: string;
}

export class CheckOutDto {
  @ApiPropertyOptional({ example: 18.4 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(2000)
  energyKwh?: number;
}

export class ListBookingsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: BookingStatus })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  @ApiPropertyOptional({ enum: ['upcoming', 'past', 'active'] })
  @IsOptional()
  @IsIn(['upcoming', 'past', 'active'])
  scope?: 'upcoming' | 'past' | 'active';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  garageId?: string;

  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'Bookings starting that local day',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;

  @ApiPropertyOptional({
    description: 'Reference, plate or driver name (owners/admins)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class AvailabilityQuery {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use YYYY-MM-DD' })
  date!: string;
}
