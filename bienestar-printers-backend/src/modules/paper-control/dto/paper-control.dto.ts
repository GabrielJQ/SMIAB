import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePaperBatchDto {
  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  boxesReceived: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(20000)
  sheetsPerBox?: number;

  @IsOptional()
  @IsString()
  receiptReference?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreatePaperDeliveryDto {
  @IsString()
  assetId: string;

  @IsOptional()
  @IsString()
  batchId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  boxesDelivered?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(20000)
  sheetsPerBox?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50000)
  wasteOnPreviousBox?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateDeliveryWasteDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50000)
  wasteSheetsReported: number;
}
