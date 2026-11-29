import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

import {
  BD_PHONE,
  OwnerSignupDto,
  PASSWORD_MESSAGE,
  PASSWORD_RULE,
  TechnicianSignupDto,
} from '../../auth/dto/auth.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { UserRole, UserStatus } from '../user.enums';

export class UpdateMeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 120)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(BD_PHONE, { message: 'Enter a valid Bangladeshi mobile number' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  avatarUrl?: string;
}

export class ChangePasswordDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(128)
  currentPassword!: string;

  @ApiPropertyOptional()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

export class UpdateOwnerProfileDto extends OwnerSignupDto {}

export class UpdateTechnicianProfileDto extends PartialType(
  TechnicianSignupDto,
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string;
}

export class ListUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsIn(Object.values(UserRole))
  role?: UserRole;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsIn(Object.values(UserStatus))
  status?: UserStatus;

  @ApiPropertyOptional({ description: 'Matches name, email or phone' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
