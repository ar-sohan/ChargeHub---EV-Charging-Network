import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import {
  TicketCategory,
  TicketSeverity,
  TicketStatus,
  TicketType,
} from '../maintenance.enums';

export class CreateTicketDto {
  @ApiProperty()
  @IsUUID()
  garageId!: string;

  @ApiPropertyOptional({ description: 'Leave empty for garage-wide issues' })
  @IsOptional()
  @IsUUID()
  bayId?: string;

  @ApiProperty({ enum: TicketType })
  @IsEnum(TicketType)
  type!: TicketType;

  @ApiProperty({ enum: TicketCategory })
  @IsEnum(TicketCategory)
  category!: TicketCategory;

  @ApiProperty({ enum: TicketSeverity })
  @IsEnum(TicketSeverity)
  severity!: TicketSeverity;

  @ApiProperty({ example: 'Charger C1 stops after 2 minutes' })
  @IsString()
  @Length(5, 140)
  title!: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(4000)
  description!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true })
  photos?: string[];

  @ApiPropertyOptional({
    description:
      'Take the bay offline now. Defaults to true for HIGH/CRITICAL faults',
  })
  @IsOptional()
  @IsBoolean()
  takeBayOffline?: boolean;

  @ApiPropertyOptional({
    description: 'When the bay should be usable again, if known',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedBackAt?: string;
}

export class AssignTicketDto {
  @ApiProperty()
  @IsUUID()
  technicianId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class NoteDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  note!: string;
}

export class OptionalNoteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class PartUsedDto {
  @ApiProperty({ example: 'Type 2 cable 5m' })
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;

  @ApiPropertyOptional({ example: 8500 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost?: number;
}

export class ChecklistItemDto {
  @ApiProperty({ example: 'Earth leakage breaker trips on test' })
  @IsString()
  @Length(2, 120)
  item!: string;

  @ApiProperty()
  @IsBoolean()
  ok!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ResolveTicketDto {
  @ApiProperty({
    example: 'Replaced the contactor and re-terminated the supply cable',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(4000)
  resolutionNote!: string;

  @ApiPropertyOptional({ type: [PartUsedDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PartUsedDto)
  partsUsed?: PartUsedDto[];

  @ApiPropertyOptional({ example: 2.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(500)
  laborHours?: number;

  @ApiPropertyOptional({
    type: [ChecklistItemDto],
    description: 'Inspection results',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[];
}

export class ListTicketsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: TicketStatus })
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @ApiPropertyOptional({ enum: TicketSeverity })
  @IsOptional()
  @IsEnum(TicketSeverity)
  severity?: TicketSeverity;

  @ApiPropertyOptional({ enum: TicketType })
  @IsOptional()
  @IsEnum(TicketType)
  type?: TicketType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  garageId?: string;

  @ApiPropertyOptional({ description: 'Only tickets still being worked on' })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  active?: boolean;
}

export class BoardQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}
