import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class IngestJobLogItemDto {
  @IsString()
  expediente: string;

  @IsString()
  jobTimestamp: string;

  @IsOptional()
  @IsString()
  jobType?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  pages: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  copies?: number;

  @IsOptional()
  @IsString()
  documentName?: string;

  @IsString()
  sourceJobId: string;
}

export class IngestJobLogsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngestJobLogItemDto)
  jobs: IngestJobLogItemDto[];
}

export class IngestUserCounterItemDto {
  @IsString()
  expediente: string;

  @IsOptional()
  @IsString()
  accountName?: string;

  @IsOptional()
  @IsBoolean()
  isVisitor?: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalPages: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  printPages?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  copyPages?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  quotaPages?: number;
}

export class IngestUserCountersDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngestUserCounterItemDto)
  counters: IngestUserCounterItemDto[];
}
