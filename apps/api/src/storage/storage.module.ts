import { Global, Module } from '@nestjs/common';
import { FilesController } from './files.controller';
import { StorageService } from './storage.service';
import { DocumentUploadService } from './upload.service';

@Global()
@Module({
  controllers: [FilesController],
  providers: [StorageService, DocumentUploadService],
  exports: [StorageService, DocumentUploadService],
})
export class StorageModule {}
