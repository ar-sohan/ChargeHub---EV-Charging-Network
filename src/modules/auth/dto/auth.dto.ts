import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { TECHNICIAN_SKILLS } from '../../users/entities/technician-profile.entity';
import {
  PayoutMethod,
  SELF_SERVICE_ROLES,
  UserRole,
} from '../../users/user.enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** At least 8 characters with a letter and a number; long passphrases welcome. */
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
export const PASSWORD_MESSAGE =
  'Password needs at least 8 characters, including a letter and a number';
/** Bangladeshi mobile numbers, with or without +88. */
export const BD_PHONE = /^(?:\+?88)?01[3-9]\d{8}$/;

export class OwnerSignupDto {
  @ApiPropertyOptional({ example: 'Banani Auto Care' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  @Transform(trim)
  businessName?: string;

  @ApiPropertyOptional({ enum: PayoutMethod })
  @IsOptional()
  @IsEnum(PayoutMethod)
  payoutMethod?: PayoutMethod;

  @ApiPropertyOptional({ example: '01712345678' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  payoutAccount?: string;
}

export class TechnicianSignupDto {
  @ApiProperty({ isArray: true, enum: TECHNICIAN_SKILLS })
  @IsArray()
  @ArrayMaxSize(TECHNICIAN_SKILLS.length)
  @IsIn(TECHNICIAN_SKILLS, { each: true })
  skills!: string[];

  @ApiProperty({ example: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears!: number;

  @ApiPropertyOptional({ example: 'BETS EVSE Level 2' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  certification?: string;

  @ApiPropertyOptional({ example: 'Dhaka North' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  serviceArea?: string;
}

export class RegisterDto {
  @ApiProperty({ example: 'Nusrat Jahan' })
  @IsString()
  @Length(2, 120)
  @Transform(trim)
  fullName!: string;

  @ApiProperty({ example: 'nusrat@example.com' })
  @IsEmail()
  @MaxLength(254)
  @Transform(lower)
  email!: string;

  @ApiPropertyOptional({ example: '01712345678' })
  @IsOptional()
  @Matches(BD_PHONE, { message: 'Enter a valid Bangladeshi mobile number' })
  phone?: string;

  @ApiProperty({ example: 'charge-it-2026' })
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password!: string;

  @ApiProperty({ enum: SELF_SERVICE_ROLES })
  @IsIn(SELF_SERVICE_ROLES, {
    message: 'Choose driver, garage owner or technician',
  })
  role!: UserRole;

  @ApiPropertyOptional({ type: OwnerSignupDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => OwnerSignupDto)
  owner?: OwnerSignupDto;

  @ApiPropertyOptional({ type: TechnicianSignupDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TechnicianSignupDto)
  technician?: TechnicianSignupDto;
}

export class LoginDto {
  @ApiProperty({ example: 'driver@chargehub.dev' })
  @IsEmail()
  @Transform(lower)
  email!: string;

  @ApiProperty({ example: 'Password123' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class RefreshDto {
  @ApiPropertyOptional({
    description: 'Only for non-browser clients; browsers use the cookie',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string;
}

export class ForgotPasswordDto {
  @ApiProperty()
  @IsEmail()
  @Transform(lower)
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  token!: string;

  @ApiProperty()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password!: string;
}
