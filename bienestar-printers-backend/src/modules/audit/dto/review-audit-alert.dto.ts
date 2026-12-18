import { IsIn, IsOptional, IsString } from 'class-validator';

export class ReviewAuditAlertDto {
  @IsIn(['REVIEWED', 'DISMISSED'])
  status: 'REVIEWED' | 'DISMISSED';

  @IsOptional()
  @IsString()
  resolutionNotes?: string;
}
