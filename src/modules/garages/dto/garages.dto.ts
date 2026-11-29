import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { BD_PHONE } from '../../auth/dto/auth.dto';
import {
  AMENITIES,
  BayKind,
  BayStatus,
  ConnectorType,
  GarageStatus,
} from '../garage.enums';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class DayHoursDto {
  @ApiProperty({ example: '08:00' })
  @Matches(HHMM, { message: 'Use 24-hour HH:mm' })
  open!: string;

  @ApiProperty({ example: '22:00' })
  @Matches(HHMM, { message: 'Use 24-hour HH:mm' })
  close!: string;
}

/** Each day is either { open, close } or null for closed. */
export class OpeningHoursDto {
  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  mon!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  tue!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  wed!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  thu!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  fri!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  sat!: DayHoursDto | null;

  @ApiPropertyOptional({ type: DayHoursDto, nullable: true })
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => DayHoursDto)
  sun!: DayHoursDto | null;
}

export class CreateGarageDto {
  @ApiProperty({ example: 'Gulshan Avenue Parking & Charge' })
  @IsString()
  @Length(3, 120)
  @Transform(trim)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ example: 'House 12, Road 45, Gulshan 2' })
  @IsString()
  @Length(5, 200)
  @Transform(trim)
  addressLine!: string;

  @ApiProperty({ example: 'Gulshan' })
  @IsString()
  @Length(2, 80)
  @Transform(trim)
  area!: string;

  @ApiPropertyOptional({ example: 'Dhaka' })
  @IsOptional()
  @IsString()
  @Length(2, 80)
  city?: string;

  @ApiProperty({ example: 23.7925 })
  @Type(() => Number)
  @IsLatitude()
  latitude!: number;

  @ApiProperty({ example: 90.4078 })
  @Type(() => Number)
  @IsLongitude()
  longitude!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(BD_PHONE, { message: 'Enter a valid Bangladeshi mobile number' })
  contactPhone?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true })
  photos?: string[];

  @ApiPropertyOptional({ isArray: true, enum: AMENITIES })
  @IsOptional()
  @IsArray()
  @IsIn(AMENITIES, { each: true })
  amenities?: string[];

  @ApiPropertyOptional({ type: OpeningHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => OpeningHoursDto)
  openingHours?: OpeningHoursDto;
}

export class UpdateGarageDto extends PartialType(CreateGarageDto) {}

export class CreateBayDto {
  @ApiProperty({ example: 'C1' })
  @IsString()
  @Length(1, 30)
  @Transform(trim)
  label!: string;

  @ApiProperty({ enum: BayKind })
  @IsEnum(BayKind)
  kind!: BayKind;

  @ApiPropertyOptional({ enum: ConnectorType })
  @ValidateIf((o: CreateBayDto) => o.kind === BayKind.CHARGING)
  @IsEnum(ConnectorType, { message: 'Charging bays need a connector type' })
  connector?: ConnectorType;

  @ApiPropertyOptional({ example: 22 })
  @ValidateIf((o: CreateBayDto) => o.kind === BayKind.CHARGING)
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 1 },
    { message: 'Charging bays need a power rating in kW' },
  )
  @Min(1)
  @Max(400)
  powerKw?: number;

  @ApiProperty({ example: 180, description: 'BDT per hour' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(10)
  @Max(10000)
  pricePerHour!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class UpdateBayDto extends PartialType(CreateBayDto) {
  @ApiPropertyOptional({ enum: [BayStatus.ACTIVE, BayStatus.DISABLED] })
  @IsOptional()
  @IsIn([BayStatus.ACTIVE, BayStatus.DISABLED], {
    message:
      'Owners can enable or disable a bay; maintenance controls OUT_OF_SERVICE',
  })
  status?: BayStatus.ACTIVE | BayStatus.DISABLED;
}

export class SearchGaragesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 23.7808 })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({ example: 90.4093 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  @ApiPropertyOptional({ default: 10, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(50)
  radiusKm = 10;

  @ApiPropertyOptional({ description: 'Name, area or address' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ enum: BayKind })
  @IsOptional()
  @IsEnum(BayKind)
  kind?: BayKind;

  @ApiPropertyOptional({ enum: ConnectorType })
  @IsOptional()
  @IsEnum(ConnectorType)
  connector?: ConnectorType;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  minPowerKw?: number;

  @ApiPropertyOptional({
    description: 'Only garages with a free matching bay from this time',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: 'Required with `from`' })
  @ValidateIf((o: SearchGaragesQuery) => Boolean(o.from))
  @IsISO8601({ strict: true })
  to?: string;
}

export class ReviewGarageDto {
  @ApiPropertyOptional({ example: 'Photos do not show the charging bays' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AdminGaragesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: GarageStatus })
  @IsOptional()
  @IsEnum(GarageStatus)
  status?: GarageStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;
}
