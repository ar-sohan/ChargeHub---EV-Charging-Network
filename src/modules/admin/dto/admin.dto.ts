import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { RegisterDto } from '../../auth/dto/auth.dto';
import { UserRole } from '../../users/user.enums';

/** Admins can create any role, including other admins. */
export class CreateUserByAdminDto extends OmitType(RegisterDto, [
  'role',
] as const) {
  @ApiProperty({ enum: UserRole })
  @IsEnum(UserRole)
  role!: UserRole;
}

export class StatusReasonDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason?: string;
}

export class SuspendDto {
  @ApiProperty({ example: 'Repeated no-shows and chargebacks' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class AuditQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'payment' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional({ example: 'payment.verify' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  action?: string;
}
