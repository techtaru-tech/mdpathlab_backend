import { Module } from '@nestjs/common';
import { CollectionCentersController } from './collection-centers.controller.js';
import { LabCentresSync } from './lab-centres.js';

@Module({
  controllers: [CollectionCentersController],
  providers: [LabCentresSync],
  exports: [LabCentresSync],
})
export class CollectionCentersModule {}
